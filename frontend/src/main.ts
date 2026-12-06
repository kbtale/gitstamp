import './styles/main.css';
import { inject } from '@vercel/analytics';
import { ArtworkItem, ContributionLevel, ProcessingMode, AppTheme, UserProfile } from './types';
import { MatrixStore } from './modules/matrix-state';
import { loadImageFromFile, processImageToMatrix } from './modules/image-processor';
import {
  initiatePkceLogin,
  handlePkceCallback,
  fetchUserProfile,
  getStoredToken,
  getStoredUser,
  clearAuth
} from './modules/auth-pkce';
import {
  AppInstallationStatus,
  checkAppInstallation,
  checkRepoStarred,
  fetchExistingArt,
  fetchUserContributions,
  starRepo
} from './modules/github-api';
import {
  createSegmentedControl,
  createSlider,
  createToggleSwitch,
  createBrushPalette
} from './modules/ui-components';
import { renderTextToMatrix } from './modules/pixel-text';
import { PRESET_CATEGORIES, PresetCategory, STARTER_PRESETS, StarterPreset } from './modules/starter-presets';
import { parseArtMatrix, serializeArtMatrix } from './modules/art-io';
import { showToast } from './modules/toast';
import { showConfirmDialog } from './modules/confirm-dialog';
import {
  buildDeployArtPayload,
  DEPLOY_COMMIT_HARD_LIMIT,
  deployArtworkToGithub,
  estimateDeployCommits,
  getAppInstallUrl,
  getMissingAppPermissions,
  isAppInstallationError,
  StepStatus,
  unstampArtworkFromGithub
} from './modules/deploy-controller';
import { renderContributionPreview } from './modules/preview-renderer';

inject();

const DEFAULT_CLIENT_ID = (import.meta as any).env?.VITE_GITHUB_APP_CLIENT_ID || 'Iv23liETnS8etdqB3qHt';
const DEFAULT_APP_SLUG = (import.meta as any).env?.VITE_GITHUB_APP_SLUG || 'gitstamp-art';
const STUDIO_DRAFT_KEY = 'gitstamp_studio_draft_v1';

type SourceTab = 'text' | 'presets' | 'image';

let activeClientId: string = DEFAULT_CLIENT_ID;
let activeAppSlug: string = DEFAULT_APP_SLUG;
let currentUser: UserProfile | null = getStoredUser();
let appInstallStatus: AppInstallationStatus | null = null;
let isCheckingInstallation: boolean = false;
let hasStarredSourceRepo: boolean = false;
let currentTheme: AppTheme = 'dark';
let currentViewMode: 'profile' | 'editor' = 'profile';
let activeSourceTab: SourceTab = 'text';
let activeTextSpacing: number = 1;
let activePresetId: string | null = null;
let activePresetCategory: 'All' | PresetCategory = 'All';
let presetSearchQuery: string = '';
let highlightBounds: boolean = false;
let userProfileCalendar: ContributionLevel[][] | null = null;
let userTotalContributions: number | null = null;
let showProfileContributions: boolean = true;
let flattenBackground: boolean = true;
let isSyncingMatrix: boolean = false;

const initialUrlParams = new URLSearchParams(window.location.search);
const hasStoredSession = Boolean((getStoredToken() && getStoredUser()) || initialUrlParams.has('code'));
const SHOWCASE_DEMO_MATRIX = renderTextToMatrix('GITSTAMP', { shade: 4, spacing: 1, maxWidth: 53 });
let showWelcomeDemo: boolean = !hasStoredSession;
const matrixStore = new MatrixStore(
  24,
  Array.from({ length: 7 }, () => new Array<ContributionLevel>(24).fill(0)),
  'None selected'
);

const authStatusContainer = document.getElementById('auth-status-container') as HTMLElement;
const btnOpenAuth = document.getElementById('btn-open-auth') as HTMLButtonElement;
const btnOpenDeploy = document.getElementById('btn-open-deploy') as HTMLButtonElement;
const btnOpenDeployPill = document.getElementById('btn-open-deploy-pill') as HTMLButtonElement;
const headerRepoPillText = document.getElementById('header-repo-pill-text') as HTMLElement;
const btnStarRepoLoggedIn = document.getElementById('btn-star-repo-logged-in') as HTMLButtonElement;
const btnStarRepoLabel = document.getElementById('btn-star-repo-label') as HTMLElement;
const deployStarOptInRow = document.getElementById('deploy-star-optin-row') as HTMLElement;
const optInStarRepo = document.getElementById('opt-in-star-repo') as HTMLInputElement;

const btnDeselectArtwork = document.getElementById('btn-deselect-artwork') as HTMLButtonElement;
const artworkItemsList = document.getElementById('artwork-items-list') as HTMLElement;
const artworksTrayCount = document.getElementById('artworks-tray-count') as HTMLElement;
const yearsTrayHint = document.getElementById('years-tray-hint') as HTMLElement;
const copyYearWrapper = document.getElementById('copy-year-wrapper') as HTMLElement;
const btnCopyYear = document.getElementById('btn-copy-year') as HTMLButtonElement;
const copyYearPopover = document.getElementById('copy-year-popover') as HTMLElement;
const fileInput = document.getElementById('file-input') as HTMLInputElement;
const imageDropzone = document.getElementById('image-dropzone') as HTMLButtonElement;
const dropzoneTitle = document.getElementById('dropzone-title') as HTMLElement;
const dropzoneSub = document.getElementById('dropzone-sub') as HTMLElement;
let pendingUploadArtworkId: string | null = null;

const sourceTabsContainer = document.getElementById('source-tabs-container') as HTMLElement;
const tabPanelText = document.getElementById('tab-panel-text') as HTMLElement;
const tabPanelPresets = document.getElementById('tab-panel-presets') as HTMLElement;
const tabPanelImage = document.getElementById('tab-panel-image') as HTMLElement;
const textSpacingContainer = document.getElementById('text-spacing-container') as HTMLElement;
const quickWordsRow = document.getElementById('quick-words-row') as HTMLElement;
const pixelTextInput = document.getElementById('pixel-text-input') as HTMLInputElement;
const presetGallery = document.getElementById('preset-gallery') as HTMLElement;
const presetCategoryBar = document.getElementById('preset-category-bar') as HTMLElement;
const presetSearchInput = document.getElementById('preset-search-input') as HTMLInputElement;
const presetCountLabel = document.getElementById('preset-count-label') as HTMLElement;
const btnRandomPreset = document.getElementById('btn-random-preset') as HTMLButtonElement;
const btnOpenShortcuts = document.getElementById('btn-open-shortcuts') as HTMLButtonElement;
const btnStatusShortcuts = document.getElementById('btn-status-shortcuts') as HTMLButtonElement;
const shortcutsModalBackdrop = document.getElementById('shortcuts-modal-backdrop') as HTMLElement;
const btnCloseShortcuts = document.getElementById('btn-close-shortcuts') as HTMLButtonElement;
const btnStepDesign = document.getElementById('btn-step-design') as HTMLButtonElement;
const btnStepPreview = document.getElementById('btn-step-preview') as HTMLButtonElement;
const btnStepDeploy = document.getElementById('btn-step-deploy') as HTMLButtonElement;
const btnFooterDeploy = document.getElementById('btn-footer-deploy') as HTMLButtonElement;
const btnCopyAgentPrompt = document.getElementById('btn-copy-agent-prompt') as HTMLButtonElement;
const agentPromptText = document.getElementById('agent-prompt-text') as HTMLElement;

const modeContainer = document.getElementById('mode-control-container') as HTMLElement;
const thresholdContainer = document.getElementById('threshold-control-container') as HTMLElement;
const invertContainer = document.getElementById('invert-control-container') as HTMLElement;
const widthContainer = document.getElementById('width-control-container') as HTMLElement;
const viewModeContainer = document.getElementById('view-mode-container') as HTMLElement;
const btnThemeToggle = document.getElementById('btn-theme-toggle') as HTMLButtonElement;
const btnContributionSettings = document.getElementById('btn-contribution-settings') as HTMLButtonElement;
const settingsDropdownMenu = document.getElementById('settings-dropdown-menu') as HTMLElement;
const settingHighlightBounds = document.getElementById('setting-highlight-bounds') as HTMLInputElement;
const settingProfileContributions = document.getElementById('setting-profile-contributions') as HTMLInputElement;
const settingFlattenBackground = document.getElementById('setting-flatten-background') as HTMLInputElement;
const settingBtnResetArt = document.getElementById('setting-btn-reset-art') as HTMLButtonElement;
const targetRepoLink = document.getElementById('target-repo-link') as HTMLAnchorElement;
const dayLabelsCol = document.getElementById('day-labels-col') as HTMLElement;

const brushContainer = document.getElementById('brush-palette-container') as HTMLElement;
const btnClearGrid = document.getElementById('btn-clear-grid') as HTMLButtonElement;
const btnInvertGrid = document.getElementById('btn-invert-grid') as HTMLButtonElement;
const btnUndoGrid = document.getElementById('btn-undo-grid') as HTMLButtonElement;
const btnRedoGrid = document.getElementById('btn-redo-grid') as HTMLButtonElement;
const btnNudgeLeft = document.getElementById('btn-nudge-left') as HTMLButtonElement;
const btnNudgeUp = document.getElementById('btn-nudge-up') as HTMLButtonElement;
const btnNudgeDown = document.getElementById('btn-nudge-down') as HTMLButtonElement;
const btnNudgeRight = document.getElementById('btn-nudge-right') as HTMLButtonElement;
const btnFlipH = document.getElementById('btn-flip-h') as HTMLButtonElement;
const btnFlipV = document.getElementById('btn-flip-v') as HTMLButtonElement;
const btnExportJson = document.getElementById('btn-export-json') as HTMLButtonElement;
const btnImportJson = document.getElementById('btn-import-json') as HTMLButtonElement;
const jsonImportInput = document.getElementById('json-import-input') as HTMLInputElement;

const graphPreviewContainer = document.getElementById('graph-preview-container') as HTMLElement;
const monthLabelsRow = document.getElementById('month-labels-row') as HTMLElement;
const contributionMatrix = document.getElementById('contribution-matrix') as HTMLElement;
const graphDimensionsDisplay = document.getElementById('graph-dimensions-display') as HTMLElement;
const activeCellsStat = document.getElementById('active-cells-stat') as HTMLElement;
const profileTotalCommits = document.getElementById('profile-total-commits') as HTMLElement;
const yearSelectorContainer = document.getElementById('year-selector-container') as HTMLElement;

