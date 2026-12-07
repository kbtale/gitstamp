import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const MAX_TOTAL_COMMITS = 10000;

const LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4
};

const CALENDAR_FIELDS = 'contributionCalendar { weeks { contributionDays { date contributionCount contributionLevel } } }';

export function isRenderPlanUnchanged(commitsByDate, ownCommitsByDate) {
  const planned = commitsByDate.filter((item) => item && item.count > 0);
  if (planned.length !== ownCommitsByDate.size) return false;
  return planned.every((item) => ownCommitsByDate.get(item.dateStr) === item.count);
}

export function validateCommitBudget(commitsByDate, maxCommits = MAX_TOTAL_COMMITS) {
  const total = commitsByDate.reduce((sum, item) => sum + Math.max(0, item.count || 0), 0);
  if (total > maxCommits) {
    throw new Error(
      `Planned render requires ${total} commits, which exceeds the safety limit of ${maxCommits}. Disable "Flatten background activity" or target fewer or quieter years, then redeploy.`
    );
  }
  return total;
}

export function runGit(args, env = {}, input) {
  const result = spawnSync('git', args, {
    input,
    stdio: input !== undefined ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
    encoding: 'utf8'
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`git ${args[0]} failed: ${(result.stderr || '').trim() || 'unknown error'}`);
  }
  return result.stdout || '';
}

export function sanitizeGitIdentity(value, fieldName) {
  if (typeof value !== 'string') throw new Error(`Invalid ${fieldName}`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('-') || /[\r\n<>]/.test(trimmed)) {
    throw new Error(`Invalid ${fieldName}`);
  }
  return trimmed;
}

export function formatDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildCalendarQuery(login, from, to) {
  if (from && to) {
    return {
      query: `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) { contributionsCollection(from: $from, to: $to) { ${CALENDAR_FIELDS} } } }`,
      variables: { login, from, to }
    };
  }
  return {
    query: `query($login: String!) { user(login: $login) { contributionsCollection { ${CALENDAR_FIELDS} } } }`,
    variables: { login }
  };
}

