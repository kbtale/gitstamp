import type {
  ArtConfig,
  ContributionLevel,
  DeployableArtwork,
  Matrix,
  StepStatus,
  UserProfile,
  YearPatternConfig
} from '../types';
import {
  checkRepoExists,
  createPublicRepo,
  deleteRepo,
  getFile,
  putFile,
  starRepo,
  triggerWorkflow
} from './github-api';
import {
  generateArtworkPreviewSvg,
  generateReadme,
  generateRenderWorkflow,
  RENDER_MJS_TEMPLATE
} from './templates';
import {
  DEFAULT_ART_REPO_NAME,
  sanitizeRepoName,
  SOURCE_REPO_NAME,
  SOURCE_REPO_OWNER
} from './validation';

export type { StepStatus };

export const DEPLOY_COMMIT_WARNING_THRESHOLD = 3000;
export const DEPLOY_COMMIT_HARD_LIMIT = 10000;

export interface DeployCommitEstimate {
  totalCommits: number;
  perYear: Array<{ year: number; commits: number }>;
  exceedsWarning: boolean;
  exceedsHardLimit: boolean;
}

export interface DeployCallbacks {
  onStep: (step: 'repo' | 'files' | 'dispatch', status: StepStatus, text?: string) => void;
}

function estimateYearThresholds(counts: number[], flattenBackground: boolean): Record<ContributionLevel, number> {
  if (counts.length === 0) {
    return flattenBackground ? { 0: 0, 1: 1, 2: 2, 3: 4, 4: 6 } : { 0: 0, 1: 1, 2: 2, 3: 3, 4: 5 };
  }
  if (flattenBackground) {
    const p95 = counts[Math.min(counts.length - 1, Math.floor(counts.length * 0.95))] ?? 1;
    const q = Math.max(4, Math.min(50, p95 + 2));
    return { 0: 0, 1: 1, 2: q, 3: 2 * q, 4: 3 * q };
  }
  const at = (ratio: number, fallback: number) =>
    counts[Math.min(counts.length - 1, Math.floor(counts.length * ratio))] ?? fallback;
  const q1 = Math.max(1, at(0.25, 1));
  const q2 = Math.max(q1 + 1, at(0.5, q1 + 1));
  const q3 = Math.max(q2 + 1, at(0.75, q2 + 1));
  const q4 = Math.max(q3 + 1, at(0.9, q3 + 2));
  return { 0: 0, 1: q1, 2: q2, 3: q3, 4: q4 };
}

export function estimateDeployCommits(params: {
  assignedYears: number[];
  getArtworkForYear: (year: number) => DeployableArtwork | undefined;
  dayCountsByYear: Map<number, number[]>;
  flattenBackground: boolean;
}): DeployCommitEstimate {
  const { assignedYears, getArtworkForYear, dayCountsByYear, flattenBackground } = params;
  const perYear: Array<{ year: number; commits: number }> = [];
  let totalCommits = 0;

  for (const yr of assignedYears) {
    const artwork = getArtworkForYear(yr);
    if (!artwork) continue;
    const counts = (dayCountsByYear.get(yr) ?? []).filter((n) => n > 0).toSorted((a, b) => a - b);
    const thresholds = estimateYearThresholds(counts, flattenBackground);
    const yearTotal = artwork.matrix.flat().reduce<number>((sum, cell) => sum + thresholds[cell], 0);
    perYear.push({ year: yr, commits: yearTotal });
    totalCommits += yearTotal;
  }

  return {
    totalCommits,
    perYear,
    exceedsWarning: totalCommits > DEPLOY_COMMIT_WARNING_THRESHOLD,
    exceedsHardLimit: totalCommits > DEPLOY_COMMIT_HARD_LIMIT
  };
}

export function isAppInstallationError(message: string): boolean {
  const lower = message.toLowerCase();
  return ['integration', '403', 'forbidden', 'not found', 'must have admin rights'].some((needle) =>
    lower.includes(needle)
  );
}