const deployDrawerBackdrop = document.getElementById('deploy-drawer-backdrop') as HTMLElement;
const btnCloseDeployDrawer = document.getElementById('btn-close-deploy-drawer') as HTMLButtonElement;
const deployPlanContainer = document.getElementById('deploy-plan-container') as HTMLElement;
const deployEstimateBanner = document.getElementById('deploy-estimate-banner') as HTMLElement;
const repoNameInput = document.getElementById('repo-name-input') as HTMLInputElement;
const repoStatusBadge = document.getElementById('repo-status-badge') as HTMLElement;
const appInstallBanner = document.getElementById('app-install-banner') as HTMLElement;
const appInstallTitle = document.getElementById('app-install-title') as HTMLElement;
const appInstallMessage = document.getElementById('app-install-message') as HTMLElement;
const btnInstallGithubApp = document.getElementById('btn-install-github-app') as HTMLButtonElement;
const btnDeploy = document.getElementById('btn-deploy') as HTMLButtonElement;
const btnUnstamp = document.getElementById('btn-unstamp') as HTMLButtonElement;
const deployStepsContainer = document.getElementById('deploy-steps-container') as HTMLElement;
const stepRepo = document.getElementById('step-repo') as HTMLElement;
const stepFiles = document.getElementById('step-files') as HTMLElement;
const stepDispatch = document.getElementById('step-dispatch') as HTMLElement;

const currentYear = new Date().getFullYear();
let availableYears: number[] = [
  currentYear,
  currentYear - 1,
  currentYear - 2,
  currentYear - 3,
  currentYear - 4
];
let activePreviewYear: number = currentYear;
let artworkCounter = 1;
const yearContributionsCache: Map<number, { matrix: ContributionLevel[][]; totalContributions: number; dayCounts?: number[] }> = new Map();

const PLUS_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>';
const CLOSE_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>';

function createEmptyMatrix(width: number = 24): ContributionLevel[][] {
  return Array.from({ length: 7 }, () => new Array<ContributionLevel>(width).fill(0));
}

function cloneMatrix(matrix: ContributionLevel[][]): ContributionLevel[][] {
  return matrix.map((row) => [...row]);
}

function createArtworkItem(
  years: number[] = [],
  name?: string,
  matrix?: ContributionLevel[][]
): ArtworkItem {
  const index = artworkCounter++;
  const mat = matrix ? cloneMatrix(matrix) : createEmptyMatrix(24);
  return {
    id: `art-${Date.now()}-${index}`,
    name: name || `Artwork ${index}`,
    image: null,
    imageThumbUrl: null,
    imageFilename: null,
    imageDims: `7 × ${mat[0]?.length || 24} cols`,
    mode: 'auto',
    threshold: 128,
    isUserManualThreshold: false,
    invert: false,
    width: mat[0]?.length || 24,
    matrix: mat,
    years: new Set(years)
  };
}

let artworkItems: ArtworkItem[] = [];
let activeArtworkId: string | null = null;

function matricesEqual(a: ContributionLevel[][], b: ContributionLevel[][]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) {
      return false;
    }
    for (let c = 0; c < a[r].length; c++) {
      if (a[r][c] !== b[r][c]) {
        return false;
      }
    }
  }
  return true;
}

function findMatchingPreset(matrix: ContributionLevel[][]): StarterPreset | null {
  for (const preset of STARTER_PRESETS) {
    if (matricesEqual(preset.matrix, matrix)) {
      return preset;
    }
  }
  return null;
}

function getActiveArtwork(): ArtworkItem | null {
  if (!activeArtworkId) {
    return null;
  }
  return artworkItems.find((item) => item.id === activeArtworkId) || null;
}

function ensureActiveArtwork(targetYear: number = activePreviewYear): ArtworkItem {
  showWelcomeDemo = false;
  const existing = getActiveArtwork();
  if (existing && existing.years.has(targetYear)) {
    return existing;
  }
  const ownerForYear = getArtworkForYear(targetYear);
  if (ownerForYear) {
    activeArtworkId = ownerForYear.id;
    return ownerForYear;
  }
  const created = createArtworkItem([targetYear], `${targetYear} Art`);
  artworkItems.push(created);
  activeArtworkId = created.id;
  return created;
}

function getArtworkForYear(year: number): ArtworkItem | undefined {
  return artworkItems.find((item) => item.years.has(year));
}