export async function fetchContributionCalendar(token, login, from, to) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'GitStamp-Renderer'
    },
    body: JSON.stringify(buildCalendarQuery(login, from, to))
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`GraphQL query failed with status ${res.status}: ${errorText}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const calendar = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar) throw new Error(`Could not load contribution calendar for user ${login}`);
  return calendar;
}

export async function fetchContributionCalendarSafe(token, login, from, to) {
  try {
    return await fetchContributionCalendar(token, login, from, to);
  } catch (err) {
    console.warn(`Warning: ${err instanceof Error ? err.message : String(err)}. Falling back to default thresholds.`);
    return { weeks: [] };
  }
}

export function parseOwnCommitsByDate(gitLogOutput) {
  const counts = new Map();
  for (const rawLine of (gitLogOutput || '').split(/\r?\n/)) {
    const dateStr = rawLine.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      counts.set(dateStr, (counts.get(dateStr) || 0) + 1);
    }
  }
  return counts;
}

export function buildPushPlan(commitShas, batchSize = 500) {
  if (!Array.isArray(commitShas) || commitShas.length === 0) return [];
  const size = Math.max(1, Math.floor(batchSize));
  const plan = [];
  for (let i = size - 1; i < commitShas.length; i += size) {
    plan.push({ sha: commitShas[i], force: plan.length === 0 });
  }
  const lastSha = commitShas[commitShas.length - 1];
  if (plan.length === 0 || plan[plan.length - 1].sha !== lastSha) {
    plan.push({ sha: lastSha, force: plan.length === 0 });
  }
  return plan;
}

function recordDayStat(day, ownCommitsByDate, state) {
  const ownCount = ownCommitsByDate.get(day.date) || 0;
  const externalCount = Math.max(0, day.contributionCount - ownCount);
  state.existingMap.set(day.date, externalCount);
  if (externalCount > 0) state.activeCounts.push(externalCount);
  const lvl = LEVEL_MAP[day.contributionLevel];
  if (ownCount === 0 && lvl >= 1 && lvl <= 4 && externalCount < state.minCounts[lvl]) {
    state.minCounts[lvl] = externalCount;
  }
}

function collectCalendarStats(calendar, ownCommitsByDate) {
  const state = {
    existingMap: new Map(),
    minCounts: { 1: Infinity, 2: Infinity, 3: Infinity, 4: Infinity },
    activeCounts: []
  };
  for (const week of calendar.weeks || []) {
    for (const day of week.contributionDays || []) {
      recordDayStat(day, ownCommitsByDate, state);
    }
  }
  return state;
}

function computeFlattenedThresholds(activeCounts) {
  const sorted = activeCounts.toSorted((a, b) => a - b);
  let q = 2;
  if (sorted.length > 0) {
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    q = Math.max(4, Math.min(50, sorted[idx] + 2));
  }
  return { 0: 0, 1: 1, 2: q, 3: 2 * q, 4: 3 * q };
}

function computeNaturalThresholds(minCounts) {
  const q1 = Math.max(1, Number.isFinite(minCounts[1]) ? minCounts[1] : 1);
  const q2 = Math.max(q1 + 1, Number.isFinite(minCounts[2]) ? minCounts[2] : Math.max(2, q1 + 1));
  const q3 = Math.max(q2 + 1, Number.isFinite(minCounts[3]) ? minCounts[3] : Math.max(3, q2 + 1));
  const q4 = Math.max(q3 + 1, Number.isFinite(minCounts[4]) ? minCounts[4] : Math.max(5, q3 + 2));
  return { 0: 0, 1: q1, 2: q2, 3: q3, 4: q4 };
}

export function determineQuartileThresholds(
  calendar,
  flattenBackground = true,
  ownCommitsByDate = new Map()
) {
  const { existingMap, minCounts, activeCounts } = collectCalendarStats(calendar, ownCommitsByDate);
  const thresholds = flattenBackground
    ? computeFlattenedThresholds(activeCounts)
    : computeNaturalThresholds(minCounts);
  return { existingMap, thresholds };
}

function planCellCommit(params, r) {
  const { year, isRolling, yearMatrix, col0Sunday, graphCol, c, existingMap, thresholds, processedDates } = params;
  const level = yearMatrix[r]?.[c] || 0;
  if (level === 0) return null;

  const cellDate = new Date(col0Sunday.getTime() + (graphCol * 7 + r) * 86400000);
  if (!isRolling && cellDate.getUTCFullYear() !== year) return null;

  const dateStr = formatDate(cellDate);
  if (processedDates.has(dateStr)) return null;
  processedDates.add(dateStr);

  const count = Math.max(0, (thresholds[level] || level) - (existingMap.get(dateStr) || 0));
  return count > 0 ? { dateStr, count } : null;
}

function collectColumnCommits(params) {
  const commits = [];
  for (let r = 0; r < 7; r++) {
    const entry = planCellCommit(params, r);
    if (entry) commits.push(entry);
  }
  return commits;
}

export function buildYearCommits({
  year,
  isRolling,
  yearMatrix,
  col0Sunday,
  totalCols,
  existingMap,
  thresholds,
  processedDates
}) {
  const commits = [];
  const matrixWidth = yearMatrix[0]?.length || 0;
  if (matrixWidth === 0 || matrixWidth > totalCols) return commits;

  const startCol = Math.floor((totalCols - matrixWidth) / 2);
  for (let c = 0; c < matrixWidth; c++) {
    const graphCol = startCol + c;
    if (graphCol < 0 || graphCol >= totalCols) continue;
    commits.push(
      ...collectColumnCommits({
        year,
        isRolling,
        yearMatrix,
        col0Sunday,
        graphCol,
        c,
        existingMap,
        thresholds,
        processedDates
      })
    );
  }
  return commits;
}

function resolveYearGrid(yr, isRolling, currentSunday) {
  if (isRolling) {
    return {
      col0Sunday: new Date(currentSunday.getTime() - 52 * 7 * 86400000),
      totalCols: 53,
      from: undefined,
      to: undefined
    };
  }
  const jan1Day = new Date(Date.UTC(yr, 0, 1)).getUTCDay();
  const col0Sunday = new Date(Date.UTC(yr, 0, 1 - jan1Day));
  const dec31 = new Date(Date.UTC(yr, 11, 31));
  const totalDays = Math.floor((dec31.getTime() - col0Sunday.getTime()) / 86400000) + 1;
  return {
    col0Sunday,
    totalCols: Math.ceil(totalDays / 7),
    from: `${yr}-01-01T00:00:00Z`,
    to: `${yr}-12-31T23:59:59Z`
  };
}

function readOwnCommitHistory() {
  try {
    return parseOwnCommitsByDate(runGit(['log', '--grep=^art: render$', '--format=%ad', '--date=short']));
  } catch {
    return new Map();
  }
}

function buildYearSpec(art, yr, currentYear, currentSunday) {
  const yearPattern = art.patterns?.[String(yr)];
  const yearMatrix = Array.isArray(yearPattern?.matrix) ? yearPattern.matrix : art.matrix;
  const isRolling = yearPattern?.type === 'rolling' || (yr === currentYear && !yearPattern);
  return { yr, yearMatrix, isRolling, grid: resolveYearGrid(yr, isRolling, currentSunday) };
}

async function planCommitsAcrossYears({ art, token, targetLogin, currentYear, currentSunday, ownCommitsByDate }) {
  const rawYears = Array.isArray(art.years) && art.years.length > 0 ? art.years : [currentYear];
  const specs = rawYears
    .map(Number)
    .filter(Number.isFinite)
    .map((yr) => buildYearSpec(art, yr, currentYear, currentSunday));

  const calendars = await Promise.all(
    specs.map((spec) => fetchContributionCalendarSafe(token, targetLogin, spec.grid.from, spec.grid.to))
  );

  const flattenBg = art.flattenBackground !== false;
  const commitsByDate = [];
  const processedDates = new Set();

  specs.forEach((spec, idx) => {
    const { existingMap, thresholds } = determineQuartileThresholds(calendars[idx], flattenBg, ownCommitsByDate);
    commitsByDate.push(
      ...buildYearCommits({
        year: spec.yr,
        isRolling: spec.isRolling,
        yearMatrix: spec.yearMatrix,
        col0Sunday: spec.grid.col0Sunday,
        totalCols: spec.grid.totalCols,
        existingMap,
        thresholds,
        processedDates
      })
    );
  });

  return commitsByDate.toSorted((a, b) => a.dateStr.localeCompare(b.dateStr));
}

function streamCommitsToBranch(commitsByDate, authorName, authorEmail) {
  if (commitsByDate.length === 0) return;
  const baseSha = runGit(['rev-parse', 'HEAD']).trim();
  const chunks = [];
  let markId = 1;

  for (const item of commitsByDate) {
    const unixTimestamp = Math.floor(new Date(`${item.dateStr}T12:00:00Z`).getTime() / 1000);
    const authorHeader = `${authorName} <${authorEmail}> ${unixTimestamp} +0000`;
    for (let i = 0; i < item.count; i++) {
      const fromLine = markId === 1 ? `from ${baseSha}\n` : '';
      chunks.push(
        `commit refs/heads/temp-render\nmark :${markId}\nauthor ${authorHeader}\ncommitter ${authorHeader}\ndata 11\nart: render\n${fromLine}\n`
      );
      markId++;
    }
  }

  runGit(['fast-import', '--quiet'], {}, chunks.join(''));
  runGit(['reset', '--hard', 'refs/heads/temp-render']);
}

function pushMainInBatches() {
  const commitShas = runGit(['rev-list', '--reverse', 'main'])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const pushPlan = buildPushPlan(commitShas, 500);
  if (pushPlan.length === 0) {
    runGit(['push', '-f', 'origin', 'main']);
    return;
  }
  for (const step of pushPlan) {
    const args = step.force
      ? ['push', '-f', 'origin', `${step.sha}:refs/heads/main`]
      : ['push', 'origin', `${step.sha}:refs/heads/main`];
    runGit(args);
  }
}

export async function main() {
  const art = JSON.parse(readFileSync('art.json', 'utf8'));
  if (!Array.isArray(art.matrix)) throw new Error('Invalid art.json specification');

  const authorName = sanitizeGitIdentity(art.authorName, 'authorName');
  const authorEmail = sanitizeGitIdentity(art.authorEmail, 'authorEmail');
  const targetLogin = sanitizeGitIdentity(process.env.GITHUB_REPOSITORY_OWNER || authorName, 'targetLogin');
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN environment variable is required');

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentSunday = new Date(Date.UTC(currentYear, now.getUTCMonth(), now.getUTCDate() - now.getUTCDay()));
  const ownCommitsByDate = readOwnCommitHistory();

  const commitsByDate = await planCommitsAcrossYears({
    art,
    token,
    targetLogin,
    currentYear,
    currentSunday,
    ownCommitsByDate
  });
  validateCommitBudget(commitsByDate);

  if (isRenderPlanUnchanged(commitsByDate, ownCommitsByDate)) {
    console.log('GitStamp: commit plan unchanged; skipping history rewrite and force-push.');
    return;
  }

  runGit(['config', 'user.name', authorName]);
  runGit(['config', 'user.email', authorEmail]);
  runGit(['checkout', '--orphan', 'temp-render']);
  runGit(['reset']);
  runGit(['add', '-A']);
  runGit(['commit', '-m', 'chore(gitstamp): base sync']);

  streamCommitsToBranch(commitsByDate, authorName, authorEmail);
  runGit(['branch', '-M', 'main']);
  pushMainInBatches();
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectExecution) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
