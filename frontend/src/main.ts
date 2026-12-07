import './styles/main.css';
import { inject } from '@vercel/analytics';
import { ArtworkSource, ContributionLevel, Matrix, ProcessingMode, SourceTab, YearArtwork } from './types';
import { parseArtMatrix, serializeArtMatrix } from './modules/art-io';
import { clearAuth, fetchUserProfile, getStoredToken, getStoredUser, handlePkceCallback, initiatePkceLogin } from './modules/auth-pkce';
import { DEPLOY_COMMIT_HARD_LIMIT, estimateDeployCommits } from './modules/deploy-controller';
import { loadImageFromFile, processImageToMatrix } from './modules/image-processor';
import { MatrixStore } from './modules/matrix-state';
import {
  buildMiniSvg,
  cloneMatrix,
  countActiveCells,
  emptyMatrix,
  errorMessage,
  hasMatrixContent,
  matrixWidth,
  weightedCommits
} from './modules/matrix-utils';
import { renderTextToMatrix } from './modules/pixel-text';
import { renderContributionPreview } from './modules/preview-renderer';
import { PRESET_CATEGORIES, PresetCategory, STARTER_PRESETS, StarterPreset } from './modules/starter-presets';
import { createStudioAuthController } from './modules/studio-auth';
import { el, getStudioDom } from './modules/studio-dom';
import {
  activeArtwork,
  activePreviewYear,
  buildPreviewScene,
  computeAvailableYears,
  createInitialState,
  restoreStudioDraft,
  revokeArtworkThumb,
  saveStudioDraft,
  sortedStampedYears
} from './modules/studio-state';
import { showToast } from './modules/toast';
import { createBrushPalette, createSegmentedControl, createSlider, createToggleSwitch } from './modules/ui-components';

inject();

const PLUS_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>';
const CLOSE_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>';

const dom = getStudioDom();
const initialParams = new URLSearchParams(window.location.search);
const hasStoredSession = Boolean((getStoredToken() && getStoredUser()) || initialParams.has('code'));
const state = createInitialState({
  clientId: import.meta.env.VITE_GITHUB_APP_CLIENT_ID || 'Iv23liETnS8etdqB3qHt',
  appSlug: import.meta.env.VITE_GITHUB_APP_SLUG || 'gitstamp-art',
  currentYear: new Date().getFullYear(),
  hasStoredSession
});

const matrixStore = new MatrixStore(24, emptyMatrix(24), 'None selected');
let pendingUploadYear: number | null = null;

function setStoreSilent(matrix: Matrix, label: string, resetHistory: boolean): void {
  state.syncingMatrix = true;
  if (resetHistory) matrixStore.reset(matrix, label);
  else matrixStore.setMatrix(matrix, label);
  state.syncingMatrix = false;
}

function switchSourceTab(tab: SourceTab): void {
  state.sourceTab = tab;
  dom.tabPanelText.hidden = tab !== 'text';
  dom.tabPanelPresets.hidden = tab !== 'presets';
  dom.tabPanelImage.hidden = tab !== 'image';
}

const sourceTabs = createSegmentedControl<SourceTab>({
  container: dom.sourceTabsContainer,
  variant: 'tabs',
  options: [
    { label: 'Text', value: 'text' },
    { label: `Presets (${STARTER_PRESETS.length})`, value: 'presets' },
    { label: 'Image', value: 'image' }
  ],
  initialValue: state.sourceTab,
  onChange: switchSourceTab
});

createSegmentedControl<'1' | '2'>({
  container: dom.textSpacingContainer,
  options: [{ label: '1px', value: '1' }, { label: '2px', value: '2' }],
  initialValue: '1',
  onChange: (val) => {
    state.textSpacing = val === '2' ? 2 : 1;
    applyLivePixelText();
  }
});

const modeControl = createSegmentedControl<ProcessingMode>({
  container: dom.modeContainer,
  options: [
    { label: 'Auto', value: 'auto' },
    { label: 'Bicolor', value: 'bicolor' },
    { label: '5-Level', value: 'grayscale' }
  ],
  initialValue: 'auto',
  onChange: (mode) => updateImageOption((src) => {
    src.mode = mode;
    if (mode === 'auto') src.manualThreshold = false;
  })
});

const thresholdSlider = createSlider({
  container: dom.thresholdContainer,
  min: 0,
  max: 255,
  initialValue: 128,
  label: 'Threshold',
  onChange: (val) => updateImageOption((src) => {
    src.threshold = val;
    src.manualThreshold = true;
    if (src.mode === 'auto') {
      src.mode = 'bicolor';
      modeControl.setValue('bicolor');
    }
  }, true)
});

const invertToggle = createToggleSwitch({
  container: dom.invertContainer,
  label: 'Invert Colors',
  initialChecked: false,
  onChange: (checked) => updateImageOption((src) => { src.invert = checked; })
});

createSegmentedControl<'profile' | 'editor'>({
  container: dom.viewModeContainer,
  options: [{ label: '53-Week', value: 'profile' }, { label: '7×N', value: 'editor' }],
  initialValue: state.viewMode,
  onChange: (view) => {
    state.viewMode = view;
    renderPreview();
  }
});

