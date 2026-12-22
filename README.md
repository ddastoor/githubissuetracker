# GitHub Issue Tracker

A fast, clean, mobile-friendly personal front end for **GitHub Issues** across personal and organization repositories, built as a static Single Page Application (SPA) for GitHub Pages.

## Key Features (Roadmap & Progress)

- **Static SPA on GitHub Pages**: Runs completely in the browser with zero custom backend.
- **Direct GitHub REST API integration**: GitHub remains the single source of truth.
- **Personal Access Token (PAT) Auth**: Supports fine-grained and classic PATs with session-only or persistent storage options.
- **Multi-Repository Management**: Search, filter, favourites, recently used, and default repository across personal & org repos.
- **Mobile-First Issue Capture**: Coding-agent-friendly built-in templates, repository `.github/ISSUE_TEMPLATE` discovery, Markdown editor/preview, and quick Android Chrome screenshot/camera attachment uploads via GitHub Contents API.
- **Local Drafts (IndexedDB)**: Automatic multi-draft persistence (including pending image attachments) with duplicate-submit prevention.
- **Appearance & Accessibility**: Light/Dark/System themes, four coherent global font sizes (`Small`, `Default`, `Large`, `Extra Large`), Comfortable/Compact density, and `axe-core` accessibility verification.

## Quick Start

```bash
# Ensure user-space Node.js 22 LTS is on PATH
export PATH="$HOME/.local/bin:$PATH"

npm install
npm run dev
```

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server |
| `npm run build` | Type-check and build production bundle (`dist/`) |
| `npm run preview` | Preview production bundle locally on `127.0.0.1:4173` |
| `npm run typecheck` | Run strict TypeScript type checking |
| `npm run test` | Run Vitest unit tests |
| `npm run test:coverage` | Run unit tests with V8 coverage report |
| `npm run test:integration` | Run mocked multi-module integration tests |
| `npm run test:smoke` | Run headless Chromium browser smoke test |
| `npm run test:e2e` | Run mocked Playwright end-to-end tests |
| `npm run test:all` | Run typecheck, unit, integration, production build, and mocked E2E tests |
| `npm run test:github` | Run explicitly opt-in live GitHub tests (requires `GITHUB_TEST_TOKEN` & `GITHUB_TEST_REPO`) |
| `npm run verify:version` | Verify built `dist/version.json` matches `package.json` |
| `npm run release` | Automated direct-to-`main` release & GitHub Release workflow |

## Documentation

- [Headless Ubuntu Testing Setup](docs/headless-testing.md)
- [Release & Version Synchronization Process](docs/release-process.md)