function getAllAssignedYears(): number[] {
  const years = new Set<number>();
  for (const item of artworkItems) {
    for (const yr of item.years) {
      years.add(yr);
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

function hasArtworkContent(item: ArtworkItem): boolean {
  if (item.image) {
    return true;
  }
  return item.matrix.some((row) => row.some((lvl) => lvl > 0));
}

function countActiveCells(matrix: ContributionLevel[][]): number {
  let count = 0;
  for (const row of matrix) {
    for (const cell of row) {
      if (cell > 0) {
        count++;
      }
    }
  }
  return count;
}

function switchSourceTab(tab: SourceTab) {
  activeSourceTab = tab;
  tabPanelText.hidden = tab !== 'text';
  tabPanelPresets.hidden = tab !== 'presets';
  tabPanelImage.hidden = tab !== 'image';
}

function syncQuickWordPills() {
  const current = pixelTextInput.value.trim().toUpperCase();
  const activeItem = getActiveArtwork();
  quickWordsRow.querySelectorAll<HTMLButtonElement>('.word-pill').forEach((btn) => {
    const match =
      Boolean(activeItem) &&
      current.length > 0 &&
      (btn.dataset.word || '').toUpperCase() === current &&
      activePresetId === null;
    btn.classList.toggle('is-selected', match);
  });
}

function syncSourceControlsToActiveArtwork() {
  const item = getActiveArtwork();
  if (btnDeselectArtwork) {
    btnDeselectArtwork.hidden = !item;
  }
  if (!item || !hasArtworkContent(item)) {
    activePresetId = null;
    pixelTextInput.value = '';
    syncPresetSelection();
    syncQuickWordPills();
    return;
  }
  const matchedPreset = findMatchingPreset(item.matrix);
  if (matchedPreset) {
    activePresetId = matchedPreset.id;
    pixelTextInput.value = '';
    syncPresetSelection();
    syncQuickWordPills();
    return;
  }
  activePresetId = null;
  const candidate = item.name.trim().toUpperCase();
  const quickMatch = Array.from(quickWordsRow.querySelectorAll<HTMLButtonElement>('.word-pill')).some(
    (btn) => (btn.dataset.word || '').toUpperCase() === candidate
  );
  if (quickMatch && !item.image) {
    pixelTextInput.value = candidate;
  } else if (pixelTextInput.value.trim().toUpperCase() !== candidate) {
    pixelTextInput.value = '';
  }
  syncPresetSelection();
  syncQuickWordPills();
}

const sourceTabsControl = createSegmentedControl<SourceTab>({
  container: sourceTabsContainer,
  variant: 'tabs',
  options: [
    { label: 'Text', value: 'text' },
    { label: `Presets (${STARTER_PRESETS.length})`, value: 'presets' },
    { label: 'Image', value: 'image' }
  ],
  initialValue: activeSourceTab,
  onChange: (tab) => {
    switchSourceTab(tab);
  }
});

createSegmentedControl<'1' | '2'>({
  container: textSpacingContainer,
  options: [
    { label: '1px', value: '1' },
    { label: '2px', value: '2' }
  ],
  initialValue: '1',
  onChange: (val) => {
    activeTextSpacing = Number(val);
    applyLivePixelText();
  }
});

const modeControl = createSegmentedControl<ProcessingMode>({
  container: modeContainer,
  options: [
    { label: 'Auto', value: 'auto' },
    { label: 'Bicolor', value: 'bicolor' },
    { label: '5-Level', value: 'grayscale' }
  ],
  initialValue: 'auto',
  onChange: (mode) => {
    const item = getActiveArtwork();
    if (!item) {
      return;
    }
    item.mode = mode;
    if (mode === 'auto') {
      item.isUserManualThreshold = false;
    }
    reprocessCurrentImage();
  }
});

const thresholdSlider = createSlider({
  container: thresholdContainer,
  min: 0,
  max: 255,
  initialValue: 128,
  label: 'Threshold',
  onChange: (val) => {
    const item = getActiveArtwork();
    if (!item) {
      return;
    }
    item.threshold = val;
    item.isUserManualThreshold = true;
    if (item.mode === 'auto') {
      item.mode = 'bicolor';
      modeControl.setValue('bicolor');
    }
    reprocessCurrentImage(undefined, true);
  }
});

const invertToggle = createToggleSwitch({
  container: invertContainer,
  label: 'Invert Colors',
  initialChecked: false,
  onChange: (checked) => {
    const item = getActiveArtwork();
    if (!item) {
      return;
    }
    item.invert = checked;
    reprocessCurrentImage();
  }
});

const widthSlider = createSlider({
  container: widthContainer,
  min: 1,
  max: 53,
  initialValue: 24,
  label: 'Width',
  inline: true,
  onChange: (cols) => {
    const item = getActiveArtwork();
    if (!item) {
      isSyncingMatrix = true;
      matrixStore.setWidth(cols);
      isSyncingMatrix = false;
      renderCurrentView(matrixStore.getMatrix());
      return;
    }
    item.width = cols;
    matrixStore.setWidth(cols);
    if (item.image) {
      reprocessCurrentImage(cols);
    }
    renderDeployPlan();
  }
});

createSegmentedControl<'profile' | 'editor'>({
  container: viewModeContainer,
  options: [
    { label: '53-Week', value: 'profile' },
    { label: '7×N', value: 'editor' }
  ],
  initialValue: currentViewMode,
  onChange: (view) => {
    currentViewMode = view;
    renderCurrentView(matrixStore.getMatrix());
  }
});

const brushPaletteControl = createBrushPalette({
  container: brushContainer,
  initialBrush: 4,
  showLabel: false,
  onChange: (brush) => {
    matrixStore.setActiveBrush(brush);
  }
});

function setAvailableYears(userYears?: number[]) {
  const yearsSet = new Set<number>();
  yearsSet.add(currentYear);

  if (Array.isArray(userYears) && userYears.length > 0) {
    for (const yr of userYears) {
      if (Number.isFinite(yr)) {
        yearsSet.add(yr);
      }
    }
  } else {
    for (let i = 1; i <= 4; i++) {
      yearsSet.add(currentYear - i);
    }
  }

  for (const item of artworkItems) {
    for (const yr of item.years) {
      yearsSet.add(yr);
    }
  }

  availableYears = Array.from(yearsSet).sort((a, b) => b - a);
  if (!availableYears.includes(activePreviewYear)) {
    activePreviewYear = availableYears[0];
  }
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
}

function syncSidebarToActiveArtwork() {
  const item = getActiveArtwork();
  if (!item) {
    modeControl.setValue('auto');
    thresholdSlider.setValue(128);
    invertToggle.setChecked(false);
    widthSlider.setValue(matrixStore.getMatrix()[0]?.length || 24);
    dropzoneTitle.textContent = 'Drop or choose an image';
    dropzoneSub.textContent = 'PNG, JPG, SVG, or WEBP';
    return;
  }
  modeControl.setValue(item.mode);
  thresholdSlider.setValue(item.threshold);
  invertToggle.setChecked(item.invert);
  widthSlider.setValue(item.width);
  if (item.image && item.imageFilename) {
    dropzoneTitle.textContent = item.imageFilename;
    dropzoneSub.textContent = item.imageDims || `7 × ${item.width} cols`;
  } else {
    dropzoneTitle.textContent = 'Drop or choose an image';
    dropzoneSub.textContent = 'PNG, JPG, SVG, or WEBP';
  }
}

function updateHistoryButtons() {
  btnUndoGrid.disabled = !matrixStore.canUndo();
  btnRedoGrid.disabled = !matrixStore.canRedo();
}

function renderCurrentView(matrix: ContributionLevel[][]) {
  const activeItem = getActiveArtwork();
  const previewOwner = getArtworkForYear(activePreviewYear);
  const isShowingDemo =
    showWelcomeDemo &&
    artworkItems.length === 0 &&
    !previewOwner &&
    activePreviewYear === currentYear;

  renderContributionPreview({
    elements: {
      graphPreviewContainer,
      monthLabelsRow,
      dayLabelsCol,
      contributionMatrix,
      graphDimensionsDisplay,
      profileTotalCommits
    },
    matrix,
    matrixStore,
    activeItem,
    previewOwner,
    demoMatrix: isShowingDemo ? SHOWCASE_DEMO_MATRIX : null,
    demoLabel: 'Demo preview · GITSTAMP',
    activePreviewYear,
    currentYear,
    viewMode: currentViewMode,
    highlightBounds,
    showProfileContributions,
    flattenBackground,
    userProfileCalendar,
    userTotalContributions
  });

  if (isShowingDemo && currentViewMode === 'profile') {
    activeCellsStat.textContent = 'Demo preview · 0 artworks queued · Type, pick a preset, or upload to start';
  } else {
    const statMatrix = currentViewMode === 'profile'
      ? (previewOwner ? (activeItem && previewOwner.id === activeItem.id ? matrix : previewOwner.matrix) : [])
      : (activeItem ? matrix : []);
    const activeCount = countActiveCells(statMatrix);
    let weightedTotal = 0;
    const weights: Record<ContributionLevel, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 5 };
    for (const row of statMatrix) {
      for (const lvl of row) {
        weightedTotal += weights[lvl] || 0;
      }
    }
    activeCellsStat.textContent = `${activeCount} active ${activeCount === 1 ? 'cell' : 'cells'} · ${weightedTotal.toLocaleString()} contributions`;
  }
  updateHistoryButtons();
}

function openDeployDrawer() {
  closeShortcutsModal();
  deployDrawerBackdrop.hidden = false;
  btnCloseDeployDrawer.focus();
}

function closeDeployDrawer() {
  deployDrawerBackdrop.hidden = true;
}

function openShortcutsModal() {
  closeDeployDrawer();
  shortcutsModalBackdrop.hidden = false;
  btnCloseShortcuts.focus();
}

function closeShortcutsModal() {
  shortcutsModalBackdrop.hidden = true;
}

function triggerUploadForArtwork(id: string) {
  pendingUploadArtworkId = id;
  fileInput.value = '';
  fileInput.click();
}

function closeCopyYearPopover() {
  if (copyYearPopover) {
    copyYearPopover.hidden = true;
  }
  btnCopyYear?.setAttribute('aria-expanded', 'false');
}

function copyActiveDesignToYear(targetYear: number) {
  const source = getActiveArtwork();
  if (!source) {
    return;
  }
  source.matrix = matrixStore.getMatrix();
  source.width = source.matrix[0]?.length || source.width;

  const existingTarget = getArtworkForYear(targetYear);
  if (existingTarget) {
    const idx = artworkItems.indexOf(existingTarget);
    if (idx !== -1) {
      if (existingTarget.imageThumbUrl && existingTarget.imageThumbUrl !== source.imageThumbUrl) {
        URL.revokeObjectURL(existingTarget.imageThumbUrl);
      }
      artworkItems.splice(idx, 1);
    }
  }

  const clone = createArtworkItem([targetYear], source.name, source.matrix);
  clone.mode = source.mode;
  clone.threshold = source.threshold;
  clone.isUserManualThreshold = source.isUserManualThreshold;
  clone.invert = source.invert;
  clone.imageDims = source.imageDims;
  artworkItems.push(clone);
  hasUserEditedStudio = true;
  closeCopyYearPopover();
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
  showToast(`Copied ${source.name} to ${targetYear}`, 'success', 2600);
}

function renderCopyYearPopover() {
  if (!copyYearPopover) {
    return;
  }
  const activeItem = getActiveArtwork();
  if (!activeItem) {
    closeCopyYearPopover();
    return;
  }
  copyYearPopover.innerHTML = '';

  const label = document.createElement('div');
  label.className = 'copy-year-popover-label';
  label.textContent = `Copy "${activeItem.name}" to:`;
  copyYearPopover.appendChild(label);

  const options = document.createElement('div');
  options.className = 'copy-year-options';
  for (const yr of availableYears) {
    if (activeItem.years.has(yr)) {
      continue;
    }
    const existing = getArtworkForYear(yr);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-year-option-btn';
    btn.textContent = existing ? `${yr} · replace` : String(yr);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyActiveDesignToYear(yr);
    });
    options.appendChild(btn);
  }
  copyYearPopover.appendChild(options);
}

async function selectYearSlot(year: number, toggleUnselectIfActive: boolean = true) {
  closeCopyYearPopover();
  const owner = getArtworkForYear(year);

  if (toggleUnselectIfActive && year === activePreviewYear && owner && owner.id === activeArtworkId) {
    deselectArtworkItem();
    return;
  }

  const prev = getActiveArtwork();
  if (prev) {
    prev.matrix = matrixStore.getMatrix();
    prev.width = prev.matrix[0]?.length || prev.width;
  }

  activePreviewYear = year;

  if (owner) {
    await selectArtworkItem(owner.id, false);
    return;
  }

  activeArtworkId = null;
  activePresetId = null;
  pixelTextInput.value = '';

  isSyncingMatrix = true;
  matrixStore.reset(createEmptyMatrix(24), 'None selected');
  isSyncingMatrix = false;

  syncSidebarToActiveArtwork();
  syncSourceControlsToActiveArtwork();
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
  await loadUserContributions(activePreviewYear);
  renderCurrentView(matrixStore.getMatrix());
}

function renderArtworkItemsList() {
  const activeItem = getActiveArtwork();
  const stampedCount = availableYears.filter((yr) => Boolean(getArtworkForYear(yr))).length;

  if (artworksTrayCount) {
    artworksTrayCount.textContent = `${stampedCount} stamped`;
    artworksTrayCount.classList.toggle('is-empty', stampedCount === 0);
  }
  if (yearsTrayHint) {
    if (activeItem) {
      const yr = Array.from(activeItem.years)[0] ?? activePreviewYear;
      yearsTrayHint.textContent = `Editing ${yr} · Click another year to stamp a different design`;
    } else if (stampedCount === 0) {
      yearsTrayHint.textContent = `Target ${activePreviewYear} · Type text, pick a preset, or drop an image above`;
    } else {
      yearsTrayHint.textContent = `Target ${activePreviewYear} · Click any year to edit, or create a design above`;
    }
  }
  if (btnDeselectArtwork) {
    btnDeselectArtwork.hidden = !activeItem;
  }
  if (copyYearWrapper) {
    const canCopy = Boolean(activeItem && hasArtworkContent(activeItem) && availableYears.length > 1);
    copyYearWrapper.hidden = !canCopy;
    if (!canCopy) {
      closeCopyYearPopover();
    }
  }
  if (!artworkItemsList) {
    return;
  }
  artworkItemsList.innerHTML = '';

  for (const yr of availableYears) {
    const owner = getArtworkForYear(yr);
    const isActive = Boolean(owner && owner.id === activeArtworkId);
    const isStamped = Boolean(owner);
    const isTarget = !owner && yr === activePreviewYear;

    const card = document.createElement('div');
    card.className = `year-slot-card ${isActive ? 'is-active' : ''} ${isStamped ? 'is-stamped' : ''} ${isTarget ? 'is-target' : ''}`.trim();
    card.setAttribute('role', 'listitem');
    card.setAttribute('tabindex', '0');
    card.dataset.year = String(yr);
    card.title = owner
      ? (isActive ? `${yr}: ${owner.name} (click to unselect)` : `${yr}: ${owner.name} (click to edit)`)
      : `${yr}: empty (click to target ${yr}, or drop an image here)`;

    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      card.classList.add('dragover');
    });
    card.addEventListener('dragleave', () => {
      card.classList.remove('dragover');
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('dragover');
      const file = e.dataTransfer?.files[0];
      if (file) {
        activePreviewYear = yr;
        const target = ensureActiveArtwork(yr);
        handleFileUpload(file, target.id);
      }
    });

    const topRow = document.createElement('div');
    topRow.className = 'year-slot-top';

    const heading = document.createElement('div');
    heading.className = 'year-slot-heading';

    const dot = document.createElement('span');
    dot.className = 'year-slot-dot';
    dot.setAttribute('aria-hidden', 'true');

    const yearLabel = document.createElement('span');
    yearLabel.className = 'year-slot-year';
    yearLabel.textContent = String(yr);

    heading.appendChild(dot);
    heading.appendChild(yearLabel);

    if (yr === currentYear) {
      const tag = document.createElement('span');
      tag.className = 'year-slot-tag';
      tag.textContent = 'Rolling';
      heading.appendChild(tag);
    }

    topRow.appendChild(heading);

    if (owner) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-artwork-action danger';
      deleteBtn.setAttribute('aria-label', `Remove ${yr} design (${owner.name})`);
      deleteBtn.title = `Remove ${yr} design`;
      deleteBtn.innerHTML = CLOSE_ICON_SVG;
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteArtworkItem(owner.id);
      });
      topRow.appendChild(deleteBtn);
    } else {
      const plus = document.createElement('span');
      plus.className = 'year-slot-plus';
      plus.setAttribute('aria-hidden', 'true');
      plus.innerHTML = PLUS_ICON_SVG;
      topRow.appendChild(plus);
    }

    const bodyRow = document.createElement('div');
    bodyRow.className = 'year-slot-body';

    if (owner) {
      const preview = document.createElement('div');
      preview.className = 'year-slot-preview';
      preview.setAttribute('aria-hidden', 'true');
      if (owner.imageThumbUrl) {
        const img = document.createElement('img');
        img.src = owner.imageThumbUrl;
        img.alt = '';
        preview.appendChild(img);
      } else {
        preview.innerHTML = buildPresetMiniSvg(owner.matrix);
      }

      const details = document.createElement('div');
      details.className = 'year-slot-details';

      const nameEl = document.createElement('div');
      nameEl.className = 'year-slot-name';
      nameEl.textContent = owner.name;

      const dimsEl = document.createElement('div');
      dimsEl.className = 'year-slot-dims';
      dimsEl.textContent = `7 × ${owner.width}`;

      details.appendChild(nameEl);
      details.appendChild(dimsEl);
      bodyRow.appendChild(preview);
      bodyRow.appendChild(details);
    } else {
      const emptyLabel = document.createElement('span');
      emptyLabel.className = 'year-slot-empty-label';
      emptyLabel.textContent = isTarget ? 'Ready · design above' : 'Empty';
      bodyRow.appendChild(emptyLabel);
    }

    card.appendChild(topRow);
    card.appendChild(bodyRow);

    card.addEventListener('click', () => {
      selectYearSlot(yr, true);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectYearSlot(yr, true);
      }
    });

    artworkItemsList.appendChild(card);
  }
}

