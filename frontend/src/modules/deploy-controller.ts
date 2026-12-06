import { ArtConfig, ArtworkItem, ContributionLevel, UserProfile } from '../types';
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

export type StepStatus = 'pending' | 'running' | 'success' | 'error';

export const DEPLOY_COMMIT_WARNING_THRESHOLD = 3000;
export const DEPLOY_COMMIT_HARD_LIMIT = 10000;

export interface DeployCommitEstimate {
  totalCommits: number;
  perYear: Array<{ year: number; commits: number }>;
  exceedsWarning: boolean;
  exceedsHardLimit: boolean;
}

export function estimateDeployCommits(params: {
  assignedYears: number[];
  getArtworkForYear: (year: number) => ArtworkItem | undefined;
  dayCountsByYear: Map<number, number[]>;
  flattenBackground: boolean;
}): DeployCommitEstimate {
  const { assignedYears, getArtworkForYear, dayCountsByYear, flattenBackground } = params;
  const perYear: Array<{ year: number; commits: number }> = [];
  let totalCommits = 0;

  for (const yr of assignedYears) {
    const artwork = getArtworkForYear(yr);
    if (!artwork) {
      continue;
    }
    const counts = [...(dayCountsByYear.get(yr) || [])].filter((n) => n > 0).sort((a, b) => a - b);
    let thresholds: Record<ContributionLevel, number>;

    if (flattenBackground) {
      if (counts.length === 0) {
        thresholds = { 0: 0, 1: 1, 2: 2, 3: 4, 4: 6 };
      } else {
        const idx = Math.min(counts.length - 1, Math.floor(counts.length * 0.95));
        const p95 = counts[idx];
        const q = Math.max(4, Math.min(50, p95 + 2));
        thresholds = { 0: 0, 1: 1, 2: q, 3: 2 * q, 4: 3 * q };
      }
    } else if (counts.length === 0) {
      thresholds = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 5 };
    } else {
      const q1 = Math.max(1, counts[Math.floor(counts.length * 0.25)] || 1);
      const q2 = Math.max(q1 + 1, counts[Math.floor(counts.length * 0.5)] || q1 + 1);
      const q3 = Math.max(q2 + 1, counts[Math.floor(counts.length * 0.75)] || q2 + 1);
      const q4 = Math.max(q3 + 1, counts[Math.min(counts.length - 1, Math.floor(counts.length * 0.9))] || q3 + 2);
      thresholds = { 0: 0, 1: q1, 2: q2, 3: q3, 4: q4 };
    }

    let yearTotal = 0;
    for (const row of artwork.matrix) {
      for (const cell of row) {
        if (cell > 0) {
          yearTotal += thresholds[cell] || cell;
        }
      }
    }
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

export interface DeployCallbacks {
  onStep: (step: 'repo' | 'files' | 'dispatch', status: StepStatus, text?: string) => void;
}

export function isAppInstallationError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('integration') ||
    lower.includes('403') ||
    lower.includes('forbidden') ||
    lower.includes('not found') ||
    lower.includes('must have admin rights')
  );
}