const brushPalette = createBrushPalette({
  container: dom.brushContainer,
  initialBrush: 4,
  showLabel: false,
  onChange: (brush) => matrixStore.setActiveBrush(brush)
});

const auth = createStudioAuthController(dom, state, {
  onStateChanged: renderAll,
  onArtworkLoaded: async (year) => selectYearSlot(year, false),
  onOpenDeploy: openDeployDrawer
});

function openDeployDrawer(): void {
  dom.shortcutsModalBackdrop.hidden = true;
  dom.deployDrawerBackdrop.hidden = false;
  dom.btnCloseDeployDrawer.focus();
}

function closeCopyYearPopover(): void {
  dom.copyYearPopover.hidden = true;
  dom.btnCopyYear.setAttribute('aria-expanded', 'false');
}

function syncControlsToActive(): void {
  const art = activeArtwork(state);
  const presetId = art?.source.kind === 'preset' ? art.source.presetId : null;
  const textVal = art?.source.kind === 'text' ? art.source.text : '';
  dom.pixelTextInput.value = textVal;

  dom.presetGallery.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((btn) => {
    btn.classList.toggle('is-selected', presetId !== null && btn.dataset.presetId === presetId);
  });
  const upper = textVal.trim().toUpperCase();
  dom.quickWordsRow.querySelectorAll<HTMLButtonElement>('.word-pill').forEach((btn) => {
    btn.classList.toggle('is-selected', Boolean(art) && upper.length > 0 && (btn.dataset.word ?? '').toUpperCase() === upper);
  });

  if (art?.source.kind === 'image') {
    modeControl.setValue(art.source.mode);
    thresholdSlider.setValue(art.source.threshold);
    invertToggle.setChecked(art.source.invert);
    dom.dropzoneTitle.textContent = art.source.filename;
    dom.dropzoneSub.textContent = art.source.dims;
    return;
  }

  modeControl.setValue(art?.mode ?? 'auto');
  thresholdSlider.setValue(128);
  invertToggle.setChecked(false);
  dom.dropzoneTitle.textContent = 'Drop or choose an image';
  dom.dropzoneSub.textContent = 'PNG, JPG, SVG, or WEBP';
}

function renderPreview(): void {
  const yr = activePreviewYear(state);
  const cached = state.contributionsCache.get(yr);
  const editorMatrix = matrixStore.getMatrix();
  const scene = buildPreviewScene(state, editorMatrix);

  renderContributionPreview({
    elements: {
      graphPreviewContainer: dom.graphPreviewContainer,
      monthLabelsRow: dom.monthLabelsRow,
      dayLabelsCol: dom.dayLabelsCol,
      contributionMatrix: dom.contributionMatrix,
      graphDimensionsDisplay: dom.graphDimensionsDisplay,
      profileTotalCommits: dom.profileTotalCommits
    },
    scene,
    matrixStore,
    activePreviewYear: yr,
    currentYear: state.currentYear,
    highlightBounds: state.highlightBounds,
    showProfileContributions: state.showProfileContributions,
    flattenBackground: state.flattenBackground,
    userProfileCalendar: cached?.matrix ?? null,
    userTotalContributions: cached?.totalContributions ?? null
  });

  if (scene.kind === 'profile-demo') {
    dom.activeCellsStat.textContent = 'Demo preview · 0 artworks queued · Type, pick a preset, or upload to start';
  } else {
    const statMat = scene.kind === 'profile-empty' ? [] : scene.matrix;
    const count = countActiveCells(statMat);
    dom.activeCellsStat.textContent = `${count} active ${count === 1 ? 'cell' : 'cells'} · ${weightedCommits(statMat).toLocaleString()} contributions`;
  }
  dom.btnUndoGrid.disabled = !matrixStore.canUndo();
  dom.btnRedoGrid.disabled = !matrixStore.canRedo();
}

function formatYearCardRight(yr: number, owner: YearArtwork | undefined): HTMLElement {
  if (!owner) {
    return el('span', { className: 'year-slot-plus', html: PLUS_ICON_SVG, attrs: { 'aria-hidden': 'true' } });
  }
  const del = el('button', {
    className: 'btn-artwork-action danger',
    html: CLOSE_ICON_SVG,
    title: `Remove ${yr} design`,
    attrs: { type: 'button', 'aria-label': `Remove ${yr} design (${owner.name})` }
  });
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    removeYearArtwork(yr);
  });
  return del;
}

function formatYearCardBody(owner: YearArtwork | undefined, isTarget: boolean): HTMLElement {
  if (!owner) {
    return el('div', { className: 'year-slot-body' }, [
      el('span', { className: 'year-slot-empty-label', text: isTarget ? 'Ready · design above' : 'Empty' })
    ]);
  }
  const preview =
    owner.source.kind === 'image'
      ? el('div', { className: 'year-slot-preview', attrs: { 'aria-hidden': 'true' } }, [
          el('img', { attrs: { src: owner.source.thumbUrl, alt: '' } })
        ])
      : el('div', { className: 'year-slot-preview', html: buildMiniSvg(owner.matrix), attrs: { 'aria-hidden': 'true' } });
  return el('div', { className: 'year-slot-body' }, [
    preview,
    el('div', { className: 'year-slot-details' }, [
      el('div', { className: 'year-slot-name', text: owner.name }),
      el('div', { className: 'year-slot-dims', text: `7 × ${matrixWidth(owner.matrix)}` })
    ])
  ]);
}