function renderYearSelector() {
  if (!yearSelectorContainer) {
    return;
  }
  yearSelectorContainer.innerHTML = '';
  for (const yr of availableYears) {
    const owner = getArtworkForYear(yr);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `year-pill ${yr === activePreviewYear ? 'active' : ''} ${owner ? 'target-enabled' : ''}`.trim();
    btn.textContent = String(yr);
    btn.title = owner ? `${yr}: ${owner.name}` : `${yr}: no artwork assigned`;
    btn.addEventListener('click', async () => {
      if (yr === activePreviewYear) {
        return;
      }
      await selectYearSlot(yr, false);
    });
    yearSelectorContainer.appendChild(btn);
  }
}

function renderDeployPlan() {
  if (!deployPlanContainer) {
    return;
  }
  deployPlanContainer.innerHTML = '';
  const assignedYears = getAllAssignedYears();

  if (assignedYears.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'deploy-plan-empty';
    empty.textContent = 'No artwork queued yet. Type text, pick a preset, upload an image, or assign a year before deploying.';
    deployPlanContainer.appendChild(empty);
    if (deployEstimateBanner) {
      deployEstimateBanner.hidden = true;
    }
    btnDeploy.disabled = true;
    return;
  }

  btnDeploy.disabled = false;

  const dayCountsByYear = new Map<number, number[]>();
  for (const yr of assignedYears) {
    const cached = yearContributionsCache.get(yr);
    if (cached?.dayCounts) {
      dayCountsByYear.set(yr, cached.dayCounts);
    }
  }
  const estimate = estimateDeployCommits({
    assignedYears,
    getArtworkForYear,
    dayCountsByYear,
    flattenBackground
  });

  if (deployEstimateBanner) {
    deployEstimateBanner.hidden = false;
    deployEstimateBanner.className = 'deploy-estimate-banner';
    const yearWord = assignedYears.length === 1 ? 'year' : 'years';
    if (estimate.exceedsHardLimit) {
      deployEstimateBanner.classList.add('is-danger');
      deployEstimateBanner.textContent = `Estimated ~${estimate.totalCommits.toLocaleString()} commits across ${assignedYears.length} ${yearWord}, exceeding the ${DEPLOY_COMMIT_HARD_LIMIT.toLocaleString()}-commit safety limit. Disable "Flatten background activity" in graph Settings or target fewer or quieter years.`;
    } else if (estimate.exceedsWarning) {
      deployEstimateBanner.classList.add('is-warning');
      deployEstimateBanner.textContent = `High commit volume: ~${estimate.totalCommits.toLocaleString()} commits across ${assignedYears.length} ${yearWord}. Consider disabling "Flatten background activity" in graph Settings or stamping a quieter past year.`;
    } else {
      deployEstimateBanner.textContent = `Estimated render: ~${estimate.totalCommits.toLocaleString()} commits across ${assignedYears.length} ${yearWord}.`;
    }
  }

  for (const yr of assignedYears) {
    const owner = getArtworkForYear(yr);
    if (!owner) {
      continue;
    }
    const row = document.createElement('div');
    row.className = 'deploy-plan-row';
    row.title = `Click to preview ${yr} (${owner.name})`;

    const yearEl = document.createElement('span');
    yearEl.className = 'deploy-plan-year';
    yearEl.textContent = yr === currentYear ? `${yr} (Rolling)` : String(yr);

    const artEl = document.createElement('span');
    artEl.className = 'deploy-plan-artwork';
    artEl.textContent = owner.name;

    const dimsEl = document.createElement('span');
    dimsEl.className = 'deploy-plan-dims';
    dimsEl.textContent = `7 × ${owner.matrix[0]?.length || 0}`;

    row.appendChild(yearEl);
    row.appendChild(artEl);
    row.appendChild(dimsEl);

    row.addEventListener('click', async () => {
      activePreviewYear = yr;
      await selectArtworkItem(owner.id, false);
      closeDeployDrawer();
    });

    deployPlanContainer.appendChild(row);
  }
}

function deselectArtworkItem() {
  const prev = getActiveArtwork();
  if (prev) {
    prev.matrix = matrixStore.getMatrix();
    prev.width = prev.matrix[0]?.length || prev.width;
  }

  activeArtworkId = null;
  activePresetId = null;
  pixelTextInput.value = '';

  isSyncingMatrix = true;
  matrixStore.reset(createEmptyMatrix(24), 'None selected');
  isSyncingMatrix = false;

  syncSidebarToActiveArtwork();
  syncSourceControlsToActiveArtwork();
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
  renderCurrentView(matrixStore.getMatrix());
}

async function selectArtworkItem(id: string, syncPreviewYear: boolean = true) {
  const prev = getActiveArtwork();
  if (prev) {
    prev.matrix = matrixStore.getMatrix();
    prev.width = prev.matrix[0]?.length || prev.width;
  }

  activeArtworkId = id;
  const next = getActiveArtwork();
  if (!next) {
    deselectArtworkItem();
    return;
  }

  if (syncPreviewYear && next.years.size > 0 && !next.years.has(activePreviewYear)) {
    const sorted = Array.from(next.years).sort((a, b) => b - a);
    activePreviewYear = sorted[0];
  }

  isSyncingMatrix = true;
  matrixStore.reset(next.matrix, next.name);
  isSyncingMatrix = false;

  syncSidebarToActiveArtwork();
  syncSourceControlsToActiveArtwork();
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
  await loadUserContributions(activePreviewYear);
  renderCurrentView(matrixStore.getMatrix());
}

async function deleteArtworkItem(id: string) {
  const index = artworkItems.findIndex((item) => item.id === id);
  if (index === -1) {
    return;
  }
  const removed = artworkItems[index];
  if (removed.imageThumbUrl) {
    URL.revokeObjectURL(removed.imageThumbUrl);
  }
  artworkItems.splice(index, 1);

  if (activeArtworkId === id) {
    deselectArtworkItem();
  } else {
    renderArtworkItemsList();
    renderYearSelector();
    renderDeployPlan();
    renderCurrentView(matrixStore.getMatrix());
  }
}

function reprocessCurrentImage(customWidth?: number, isManualThresholdChange?: boolean) {
  const item = getActiveArtwork();
  if (!item || !item.image) {
    return;
  }
  const result = processImageToMatrix(item.image, {
    mode: item.mode,
    threshold: item.isUserManualThreshold ? item.threshold : undefined,
    invert: item.invert,
    customWidth: customWidth || item.width
  });

  item.matrix = cloneMatrix(result.matrix);
  item.width = result.matrix[0]?.length || item.width;
  matrixStore.setMatrix(result.matrix);
  if (!item.isUserManualThreshold && !isManualThresholdChange) {
    item.threshold = result.calculatedThreshold;
    thresholdSlider.setValue(result.calculatedThreshold);
  }
  renderDeployPlan();
}

function applyMatrixToActiveArtwork(matrix: ContributionLevel[][], label?: string) {
  hasUserEditedStudio = true;
  const item = ensureActiveArtwork();
  if (item.imageThumbUrl) {
    URL.revokeObjectURL(item.imageThumbUrl);
  }
  item.image = null;
  item.imageThumbUrl = null;
  item.imageFilename = null;
  item.imageDims = `7 × ${matrix[0]?.length || 1} cols`;
  if (label) {
    item.name = label;
  }
  item.width = matrix[0]?.length || 1;
  item.matrix = cloneMatrix(matrix);
  isSyncingMatrix = true;
  matrixStore.setMatrix(matrix, item.name);
  isSyncingMatrix = false;
  syncSidebarToActiveArtwork();
  renderArtworkItemsList();
  renderYearSelector();
  renderDeployPlan();
  renderCurrentView(matrixStore.getMatrix());
}

function clearActiveArtworkContent() {
  const item = getActiveArtwork();
  activePresetId = null;
  syncPresetSelection();
  syncQuickWordPills();
  if (!item) {
    return;
  }
  deleteArtworkItem(item.id);
}

function applyLivePixelText() {
  const text = pixelTextInput.value.trim();
  if (!text) {
    clearActiveArtworkContent();
    return;
  }
  activePresetId = null;
  syncPresetSelection();
  const activeBrush = matrixStore.getActiveBrush();
  const shade: ContributionLevel = activeBrush > 0 ? activeBrush : 4;
  const matrix = renderTextToMatrix(text, { shade, spacing: activeTextSpacing, maxWidth: 53 });
  applyMatrixToActiveArtwork(matrix, text.toUpperCase());
  syncQuickWordPills();
}

