# Testing Strategy & Commands

All standard automated tests run **100% headlessly** on Ubuntu Server and use mocked GitHub API responses so they never touch your personal repositories. Live GitHub verification is isolated in an explicit opt-in suite.

## Test Commands

| Command | Scope | Hits Live GitHub? |
| :--- | :--- | :--- |
| `npm run typecheck` | Strict TypeScript check (`tsc -b --noEmit`) | No |
| `npm run test` | Vitest unit tests (`tests/unit/**/*.test.ts`) | No |
| `npm run test:coverage` | Unit tests with V8 coverage report (`>=85%` core business logic target) | No |
| `npm run test:integration` | Multi-module React + IndexedDB + mocked fetch integration tests (`tests/integration/`) | No |
| `npm run test:smoke` | Headless Chromium smoke test (`tests/e2e/smoke.spec.ts`) | No |
| `npm run test:e2e` | All mocked Playwright E2E, 8-viewport responsive matrix, visual screenshots, and `axe-core` WCAG 2.1 AA audits | No |
| `npm run test:all` | Runs `typecheck` + `test` + `test:integration` + `build` + `test:e2e` | No |
| `npm run test:github` | Opt-in live end-to-end verification against a dedicated sandbox repository | **Yes** |

## Layered Test Coverage

1. **Unit Tests (`tests/unit/`)**:
   - Auth validation & error mapping (`authService.test.ts`)
   - GitHub API client pagination, ETag 304, PR exclusion, rate limits, CRUD & errors (`githubClient.test.ts`)
   - Repository filtering & sorting (`repoService.test.ts`)
   - Issue number lookup, WCAG label contrast, comment permissions (`issueService.test.ts`)
   - Built-in templates, `.md` frontmatter, `.yml` GitHub Issue Form parser (`templateService.test.ts`)
   - Strict Markdown XSS sanitization & GitHub blob/raw URL parsing (`markdown.test.ts`)
   - Attachment validation, SHA-256 hashing, Base64 conversion (`imageOptimizer.test.ts`)
   - Orphan branch bootstrap, empty-repo fallback, deduplication, 403 errors (`attachmentUploader.test.ts`)
   - IndexedDB cache & draft persistence + corrupted draft recovery (`cacheService.test.ts`, `draftService.test.ts`)
   - Settings normalization & system-theme subscription (`settingsService.test.ts`)
   - Version synchronization (`version.test.ts`)
2. **Integration Tests (`tests/integration/`)**:
   - Auth → paginated repositories → filters/favourites/default → Settings persistence → cache-clearing logout
   - Saved IndexedDB draft restoration → issue creation → draft deletion → refreshed issue list
3. **Mocked Playwright E2E (`tests/e2e/`)**:
   - Headless Chromium smoke test (`smoke.spec.ts`)
   - Auth, themes, Extra-Large font persistence, logout (`auth-and-theme.spec.ts`)
   - Paginated repo selector & QuickRepoSwitcher modal (`repositories.spec.ts`)
   - Issue listing, PR exclusion, `#number` search, pagination, sanitized detail (`issues-list-and-detail.spec.ts`)
   - Issue creation, YAML/built-in templates, preview, edit conflict detection, close/reopen, labels/milestone, comment CRUD (`issue-lifecycle.spec.ts`)
   - Attachments upload, 403 failure retry, IndexedDB reload persistence, `DraftsPage` (`attachments-and-drafts.spec.ts`)
   - Selective local data clearing with confirmation warnings & 401/403/404/500 error states (`settings-and-errors.spec.ts`)
   - 8-viewport responsive matrix (`1920×1080`, `1440×900`, `1366×768`, `768×1024`, `360×800`, `375×812`, `390×844`, `412×915`) + `360×800` Dark + Extra Large font (`responsive.spec.ts`)
   - WCAG 2.1 AA automated audits via `@axe-core/playwright` across all screens & modals in Light & Dark themes (`accessibility.spec.ts`)

## Running Live GitHub Integration Tests (`npm run test:github`)

Point `GITHUB_TEST_REPO` strictly at a dedicated throwaway sandbox repository (never a production repository) and supply a token via environment variable:

```bash
export PATH="$HOME/.local/bin:$PATH"
npm run build
GITHUB_TEST_TOKEN="<your-sandbox-pat>" \
GITHUB_TEST_REPO="ddastoor/githubissuetracker-test-sandbox" \
npm run test:github
```

Security safeguards on the `live` Playwright project (`playwright.config.ts`):
- `trace: 'off'`, `video: 'off'`, `screenshot: 'off'` so live credentials or private repository content are never written to test artifacts.
- Automatically closes its throwaway test issue in a `finally` block.