function buildYearSlotCard(yr: number, owner: YearArtwork | undefined, editing: YearArtwork | null): HTMLElement {
  const isActive = owner !== undefined && editing?.year === yr;
  const isTarget = !owner && yr === activePreviewYear(state);
  const cls = `year-slot-card ${isActive ? 'is-active' : ''} ${owner ? 'is-stamped' : ''} ${isTarget ? 'is-target' : ''}`.trim();

  const heading = el('div', { className: 'year-slot-heading' }, [
    el('span', { className: 'year-slot-dot', attrs: { 'aria-hidden': 'true' } }),
    el('span', { className: 'year-slot-year', text: String(yr) }),
    yr === state.currentYear ? el('span', { className: 'year-slot-tag', text: 'Rolling' }) : null
  ]);

  const card = el(
    'div',
    {
      className: cls,
      title: owner ? `${yr}: ${owner.name}` : `${yr}: empty (click to target or drop image)`,
      attrs: { role: 'listitem', tabindex: '0', 'data-year': String(yr) }
    },
    [
      el('div', { className: 'year-slot-top' }, [heading, formatYearCardRight(yr, owner)]),
      formatYearCardBody(owner, isTarget)
    ]
  );

  card.addEventListener('click', () => void selectYearSlot(yr, true));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void selectYearSlot(yr, true);
    }
  });
  card.addEventListener('dragover', (e) => {
    e.preventDefault();
    card.classList.add('dragover');
  });
  card.addEventListener('dragleave', () => card.classList.remove('dragover'));
  card.addEventListener('drop', (e) => {
    e.preventDefault();
    card.classList.remove('dragover');
    const file = e.dataTransfer?.files[0];
    if (file) void handleFileUpload(file, yr);
  });
  return card;
}

function renderYearSlots(): void {
  const editing = activeArtwork(state);
  const stampedCount = state.availableYears.filter((yr) => state.artworks.has(yr)).length;
  const yrNow = activePreviewYear(state);

  dom.artworksTrayCount.textContent = `${stampedCount} stamped`;
  dom.artworksTrayCount.classList.toggle('is-empty', stampedCount === 0);
  if (editing) {
    dom.yearsTrayHint.textContent = `Editing ${editing.year} · Click another year to stamp a different design`;
  } else if (stampedCount === 0) {
    dom.yearsTrayHint.textContent = `Target ${yrNow} · Type text, pick a preset, or drop an image above`;
  } else {
    dom.yearsTrayHint.textContent = `Target ${yrNow} · Click any year to edit, or create a design above`;
  }

  dom.btnDeselectArtwork.hidden = !editing;
  const canCopy = Boolean(editing && hasMatrixContent(editing.matrix) && state.availableYears.length > 1);
  dom.copyYearWrapper.hidden = !canCopy;
  if (!canCopy) closeCopyYearPopover();

  dom.artworkItemsList.innerHTML = '';
  for (const yr of state.availableYears) {
    dom.artworkItemsList.appendChild(buildYearSlotCard(yr, state.artworks.get(yr), editing));
  }
}

function renderYearSelector(): void {
  const current = activePreviewYear(state);
  dom.yearSelectorContainer.innerHTML = '';
  for (const yr of state.availableYears) {
    const owner = state.artworks.get(yr);
    const btn = el('button', {
      className: `year-pill ${yr === current ? 'active' : ''} ${owner ? 'target-enabled' : ''}`.trim(),
      text: String(yr),
      title: owner ? `${yr}: ${owner.name}` : `${yr}: no artwork assigned`,
      attrs: { type: 'button' }
    });
    btn.addEventListener('click', () => {
      if (yr !== activePreviewYear(state)) void selectYearSlot(yr, false);
    });
    dom.yearSelectorContainer.appendChild(btn);
  }
}