export function getAppInstallUrl(appSlug: string): string {
  const slug = appSlug.trim() || 'gitstamp-art';
  return `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
}

export function getMissingAppPermissions(permissions?: Record<string, string>): string[] {
  if (!permissions) {
    return [];
  }
  const missing: string[] = [];
  if (permissions.administration !== 'write') {
    missing.push('Administration (Read and write)');
  }
  if (permissions.contents !== 'write') {
    missing.push('Contents (Read and write)');
  }
  if (permissions.workflows !== 'write') {
    missing.push('Workflows (Read and write)');
  }
  return missing;
}

export function buildDeployArtPayload(params: {
  user: UserProfile;
  sortedYears: number[];
  currentYear: number;
  getArtworkForYear: (year: number) => ArtworkItem | undefined;
  fallbackMatrix: ContributionLevel[][];
  flattenBackground: boolean;
}): ArtConfig {
  const { user, sortedYears, currentYear, getArtworkForYear, fallbackMatrix, flattenBackground } = params;
  const patterns: Record<string, { type: 'rolling' | 'calendar'; matrix: ContributionLevel[][] }> = {};
  let hasGrayscale = false;

  for (const yr of sortedYears) {
    const yearArtwork = getArtworkForYear(yr);
    if (!yearArtwork) {
      continue;
    }
    if (yearArtwork.mode === 'grayscale') {
      hasGrayscale = true;
    }
    patterns[String(yr)] = {
      type: yr === currentYear ? 'rolling' : 'calendar',
      matrix: yearArtwork.matrix
    };
  }

  const primaryMatrix = patterns[String(sortedYears[0])]?.matrix || fallbackMatrix;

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
  const emptyMatrix: ContributionLevel[][] = Array.from({ length: 7 }, () => [0]);
  return {
    authorName: user.login,
    authorEmail: user.noreply_email,
    mode: 'bicolor',
    matrix: emptyMatrix,
    years: [currentYear],
    patterns: {
      [String(currentYear)]: {
        type: 'rolling',
        matrix: emptyMatrix
      }
    },
    flattenBackground: false,
    updatedAt: new Date().toISOString()
  };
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
  const { token, user, repoName, artData, webAppUrl, starSourceRepo = false, callbacks } = params;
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

  const includeRollingSchedule = Object.values(artData.patterns || {}).some(
    (entry) => entry.type === 'rolling'
  );
  const workflowContent = generateRenderWorkflow({
    owner,
    repoName,
    includeRollingSchedule
  });
  const previewSvgContent = generateArtworkPreviewSvg({
    authorName: owner,
    repoName,
    matrix: artData.matrix,
    years: artData.years,
    patterns: artData.patterns,
    webAppUrl
  });
  const readmeContent = generateReadme(artData.matrix, owner, webAppUrl, artData.years, {
    repoName,
    includeRollingSchedule
  });

  const artSha = (await getFile(token, owner, repoName, 'art.json'))?.sha;
  await putFile(
    token,
    owner,
    repoName,
    'art.json',
    JSON.stringify(artData, null, 2),
    'feat(gitstamp): configure contribution art',
    artSha
  );

  const mjsSha = (await getFile(token, owner, repoName, 'scripts/render.mjs'))?.sha;
  await putFile(
    token,
    owner,
    repoName,
    'scripts/render.mjs',
    RENDER_MJS_TEMPLATE,
    'feat(gitstamp): install automation engine',
    mjsSha
  );

  const ymlSha = (await getFile(token, owner, repoName, '.github/workflows/render.yml'))?.sha;
  await putFile(
    token,
    owner,
    repoName,
    '.github/workflows/render.yml',
    workflowContent,
    includeRollingSchedule
      ? 'feat(gitstamp): setup weekly self-centering workflow'
      : 'feat(gitstamp): setup render workflow',
    ymlSha
  );

  const previewSha = (await getFile(token, owner, repoName, 'preview.svg'))?.sha;
  await putFile(
    token,
    owner,
    repoName,
    'preview.svg',
    previewSvgContent,
    'docs(gitstamp): update artwork preview graphic',
    previewSha
  );

  const readmeSha = (await getFile(token, owner, repoName, 'README.md'))?.sha;
  await putFile(
    token,
    owner,
    repoName,
    'README.md',
    readmeContent,
    'docs(gitstamp): update artwork documentation',
    readmeSha
  );

  callbacks.onStep('files', 'success', '2. Engine files committed');

  callbacks.onStep('dispatch', 'running', '3. Dispatching render workflow…');
  if (starSourceRepo) {
    await starRepo(token, 'kbtale', 'gitstamp');
  }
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
  const { token, user, repoName, callbacks } = params;
  const owner = user.login;

  callbacks.onStep('repo', 'running', `1. Verifying GitStamp repository @${owner}/${repoName}…`);
  callbacks.onStep('files', 'pending');
  callbacks.onStep('dispatch', 'pending');

  const repo = await checkRepoExists(token, owner, repoName);
  if (!repo) {
    throw new Error(`Repository @${owner}/${repoName} does not exist yet`);
  }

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
