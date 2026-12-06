import { ArtConfig, ContributionLevel } from '../types';
import renderMjsRaw from '../../../templates/render.mjs?raw';
import renderYmlRaw from '../../../templates/render.yml?raw';

export const RENDER_YML_TEMPLATE = renderYmlRaw;

export const RENDER_MJS_TEMPLATE = renderMjsRaw;

export function computeJitteredSundayCron(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const minute = hash % 60;
  const hour = Math.floor(hash / 60) % 24;
  return `${minute} ${hour} * * 0`;
}

export function generateRenderWorkflow(params: {
  owner: string;
  repoName: string;
  includeRollingSchedule: boolean;
}): string {
  const { owner, repoName, includeRollingSchedule } = params;
  const scheduleBlock = includeRollingSchedule
    ? `  schedule:\n    - cron: '${computeJitteredSundayCron(`${owner.toLowerCase()}/${repoName.toLowerCase()}`)}'\n`
    : '';

  return `name: GitStamp Render

on:
${scheduleBlock}  push:
    paths:
      - 'art.json'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  render:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: 20

      - env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
        run: node scripts/render.mjs
`;
}

const PRODUCTION_APP_URL = 'https://gitstamp.carlosblog.com';
const SOURCE_REPO_URL = 'https://github.com/kbtale/gitstamp';

const LEVEL_FILLS: Record<ContributionLevel, string> = {
  0: '#161b22',
  1: '#0e4429',
  2: '#006d32',
  3: '#26a641',
  4: '#39d353'
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeBadgePart(value: string): string {
  return encodeURIComponent(value.replace(/-/g, '--').replace(/_/g, '__'));
}

function normalizeWebAppUrl(rawUrl?: string): string {
  if (!rawUrl) {
    return PRODUCTION_APP_URL;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return PRODUCTION_APP_URL;
    }
    return parsed.origin;
  } catch {
    return PRODUCTION_APP_URL;
  }
}

export interface ReadmeMetadata {
  repoName?: string;
  includeRollingSchedule?: boolean;
}

export interface PreviewSvgParams {
  authorName: string;
  repoName?: string;
  matrix: ContributionLevel[][];
  years?: number[];
  patterns?: ArtConfig['patterns'];
  webAppUrl?: string;
}