function renderDeployPlan(): void {
  dom.deployPlanContainer.innerHTML = '';
  const years = sortedStampedYears(state);
  if (years.length === 0) {
    dom.deployPlanContainer.appendChild(
      el('div', {
        className: 'deploy-plan-empty',
        text: 'No artwork queued yet. Type text, pick a preset, upload an image, or select a year before deploying.'
      })
    );
    dom.deployEstimateBanner.hidden = true;
    dom.btnDeploy.disabled = true;
    return;
  }

  dom.btnDeploy.disabled = false;
  const dayCountsByYear = new Map<number, number[]>();
  for (const yr of years) {
    const counts = state.contributionsCache.get(yr)?.dayCounts;
    if (counts) dayCountsByYear.set(yr, counts);
  }
  const est = estimateDeployCommits({
    assignedYears: years,
    getArtworkForYear: (yr) => state.artworks.get(yr),
    dayCountsByYear,
    flattenBackground: state.flattenBackground
  });

  const word = years.length === 1 ? 'year' : 'years';
  dom.deployEstimateBanner.hidden = false;
  dom.deployEstimateBanner.className = 'deploy-estimate-banner';
  if (est.exceedsHardLimit) {
    dom.deployEstimateBanner.classList.add('is-danger');
    dom.deployEstimateBanner.textContent = `Estimated ~${est.totalCommits.toLocaleString()} commits across ${years.length} ${word}, exceeding the ${DEPLOY_COMMIT_HARD_LIMIT.toLocaleString()}-commit safety limit. Disable "Flatten background activity" or target fewer years.`;
  } else if (est.exceedsWarning) {
    dom.deployEstimateBanner.classList.add('is-warning');
    dom.deployEstimateBanner.textContent = `High commit volume: ~${est.totalCommits.toLocaleString()} commits across ${years.length} ${word}. Consider disabling "Flatten background activity" or stamping a quieter past year.`;
  } else {
    dom.deployEstimateBanner.textContent = `Estimated render: ~${est.totalCommits.toLocaleString()} commits across ${years.length} ${word}.`;
  }

  for (const yr of years) {
    const owner = state.artworks.get(yr);
    if (!owner) continue;
    const row = el('div', { className: 'deploy-plan-row', title: `Click to preview ${yr} (${owner.name})` }, [
      el('span', { className: 'deploy-plan-year', text: yr === state.currentYear ? `${yr} (Rolling)` : String(yr) }),
      el('span', { className: 'deploy-plan-artwork', text: owner.name }),
      el('span', { className: 'deploy-plan-dims', text: `7 × ${matrixWidth(owner.matrix)}` })
    ]);
    row.addEventListener('click', () => {
      dom.deployDrawerBackdrop.hidden = true;
      void selectYearSlot(yr, false);
    });
    dom.deployPlanContainer.appendChild(row);
  }
}

function renderAll(): void {
  syncControlsToActive();
  renderYearSlots();
  renderYearSelector();
  renderDeployPlan();
  renderPreview();
}

function stampYear(year: number, matrix: Matrix, name: string, source: ArtworkSource, mode: ProcessingMode = 'auto'): void {
  const prev = state.artworks.get(year);
  if (prev && prev.source !== source) revokeArtworkThumb(prev);
  state.artworks.set(year, { year, name, matrix: cloneMatrix(matrix), mode, source });
  state.selection = { kind: 'editing', year };
  state.hasEdited = true;
  state.availableYears = computeAvailableYears(state);
  setStoreSilent(matrix, name, false);
  renderAll();
}

function deselectActive(): void {
  closeCopyYearPopover();
  state.selection = { kind: 'idle', targetYear: activePreviewYear(state) };
  setStoreSilent(emptyMatrix(24), 'None selected', true);
  renderAll();
}

function removeYearArtwork(year: number): void {
  revokeArtworkThumb(state.artworks.get(year));
  state.artworks.delete(year);
  if (state.selection.kind === 'editing' && state.selection.year === year) {
    state.selection = { kind: 'idle', targetYear: year };
    setStoreSilent(emptyMatrix(24), 'None selected', true);
  }
  renderAll();
}

async function selectYearSlot(year: number, toggleIfActive: boolean): Promise<void> {
  closeCopyYearPopover();
  const owner = state.artworks.get(year);
  if (toggleIfActive && state.selection.kind === 'editing' && state.selection.year === year) {
    deselectActive();
    return;
  }
  if (owner) {
    state.selection = { kind: 'editing', year };
    setStoreSilent(owner.matrix, owner.name, true);
  } else {
    state.selection = { kind: 'idle', targetYear: year };
    setStoreSilent(emptyMatrix(24), 'None selected', true);
  }
  renderAll();
  await auth.loadUserContributions(year);
}

function copyActiveToYear(targetYear: number): void {
  const src = activeArtwork(state);
  if (!src) return;
  revokeArtworkThumb(state.artworks.get(targetYear));
  const copiedSource: ArtworkSource = src.source.kind === 'image' ? { kind: 'custom' } : { ...src.source };
  state.artworks.set(targetYear, {
    year: targetYear,
    name: src.name,
    matrix: cloneMatrix(src.matrix),
    mode: src.mode,
    source: copiedSource
  });
  state.hasEdited = true;
  closeCopyYearPopover();
  renderAll();
  showToast(`Copied ${src.name} to ${targetYear}`, 'success', 2600);
}

function renderCopyYearPopover(): void {
  const active = activeArtwork(state);
  if (!active) return closeCopyYearPopover();
  const options = el('div', { className: 'copy-year-options' });
  for (const yr of state.availableYears) {
    if (yr === active.year) continue;
    const btn = el('button', {
      className: 'copy-year-option-btn',
      text: state.artworks.has(yr) ? `${yr} · replace` : String(yr),
      attrs: { type: 'button' }
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyActiveToYear(yr);
    });
    options.appendChild(btn);
  }
  dom.copyYearPopover.innerHTML = '';
  dom.copyYearPopover.append(el('div', { className: 'copy-year-popover-label', text: `Copy "${active.name}" to:` }), options);
}

