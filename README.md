<div align="center">

<a href="https://gitstamp.carlosblog.com">
  <img src="./frontend/public/logo.png" width="84" height="84" alt="GitStamp logo" />
</a>

# GitStamp

**Turn pixel text, 316 starter presets, or any logo into living GitHub contribution graph art that stays centered automatically.**

[![Launch GitStamp Studio](https://img.shields.io/badge/Launch-GitStamp%20Studio-26a641?style=for-the-badge&logo=github&logoColor=white)](https://gitstamp.carlosblog.com)
[![Starter Presets](https://img.shields.io/badge/Presets-316%20Built--In-161b22?style=for-the-badge&labelColor=0d1117)](https://gitstamp.carlosblog.com)
[![License](https://img.shields.io/badge/License-GPL--3.0-161b22?style=for-the-badge&labelColor=0d1117)](./LICENSE)

<br />

<a href="https://gitstamp.carlosblog.com">
  <img src="./frontend/public/banner.png" alt="GitStamp contribution graph studio preview" width="100%" />
</a>

</div>

---

## Highlights

| Capability | What It Does |
| --- | --- |
| **5x7 Pixel Text Generator** | Stamp any word, handle, or banner directly onto your contribution grid without needing an image file. |
| **316 Starter Presets** | Browse 8 categories (Icons, Gaming, Nature, Geometry, Dev, Banners, Framed, Space) with instant search and mini-previews. |
| **Smart Image Conversion** | Auto-detects polarity, color distance, Otsu threshold, and K-Means 5-level shading with aspect-aware `1-53` column sizing. |
| **Multi-Year Pixel Studio** | Paint directly on the 53-week graph, blend against real GitHub contributions, flatten background noise, nudge, mirror, undo/redo, and import/export `art.json`. |
| **Isolated Deploy & One-Click Unstamp** | Provisions one dedicated public repo with `art.json`, `preview.svg`, and a self-centering GitHub Actions workflow using `git fast-import`. Delete cleanly anytime with **Unstamp Art**. |

---

## Architecture

```mermaid
flowchart LR
  Studio["GitStamp Studio"] -->|"OAuth PKCE"| Repo["Dedicated Art Repo (art.json)"]
  Repo -->|"Push or weekly Sunday cron"| Actions["GitHub Actions (render.mjs)"]
  Actions -->|"GraphQL quartile calibration"| Import["Orphan branch (git fast-import)"]
  Import -->|"Indexed batch push"| Graph["GitHub Profile Graph"]
  Studio -.->|"One-click Unstamp"| Clean["Delete Art Repo (clean revert)"]
```

- **GraphQL Quartile Calibration:** Reads your real contribution counts before rendering and computes the exact commit count per cell needed to hit GitHub intensity levels `1` through `4`.
- **Smart No-Op & Budget Safety:** Skips rewriting history when the commit plan has not changed, omits weekly cron schedules for static past years, jitters Sunday UTC slots for rolling years, and enforces a safety commit cap.
- **Zero Impact on Real Repos:** All stamped commits live inside one dedicated repository. Your real projects and commit histories are never touched.

---

## Local Development

```bash
npm --prefix frontend install
npm run dev
```

## Verification

```bash
npm run lint
npm run lint:scripts
npm --prefix frontend run typecheck
npm test
npm run build
```

## Environment Variables

Configure these in Vercel (or `.env.local`) for GitHub App PKCE authentication:

| Variable | Description |
| --- | --- |
| `GITHUB_CLIENT_ID` | GitHub App OAuth client ID |
| `GITHUB_CLIENT_SECRET` | GitHub App OAuth client secret |
| `GITHUB_APP_SLUG` | GitHub App URL slug (e.g. `gitstamp-art`) |

## License

GPL-3.0