function getFilteredPresets(): StarterPreset[] {
  const query = presetSearchQuery.trim().toLowerCase();
  return STARTER_PRESETS.filter((preset) => {
    if (activePresetCategory !== 'All' && preset.category !== activePresetCategory) {
      return false;
    }
    if (!query) {
      return true;
    }
    return (
      preset.name.toLowerCase().includes(query) ||
      preset.category.toLowerCase().includes(query) ||
      preset.id.toLowerCase().includes(query)
    );
  });
}

function buildPresetMiniSvg(matrix: ContributionLevel[][]): string {
  const cols = matrix[0]?.length || 1;
  const vbW = cols * 5 - 1;
  const parts: string[] = [];
  for (let r = 0; r < 7; r++) {
    const y = r * 5;
    for (let c = 0; c < cols; c++) {
      const lvl = matrix[r][c];
      if (lvl > 0) {
        parts.push(`<rect x="${c * 5}" y="${y}" width="4" height="4" rx="1" class="preset-px-${lvl}"/>`);
      }
    }
  }
  return `<svg class="preset-mini-svg" viewBox="0 0 ${vbW} 34" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${parts.join('')}</svg>`;
}

function syncPresetSelection() {
  if (!presetGallery) {
    return;
  }
  presetGallery.querySelectorAll<HTMLButtonElement>('.preset-chip').forEach((btn) => {
    btn.classList.toggle('is-selected', btn.dataset.presetId === activePresetId);
  });
}

function applyPreset(preset: StarterPreset) {
  if (activePresetId === preset.id) {
    pixelTextInput.value = '';
    clearActiveArtworkContent();
    return;
  }
  activePresetId = preset.id;
  pixelTextInput.value = '';
  syncPresetSelection();
  syncQuickWordPills();
  applyMatrixToActiveArtwork(preset.matrix, preset.name);
}

function renderPresetCategoryBar() {
  if (!presetCategoryBar) {
    return;
  }
  presetCategoryBar.innerHTML = '';
  const categories: Array<'All' | PresetCategory> = ['All', ...PRESET_CATEGORIES];
  const fragment = document.createDocumentFragment();

  for (const cat of categories) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-cat-pill ${activePresetCategory === cat ? 'is-active' : ''}`.trim();
    btn.dataset.category = cat;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      if (activePresetCategory === cat) {
        return;
      }
      activePresetCategory = cat;
      renderPresetCategoryBar();
      renderPresetGallery();
    });
    fragment.appendChild(btn);
  }

  presetCategoryBar.appendChild(fragment);
}

function renderPresetGallery() {
  if (!presetGallery) {
    return;
  }
  const filtered = getFilteredPresets();
  if (presetCountLabel) {
    presetCountLabel.textContent =
      filtered.length === STARTER_PRESETS.length
        ? `${STARTER_PRESETS.length} total`
        : `${filtered.length} / ${STARTER_PRESETS.length}`;
  }

  presetGallery.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'preset-empty-state';
    empty.textContent = 'No presets match that search. Try another keyword or switch to All.';
    presetGallery.appendChild(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  for (const preset of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-chip ${activePresetId === preset.id ? 'is-selected' : ''}`.trim();
    btn.dataset.presetId = preset.id;
    btn.title = `Load ${preset.name} (${preset.category})`;

    const thumb = document.createElement('span');
    thumb.className = 'preset-thumb-box';
    thumb.setAttribute('aria-hidden', 'true');
    thumb.innerHTML = buildPresetMiniSvg(preset.matrix);

    const meta = document.createElement('span');
    meta.className = 'preset-chip-meta';

    const label = document.createElement('span');
    label.className = 'preset-chip-label';
    label.textContent = preset.name;

    const dims = document.createElement('span');
    dims.className = 'preset-chip-dims';
    dims.textContent = `7×${preset.matrix[0].length}`;

    meta.appendChild(label);
    meta.appendChild(dims);

    btn.appendChild(thumb);
    btn.appendChild(meta);
    btn.addEventListener('click', () => {
      applyPreset(preset);
    });
    fragment.appendChild(btn);
  }

  presetGallery.appendChild(fragment);
}

async function handleFileUpload(file: File, targetId: string | null = activeArtworkId) {
  try {
    const img = await loadImageFromFile(file);
    const targetItem = (targetId ? artworkItems.find((a) => a.id === targetId) : null) || ensureActiveArtwork();

    if (targetItem.id !== activeArtworkId) {
      const prev = getActiveArtwork();
      if (prev) {
        prev.matrix = matrixStore.getMatrix();
        prev.width = prev.matrix[0]?.length || prev.width;
      }
      activeArtworkId = targetItem.id;
      if (targetItem.years.size > 0 && !targetItem.years.has(activePreviewYear)) {
        const sorted = Array.from(targetItem.years).sort((a, b) => b - a);
        activePreviewYear = sorted[0];
      }
    }

    if (targetItem.imageThumbUrl) {
      URL.revokeObjectURL(targetItem.imageThumbUrl);
    }

    targetItem.image = img;
    targetItem.imageThumbUrl = URL.createObjectURL(file);
    targetItem.imageFilename = file.name;
    targetItem.imageDims = `${img.naturalWidth} × ${img.naturalHeight} px · ${Math.round(file.size / 1024)} KB`;
    targetItem.name = file.name;

    const result = processImageToMatrix(img, {
      mode: targetItem.mode,
      threshold: undefined,
      invert: targetItem.invert,
      autoDetectInvert: true
    });

    targetItem.width = result.width;
    targetItem.isUserManualThreshold = false;
    targetItem.threshold = result.calculatedThreshold;
    thresholdSlider.setValue(result.calculatedThreshold);

    if (result.suggestedInvert !== undefined) {
      targetItem.invert = result.suggestedInvert;
      invertToggle.setChecked(result.suggestedInvert);
    }

    if (targetItem.mode === 'auto') {
      targetItem.mode = result.detectedMode;
      modeControl.setValue(result.detectedMode);
    }
    targetItem.matrix = cloneMatrix(result.matrix);
    activePresetId = null;

    isSyncingMatrix = true;
    matrixStore.setMatrix(result.matrix, targetItem.name);
    isSyncingMatrix = false;

    sourceTabsControl.setValue('image');
    switchSourceTab('image');
    syncSidebarToActiveArtwork();
    renderArtworkItemsList();
    syncPresetSelection();
    renderYearSelector();
    renderDeployPlan();
    await loadUserContributions(activePreviewYear);
    renderCurrentView(matrixStore.getMatrix());
  } catch (err: any) {
    showToast(`Could not load image: ${err.message || err}`, 'error');
  }
}

function setStepStatus(step: 'repo' | 'files' | 'dispatch', status: StepStatus, text?: string) {
  const stepEl = step === 'repo' ? stepRepo : step === 'files' ? stepFiles : stepDispatch;
  stepEl.className = `step-item step-${status}`;
  const icon = stepEl.querySelector('.step-icon') as HTMLElement;
  const label = stepEl.querySelector('.step-label') as HTMLElement;

  if (status === 'pending') icon.textContent = '○';
  if (status === 'running') icon.textContent = '◐';
  if (status === 'success') icon.textContent = '✓';
  if (status === 'error') icon.textContent = '✕';

  if (text) {
    label.textContent = text;
  }
}

let hasUserEditedStudio: boolean = false;

function saveStudioDraft() {
  if (!hasUserEditedStudio) {
    return;
  }
  try {
    const active = getActiveArtwork();
    if (active) {
      active.matrix = matrixStore.getMatrix();
      active.width = active.matrix[0]?.length || active.width;
    }
    const payload = {
      repoName: repoNameInput.value.trim() || 'gitstamp-art',
      activePreviewYear,
      activeIndex: activeArtworkId ? artworkItems.findIndex((a) => a.id === activeArtworkId) : -1,
      items: artworkItems.map((item) => ({
        name: item.name,
        mode: item.mode,
        matrix: item.matrix,
        years: Array.from(item.years)
      }))
    };
    sessionStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify(payload));
  } catch {}
}

function restoreStudioDraft(): boolean {
  try {
    const raw = sessionStorage.getItem(STUDIO_DRAFT_KEY);
    if (!raw) {
      return false;
    }
    sessionStorage.removeItem(STUDIO_DRAFT_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return false;
    }
    const restored: ArtworkItem[] = [];
    artworkCounter = 1;
    for (const entry of parsed.items) {
      if (!Array.isArray(entry.matrix) || entry.matrix.length !== 7) {
        continue;
      }
      const years = Array.isArray(entry.years)
        ? entry.years.map(Number).filter((y: number) => Number.isFinite(y))
        : [];
      const item = createArtworkItem(years, typeof entry.name === 'string' ? entry.name : undefined, entry.matrix);
      if (entry.mode === 'grayscale' || entry.mode === 'bicolor' || entry.mode === 'auto') {
        item.mode = entry.mode;
      }
      restored.push(item);
    }
    if (restored.length === 0) {
      return false;
    }
    artworkItems = restored;
    showWelcomeDemo = false;
    const idx = Number.isInteger(parsed.activeIndex) && parsed.activeIndex >= 0 && parsed.activeIndex < restored.length
      ? parsed.activeIndex
      : 0;
    activeArtworkId = restored[idx].id;
    if (Number.isFinite(parsed.activePreviewYear)) {
      activePreviewYear = parsed.activePreviewYear;
    }
    if (typeof parsed.repoName === 'string' && parsed.repoName.trim()) {
      repoNameInput.value = parsed.repoName.trim();
    }
    isSyncingMatrix = true;
    matrixStore.reset(restored[idx].matrix, restored[idx].name);
    isSyncingMatrix = false;
    return true;
  } catch {
    return false;
  }
}

function openExternalTab(url: string) {
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) {
    window.location.href = url;
  }
}

function getAppActionUrl(): string {
  if (appInstallStatus?.installed && appInstallStatus.htmlUrl) {
    return appInstallStatus.htmlUrl;
  }
  return getAppInstallUrl(activeAppSlug);
}