function applyLivePixelText(): void {
  const text = dom.pixelTextInput.value.trim();
  const yr = activePreviewYear(state);
  if (!text) {
    if (state.artworks.has(yr)) removeYearArtwork(yr);
    return;
  }
  const brush = matrixStore.getActiveBrush();
  const shade: ContributionLevel = brush > 0 ? brush : 4;
  const matrix = renderTextToMatrix(text, { shade, spacing: state.textSpacing, maxWidth: 53 });
  stampYear(yr, matrix, text.toUpperCase(), { kind: 'text', text: text.toUpperCase(), spacing: state.textSpacing });
}

function applyPreset(preset: StarterPreset): void {
  const art = activeArtwork(state);
  if (art?.source.kind === 'preset' && art.source.presetId === preset.id) {
    removeYearArtwork(art.year);
    return;
  }
  stampYear(activePreviewYear(state), preset.matrix, preset.name, { kind: 'preset', presetId: preset.id });
}

function getFilteredPresets(): StarterPreset[] {
  const q = state.presetQuery.trim().toLowerCase();
  return STARTER_PRESETS.filter((p) => {
    if (state.presetCategory !== 'All' && p.category !== state.presetCategory) return false;
    return !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
  });
}

function renderPresetCategoryBar(): void {
  dom.presetCategoryBar.innerHTML = '';
  const categories: Array<'All' | PresetCategory> = ['All', ...PRESET_CATEGORIES];
  for (const cat of categories) {
    const btn = el('button', {
      className: `preset-cat-pill ${state.presetCategory === cat ? 'is-active' : ''}`.trim(),
      text: cat,
      attrs: { type: 'button', 'data-category': cat }
    });
    btn.addEventListener('click', () => {
      if (state.presetCategory === cat) return;
      state.presetCategory = cat;
      renderPresetCategoryBar();
      renderPresetGallery();
    });
    dom.presetCategoryBar.appendChild(btn);
  }
}

function renderPresetGallery(): void {
  const filtered = getFilteredPresets();
  dom.presetCountLabel.textContent =
    filtered.length === STARTER_PRESETS.length ? `${STARTER_PRESETS.length} total` : `${filtered.length} / ${STARTER_PRESETS.length}`;
  dom.presetGallery.innerHTML = '';
  if (filtered.length === 0) {
    dom.presetGallery.appendChild(
      el('div', { className: 'preset-empty-state', text: 'No presets match that search. Try another keyword or switch to All.' })
    );
    return;
  }

  const art = activeArtwork(state);
  const activePresetId = art?.source.kind === 'preset' ? art.source.presetId : null;
  const fragment = document.createDocumentFragment();
  for (const preset of filtered) {
    const btn = el(
      'button',
      {
        className: `preset-chip ${activePresetId === preset.id ? 'is-selected' : ''}`.trim(),
        title: `Load ${preset.name} (${preset.category})`,
        attrs: { type: 'button', 'data-preset-id': preset.id }
      },
      [
        el('span', { className: 'preset-thumb-box', html: buildMiniSvg(preset.matrix), attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'preset-chip-meta' }, [
          el('span', { className: 'preset-chip-label', text: preset.name }),
          el('span', { className: 'preset-chip-dims', text: `7×${matrixWidth(preset.matrix)}` })
        ])
      ]
    );
    btn.addEventListener('click', () => applyPreset(preset));
    fragment.appendChild(btn);
  }
  dom.presetGallery.appendChild(fragment);
}

function updateImageOption(
  mutate: (src: Extract<ArtworkSource, { kind: 'image' }>) => void,
  manualThreshold: boolean = false
): void {
  const art = activeArtwork(state);
  if (!art || art.source.kind !== 'image') return;
  mutate(art.source);
  reprocessImage(art, undefined, manualThreshold);
}

function reprocessImage(art: YearArtwork, customWidth?: number, manualThreshold: boolean = false): void {
  if (art.source.kind !== 'image') return;
  const src = art.source;
  const res = processImageToMatrix(src.image, {
    mode: src.mode,
    threshold: src.manualThreshold ? src.threshold : undefined,
    invert: src.invert,
    customWidth: customWidth ?? matrixWidth(art.matrix)
  });
  art.matrix = cloneMatrix(res.matrix);
  art.mode = res.detectedMode;
  if (!src.manualThreshold && !manualThreshold) {
    src.threshold = res.calculatedThreshold;
    thresholdSlider.setValue(res.calculatedThreshold);
  }
  setStoreSilent(res.matrix, art.name, false);
  renderAll();
}

async function handleFileUpload(file: File, targetYear: number = activePreviewYear(state)): Promise<void> {
  try {
    const img = await loadImageFromFile(file);
    const res = processImageToMatrix(img, { mode: 'auto', autoDetectInvert: true });
    const source: Extract<ArtworkSource, { kind: 'image' }> = {
      kind: 'image',
      image: img,
      thumbUrl: URL.createObjectURL(file),
      filename: file.name,
      dims: `${img.naturalWidth} × ${img.naturalHeight} px · ${Math.round(file.size / 1024)} KB`,
      mode: res.detectedMode,
      threshold: res.calculatedThreshold,
      manualThreshold: false,
      invert: res.suggestedInvert ?? false
    };
    sourceTabs.setValue('image');
    switchSourceTab('image');
    stampYear(targetYear, res.matrix, file.name, source, res.detectedMode);
    await auth.loadUserContributions(targetYear);
  } catch (err: unknown) {
    showToast(`Could not load image: ${errorMessage(err)}`, 'error');
  }
}