export function generateArtworkPreviewSvg(params: PreviewSvgParams): string {
  const { authorName, matrix, years, patterns, webAppUrl } = params;
  const siteUrl = normalizeWebAppUrl(webAppUrl);
  const hostLabel = siteUrl.replace(/^https?:\/\//, '');
  const repoLabel = params.repoName?.trim() || 'gitstamp-art';
  const safeHandle = escapeXml(`@${authorName}/${repoLabel}`);

  interface PanelEntry {
    label: string;
    matrix: ContributionLevel[][];
  }

  const panels: PanelEntry[] = [];
  if (patterns && Object.keys(patterns).length > 0) {
    const orderedYears =
      Array.isArray(years) && years.length > 0
        ? years
        : Object.keys(patterns)
            .map(Number)
            .filter((n) => Number.isFinite(n))
            .sort((a, b) => b - a);
    const grouped = new Map<string, { matrix: ContributionLevel[][]; labels: string[] }>();
    for (const yr of orderedYears) {
      const entry = patterns[String(yr)];
      if (!entry || !Array.isArray(entry.matrix) || entry.matrix.length !== 7) {
        continue;
      }
      const key = JSON.stringify(entry.matrix);
      const tag = entry.type === 'rolling' ? `${yr} Rolling` : String(yr);
      const existing = grouped.get(key);
      if (existing) {
        existing.labels.push(tag);
      } else {
        grouped.set(key, { matrix: entry.matrix, labels: [tag] });
      }
    }
    for (const group of Array.from(grouped.values()).slice(0, 3)) {
      panels.push({
        label: group.labels.join(', '),
        matrix: group.matrix
      });
    }
  }

  if (panels.length === 0) {
    const fallbackLabel =
      Array.isArray(years) && years.length > 0 ? years.join(', ') : 'Rolling Year';
    panels.push({
      label: fallbackLabel,
      matrix
    });
  }

  const svgWidth = 920;
  const headerH = 74;
  const panelH = 148;
  const footerH = 44;
  const svgHeight = headerH + panels.length * panelH + footerH;

  const cellSize = 12;
  const cellGap = 3;
  const step = cellSize + cellGap;
  const gridW = 53 * step - cellGap;
  const gridX = Math.round((svgWidth - gridW) / 2) + 12;

  let totalActiveCells = 0;
  const panelMarkup: string[] = [];

  panels.forEach((panel, idx) => {
    const topY = headerH + idx * panelH;
    const gridY = topY + 34;
    const artW = panel.matrix[0]?.length || 0;
    const startCol = Math.floor((53 - artW) / 2);
    let panelActive = 0;

    const rects: string[] = [];
    for (let c = 0; c < 53; c++) {
      const artC = c - startCol;
      for (let r = 0; r < 7; r++) {
        const lvl: ContributionLevel =
          artC >= 0 && artC < artW ? ((panel.matrix[r]?.[artC] || 0) as ContributionLevel) : 0;
        if (lvl > 0) {
          panelActive++;
        }
        const x = gridX + c * step;
        const y = gridY + r * step;
        const fill = LEVEL_FILLS[lvl] || LEVEL_FILLS[0];
        const stroke = lvl > 0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.03)';
        rects.push(
          `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2.6" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/>`
        );
      }
    }
    totalActiveCells += panelActive;

    const dayLabels = [
      { r: 1, label: 'Mon' },
      { r: 3, label: 'Wed' },
      { r: 5, label: 'Fri' }
    ]
      .map(
        (d) =>
          `<text x="${gridX - 10}" y="${gridY + d.r * step + 9.5}" text-anchor="end" fill="#7d8590" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="9.5">${d.label}</text>`
      )
      .join('');

    const divider =
      idx > 0
        ? `<line x1="36" y1="${topY}" x2="${svgWidth - 36}" y2="${topY}" stroke="#21262d" stroke-width="1"/>`
        : '';

    panelMarkup.push(
      `${divider}` +
        `<text x="${gridX}" y="${topY + 21}" fill="#e6edf3" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="11.5" font-weight="600">${escapeXml(panel.label)}</text>` +
        `<text x="${gridX + gridW}" y="${topY + 21}" text-anchor="end" fill="#8b949e" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="11">7 x ${artW} · ${panelActive} active cells</text>` +
        `${dayLabels}${rects.join('')}`
    );
  });

  const footerY = svgHeight - 17;
  const legendStartX = gridX + gridW - 126;
  const legendSwatches = ([0, 1, 2, 3, 4] as ContributionLevel[])
    .map(
      (lvl, idx) =>
        `<rect x="${legendStartX + 30 + idx * 14}" y="${footerY - 9}" width="10" height="10" rx="2" fill="${LEVEL_FILLS[lvl]}"/>`
    )
    .join('');

  return `<svg width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="gitstampGlow" cx="50%" cy="50%" r="55%">
      <stop offset="0%" stop-color="#39d353" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#0d1117" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="1" y="1" width="${svgWidth - 2}" height="${svgHeight - 2}" rx="14" fill="#0d1117" stroke="#30363d" stroke-width="1.5"/>
  <rect x="1" y="1" width="${svgWidth - 2}" height="${svgHeight - 2}" rx="14" fill="url(#gitstampGlow)"/>
  <g transform="translate(36, 18)">
    <rect x="0.9" y="0.9" width="34.2" height="34.2" rx="7.5" fill="#0d1117" stroke="rgba(57,211,83,0.48)" stroke-width="1.8"/>
    <rect x="6.5" y="6.5" width="9.4" height="9.4" rx="2.1" fill="#39d353"/>
    <rect x="20.1" y="6.5" width="9.4" height="9.4" rx="2.1" fill="#39d353"/>
    <rect x="6.5" y="20.1" width="9.4" height="9.4" rx="2.1" fill="#39d353"/>
    <rect x="20.1" y="20.1" width="9.4" height="9.4" rx="2.1" fill="#0e4429"/>
  </g>
  <text x="84" y="34" fill="#f0f6fc" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif" font-size="16" font-weight="700">${safeHandle}</text>
  <text x="84" y="51" fill="#8b949e" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif" font-size="11.5">GitHub contribution graph art rendered by GitStamp</text>
  <rect x="${svgWidth - 224}" y="20" width="188" height="28" rx="14" fill="#121d17" stroke="#26a641" stroke-opacity="0.55" stroke-width="1"/>
  <circle cx="${svgWidth - 208}" cy="34" r="3.5" fill="#39d353"/>
  <text x="${svgWidth - 198}" y="37.8" fill="#e6edf3" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="11" font-weight="600">${escapeXml(hostLabel)}</text>
  <line x1="36" y1="68" x2="${svgWidth - 36}" y2="68" stroke="#21262d" stroke-width="1"/>
  ${panelMarkup.join('\n  ')}
  <line x1="36" y1="${svgHeight - footerH}" x2="${svgWidth - 36}" y2="${svgHeight - footerH}" stroke="#21262d" stroke-width="1"/>
  <text x="${gridX}" y="${footerY}" fill="#8b949e" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="10.5">${totalActiveCells} active cells stamped · ${panels.length} ${panels.length === 1 ? 'design' : 'designs'}</text>
  <text x="${legendStartX}" y="${footerY}" fill="#7d8590" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="10">Less</text>
  ${legendSwatches}
  <text x="${legendStartX + 104}" y="${footerY}" fill="#7d8590" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="10">More</text>
</svg>
`;
}

