import {
  AppInstallState,
  AppTheme,
  ArtConfig,
  AuthState,
  Matrix,
  SelectionState,
  SourceTab,
  UserContributionData,
  ViewMode,
  YearArtwork
} from '../types';
import { cloneMatrix, matricesEqual } from './matrix-utils';
import { renderTextToMatrix } from './pixel-text';
import { PreviewScene } from './preview-renderer';
import { PresetCategory, STARTER_PRESETS, StarterPreset } from './starter-presets';

const STUDIO_DRAFT_KEY = 'gitstamp_studio_draft_v1';

export const SHOWCASE_DEMO_MATRIX = renderTextToMatrix('GITSTAMP', { shade: 4, spacing: 1, maxWidth: 53 });

export interface StudioState {
  clientId: string;
  appSlug: string;
  currentYear: number;
  availableYears: number[];
  auth: AuthState;
  install: AppInstallState;
  checkingInstall: boolean;
  selection: SelectionState;
  artworks: Map<number, YearArtwork>;
  theme: AppTheme;
  viewMode: ViewMode;
  sourceTab: SourceTab;
  textSpacing: 1 | 2;
  presetCategory: 'All' | PresetCategory;
  presetQuery: string;
  highlightBounds: boolean;
  showProfileContributions: boolean;
  flattenBackground: boolean;
  hasEdited: boolean;
  syncingMatrix: boolean;
  contributionsCache: Map<number, UserContributionData>;
}

export function createInitialState(params: {
  clientId: string;
  appSlug: string;
  currentYear: number;
  hasStoredSession: boolean;
}): StudioState {
  const { clientId, appSlug, currentYear, hasStoredSession } = params;
  return {
    clientId,
    appSlug,
    currentYear,
    availableYears: Array.from({ length: 5 }, (_, i) => currentYear - i),
    auth: { kind: 'signed-out' },
    install: { kind: 'unknown' },
    checkingInstall: false,
    selection: hasStoredSession ? { kind: 'idle', targetYear: currentYear } : { kind: 'demo' },
    artworks: new Map(),
    theme: 'dark',
    viewMode: 'profile',
    sourceTab: 'text',
    textSpacing: 1,
    presetCategory: 'All',
    presetQuery: '',
    highlightBounds: false,
    showProfileContributions: true,
    flattenBackground: true,
    hasEdited: false,
    syncingMatrix: false,
    contributionsCache: new Map()
  };
}

export function activePreviewYear(state: StudioState): number {
  if (state.selection.kind === 'demo') return state.currentYear;
  if (state.selection.kind === 'idle') return state.selection.targetYear;
  return state.selection.year;
}

export function activeArtwork(state: StudioState): YearArtwork | null {
  return state.selection.kind === 'editing' ? (state.artworks.get(state.selection.year) ?? null) : null;
}

export function sortedStampedYears(state: StudioState): number[] {
  return Array.from(state.artworks.keys()).toSorted((a, b) => b - a);
}

export function findMatchingPreset(matrix: Matrix): StarterPreset | null {
  return STARTER_PRESETS.find((preset) => matricesEqual(preset.matrix, matrix)) ?? null;
}

export function buildPreviewScene(state: StudioState, editorMatrix: Matrix): PreviewScene {
  const editing = activeArtwork(state);
  if (state.viewMode === 'editor') {
    return { kind: 'editor', matrix: editorMatrix, activeName: editing?.name ?? null };
  }
  const yr = activePreviewYear(state);
  const owner = state.artworks.get(yr);
  if (owner) {
    const editable = editing !== null && editing.year === yr;
    return {
      kind: 'profile-art',
      matrix: editable ? editorMatrix : owner.matrix,
      name: owner.name,
      editable
    };
  }
  if (state.selection.kind === 'demo' && state.artworks.size === 0) {
    return { kind: 'profile-demo', matrix: SHOWCASE_DEMO_MATRIX, label: 'Demo preview · GITSTAMP' };
  }
  return { kind: 'profile-empty' };
}

export function revokeArtworkThumb(art: YearArtwork | undefined): void {
  if (art?.source.kind === 'image') {
    URL.revokeObjectURL(art.source.thumbUrl);
  }
}

export function computeAvailableYears(state: StudioState, userYears?: number[]): number[] {
  const years = new Set<number>([state.currentYear]);
  if (userYears && userYears.length > 0) {
    for (const yr of userYears) {
      if (Number.isFinite(yr)) years.add(yr);
    }
  } else {
    for (let i = 1; i <= 4; i++) years.add(state.currentYear - i);
  }
  for (const yr of state.artworks.keys()) years.add(yr);
  return Array.from(years).toSorted((a, b) => b - a);
}

