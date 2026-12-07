import { ContributionLevel, Matrix } from '../types';
import { cellAt, COMMIT_WEIGHTS, matrixWidth } from './matrix-utils';
import { MatrixStore } from './matrix-state';

export interface PreviewElements {
  graphPreviewContainer: HTMLElement;
  monthLabelsRow: HTMLElement;
  dayLabelsCol: HTMLElement;
  contributionMatrix: HTMLElement;
  graphDimensionsDisplay: HTMLElement;
  profileTotalCommits: HTMLElement;
}

export type PreviewScene =
  | { kind: 'editor'; matrix: Matrix; activeName: string | null }
  | { kind: 'profile-demo'; matrix: Matrix; label: string }
  | { kind: 'profile-empty' }
  | { kind: 'profile-art'; matrix: Matrix; name: string; editable: boolean };

export interface PreviewRenderParams {
  elements: PreviewElements;
  scene: PreviewScene;
  matrixStore: MatrixStore;
  activePreviewYear: number;
  currentYear: number;
  highlightBounds: boolean;
  showProfileContributions: boolean;
  flattenBackground: boolean;
  userProfileCalendar: Matrix | null;
  userTotalContributions: number | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function renderMonthLabels(row: HTMLElement, year: number, currentYear: number): void {
  row.innerHTML = '';
  const now = new Date();
  const col0Sunday =
    year === currentYear
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - now.getUTCDay()) - 52 * 7 * 86400000)
      : new Date(Date.UTC(year, 0, 1 - new Date(Date.UTC(year, 0, 1)).getUTCDay()));

  let lastMonth = -1;
  let lastCol = -10;
  for (let c = 0; c < 50; c++) {
    const m = new Date(col0Sunday.getTime() + c * 7 * 86400000).getUTCMonth();
    if (m !== lastMonth && (c - lastCol >= 3 || c === 0)) {
      const span = document.createElement('span');
      span.className = 'month-label-item';
      span.style.setProperty('--month-col', String(c + 1));
      span.textContent = MONTHS[m] ?? '';
      row.appendChild(span);
      lastMonth = m;
      lastCol = c;
    }
  }
}

function bindPaintCell(cell: HTMLElement, matrixStore: MatrixStore, row: number, col: number): void {
  cell.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    matrixStore.handlePointerDown(row, col);
  });
  cell.addEventListener('pointerenter', () => {
    matrixStore.handlePointerEnter(row, col);
  });
}

function renderEditorGrid(params: PreviewRenderParams, matrix: Matrix, activeName: string | null, commitsLabel: string): void {
  const { elements, matrixStore } = params;
  const artWidth = matrixWidth(matrix);
  const fragment = document.createDocumentFragment();
  let totalCommits = 0;

  elements.graphPreviewContainer.classList.add('editor-mode-wrapper');
  elements.graphPreviewContainer.classList.remove('highlight-bounds');
  elements.dayLabelsCol.innerHTML = '<span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>';
  elements.monthLabelsRow.style.display = 'flex';
  elements.monthLabelsRow.innerHTML = '';

  for (let c = 0; c < artWidth; c++) {
    const colLabel = document.createElement('div');
    colLabel.className = 'col-number-label';
    colLabel.textContent = c === 0 || (c + 1) % 5 === 0 || c === artWidth - 1 ? String(c + 1) : '';
    elements.monthLabelsRow.appendChild(colLabel);
  }

  elements.contributionMatrix.className = 'contribution-matrix';
  elements.contributionMatrix.style.gridTemplateColumns = `repeat(${artWidth}, 24px)`;

  for (let c = 0; c < artWidth; c++) {
    for (let r = 0; r < 7; r++) {
      const level = cellAt(matrix, r, c);
      totalCommits += COMMIT_WEIGHTS[level];
      const cell = document.createElement('div');
      cell.className = `cell editor-cell cell-level-${level}`;
      cell.dataset.row = String(r);
      cell.dataset.col = String(c);
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `Row ${r + 1}, Col ${c + 1}, Level ${level}`);
      cell.title = `Cell [Row ${r + 1}, Col ${c + 1}]: Level ${level}`;
      bindPaintCell(cell, matrixStore, r, c);
      fragment.appendChild(cell);
    }
  }

  elements.contributionMatrix.appendChild(fragment);
  elements.graphDimensionsDisplay.textContent = activeName
    ? `Editor · ${activeName} · 7 × ${artWidth} (${7 * artWidth} cells)`
    : `Editor · None selected · 7 × ${artWidth}`;
  elements.profileTotalCommits.textContent = `${totalCommits.toLocaleString()} ${commitsLabel}`;
}

function buildProfileCellTitle(
  scene: Exclude<PreviewScene, { kind: 'editor' }>,
  inArt: boolean,
  r: number,
  artCol: number,
  c: number,
  artLevel: ContributionLevel,
  rawBg: ContributionLevel
): string {
  if (inArt && scene.kind === 'profile-art') {
    return rawBg > 0
      ? `${scene.name} [Row ${r + 1}, Col ${artCol + 1}]: Art L${artLevel} · Profile L${rawBg}`
      : `${scene.name} [Row ${r + 1}, Col ${artCol + 1}]: Level ${artLevel}`;
  }
  if (inArt && scene.kind === 'profile-demo') {
    return 'Demo preview (not queued). Type text, pick a preset, or upload an image to create your artwork.';
  }
  return rawBg > 0 ? `Profile Activity: Level ${rawBg}` : `Profile Background [Col ${c + 1}]`;
}

