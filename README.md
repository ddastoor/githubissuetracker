# GitHub Issue Tracker

A fast, clean, mobile-first personal front end for **GitHub Issues** across personal and organization repositories, hosted as a zero-backend static Single Page Application (SPA) on GitHub Pages.

- **Live Deployment**: https://ddastoor.github.io/githubissuetracker/
- **Releases**: https://github.com/ddastoor/githubissuetracker/releases

## Key Features

- **100% Static SPA on GitHub Pages**: Runs entirely in the browser and talks directly to the GitHub REST API (`api.github.com`) and optional Google Drive App Data API (`googleapis.com`) with no custom backend or server-side database.
- **Google Account Cloud Sync & Optional AES-256-GCM Vault**: Sign in with Google via Google Identity Services (GIS) to sync your GitHub PAT, appearance/repository settings, and text-only drafts across PC and Android Chrome inside your private Google Drive `appDataFolder`, with optional client-side Web Crypto `PBKDF2-SHA-256` (600,000 iterations) + `AES-256-GCM` passphrase encryption.
- **Personal Access Token (PAT) Authentication**: Supports fine-grained and classic PATs (either backed up via Google Sync or standalone local-only login) with guided minimum-permission setup, live validation, explicit `sessionStorage` vs `localStorage` persistence choice, expired/revoked token handling, and clean logout.
- **Personal & Organization Repositories**: Paginated retrieval across owned, collaborator, and organization repositories with instant search, filters (`All`, `Favourites`, `Recent`, `Personal`, `Orgs`, `Private`), default repository, and 1-tap quick repo switching.
- **Comprehensive Issue Management**:
  - Open / Closed / All filtering, debounced title & direct `#number` search, label & assignee filters, created/updated sorting, pagination, and automatic pull-request exclusion.
  - Sanitized GFM Markdown rendering (`marked` + strict `DOMPurify` whitelist) with authenticated private-repo image resolution.
  - Quick mobile-first Issue Composer with Jira-style native GitHub **Issue Type** dropdown (`GET /repos/{owner}/{repo}/issue-types` for personal & organization repos), coding-agent-friendly built-in templates (`Bug Report`, `Feature Request`, `Improvement`, `General Task`), and automatic `.github/ISSUE_TEMPLATE` (`.md` & `.yml` Issue Forms) discovery.
  - Inline issue editing with remote edit conflict detection (`updated_at` check), close/reopen, label/assignee/milestone management, and comment creation/editing.
- **Android APK & Screenshot Share Sheet**: Native Capacitor 7 Android APK (`io.github.ddastoor.issuetracker`) attached to every GitHub Release plus Chrome PWA Web Share Target — share 1 or multiple screenshots/files from any Android app straight into a **New Issue**, **Add Comment**, or **Append to Issue Description** (1-tap upload or Open in Editor) with repository selection. See [docs/android.md](docs/android.md).
- **WYSIWYG Rich Text Editor & Clipboard Image Paste**: Edit descriptions and comments directly in rendered rich-text mode (powered by Tiptap v3 + official GFM Markdown serialization) with Select All / multi-line delete, Bold, Italic, Underline (`<u>`), Strikethrough, Headings, Lists, interactive Checklists, Undo/Redo, optional Markdown view toggle, and Jira-style clipboard image paste (`Ctrl+V` / Android clipboard) + drag-and-drop alongside gallery & camera (`capture="environment"`) uploads via the GitHub Contents API.
- **Local Drafts (IndexedDB)**: Automatic 600ms debounced autosave and manual save for multiple drafts (preserving pending image blobs across refreshes/browser kills), duplicate-submission lock, and clear visual distinction from published GitHub issues.
- **Themes, Global Font Scaling & Density**: Light / Dark / System themes (zero flicker pre-paint), four coherent `rem`-scaled font sizes (`Small` 14px, `Default` 16px, `Large` 18px, `Extra Large` 20px), Comfortable / Compact density, and WCAG 2.1 AA accessibility verified with `axe-core`.
- **Installable PWA**: Web app manifest with `New Issue` / `Drafts` launcher shortcuts and an app-shell-only Service Worker that never caches auth tokens or GitHub API responses.

## Local Development

```bash
export PATH="$HOME/.local/bin:$PATH"
npm install
npm run dev
```

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server |
| `npm run build` | Type-check and build production bundle (`dist/`) |
| `npm run preview` | Preview production bundle locally (`127.0.0.1:4173`) |
| `npm run typecheck` | Run strict TypeScript project-reference check |
| `npm run test` | Run Vitest unit tests |
| `npm run test:coverage` | Run Vitest unit tests with V8 coverage report |
| `npm run test:integration` | Run mocked multi-module integration tests |
| `npm run test:smoke` | Run headless Chromium browser smoke test |
| `npm run test:e2e` | Run all mocked Playwright E2E, 8-viewport responsive, and `axe-core` accessibility tests |
| `npm run test:all` | Run typecheck, unit, integration, build, and mocked E2E tests |
| `npm run test:github` | Run opt-in live GitHub E2E tests (requires `GITHUB_TEST_TOKEN` & `GITHUB_TEST_REPO`) |
| `npm run verify:version` | Verify built `dist/version.json` and `dist/manifest.webmanifest` match `package.json` |
| `npm run release` | Automated direct-to-`main` release & GitHub Release workflow |

## Documentation

- [Architecture Overview](docs/architecture.md)
- [Authentication & GitHub Permissions](docs/authentication.md)
- [Google Account Sign-In & Cloud Sync](docs/google-sync.md)
- [Testing Strategy & Commands](docs/testing.md)
- [Headless Ubuntu Testing Setup](docs/headless-testing.md)
- [GitHub Pages Deployment](docs/deployment.md)
- [Release & Version Synchronization Process](docs/release-process.md)
- [GitHub Issue Workflow (`open` → `in progress` → `completed`)](docs/issue-workflow.md)
- [Known Limitations & Trade-Offs](docs/limitations.md)