function updateAppInstallBanner() {
  if (!currentUser || !appInstallStatus) {
    appInstallBanner.hidden = true;
    return;
  }

  if (!appInstallStatus.installed) {
    appInstallTitle.textContent = 'GitHub App setup required';
    appInstallMessage.textContent = `Install the GitStamp GitHub App on @${currentUser.login} so it can create and update your art repository.`;
    btnInstallGithubApp.textContent = 'Install GitHub App';
    appInstallBanner.hidden = false;
    return;
  }

  const missing = getMissingAppPermissions(appInstallStatus.permissions);
  if (missing.length > 0) {
    appInstallTitle.textContent = 'GitHub App permissions needed';
    appInstallMessage.textContent = `Enable ${missing.join(', ')} on the GitStamp GitHub App, accept the permission update on GitHub, then sign out and sign back in.`;
    btnInstallGithubApp.textContent = 'Manage GitHub App';
    appInstallBanner.hidden = false;
    return;
  }

  appInstallBanner.hidden = true;
}

async function refreshAppInstallationStatus(announceConnected: boolean = false): Promise<AppInstallationStatus | null> {
  const token = getStoredToken();
  if (!currentUser || !token) {
    appInstallStatus = null;
    updateAppInstallBanner();
    return null;
  }
  if (isCheckingInstallation) {
    return appInstallStatus;
  }
  isCheckingInstallation = true;
  const wasUninstalled = appInstallStatus?.installed === false;
  try {
    appInstallStatus = await checkAppInstallation(token, currentUser.login);
    updateAppInstallBanner();
    if (announceConnected && wasUninstalled && appInstallStatus?.installed) {
      showToast('GitStamp GitHub App detected. Ready to deploy.', 'success', 3500);
    }
    return appInstallStatus;
  } finally {
    isCheckingInstallation = false;
  }
}

async function promptInstallOrFixApp(repoName: string): Promise<void> {
  const status = await refreshAppInstallationStatus();
  const username = currentUser ? `@${currentUser.login}` : 'your GitHub account';

  if (!status || !status.installed) {
    const confirmed = await showConfirmDialog({
      title: 'Install GitStamp GitHub App',
      message: `Install the GitStamp GitHub App on ${username} so it can create and update ${repoName}. It opens in a new tab and this studio will detect it when you return.`,
      confirmLabel: 'Install in New Tab',
      cancelLabel: 'Not Now'
    });
    if (confirmed) {
      saveStudioDraft();
      openExternalTab(getAppInstallUrl(activeAppSlug));
    }
    return;
  }

  const missing = getMissingAppPermissions(status.permissions);
  if (missing.length > 0) {
    const confirmed = await showConfirmDialog({
      title: 'Update GitHub App Permissions',
      message: `The GitStamp GitHub App is installed on ${username}, but is missing: ${missing.join(', ')}. Update permissions on GitHub, then sign out and sign back in.`,
      confirmLabel: 'Open App Settings',
      cancelLabel: 'Cancel'
    });
    if (confirmed) {
      openExternalTab(getAppActionUrl());
    }
    return;
  }

  if (status.repositorySelection === 'selected') {
    const confirmed = await showConfirmDialog({
      title: 'Grant Repository Access',
      message: `The GitStamp GitHub App is installed on ${username} for selected repositories only. Switch access to All repositories (or add ${repoName}) in GitHub, then click Deploy again.`,
      confirmLabel: 'Manage App Access',
      cancelLabel: 'Cancel'
    });
    if (confirmed) {
      openExternalTab(getAppActionUrl());
    }
    return;
  }

  const reauth = await showConfirmDialog({
    title: 'Refresh GitHub Authorization',
    message: `The GitStamp GitHub App is already installed on ${username}, but GitHub rejected access to ${repoName}. Re-sign in to refresh your permissions token (or verify Administration: Read and write is enabled on the GitHub App).`,
    confirmLabel: 'Re-sign In with GitHub',
    cancelLabel: 'Cancel'
  });
  if (reauth) {
    saveStudioDraft();
    const redirectUri = window.location.origin + window.location.pathname;
    await initiatePkceLogin({
      clientId: activeClientId,
      redirectUri
    });
  }
}

function updateTargetRepoLink() {
  const repoName = repoNameInput.value.trim() || 'gitstamp-art';
  const username = currentUser ? currentUser.login : ':username';
  const url = `https://github.com/${username}/${repoName}`;
  targetRepoLink.href = url;
  targetRepoLink.textContent = url;
  headerRepoPillText.textContent = currentUser ? `${currentUser.login}/${repoName}` : repoName;
}

async function loadUserContributions(year: number = activePreviewYear) {
  const token = getStoredToken();
  if (!token) {
    userProfileCalendar = null;
    userTotalContributions = null;
    renderCurrentView(matrixStore.getMatrix());
    return;
  }

  if (yearContributionsCache.has(year)) {
    const cached = yearContributionsCache.get(year)!;
    if (activePreviewYear === year) {
      userProfileCalendar = cached.matrix;
      userTotalContributions = cached.totalContributions;
      renderCurrentView(matrixStore.getMatrix());
    }
    return;
  }

  if (activePreviewYear === year) {
    userProfileCalendar = null;
    userTotalContributions = null;
    renderCurrentView(matrixStore.getMatrix());
  }

  try {
    const data = await fetchUserContributions(token, year === currentYear ? undefined : year);
    if (data) {
      if (Array.isArray(data.years) && data.years.length > 0) {
        setAvailableYears(data.years);
      }
      yearContributionsCache.set(year, data);
      renderDeployPlan();
      if (activePreviewYear === year) {
        userProfileCalendar = data.matrix;
        userTotalContributions = data.totalContributions;
        renderCurrentView(matrixStore.getMatrix());
      }
    }
  } catch {}
}

async function checkExistingUserRepo() {
  if (!currentUser) {
    return;
  }
  const token = getStoredToken();
  if (!token) {
    return;
  }

  const repoName = repoNameInput.value.trim() || 'gitstamp-art';
  try {
    const existing = await fetchExistingArt(token, currentUser.login, repoName);
    if (existing) {
      repoStatusBadge.textContent = 'Repo Connected';
      repoStatusBadge.classList.add('is-connected');
      btnOpenDeployPill.classList.add('is-connected');

      const loadedItems: ArtworkItem[] = [];
      artworkCounter = 1;

      if (existing.config.patterns && Object.keys(existing.config.patterns).length > 0) {
        const yearsList = Array.isArray(existing.config.years) && existing.config.years.length > 0
          ? existing.config.years
          : Object.keys(existing.config.patterns).map(Number);

        for (const yr of yearsList) {
          const cfg = existing.config.patterns[String(yr)];
          if (!cfg || !Array.isArray(cfg.matrix)) {
            continue;
          }
          const matchedPreset = findMatchingPreset(cfg.matrix);
          const item = createArtworkItem([yr], matchedPreset?.name || `${yr} Art`, cfg.matrix);
          item.mode = existing.config.mode === 'grayscale' ? 'grayscale' : 'bicolor';
          loadedItems.push(item);
        }
      } else if (existing.config.matrix) {
        const yearsList = Array.isArray(existing.config.years) && existing.config.years.length > 0
          ? existing.config.years
          : [currentYear];
        const matchedPreset = findMatchingPreset(existing.config.matrix);
        for (const yr of yearsList) {
          const item = createArtworkItem([yr], matchedPreset?.name || `${yr} Art`, existing.config.matrix);
          item.mode = existing.config.mode === 'grayscale' ? 'grayscale' : 'bicolor';
          loadedItems.push(item);
        }
      }

      if (existing.config.flattenBackground !== undefined) {
        flattenBackground = existing.config.flattenBackground;
        settingFlattenBackground.checked = flattenBackground;
      }

      if (loadedItems.length > 0) {
        for (const old of artworkItems) {
          if (old.imageThumbUrl) {
            URL.revokeObjectURL(old.imageThumbUrl);
          }
        }
        artworkItems = loadedItems;
        showWelcomeDemo = false;
        await selectArtworkItem(artworkItems[0].id, true);
        showToast(`Loaded artwork from @${currentUser.login}/${repoName}`, 'success', 3000);
      }
    } else {
      repoStatusBadge.textContent = 'New Repo';
      repoStatusBadge.classList.remove('is-connected');
      btnOpenDeployPill.classList.remove('is-connected');
    }
  } catch {
    repoStatusBadge.textContent = 'Public Repo';
    repoStatusBadge.classList.remove('is-connected');
    btnOpenDeployPill.classList.remove('is-connected');
  }
}

function updateStarRepoUi() {
  if (!btnStarRepoLoggedIn || !btnStarRepoLabel) {
    return;
  }
  btnStarRepoLoggedIn.hidden = !currentUser;
  btnStarRepoLoggedIn.classList.toggle('is-starred', hasStarredSourceRepo);
  btnStarRepoLabel.textContent = hasStarredSourceRepo ? 'Starred' : 'Star repo';
  btnStarRepoLoggedIn.title = hasStarredSourceRepo
    ? 'Starred kbtale/gitstamp on GitHub'
    : 'Star kbtale/gitstamp on GitHub';
  if (deployStarOptInRow) {
    deployStarOptInRow.hidden = hasStarredSourceRepo;
  }
  if (hasStarredSourceRepo && optInStarRepo) {
    optInStarRepo.checked = false;
  }
}

async function refreshStarredStatus() {
  const token = getStoredToken();
  if (!currentUser || !token) {
    hasStarredSourceRepo = false;
    updateStarRepoUi();
    return;
  }
  hasStarredSourceRepo = await checkRepoStarred(token, 'kbtale', 'gitstamp');
  updateStarRepoUi();
}

function updateAuthDisplay() {
  if (currentUser) {
    showWelcomeDemo = false;
    btnOpenAuth.style.display = 'none';
    authStatusContainer.innerHTML = `
      <div class="user-profile-badge">
        <img src="${currentUser.avatar_url}" alt="${currentUser.login}" width="22" height="22" class="user-avatar" />
        <a href="https://github.com/${currentUser.login}" target="_blank" rel="noopener noreferrer" style="color: inherit; font-weight: 600;">@${currentUser.login}</a>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-logout">Logout</button>
      </div>
    `;
    const btnLogout = document.getElementById('btn-logout');
    btnLogout?.addEventListener('click', () => {
      clearAuth();
      currentUser = null;
      hasStarredSourceRepo = false;
      userProfileCalendar = null;
      userTotalContributions = null;
      yearContributionsCache.clear();
      setAvailableYears();
      updateAuthDisplay();
      updateTargetRepoLink();
      renderCurrentView(matrixStore.getMatrix());
    });
    updateStarRepoUi();
    refreshStarredStatus();
    checkExistingUserRepo();
    refreshAppInstallationStatus();
    updateTargetRepoLink();
    loadUserContributions();
  } else {
    authStatusContainer.innerHTML = '';
    btnOpenAuth.style.display = 'inline-flex';
    hasStarredSourceRepo = false;
    updateStarRepoUi();
    repoStatusBadge.textContent = 'Public Repo';
    repoStatusBadge.classList.remove('is-connected');
    btnOpenDeployPill.classList.remove('is-connected');
    appInstallStatus = null;
    updateAppInstallBanner();
    userProfileCalendar = null;
    userTotalContributions = null;
    yearContributionsCache.clear();
    updateTargetRepoLink();
    renderCurrentView(matrixStore.getMatrix());
  }
}

