export function byId<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const node = document.getElementById(id);
  if (!(node instanceof ctor)) {
    throw new Error(`Missing required element #${id}`);
  }
  return node;
}

function applyElementAttrs(node: HTMLElement, attrs: Record<string, string> | undefined): void {
  if (!attrs) return;
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, val);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: {
    className?: string;
    text?: string;
    html?: string;
    title?: string;
    attrs?: Record<string, string>;
  } = {},
  children: Array<Node | string | null | undefined> = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.html !== undefined) node.innerHTML = props.html;
  if (props.title) node.title = props.title;
  applyElementAttrs(node, props.attrs);
  node.append(...children.filter((child): child is Node | string => child !== null && child !== undefined));
  return node;
}

function getAuthAndTrayDom() {
  return {
    authStatusContainer: byId('auth-status-container', HTMLElement),
    btnOpenAuth: byId('btn-open-auth', HTMLButtonElement),
    btnOpenDeploy: byId('btn-open-deploy', HTMLButtonElement),
    btnOpenDeployPill: byId('btn-open-deploy-pill', HTMLButtonElement),
    headerRepoPillText: byId('header-repo-pill-text', HTMLElement),
    btnStarRepoLoggedIn: byId('btn-star-repo-logged-in', HTMLButtonElement),
    btnStarRepoLabel: byId('btn-star-repo-label', HTMLElement),
    deployStarOptInRow: byId('deploy-star-optin-row', HTMLElement),
    optInStarRepo: byId('opt-in-star-repo', HTMLInputElement),
    btnDeselectArtwork: byId('btn-deselect-artwork', HTMLButtonElement),
    artworkItemsList: byId('artwork-items-list', HTMLElement),
    artworksTrayCount: byId('artworks-tray-count', HTMLElement),
    yearsTrayHint: byId('years-tray-hint', HTMLElement),
    copyYearWrapper: byId('copy-year-wrapper', HTMLElement),
    btnCopyYear: byId('btn-copy-year', HTMLButtonElement),
    copyYearPopover: byId('copy-year-popover', HTMLElement),
    fileInput: byId('file-input', HTMLInputElement),
    imageDropzone: byId('image-dropzone', HTMLButtonElement),
    dropzoneTitle: byId('dropzone-title', HTMLElement),
    dropzoneSub: byId('dropzone-sub', HTMLElement),
    sourceTabsContainer: byId('source-tabs-container', HTMLElement),
    tabPanelText: byId('tab-panel-text', HTMLElement),
    tabPanelPresets: byId('tab-panel-presets', HTMLElement),
    tabPanelImage: byId('tab-panel-image', HTMLElement),
    textSpacingContainer: byId('text-spacing-container', HTMLElement),
    quickWordsRow: byId('quick-words-row', HTMLElement),
    pixelTextInput: byId('pixel-text-input', HTMLInputElement),
    presetGallery: byId('preset-gallery', HTMLElement),
    presetCategoryBar: byId('preset-category-bar', HTMLElement),
    presetSearchInput: byId('preset-search-input', HTMLInputElement),
    presetCountLabel: byId('preset-count-label', HTMLElement),
    btnRandomPreset: byId('btn-random-preset', HTMLButtonElement),
    btnOpenShortcuts: byId('btn-open-shortcuts', HTMLButtonElement),
    btnStatusShortcuts: byId('btn-status-shortcuts', HTMLButtonElement),
    shortcutsModalBackdrop: byId('shortcuts-modal-backdrop', HTMLElement),
    btnCloseShortcuts: byId('btn-close-shortcuts', HTMLButtonElement),
    btnStepDesign: byId('btn-step-design', HTMLButtonElement),
    btnStepPreview: byId('btn-step-preview', HTMLButtonElement),
    btnStepDeploy: byId('btn-step-deploy', HTMLButtonElement),
    btnFooterDeploy: byId('btn-footer-deploy', HTMLButtonElement),
    btnCopyAgentPrompt: byId('btn-copy-agent-prompt', HTMLButtonElement),
    agentPromptText: byId('agent-prompt-text', HTMLElement)
  };
}