function registerLoadedYear(map: Map<number, YearArtwork>, yr: number, matrix: Matrix, mode: 'bicolor' | 'grayscale'): void {
  const preset = findMatchingPreset(matrix);
  map.set(yr, {
    year: yr,
    name: preset?.name ?? `${yr} Art`,
    matrix: cloneMatrix(matrix),
    mode,
    source: preset ? { kind: 'preset', presetId: preset.id } : { kind: 'custom' }
  });
}

function loadPatternsIntoMap(config: ArtConfig, mode: 'bicolor' | 'grayscale'): Map<number, YearArtwork> {
  const map = new Map<number, YearArtwork>();
  const patterns = config.patterns ?? {};
  const years = config.years && config.years.length > 0 ? config.years : Object.keys(patterns).map(Number);
  for (const yr of years) {
    const entry = patterns[String(yr)];
    if (entry && entry.matrix.length === 7) registerLoadedYear(map, yr, entry.matrix, mode);
  }
  return map;
}

export function loadArtConfigIntoMap(config: ArtConfig, currentYear: number): Map<number, YearArtwork> {
  const mode = config.mode === 'grayscale' ? 'grayscale' : 'bicolor';
  if (config.patterns && Object.keys(config.patterns).length > 0) {
    return loadPatternsIntoMap(config, mode);
  }
  const map = new Map<number, YearArtwork>();
  if (config.matrix.length === 7) {
    const years = config.years && config.years.length > 0 ? config.years : [currentYear];
    for (const yr of years) registerLoadedYear(map, yr, config.matrix, mode);
  }
  return map;
}

interface DraftPayload {
  repoName: string;
  activeYear: number;
  editingYear: number | null;
  items: Array<{ year: number; name: string; mode: YearArtwork['mode']; matrix: Matrix }>;
}

export function saveStudioDraft(state: StudioState, repoName: string): void {
  if (!state.hasEdited) return;
  try {
    const payload: DraftPayload = {
      repoName: repoName.trim() || 'gitstamp-art',
      activeYear: activePreviewYear(state),
      editingYear: state.selection.kind === 'editing' ? state.selection.year : null,
      items: Array.from(state.artworks.values()).map((art) => ({
        year: art.year,
        name: art.name,
        mode: art.mode,
        matrix: art.matrix
      }))
    };
    sessionStorage.setItem(STUDIO_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
}

function isDraftRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseDraftMatrix(raw: unknown): Matrix | null {
  if (!Array.isArray(raw) || raw.length !== 7) return null;
  const rows: Matrix = [];
  for (const row of raw) {
    if (!Array.isArray(row)) return null;
    rows.push(row.map((c) => (c === 1 || c === 2 || c === 3 || c === 4 ? c : 0)));
  }
  return rows;
}

function parseDraftItems(rawItems: unknown[]): Map<number, YearArtwork> {
  const map = new Map<number, YearArtwork>();
  for (const entry of rawItems) {
    if (!isDraftRecord(entry) || typeof entry.year !== 'number') continue;
    const matrix = parseDraftMatrix(entry.matrix);
    if (!matrix) continue;
    const preset = findMatchingPreset(matrix);
    const mode = entry.mode === 'grayscale' || entry.mode === 'bicolor' ? entry.mode : 'auto';
    const name = typeof entry.name === 'string' && entry.name ? entry.name : `${entry.year} Art`;
    map.set(entry.year, {
      year: entry.year,
      name,
      mode,
      matrix,
      source: preset ? { kind: 'preset', presetId: preset.id } : { kind: 'custom' }
    });
  }
  return map;
}

export function restoreStudioDraft(state: StudioState): string | null {
  try {
    const raw = sessionStorage.getItem(STUDIO_DRAFT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(STUDIO_DRAFT_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (!isDraftRecord(parsed) || !Array.isArray(parsed.items)) return null;

    const restored = parseDraftItems(parsed.items);
    if (restored.size === 0) return null;

    state.artworks = restored;
    const editingYear = typeof parsed.editingYear === 'number' && restored.has(parsed.editingYear)
      ? parsed.editingYear
      : (sortedStampedYears(state)[0] ?? state.currentYear);
    state.selection = { kind: 'editing', year: editingYear };
    state.hasEdited = true;
    state.availableYears = computeAvailableYears(state);
    return typeof parsed.repoName === 'string' && parsed.repoName.trim() ? parsed.repoName.trim() : null;
  } catch {
    return null;
  }
}