function updateProfileMeta(
  params: PreviewRenderParams,
  scene: Exclude<PreviewScene, { kind: 'editor' }>,
  artWidth: number,
  totalCommits: number,
  commitsLabel: string
): void {
  const { elements, activePreviewYear, userTotalContributions, showProfileContributions } = params;
  switch (scene.kind) {
    case 'profile-art':
      elements.graphDimensionsDisplay.textContent = `${scene.name} · 7 × ${artWidth} · ${activePreviewYear}`;
      break;
    case 'profile-demo':
      elements.graphDimensionsDisplay.textContent = `${scene.label} · Not queued`;
      break;
    case 'profile-empty':
      elements.graphDimensionsDisplay.textContent = `${activePreviewYear} · No artwork assigned`;
      break;
  }
  if (userTotalContributions !== null && showProfileContributions) {
    elements.profileTotalCommits.textContent = `${userTotalContributions.toLocaleString()} ${commitsLabel}`;
  } else if (scene.kind === 'profile-demo') {
    elements.profileTotalCommits.textContent = `Demo preview · ${totalCommits.toLocaleString()} sample contributions`;
  } else {
    elements.profileTotalCommits.textContent = `${totalCommits.toLocaleString()} ${commitsLabel}`;
  }
}

function createProfileCell(params: {
  render: PreviewRenderParams;
  scene: Exclude<PreviewScene, { kind: 'editor' }>;
  artMatrix: Matrix | null;
  inArt: boolean;
  r: number;
  c: number;
  artCol: number;
}): { cell: HTMLDivElement; commits: number } {
  const { render, scene, artMatrix, inArt, r, c, artCol } = params;
  const rawBg: ContributionLevel =
    render.showProfileContributions && render.userProfileCalendar ? cellAt(render.userProfileCalendar, c, r) : 0;
  const bgLevel: ContributionLevel = render.flattenBackground && rawBg > 0 ? 1 : rawBg;
  const artLevel: ContributionLevel = inArt && artMatrix ? cellAt(artMatrix, r, artCol) : 0;
  const level = artLevel >= bgLevel ? artLevel : bgLevel;

  const cell = document.createElement('div');
  cell.className = `cell cell-level-${level} ${inArt ? 'cell-in-artwork' : ''}`.trim();
  cell.dataset.row = String(r);
  cell.dataset.col = String(c);
  cell.setAttribute('role', 'gridcell');
  cell.title = buildProfileCellTitle(scene, inArt, r, artCol, c, artLevel, rawBg);
  if (inArt && scene.kind === 'profile-art' && scene.editable) {
    bindPaintCell(cell, render.matrixStore, r, artCol);
  }
  return { cell, commits: COMMIT_WEIGHTS[level] };
}

export function renderContributionPreview(params: PreviewRenderParams): void {
  const { elements, scene, activePreviewYear, currentYear } = params;
  const commitsLabel =
    activePreviewYear === currentYear ? 'contributions in the last year' : `contributions in ${activePreviewYear}`;

  elements.contributionMatrix.innerHTML = '';
  if (scene.kind === 'editor') {
    renderEditorGrid(params, scene.matrix, scene.activeName, commitsLabel);
    return;
  }

  const artMatrix = scene.kind === 'profile-empty' ? null : scene.matrix;
  const artWidth = artMatrix ? matrixWidth(artMatrix) : 0;
  const startCol = Math.floor((53 - artWidth) / 2);

  elements.graphPreviewContainer.classList.remove('editor-mode-wrapper');
  elements.graphPreviewContainer.classList.toggle('highlight-bounds', params.highlightBounds && scene.kind === 'profile-art');
  elements.dayLabelsCol.innerHTML = '<span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>';
  elements.monthLabelsRow.style.display = 'grid';
  renderMonthLabels(elements.monthLabelsRow, activePreviewYear, currentYear);
  elements.contributionMatrix.className = 'grid-53';
  elements.contributionMatrix.style.gridTemplateColumns = 'repeat(53, var(--cell-size))';

  const fragment = document.createDocumentFragment();
  let totalCommits = 0;

  for (let c = 0; c < 53; c++) {
    const inArt = Boolean(artMatrix) && c >= startCol && c < startCol + artWidth;
    const artCol = inArt ? c - startCol : -1;
    for (let r = 0; r < 7; r++) {
      const { cell, commits } = createProfileCell({ render: params, scene, artMatrix, inArt, r, c, artCol });
      totalCommits += commits;
      fragment.appendChild(cell);
    }
  }

  elements.contributionMatrix.appendChild(fragment);
  updateProfileMeta(params, scene, artWidth, totalCommits, commitsLabel);
}