function runOnActive(fn: () => void): void {
  if (activeArtwork(state)) fn();
}

function handleEscapeKey(e: KeyboardEvent): void {
  if (!dom.copyYearPopover.hidden) {
    e.preventDefault();
    closeCopyYearPopover();
  } else if (!dom.shortcutsModalBackdrop.hidden) {
    e.preventDefault();
    dom.shortcutsModalBackdrop.hidden = true;
  } else if (!dom.deployDrawerBackdrop.hidden) {
    e.preventDefault();
    dom.deployDrawerBackdrop.hidden = true;
  }
}

function parseBrushKey(key: string): ContributionLevel | null {
  if (key === '0') return 0;
  if (key === '1') return 1;
  if (key === '2') return 2;
  if (key === '3') return 3;
  if (key === '4') return 4;
  return null;
}

const KEYBOARD_MATRIX_ACTIONS: Record<string, (store: MatrixStore) => void> = {
  arrowleft: (s) => s.nudge(-1, 0),
  arrowright: (s) => s.nudge(1, 0),
  arrowup: (s) => s.nudge(0, -1),
  arrowdown: (s) => s.nudge(0, 1),
  h: (s) => s.flipHorizontal(),
  v: (s) => s.flipVertical(),
  i: (s) => s.invert()
};

function handleCtrlShortcut(e: KeyboardEvent, key: string): void {
  if (key === 'z' && !e.shiftKey) {
    e.preventDefault();
    matrixStore.undo();
  } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
    e.preventDefault();
    matrixStore.redo();
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
}

function handleKeyboardShortcut(e: KeyboardEvent): void {
  if (e.key === 'Escape') return handleEscapeKey(e);
  if (isEditableTarget(e.target)) return;

  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) return handleCtrlShortcut(e, key);
  if (!dom.deployDrawerBackdrop.hidden || !dom.shortcutsModalBackdrop.hidden) return;

  const brush = parseBrushKey(key);
  if (brush !== null) {
    matrixStore.setActiveBrush(brush);
    brushPalette.setBrush(brush);
    return;
  }

  const singleActions: Record<string, () => void> = {
    '?': () => { dom.deployDrawerBackdrop.hidden = true; dom.shortcutsModalBackdrop.hidden = false; dom.btnCloseShortcuts.focus(); },
    l: () => dom.btnThemeToggle.click(),
    d: openDeployDrawer
  };
  const direct = singleActions[e.key === '?' ? '?' : key];
  if (direct) {
    e.preventDefault();
    direct();
    return;
  }
  const matrixOp = KEYBOARD_MATRIX_ACTIONS[key];
  if (matrixOp) {
    e.preventDefault();
    runOnActive(() => matrixOp(matrixStore));
  }
}

function resolvePaintedName(existing: YearArtwork | undefined, yr: number): string {
  if (existing?.source.kind === 'image') return existing.name;
  const label = matrixStore.getLabel();
  if (label && label !== 'None selected') return label;
  return existing?.name ?? `${yr} Art`;
}

function bindMatrixAndToolbarEvents(): void {
  let initialSub = true;
  matrixStore.subscribe((matrix) => {
    if (initialSub) {
      initialSub = false;
      return;
    }
    if (!state.syncingMatrix) {
      const yr = activePreviewYear(state);
      const existing = state.artworks.get(yr);
      state.artworks.set(yr, {
        year: yr,
        name: resolvePaintedName(existing, yr),
        matrix: cloneMatrix(matrix),
        mode: existing?.mode ?? 'auto',
        source: existing?.source ?? { kind: 'custom' }
      });
      state.selection = { kind: 'editing', year: yr };
      state.hasEdited = true;
      renderYearSlots();
      renderYearSelector();
      renderDeployPlan();
    }
    renderPreview();
  });

  const clearAction = () => {
    if (state.selection.kind === 'demo') {
      state.selection = { kind: 'idle', targetYear: state.currentYear };
      renderAll();
      return;
    }
    runOnActive(() => matrixStore.clear());
  };

  window.addEventListener('pointerup', () => matrixStore.handlePointerUp());
  dom.btnClearGrid.addEventListener('click', clearAction);
  dom.settingBtnResetArt.addEventListener('click', () => {
    clearAction();
    dom.settingsDropdownMenu.style.display = 'none';
  });
  dom.btnInvertGrid.addEventListener('click', () => runOnActive(() => matrixStore.invert()));
  dom.btnUndoGrid.addEventListener('click', () => matrixStore.undo());
  dom.btnRedoGrid.addEventListener('click', () => matrixStore.redo());
  dom.btnNudgeLeft.addEventListener('click', () => runOnActive(() => matrixStore.nudge(-1, 0)));
  dom.btnNudgeUp.addEventListener('click', () => runOnActive(() => matrixStore.nudge(0, -1)));
  dom.btnNudgeDown.addEventListener('click', () => runOnActive(() => matrixStore.nudge(0, 1)));
  dom.btnNudgeRight.addEventListener('click', () => runOnActive(() => matrixStore.nudge(1, 0)));
  dom.btnFlipH.addEventListener('click', () => runOnActive(() => matrixStore.flipHorizontal()));
  dom.btnFlipV.addEventListener('click', () => runOnActive(() => matrixStore.flipVertical()));
  dom.btnThemeToggle.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    dom.graphPreviewContainer.setAttribute('data-graph-theme', state.theme);
    dom.btnThemeToggle.classList.toggle('is-light', state.theme === 'light');
  });
}

