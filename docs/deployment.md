# GitHub Pages Deployment

The application deploys automatically to GitHub Pages via `.github/workflows/deploy-pages.yml` on every push to `main` (and via manual `workflow_dispatch`).

- **Production URL**: https://ddastoor.github.io/githubissuetracker/
- **Base Path**: `/githubissuetracker/` (configured via `VITE_BASE_PATH=/githubissuetracker/` during production builds)

## How SPA Routing Works on GitHub Pages

GitHub Pages serves static files under `/githubissuetracker/` and returns HTTP 404 for unknown nested paths. To ensure hard refreshes and shared links never break:
- The SPA uses `HashRouter` (`https://ddastoor.github.io/githubissuetracker/#/repos/owner/repo/issues/42`).
- All public assets (`./favicon.svg`, `./manifest.webmanifest`, `./icons/*`, `./sw.js`, `./version.json`) use relative paths resolved cleanly against the configured base path.

## Local Base-Path Verification

Before pushing or releasing, you can test the exact GitHub Pages subpath locally:

```bash
export PATH="$HOME/.local/bin:$PATH"
VITE_BASE_PATH=/githubissuetracker/ npm run build
npm run verify:version
VITE_BASE_PATH=/githubissuetracker/ npm run test:smoke
```

## Enabling GitHub Pages (GitHub Actions Source)

GitHub Pages is configured to deploy from **GitHub Actions** (`build_type: workflow`):

```bash
gh api -X POST repos/ddastoor/githubissuetracker/pages -f build_type=workflow
```

## Post-Deployment Verification Checklist

1. Confirm the `Deploy to GitHub Pages` Actions workflow succeeded on the target commit (note: `ddastoor/githubissuetracker` uses Git's SHA-256 object format, so the workflow uses native `git clone` rather than `actions/checkout@v4`'s SHA-1-initialized fetch).
2. Fetch `https://ddastoor.github.io/githubissuetracker/version.json` and confirm `"version"` matches the latest GitHub Release tag (`vX.Y.Z`).
3. Load `https://ddastoor.github.io/githubissuetracker/` and refresh a nested route (`#/settings`) in headless Chromium confirming zero console errors, zero 404 assets, and matching `window.__APP_VERSION__`.