let isInitialMatrixSubscribe = true;
matrixStore.subscribe((matrix) => {
  if (isInitialMatrixSubscribe) {
    isInitialMatrixSubscribe = false;
    return;
  }
  if (!isSyncingMatrix) {
    hasUserEditedStudio = true;
    const item = ensureActiveArtwork();
    const prevWidth = item.width;
    const prevName = item.name;
    const nextWidth = matrix[0]?.length || item.width;
    const snapshotLabel = matrixStore.getLabel();

    item.matrix = cloneMatrix(matrix);
    item.width = nextWidth;
    item.imageDims = item.image ? item.imageDims : `7 × ${item.width} cols`;
    if (snapshotLabel && snapshotLabel !== 'None selected' && !item.image) {
      item.name = snapshotLabel;
    }

    if (item.width !== prevWidth) {
      widthSlider.setValue(item.width);
    }
    renderArtworkItemsList();
    if (item.width !== prevWidth || item.name !== prevName) {
      renderYearSelector();
    }
    renderDeployPlan();
  }
  renderCurrentView(matrix);
});

btnOpenDeploy.addEventListener('click', openDeployDrawer);
btnOpenDeployPill.addEventListener('click', openDeployDrawer);
btnStepDeploy?.addEventListener('click', openDeployDrawer);
btnFooterDeploy?.addEventListener('click', openDeployDrawer);
btnCloseDeployDrawer.addEventListener('click', closeDeployDrawer);
deployDrawerBackdrop.addEventListener('click', (e) => {
  if (e.target === deployDrawerBackdrop) {
    closeDeployDrawer();
  }
});

btnStepDesign?.addEventListener('click', () => {
  sourceTabsControl.setValue('text');
  switchSourceTab('text');
  pixelTextInput.focus();
  pixelTextInput.select();
});

btnStepPreview?.addEventListener('click', async () => {
  if (!currentUser) {
    saveStudioDraft();
    const redirectUri = window.location.origin + window.location.pathname;
    await initiatePkceLogin({
      clientId: activeClientId,
      redirectUri
    });
    return;
  }
  graphPreviewContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  showToast(`Previewing live graph for @${currentUser.login}`, 'info', 2400);
});

btnCopyAgentPrompt?.addEventListener('click', async () => {
  const prompt = (agentPromptText?.textContent || '').trim();
  if (!prompt) {
    return;
  }
  try {
    await navigator.clipboard.writeText(prompt);
    const original = btnCopyAgentPrompt.textContent;
    btnCopyAgentPrompt.textContent = 'Copied';
    showToast('Copied AI agent prompt to clipboard', 'success', 2400);
    window.setTimeout(() => {
      btnCopyAgentPrompt.textContent = original || 'Copy Prompt';
    }, 1800);
  } catch {
    showToast('Select and copy the prompt text directly.', 'info');
  }
});

const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav-link[data-nav-section]'));
if ('IntersectionObserver' in window && navLinks.length > 0) {
  const sectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          navLinks.forEach((link) => {
            link.classList.toggle('is-active', link.dataset.navSection === id);
          });
        }
      }
    },
    { rootMargin: '-35% 0px -55% 0px' }
  );
  navLinks.forEach((link) => {
    const target = link.dataset.navSection ? document.getElementById(link.dataset.navSection) : null;
    if (target) {
      sectionObserver.observe(target);
    }
  });
}

btnOpenShortcuts.addEventListener('click', openShortcutsModal);
btnStatusShortcuts.addEventListener('click', openShortcutsModal);
btnCloseShortcuts.addEventListener('click', closeShortcutsModal);
shortcutsModalBackdrop.addEventListener('click', (e) => {
  if (e.target === shortcutsModalBackdrop) {
    closeShortcutsModal();
  }
});

btnDeselectArtwork?.addEventListener('click', () => {
  closeCopyYearPopover();
  deselectArtworkItem();
});

btnCopyYear?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!copyYearPopover) {
    return;
  }
  const willOpen = copyYearPopover.hidden;
  if (willOpen) {
    renderCopyYearPopover();
  }
  copyYearPopover.hidden = !willOpen;
  btnCopyYear.setAttribute('aria-expanded', String(willOpen));
});

imageDropzone.addEventListener('click', () => triggerUploadForArtwork(ensureActiveArtwork().id));
imageDropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  imageDropzone.classList.add('dragover');
});
imageDropzone.addEventListener('dragleave', () => {
  imageDropzone.classList.remove('dragover');
});
imageDropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  imageDropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files[0];
  if (file) {
    handleFileUpload(file, activeArtworkId);
  }
});

pixelTextInput.addEventListener('input', () => {
  applyLivePixelText();
});

quickWordsRow.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLButtonElement>('.word-pill');
  if (!target?.dataset.word) {
    return;
  }
  if (target.classList.contains('is-selected')) {
    pixelTextInput.value = '';
    clearActiveArtworkContent();
    return;
  }
  pixelTextInput.value = target.dataset.word;
  applyLivePixelText();
});

presetSearchInput?.addEventListener('input', () => {
  presetSearchQuery = presetSearchInput.value;
  renderPresetGallery();
});

btnRandomPreset?.addEventListener('click', () => {
  const pool = getFilteredPresets();
  const candidates = pool.length > 0 ? pool : STARTER_PRESETS;
  if (candidates.length === 0) {
    return;
  }
  const filteredPool = candidates.length > 1
    ? candidates.filter((p) => p.id !== activePresetId)
    : candidates;
  const pick = filteredPool[Math.floor(Math.random() * filteredPool.length)];
  applyPreset(pick);
  const selectedEl = presetGallery.querySelector<HTMLButtonElement>(`.preset-chip[data-preset-id="${pick.id}"]`);
  selectedEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});

btnThemeToggle.addEventListener('click', () => {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
  graphPreviewContainer.setAttribute('data-graph-theme', currentTheme);
  btnThemeToggle.classList.toggle('is-light', currentTheme === 'light');
});

window.addEventListener('pointerup', () => matrixStore.handlePointerUp());
btnClearGrid.addEventListener('click', () => {
  if (showWelcomeDemo && artworkItems.length === 0) {
    showWelcomeDemo = false;
    renderCurrentView(matrixStore.getMatrix());
    return;
  }
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.clear();
});
btnInvertGrid.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.invert();
});
btnUndoGrid.addEventListener('click', () => matrixStore.undo());
btnRedoGrid.addEventListener('click', () => matrixStore.redo());
btnNudgeLeft.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.nudge(-1, 0);
});
btnNudgeUp.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.nudge(0, -1);
});
btnNudgeDown.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.nudge(0, 1);
});
btnNudgeRight.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.nudge(1, 0);
});
btnFlipH.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.flipHorizontal();
});
btnFlipV.addEventListener('click', () => {
  if (!getActiveArtwork()) {
    return;
  }
  matrixStore.flipVertical();
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  const targetId = pendingUploadArtworkId || activeArtworkId;
  pendingUploadArtworkId = null;
  if (file) {
    handleFileUpload(file, targetId);
  }
});

btnExportJson.addEventListener('click', () => {
  const item = getActiveArtwork();
  if (!item) {
    showToast('Create or select an artwork before exporting.', 'info');
    return;
  }
  const json = serializeArtMatrix(matrixStore.getMatrix(), item.name || 'gitstamp-art');
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${(item.name || 'gitstamp-art').toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'gitstamp-art'}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('Exported artwork JSON', 'success', 2400);
});

btnImportJson.addEventListener('click', () => {
  jsonImportInput.value = '';
  jsonImportInput.click();
});

jsonImportInput.addEventListener('change', async () => {
  const file = jsonImportInput.files?.[0];
  if (!file) {
    return;
  }
  try {
    const raw = await file.text();
    const { matrix, name } = parseArtMatrix(raw);
    activePresetId = null;
    syncPresetSelection();
    applyMatrixToActiveArtwork(matrix, name || file.name.replace(/\.json$/i, ''));
    showToast('Imported artwork JSON', 'success', 2400);
  } catch (err: any) {
    showToast(`Invalid art JSON: ${err.message || err}`, 'error');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (copyYearPopover && !copyYearPopover.hidden) {
      e.preventDefault();
      closeCopyYearPopover();
      return;
    }
    if (!shortcutsModalBackdrop.hidden) {
      e.preventDefault();
      closeShortcutsModal();
      return;
    }
    if (!deployDrawerBackdrop.hidden) {
      e.preventDefault();
      closeDeployDrawer();
      return;
    }
  }
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    return;
  }
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod) {
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      matrixStore.undo();
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      e.preventDefault();
      matrixStore.redo();
    }
    return;
  }
  if (!deployDrawerBackdrop.hidden || !shortcutsModalBackdrop.hidden) {
    return;
  }
  if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
    e.preventDefault();
    openShortcutsModal();
  } else if (key >= '0' && key <= '4') {
    const lvl = Number(key) as ContributionLevel;
    matrixStore.setActiveBrush(lvl);
    brushPaletteControl.setBrush(lvl);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    if (getActiveArtwork()) matrixStore.nudge(-1, 0);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    if (getActiveArtwork()) matrixStore.nudge(1, 0);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (getActiveArtwork()) matrixStore.nudge(0, -1);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (getActiveArtwork()) matrixStore.nudge(0, 1);
  } else if (key === 'h') {
    if (getActiveArtwork()) matrixStore.flipHorizontal();
  } else if (key === 'v') {
    if (getActiveArtwork()) matrixStore.flipVertical();
  } else if (key === 'i') {
    if (getActiveArtwork()) matrixStore.invert();
  } else if (key === 'l') {
    btnThemeToggle.click();
  } else if (key === 'd') {
    e.preventDefault();
    openDeployDrawer();
  }
});

btnContributionSettings.addEventListener('click', (e) => {
  e.stopPropagation();
  const isOpen = settingsDropdownMenu.style.display === 'flex';
  settingsDropdownMenu.style.display = isOpen ? 'none' : 'flex';
  btnContributionSettings.setAttribute('aria-expanded', String(!isOpen));
});