export function getAppInstallUrl(appSlug: string): string {
  return `https://github.com/apps/${encodeURIComponent(appSlug.trim() || DEFAULT_ART_REPO_NAME)}/installations/new`;
}

export function getMissingAppPermissions(permissions?: Record<string, string>): string[] {
  if (!permissions) return [];
  const required: Array<[string, string]> = [
    ['administration', 'Administration (Read and write)'],
    ['contents', 'Contents (Read and write)'],
    ['workflows', 'Workflows (Read and write)']
  ];
  return required.filter(([key]) => permissions[key] !== 'write').map(([, label]) => label);
}

export function buildDeployArtPayload(params: {
  user: UserProfile;
  sortedYears: number[];
  currentYear: number;
  getArtworkForYear: (year: number) => DeployableArtwork | undefined;
  fallbackMatrix: Matrix;
  flattenBackground: boolean;
}): ArtConfig {
  const { user, sortedYears, currentYear, getArtworkForYear, fallbackMatrix, flattenBackground } = params;
  const patterns: Record<string, YearPatternConfig> = {};
  let hasGrayscale = false;

  for (const yr of sortedYears) {
    const artwork = getArtworkForYear(yr);
    if (!artwork) continue;
    if (artwork.mode === 'grayscale') hasGrayscale = true;
    patterns[String(yr)] = {
      type: yr === currentYear ? 'rolling' : 'calendar',
      matrix: artwork.matrix
    };
  }

  const firstYear = sortedYears[0];
  const primaryMatrix = (firstYear !== undefined ? patterns[String(firstYear)]?.matrix : undefined) ?? fallbackMatrix;

  return {
    authorName: user.login,
    authorEmail: user.noreply_email,
    mode: hasGrayscale ? 'grayscale' : 'bicolor',
    matrix: primaryMatrix,
    years: sortedYears,
    patterns,
    flattenBackground,
    updatedAt: new Date().toISOString()
  };
}

export function buildUnstampArtPayload(user: UserProfile, currentYear: number): ArtConfig {
  const empty: Matrix = Array.from({ length: 7 }, () => [0]);
  return {
    authorName: user.login,
    authorEmail: user.noreply_email,
    mode: 'bicolor',
    matrix: empty,
    years: [currentYear],
    patterns: { [String(currentYear)]: { type: 'rolling', matrix: empty } },
    flattenBackground: false,
    updatedAt: new Date().toISOString()
  };
}

async function upsertRepoFile(params: {
  token: string;
  owner: string;
  repo: string;
  path: string;
  content: string;
  message: string;
}): Promise<void> {
  const existing = await getFile(params.token, params.owner, params.repo, params.path);
  const putParams = existing ? { ...params, sha: existing.sha } : params;
  await putFile(putParams);
}

function buildFilesToSync(owner: string, repoName: string, artData: ArtConfig, webAppUrl: string): Array<[string, string, string]> {
  const includeRollingSchedule = Object.values(artData.patterns ?? {}).some((e) => e.type === 'rolling');
  const previewParams = {
    authorName: owner,
    repoName,
    matrix: artData.matrix,
    webAppUrl,
    ...(artData.years ? { years: artData.years } : {}),
    ...(artData.patterns ? { patterns: artData.patterns } : {})
  };
  return [
    ['art.json', JSON.stringify(artData, null, 2), 'feat(gitstamp): configure contribution art'],
    ['scripts/render.mjs', RENDER_MJS_TEMPLATE, 'feat(gitstamp): install automation engine'],
    [
      '.github/workflows/render.yml',
      generateRenderWorkflow({ owner, repoName, includeRollingSchedule }),
      includeRollingSchedule
        ? 'feat(gitstamp): setup weekly self-centering workflow'
        : 'feat(gitstamp): setup render workflow'
    ],
    ['preview.svg', generateArtworkPreviewSvg(previewParams), 'docs(gitstamp): update artwork preview graphic'],
    [
      'README.md',
      generateReadme(artData.matrix, owner, webAppUrl, artData.years, { repoName, includeRollingSchedule }),
      'docs(gitstamp): update artwork documentation'
    ]
  ];
}