export function generateReadme(
  matrix: ContributionLevel[][],
  authorName: string,
  webAppUrl: string = PRODUCTION_APP_URL,
  years?: number[],
  metadata?: ReadmeMetadata
): string {
  const siteUrl = normalizeWebAppUrl(webAppUrl);
  const logoUrl = `${siteUrl}/logo.png`;
  const hasYears = Array.isArray(years) && years.length > 0;
  const yearsPhrase = hasYears ? ` (${years.join(', ')})` : '';
  const yearsClause = hasYears ? ` (${years.join(', ')})` : '';
  const repoLabel = metadata?.repoName?.trim() || 'gitstamp-art';
  const gridWidth = matrix[0]?.length || 0;
  let activeCells = 0;
  for (const row of matrix) {
    for (const cell of row) {
      if (cell > 0) {
        activeCells++;
      }
    }
  }
  const hasRollingSchedule = metadata?.includeRollingSchedule !== false;
  const scheduleSummary = hasRollingSchedule
    ? 'Weekly Sunday auto-centering (jittered UTC slot)'
    : 'Static calendar-year render (manual dispatch only)';
  const scheduleBadgeValue = hasRollingSchedule ? 'Weekly Auto-Center' : 'Static Calendar';
  const scheduleHowItWorks = hasRollingSchedule
    ? 'Every Sunday at a jittered UTC slot, `.github/workflows/render.yml` checks if the rolling-year dates shifted and only updates history when needed so your artwork stays centered instead of drifting off the left edge.'
    : 'Because only past calendar years are configured, `.github/workflows/render.yml` runs on `art.json` updates or manual `workflow_dispatch` without running unnecessary weekly cron jobs.';

  const profileBadge = `https://img.shields.io/badge/Profile-${encodeBadgePart(`@${authorName}`)}-0d1117?style=for-the-badge&logo=github&logoColor=39d353`;
  const gridBadge = `https://img.shields.io/badge/Grid-${encodeBadgePart(`7 x ${gridWidth}`)}-161b22?style=for-the-badge&labelColor=0d1117`;
  const scheduleBadge = `https://img.shields.io/badge/Sync-${encodeBadgePart(scheduleBadgeValue)}-161b22?style=for-the-badge&labelColor=0d1117`;
  const launchBadge = `https://img.shields.io/badge/Launch-GitStamp%20Studio-26a641?style=for-the-badge&logo=github&logoColor=white`;
  const starBadge = `https://img.shields.io/badge/Star-kbtale%2Fgitstamp-161b22?style=for-the-badge&logo=github&logoColor=39d353`;

  return `<div align="center">

<a href="${siteUrl}">
  <img src="${logoUrl}" width="72" height="72" alt="GitStamp logo" />
</a>

# ${repoLabel}

**GitHub contribution graph art for [@${authorName}](https://github.com/${authorName})${yearsPhrase}, maintained by [GitStamp](${siteUrl}).**

[![Profile](${profileBadge})](https://github.com/${authorName})
[![Grid](${gridBadge})](${siteUrl})
[![Sync](${scheduleBadge})](${siteUrl})

<br />

<a href="${siteUrl}">
  <img src="./preview.svg" alt="${repoLabel} contribution graph preview" width="100%" />
</a>

<br />

[![Launch GitStamp Studio](${launchBadge})](${siteUrl})
[![Star kbtale/gitstamp](${starBadge})](${SOURCE_REPO_URL})

</div>

---

| Setting | Value |
| --- | --- |
| **Profile** | \`@${authorName}\` |
| **Grid Dimensions** | \`7 x ${gridWidth}\` (${activeCells} active cells) |
| **Target Years** | ${hasYears ? years!.join(', ') : 'Current rolling year'} |
| **Sync Schedule** | ${scheduleSummary} |

---

## Want to Create Your Own Contribution Graph Art?

**[Click here to launch GitStamp Studio ->](${siteUrl})**

- **Start in seconds (no image needed):** Type any word or handle in crisp 5x7 pixel text, pick from 300+ starter presets, or drop in your own PNG, JPG, SVG, or WebP.
- **Live profile preview:** Preview how your artwork blends with your real GitHub contributions before deploying.
- **Multi-year stamping:** Assign different designs to past calendar years while keeping the current rolling year centered automatically.
- **Safe and reversible:** Only this dedicated art repository is touched. Click **Unstamp Art** in GitStamp (or delete this repo) anytime to clear stamped commits completely.

Enjoying GitStamp? **[Star kbtale/gitstamp on GitHub](${SOURCE_REPO_URL})** to support the project.

---

## Or Tell Your AI Agent to Do It

Copy and paste this prompt into your AI coding agent:

\`\`\`text
Open ${siteUrl} and help me create custom GitHub contribution graph art for my profile using GitStamp. Walk me through designing a crisp pixel text banner, choosing a starter preset, or converting my logo, previewing it against my real contribution graph, and deploying it to my GitHub account.
\`\`\`

---

## How It Works

### 1. Multi-Year & Weekly Self-Centering
GitHub's contribution graph displays a rolling 53-week window for the current year and fixed calendar grids for past years. GitStamp stamps your configured matrix across the selected profile years${yearsClause}. ${scheduleHowItWorks}

### 2. GraphQL Quartile Calibration
Before generating commits, \`scripts/render.mjs\` queries GitHub's GraphQL \`contributionsCollection\` API to read the profile's actual contribution counts and quartile thresholds. It computes the exact number of commits needed per cell to hit each green intensity level (\`1\` to \`4\`) accurately, skips rewriting history when nothing changed, and enforces a safety commit ceiling.

### 3. Clean Orphan History with \`git fast-import\`
Instead of appending commits forever or rewriting any of your real repositories, the renderer creates a fresh orphan branch in a single high-speed \`git fast-import\` stream, pushes in indexed batches, and replaces only this dedicated repo's default branch. Repository size stays minimal and clone time stays instant.

### 4. Repository Files

| File | Purpose |
| --- | --- |
| \`art.json\` | Stores your 7-row pixel matrix, assigned years, shading mode, and author metadata. |
| \`preview.svg\` | Vector snapshot of your stamped GitHub contribution graph artwork. |
| \`scripts/render.mjs\` | Zero-dependency Node.js renderer that calibrates quartiles and streams commits via \`git fast-import\`. |
| \`.github/workflows/render.yml\` | GitHub Actions runner that keeps the graph synced on updates or weekly schedule. |
| \`README.md\` | Visual summary and documentation for this repository. |

### 5. Updating or Removing Your Art
Open **[GitStamp Studio](${siteUrl})**, sign in with GitHub to load your existing \`art.json\`, and edit or redeploy anytime. To remove all stamped commits from your contribution graph, click **Unstamp Art** in the Deploy panel (or delete this repository on GitHub).
`;
}