document.addEventListener('click', (e) => {
  if (!settingsDropdownMenu.contains(e.target as Node) && e.target !== btnContributionSettings) {
    settingsDropdownMenu.style.display = 'none';
    btnContributionSettings.setAttribute('aria-expanded', 'false');
  }
  if (copyYearPopover && !copyYearPopover.hidden && !copyYearWrapper.contains(e.target as Node)) {
    closeCopyYearPopover();
  }
});

settingHighlightBounds.addEventListener('change', () => {
  highlightBounds = settingHighlightBounds.checked;
  renderCurrentView(matrixStore.getMatrix());
});

settingProfileContributions.addEventListener('change', () => {
  showProfileContributions = settingProfileContributions.checked;
  renderCurrentView(matrixStore.getMatrix());
});

settingFlattenBackground.addEventListener('change', () => {
  flattenBackground = settingFlattenBackground.checked;
  renderDeployPlan();
  renderCurrentView(matrixStore.getMatrix());
});

settingBtnResetArt.addEventListener('click', () => {
  if (showWelcomeDemo && artworkItems.length === 0) {
    showWelcomeDemo = false;
    renderCurrentView(matrixStore.getMatrix());
  } else if (getActiveArtwork()) {
    matrixStore.clear();
  }
  settingsDropdownMenu.style.display = 'none';
});

repoNameInput.addEventListener('input', updateTargetRepoLink);

btnInstallGithubApp.addEventListener('click', () => {
  saveStudioDraft();
  openExternalTab(getAppActionUrl());
});

window.addEventListener('focus', () => {
  if (currentUser && (!appInstallStatus || !appInstallStatus.installed || getMissingAppPermissions(appInstallStatus.permissions).length > 0)) {
    refreshAppInstallationStatus(true);
  }
});

document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    currentUser &&
    (!appInstallStatus || !appInstallStatus.installed || getMissingAppPermissions(appInstallStatus.permissions).length > 0)
  ) {
    refreshAppInstallationStatus(true);
  }
});

btnStarRepoLoggedIn?.addEventListener('click', async () => {
  const token = getStoredToken();
  if (!currentUser || !token) {
    openExternalTab('https://github.com/kbtale/gitstamp');
    return;
  }
  if (hasStarredSourceRepo) {
    openExternalTab('https://github.com/kbtale/gitstamp');
    return;
  }
  btnStarRepoLoggedIn.disabled = true;
  const starred = await starRepo(token, 'kbtale', 'gitstamp');
  btnStarRepoLoggedIn.disabled = false;
  if (starred) {
    hasStarredSourceRepo = true;
    updateStarRepoUi();
    showToast('Starred kbtale/gitstamp on GitHub. Thank you!', 'success', 3200);
  } else {
    openExternalTab('https://github.com/kbtale/gitstamp');
  }
});

btnOpenAuth.addEventListener('click', async () => {
  saveStudioDraft();
  const redirectUri = window.location.origin + window.location.pathname;
  await initiatePkceLogin({
    clientId: activeClientId,
    redirectUri
  });
});

btnDeploy.addEventListener('click', async () => {
  const token = getStoredToken();
  if (!currentUser || !token) {
    saveStudioDraft();
    const redirectUri = window.location.origin + window.location.pathname;
    await initiatePkceLogin({
      clientId: activeClientId,
      redirectUri
    });
    return;
  }

  const repoName = repoNameInput.value.trim() || 'gitstamp-art';

  if (appInstallStatus?.installed === false) {
    const freshStatus = await refreshAppInstallationStatus();
    if (freshStatus?.installed === false) {
      await promptInstallOrFixApp(repoName);
      return;
    }
  }

  const activeItem = getActiveArtwork();
  if (activeItem) {
    activeItem.matrix = matrixStore.getMatrix();
  }

  const sortedYears = getAllAssignedYears();
  if (sortedYears.length === 0) {
    showToast('Assign at least one year to an artwork before deploying.', 'error');
    return;
  }

  deployStepsContainer.style.display = 'flex';
  btnDeploy.disabled = true;
  btnUnstamp.disabled = true;
  btnDeploy.textContent = 'Deploying…';

  try {
    const artData = buildDeployArtPayload({
      user: currentUser,
      sortedYears,
      currentYear,
      getArtworkForYear,
      fallbackMatrix: activeItem ? activeItem.matrix : matrixStore.getMatrix(),
      flattenBackground
    });

    const shouldStar = Boolean(optInStarRepo?.checked && !hasStarredSourceRepo);
    await deployArtworkToGithub({
      token,
      user: currentUser,
      repoName,
      artData,
      webAppUrl: window.location.href,
      starSourceRepo: shouldStar,
      callbacks: { onStep: setStepStatus }
    });

    if (shouldStar) {
      await refreshStarredStatus();
    }
    await refreshAppInstallationStatus();
    showToast(`Deployed to @${currentUser.login}/${repoName}. Render workflow running.`, 'success', 5500);
  } catch (err: any) {
    const msg = err.message || String(err);
    if (stepRepo.className.includes('running')) {
      setStepStatus('repo', 'error', `1. Repository failed: ${msg}`);
    } else if (stepFiles.className.includes('running')) {
      setStepStatus('files', 'error', `2. File sync failed: ${msg}`);
    } else {
      setStepStatus('dispatch', 'error', `3. Workflow dispatch failed: ${msg}`);
    }
    if (isAppInstallationError(msg)) {
      await promptInstallOrFixApp(repoName);
    } else {
      showToast(`Deployment failed: ${msg}`, 'error', 6000);
    }
  } finally {
    btnDeploy.disabled = getAllAssignedYears().length === 0;
    btnUnstamp.disabled = false;
    btnDeploy.textContent = 'Deploy to My GitHub Profile';
  }
});

btnUnstamp.addEventListener('click', async () => {
  const token = getStoredToken();
  if (!currentUser || !token) {
    showToast('Sign in with GitHub first to unstamp an art repository.', 'info');
    return;
  }

  const repoName = repoNameInput.value.trim() || 'gitstamp-art';
  const confirmed = await showConfirmDialog({
    title: `Delete & Unstamp @${currentUser.login}/${repoName}?`,
    message: 'This permanently deletes your dedicated GitStamp art repository (after verifying it contains art.json) so GitHub removes all stamped commits from your profile graph immediately. Your other repositories are never touched.',
    confirmLabel: 'Delete & Unstamp',
    cancelLabel: 'Cancel',
    danger: true
  });

  if (!confirmed) {
    return;
  }

  deployStepsContainer.style.display = 'flex';
  btnDeploy.disabled = true;
  btnUnstamp.disabled = true;
  btnUnstamp.textContent = 'Removing…';

  try {
    await unstampArtworkFromGithub({
      token,
      user: currentUser,
      repoName,
      currentYear,
      webAppUrl: window.location.href,
      callbacks: { onStep: setStepStatus }
    });
    repoStatusBadge.textContent = 'New Repo';
    repoStatusBadge.classList.remove('is-connected');
    btnOpenDeployPill.classList.remove('is-connected');
    yearContributionsCache.clear();
    await loadUserContributions(activePreviewYear);
    showToast(`Deleted @${currentUser.login}/${repoName}. Stamped commits removed from your graph.`, 'success', 5500);
  } catch (err: any) {
    const msg = err.message || String(err);
    if (stepRepo.className.includes('running')) {
      setStepStatus('repo', 'error', `1. Verification failed: ${msg}`);
    } else if (stepFiles.className.includes('running')) {
      setStepStatus('files', 'error', `2. Repository delete failed: ${msg}`);
    } else {
      setStepStatus('dispatch', 'error', `3. Cleanup failed: ${msg}`);
    }
    if (isAppInstallationError(msg)) {
      await promptInstallOrFixApp(repoName);
    } else {
      showToast(`Unstamp failed: ${msg}`, 'error', 6000);
    }
  } finally {
    btnDeploy.disabled = getAllAssignedYears().length === 0;
    btnUnstamp.disabled = false;
    btnUnstamp.textContent = 'Unstamp Art';
  }
});

async function loadServerConfig() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const cfg = await res.json();
      if (cfg.clientId) {
        activeClientId = cfg.clientId;
      }
      if (cfg.appSlug) {
        activeAppSlug = cfg.appSlug;
      }
    }
  } catch {}
}

window.addEventListener('gitstamp:auth-expired', () => {
  currentUser = null;
  userProfileCalendar = null;
  userTotalContributions = null;
  yearContributionsCache.clear();
  setAvailableYears();
  updateAuthDisplay();
  renderCurrentView(matrixStore.getMatrix());
});

async function init() {
  const restoredDraft = restoreStudioDraft();
  if (restoredDraft) {
    setAvailableYears();
  }
  switchSourceTab(activeSourceTab);
  syncSidebarToActiveArtwork();
  syncSourceControlsToActiveArtwork();
  renderArtworkItemsList();
  renderPresetCategoryBar();
  renderPresetGallery();
  renderYearSelector();
  renderDeployPlan();
  updateTargetRepoLink();
  renderCurrentView(matrixStore.getMatrix());

  await loadServerConfig();

  const urlParams = new URLSearchParams(window.location.search);
  const setupAction = urlParams.get('setup_action');
  const returnedFromAppInstall = setupAction === 'install' || setupAction === 'update';
  if (setupAction === 'install' && !getStoredToken()) {
    saveStudioDraft();
    const redirectUri = window.location.origin + window.location.pathname;
    await initiatePkceLogin({
      clientId: activeClientId,
      redirectUri
    });
    return;
  }

  const redirectUri = window.location.origin + window.location.pathname;
  try {
    const token = await handlePkceCallback({
      clientId: activeClientId,
      redirectUri
    });
    if (token) {
      currentUser = await fetchUserProfile(token);
    } else {
      const storedToken = getStoredToken();
      if (storedToken) {
        try {
          currentUser = await fetchUserProfile(storedToken);
        } catch {
          clearAuth();
          currentUser = null;
        }
      }
    }
  } catch (err: any) {
    console.error('PKCE callback error:', err);
  }

  updateAuthDisplay();

  if (returnedFromAppInstall) {
    window.history.replaceState({}, document.title, window.location.pathname);
    if (currentUser) {
      openDeployDrawer();
      showToast('GitStamp GitHub App connected. Ready to deploy.', 'success', 4500);
    }
  }
}

init();