function getCanvasAndDeployDom() {
  return {
    modeContainer: byId('mode-control-container', HTMLElement),
    thresholdContainer: byId('threshold-control-container', HTMLElement),
    invertContainer: byId('invert-control-container', HTMLElement),
    viewModeContainer: byId('view-mode-container', HTMLElement),
    btnThemeToggle: byId('btn-theme-toggle', HTMLButtonElement),
    btnContributionSettings: byId('btn-contribution-settings', HTMLButtonElement),
    settingsDropdownMenu: byId('settings-dropdown-menu', HTMLElement),
    settingHighlightBounds: byId('setting-highlight-bounds', HTMLInputElement),
    settingProfileContributions: byId('setting-profile-contributions', HTMLInputElement),
    settingFlattenBackground: byId('setting-flatten-background', HTMLInputElement),
    settingBtnResetArt: byId('setting-btn-reset-art', HTMLButtonElement),
    targetRepoLink: byId('target-repo-link', HTMLAnchorElement),
    dayLabelsCol: byId('day-labels-col', HTMLElement),
    brushContainer: byId('brush-palette-container', HTMLElement),
    btnClearGrid: byId('btn-clear-grid', HTMLButtonElement),
    btnInvertGrid: byId('btn-invert-grid', HTMLButtonElement),
    btnUndoGrid: byId('btn-undo-grid', HTMLButtonElement),
    btnRedoGrid: byId('btn-redo-grid', HTMLButtonElement),
    btnNudgeLeft: byId('btn-nudge-left', HTMLButtonElement),
    btnNudgeUp: byId('btn-nudge-up', HTMLButtonElement),
    btnNudgeDown: byId('btn-nudge-down', HTMLButtonElement),
    btnNudgeRight: byId('btn-nudge-right', HTMLButtonElement),
    btnFlipH: byId('btn-flip-h', HTMLButtonElement),
    btnFlipV: byId('btn-flip-v', HTMLButtonElement),
    btnExportJson: byId('btn-export-json', HTMLButtonElement),
    btnImportJson: byId('btn-import-json', HTMLButtonElement),
    jsonImportInput: byId('json-import-input', HTMLInputElement),
    graphPreviewContainer: byId('graph-preview-container', HTMLElement),
    monthLabelsRow: byId('month-labels-row', HTMLElement),
    contributionMatrix: byId('contribution-matrix', HTMLElement),
    graphDimensionsDisplay: byId('graph-dimensions-display', HTMLElement),
    activeCellsStat: byId('active-cells-stat', HTMLElement),
    profileTotalCommits: byId('profile-total-commits', HTMLElement),
    yearSelectorContainer: byId('year-selector-container', HTMLElement),
    deployDrawerBackdrop: byId('deploy-drawer-backdrop', HTMLElement),
    btnCloseDeployDrawer: byId('btn-close-deploy-drawer', HTMLButtonElement),
    deployPlanContainer: byId('deploy-plan-container', HTMLElement),
    deployEstimateBanner: byId('deploy-estimate-banner', HTMLElement),
    repoNameInput: byId('repo-name-input', HTMLInputElement),
    repoStatusBadge: byId('repo-status-badge', HTMLElement),
    appInstallBanner: byId('app-install-banner', HTMLElement),
    appInstallTitle: byId('app-install-title', HTMLElement),
    appInstallMessage: byId('app-install-message', HTMLElement),
    btnInstallGithubApp: byId('btn-install-github-app', HTMLButtonElement),
    btnDeploy: byId('btn-deploy', HTMLButtonElement),
    btnUnstamp: byId('btn-unstamp', HTMLButtonElement),
    deployStepsContainer: byId('deploy-steps-container', HTMLElement),
    stepRepo: byId('step-repo', HTMLElement),
    stepFiles: byId('step-files', HTMLElement),
    stepDispatch: byId('step-dispatch', HTMLElement)
  };
}

export function getStudioDom() {
  return { ...getAuthAndTrayDom(), ...getCanvasAndDeployDom() };
}

export type StudioDom = ReturnType<typeof getStudioDom>;