function bindSourceAndFileEvents(): void {
  dom.btnDeselectArtwork.addEventListener('click', deselectActive);
  dom.btnCopyYear.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = dom.copyYearPopover.hidden;
    if (open) renderCopyYearPopover();
    dom.copyYearPopover.hidden = !open;
    dom.btnCopyYear.setAttribute('aria-expanded', String(open));
  });

  dom.imageDropzone.addEventListener('click', () => {
    pendingUploadYear = activePreviewYear(state);
    dom.fileInput.value = '';
    dom.fileInput.click();
  });
  dom.imageDropzone.addEventListener('dragover', (e) => { e.preventDefault(); dom.imageDropzone.classList.add('dragover'); });
  dom.imageDropzone.addEventListener('dragleave', () => dom.imageDropzone.classList.remove('dragover'));
  dom.imageDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dom.imageDropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files[0];
    if (file) void handleFileUpload(file, activePreviewYear(state));
  });
  dom.fileInput.addEventListener('change', () => {
    const file = dom.fileInput.files?.[0];
    const yr = pendingUploadYear ?? activePreviewYear(state);
    pendingUploadYear = null;
    if (file) void handleFileUpload(file, yr);
  });

  dom.pixelTextInput.addEventListener('input', applyLivePixelText);
  dom.quickWordsRow.addEventListener('click', (e) => {
    const target = e.target instanceof HTMLElement ? e.target.closest<HTMLButtonElement>('.word-pill') : null;
    if (!target?.dataset.word) return;
    if (target.classList.contains('is-selected')) {
      dom.pixelTextInput.value = '';
      removeYearArtwork(activePreviewYear(state));
      return;
    }
    dom.pixelTextInput.value = target.dataset.word;
    applyLivePixelText();
  });

  dom.presetSearchInput.addEventListener('input', () => {
    state.presetQuery = dom.presetSearchInput.value;
    renderPresetGallery();
  });
  dom.btnRandomPreset.addEventListener('click', () => {
    const filtered = getFilteredPresets();
    const pool = filtered.length > 0 ? filtered : [...STARTER_PRESETS];
    const cur = activeArtwork(state);
    const curId = cur?.source.kind === 'preset' ? cur.source.presetId : null;
    const candidates = pool.length > 1 ? pool.filter((p) => p.id !== curId) : pool;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    if (!pick) return;
    applyPreset(pick);
    dom.presetGallery.querySelector<HTMLButtonElement>(`.preset-chip[data-preset-id="${pick.id}"]`)?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth'
    });
  });
}

function bindJsonIoEvents(): void {
  dom.btnExportJson.addEventListener('click', () => {
    const art = activeArtwork(state);
    if (!art) return showToast('Create or select an artwork before exporting.', 'info');
    const url = URL.createObjectURL(new Blob([serializeArtMatrix(art.matrix, art.name)], { type: 'application/json' }));
    const link = el('a', { attrs: { href: url, download: `${art.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'gitstamp-art'}.json` } });
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('Exported artwork JSON', 'success', 2400);
  });

  dom.btnImportJson.addEventListener('click', () => {
    dom.jsonImportInput.value = '';
    dom.jsonImportInput.click();
  });
  dom.jsonImportInput.addEventListener('change', () => {
    const file = dom.jsonImportInput.files?.[0];
    if (!file) return;
    void file.text().then(
      (raw) => {
        const { matrix, name } = parseArtMatrix(raw);
        stampYear(activePreviewYear(state), matrix, name ?? file.name.replace(/\.json$/i, ''), { kind: 'custom' });
        showToast('Imported artwork JSON', 'success', 2400);
      },
      (err: unknown) => showToast(`Invalid art JSON: ${errorMessage(err)}`, 'error')
    );
  });
}

