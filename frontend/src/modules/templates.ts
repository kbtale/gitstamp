import { ContributionLevel } from '../types';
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

const PRODUCTION_APP_URL = 'https://gitstamp.vercel.app';
const SOURCE_REPO_URL = 'https://github.com/kbtale/gitstamp';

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

export function generateReadme(
  _matrix: ContributionLevel[][],
  authorName: string,
  webAppUrl: string = PRODUCTION_APP_URL,
  years?: number[]
): string {
  const siteUrl = normalizeWebAppUrl(webAppUrl);
  const hasYears = Array.isArray(years) && years.length > 0;
  const yearsPhrase = hasYears ? ` (${years.join(', ')})` : '';
  const yearsClause = hasYears ? ` (${years.join(', ')})` : '';

  return `# GitStamp Contribution Graph Art

This repository powers the custom GitHub contribution graph artwork on **@${authorName}**'s profile${yearsPhrase}, generated and maintained automatically by **[GitStamp](${siteUrl})**.

GitStamp turns pixel text, curated starter presets, or any logo/image into real GitHub contribution graph art in under 15 seconds, with automatic weekly re-centering and one-click removal anytime.

---

## Want to Create Your Own Contribution Graph Art?

**[Click here to launch GitStamp Studio ->](${siteUrl})**

- **Start in seconds (no image needed):** Type any word or handle in crisp 5x7 pixel text, pick from 9 starter presets, or drop in your own PNG, JPG, SVG, or WebP.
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
GitHub's contribution graph displays a rolling 53-week window for the current year and fixed calendar grids for past years. GitStamp stamps your configured matrix across the selected profile years${yearsClause}. Every Sunday at \`01:00 UTC\`, \`.github/workflows/render.yml\` runs automatically to shift the rolling-year dates forward by one week so your artwork stays centered on your profile instead of drifting off the left edge.

### 2. GraphQL Quartile Calibration
Before generating commits, \`scripts/render.mjs\` queries GitHub's GraphQL \`contributionsCollection\` API to read the profile's actual contribution counts and quartile thresholds. It computes the exact number of commits needed per cell to hit each green intensity level (\`1\` to \`4\`) accurately without unnecessarily inflating commit counts, and optionally flattens background noise outside the artwork region.

### 3. Clean Orphan History with \`git fast-import\`
Instead of appending commits forever or rewriting any of your real repositories, the renderer creates a fresh orphan branch in a single high-speed \`git fast-import\` stream, replaces the default branch in this dedicated repo, and cleans up. Repository size stays minimal and clone time stays instant.

### 4. Repository Files

| File | Purpose |
| --- | --- |
| \`art.json\` | Stores your 7-row pixel matrix, assigned years, shading mode, and author metadata. |
| \`scripts/render.mjs\` | Zero-dependency Node.js renderer that calibrates quartiles and streams commits via \`git fast-import\`. |
| \`.github/workflows/render.yml\` | Scheduled Sunday cron + manual \`workflow_dispatch\` runner that keeps the graph synced. |
| \`README.md\` | Project overview and documentation for this art repository. |

### 5. Updating or Removing Your Art
Open **[GitStamp Studio](${siteUrl})**, sign in with GitHub to load your existing \`art.json\`, and edit or redeploy anytime. To remove all stamped commits from your contribution graph, click **Unstamp Art** in the Deploy panel (or delete this repository on GitHub).
`;
}