export async function deployArtworkToGithub(params: {
  token: string;
  user: UserProfile;
  repoName: string;
  artData: ArtConfig;
  webAppUrl: string;
  starSourceRepo?: boolean;
  callbacks: DeployCallbacks;
}): Promise<void> {
  const { token, user, artData, webAppUrl, starSourceRepo = false, callbacks } = params;
  const cleanRepo = sanitizeRepoName(params.repoName);
  if (!cleanRepo.ok) throw new Error(cleanRepo.error);
  const repoName = cleanRepo.value;
  const owner = user.login;

  callbacks.onStep('repo', 'running', `1. Verifying repository @${owner}/${repoName}…`);
  callbacks.onStep('files', 'pending');
  callbacks.onStep('dispatch', 'pending');

  let repo = await checkRepoExists(token, owner, repoName);
  if (!repo) {
    callbacks.onStep('repo', 'running', `1. Creating public repository @${owner}/${repoName}…`);
    repo = await createPublicRepo(token, repoName);
  }
  callbacks.onStep('repo', 'success', `1. Repository @${owner}/${repoName} ready`);
  callbacks.onStep('files', 'running', '2. Committing engine files (art.json, preview.svg, render.mjs, workflow, README)…');

  const filesToSync = buildFilesToSync(owner, repoName, artData, webAppUrl);
  await filesToSync.reduce<Promise<void>>(
    (chain, [path, content, message]) =>
      chain.then(() => upsertRepoFile({ token, owner, repo: repoName, path, content, message })),
    Promise.resolve()
  );

  callbacks.onStep('files', 'success', '2. Engine files committed');
  callbacks.onStep('dispatch', 'running', '3. Dispatching render workflow…');
  if (starSourceRepo) await starRepo(token, SOURCE_REPO_OWNER, SOURCE_REPO_NAME);
  await triggerWorkflow(token, owner, repoName, 'render.yml', repo.default_branch);
  callbacks.onStep('dispatch', 'success', '3. Workflow dispatched. Profile graph updating.');
}

export async function unstampArtworkFromGithub(params: {
  token: string;
  user: UserProfile;
  repoName: string;
  currentYear: number;
  webAppUrl: string;
  callbacks: DeployCallbacks;
}): Promise<void> {
  const { token, user, callbacks } = params;
  const cleanRepo = sanitizeRepoName(params.repoName);
  if (!cleanRepo.ok) throw new Error(cleanRepo.error);
  const repoName = cleanRepo.value;
  const owner = user.login;

  callbacks.onStep('repo', 'running', `1. Verifying GitStamp repository @${owner}/${repoName}…`);
  callbacks.onStep('files', 'pending');
  callbacks.onStep('dispatch', 'pending');

  const repo = await checkRepoExists(token, owner, repoName);
  if (!repo) throw new Error(`Repository @${owner}/${repoName} does not exist yet`);

  const existingArtFile = await getFile(token, owner, repoName, 'art.json');
  if (!existingArtFile) {
    throw new Error(
      `Refused to delete @${owner}/${repoName}: no art.json found. GitStamp only deletes repositories it manages.`
    );
  }
  callbacks.onStep('repo', 'success', `1. Verified GitStamp repo @${owner}/${repoName}`);

  callbacks.onStep('files', 'running', `2. Deleting @${owner}/${repoName} to purge stamped commits…`);
  await deleteRepo(token, owner, repoName);
  callbacks.onStep('files', 'success', `2. Deleted @${owner}/${repoName}`);
  callbacks.onStep('dispatch', 'success', '3. Done. Stamped commits clear from your profile graph shortly.');
}