function bindNavigationAndChromeEvents(): void {
  for (const btn of [dom.btnOpenDeploy, dom.btnOpenDeployPill, dom.btnStepDeploy, dom.btnFooterDeploy]) {
    btn.addEventListener('click', openDeployDrawer);
  }
  dom.btnCloseDeployDrawer.addEventListener('click', () => { dom.deployDrawerBackdrop.hidden = true; });
  dom.deployDrawerBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.deployDrawerBackdrop) dom.deployDrawerBackdrop.hidden = true;
  });

  dom.btnStepDesign.addEventListener('click', () => {
    sourceTabs.setValue('text');
    switchSourceTab('text');
    dom.pixelTextInput.focus();
    dom.pixelTextInput.select();
  });

  dom.btnStepPreview.addEventListener('click', () => {
    if (state.auth.kind !== 'signed-in') {
      saveStudioDraft(state, dom.repoNameInput.value);
      void initiatePkceLogin({ clientId: state.clientId, redirectUri: window.location.origin + window.location.pathname });
      return;
    }
    dom.graphPreviewContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast(`Previewing live graph for @${state.auth.user.login}`, 'info', 2400);
  });

  dom.btnCopyAgentPrompt.addEventListener('click', () => {
    const prompt = (dom.agentPromptText.textContent ?? '').trim();
    if (!prompt) return;
    void navigator.clipboard.writeText(prompt).then(
      () => {
        dom.btnCopyAgentPrompt.textContent = 'Copied';
        showToast('Copied AI agent prompt to clipboard', 'success', 2400);
        window.setTimeout(() => { dom.btnCopyAgentPrompt.textContent = 'Copy Prompt'; }, 1800);
      },
      () => showToast('Select and copy the prompt text directly.', 'info')
    );
  });

  for (const btn of [dom.btnOpenShortcuts, dom.btnStatusShortcuts]) {
    btn.addEventListener('click', () => {
      dom.deployDrawerBackdrop.hidden = true;
      dom.shortcutsModalBackdrop.hidden = false;
      dom.btnCloseShortcuts.focus();
    });
  }
  dom.btnCloseShortcuts.addEventListener('click', () => { dom.shortcutsModalBackdrop.hidden = true; });
  dom.shortcutsModalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.shortcutsModalBackdrop) dom.shortcutsModalBackdrop.hidden = true;
  });

  dom.btnContributionSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = dom.settingsDropdownMenu.style.display === 'flex';
    dom.settingsDropdownMenu.style.display = isOpen ? 'none' : 'flex';
    dom.btnContributionSettings.setAttribute('aria-expanded', String(!isOpen));
  });
  document.addEventListener('click', (e) => {
    if (e.target instanceof Node && !dom.settingsDropdownMenu.contains(e.target) && e.target !== dom.btnContributionSettings) {
      dom.settingsDropdownMenu.style.display = 'none';
      dom.btnContributionSettings.setAttribute('aria-expanded', 'false');
    }
    if (e.target instanceof Node && !dom.copyYearPopover.hidden && !dom.copyYearWrapper.contains(e.target)) {
      closeCopyYearPopover();
    }
  });

  dom.settingHighlightBounds.addEventListener('change', () => { state.highlightBounds = dom.settingHighlightBounds.checked; renderPreview(); });
  dom.settingProfileContributions.addEventListener('change', () => { state.showProfileContributions = dom.settingProfileContributions.checked; renderPreview(); });
  dom.settingFlattenBackground.addEventListener('change', () => { state.flattenBackground = dom.settingFlattenBackground.checked; renderDeployPlan(); renderPreview(); });
  document.addEventListener('keydown', handleKeyboardShortcut);

  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav-link[data-nav-section]'));
  if ('IntersectionObserver' in window && navLinks.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            navLinks.forEach((link) => link.classList.toggle('is-active', link.dataset.navSection === entry.target.id));
          }
        }
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );
    for (const link of navLinks) {
      const target = link.dataset.navSection ? document.getElementById(link.dataset.navSection) : null;
      if (target) observer.observe(target);
    }
  }
}

function bindStudioEvents(): void {
  bindMatrixAndToolbarEvents();
  bindSourceAndFileEvents();
  bindJsonIoEvents();
  bindNavigationAndChromeEvents();
}

async function loadServerConfig(): Promise<void> {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) return;
    const cfg: unknown = await res.json();
    if (typeof cfg !== 'object' || cfg === null) return;
    if ('clientId' in cfg && typeof cfg.clientId === 'string' && cfg.clientId) state.clientId = cfg.clientId;
    if ('appSlug' in cfg && typeof cfg.appSlug === 'string' && cfg.appSlug) state.appSlug = cfg.appSlug;
  } catch {
    return;
  }
}

async function init(): Promise<void> {
  const restoredRepo = restoreStudioDraft(state);
  if (restoredRepo) dom.repoNameInput.value = restoredRepo;
  const active = activeArtwork(state);
  if (active) setStoreSilent(active.matrix, active.name, true);

  switchSourceTab(state.sourceTab);
  renderPresetCategoryBar();
  renderPresetGallery();
  auth.updateTargetRepoLink();
  renderAll();
  bindStudioEvents();
  auth.bindAuthEvents();
  await loadServerConfig();

  const setupAction = new URLSearchParams(window.location.search).get('setup_action');
  const returnedFromInstall = setupAction === 'install' || setupAction === 'update';
  const redirectUri = window.location.origin + window.location.pathname;
  if (setupAction === 'install' && !getStoredToken()) {
    saveStudioDraft(state, dom.repoNameInput.value);
    await initiatePkceLogin({ clientId: state.clientId, redirectUri });
    return;
  }

  try {
    const token = (await handlePkceCallback({ clientId: state.clientId, redirectUri })) ?? getStoredToken();
    if (token) {
      const user = await fetchUserProfile(token);
      state.auth = { kind: 'signed-in', token, user, starredSourceRepo: false };
    }
  } catch {
    clearAuth();
    state.auth = { kind: 'signed-out' };
  }

  auth.updateAuthDisplay();
  if (returnedFromInstall) {
    window.history.replaceState({}, document.title, window.location.pathname);
    auth.openDeployIfReady();
  }
}

void init();
