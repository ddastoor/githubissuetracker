# Architecture Overview

GitHub Issue Tracker is a static **React 19 + TypeScript + Vite 6 + Tailwind CSS v4** Single Page Application (SPA) designed to run directly from GitHub Pages with no custom backend or server-side database.

## Architectural Layers

```
src/
├── api/
│   ├── types.ts              # Typed GitHub REST API v2022-11-28 entities
│   └── githubClient.ts       # Centralized fetch client (ETag, Link pagination, rate limits, AbortSignal, error mapping)
├── config/
│   ├── constants.ts          # Storage keys, default settings, attachment limits
│   └── version.ts            # Build-injected APP_VERSION / GIT_COMMIT / BUILD_DATE
├── context/
│   ├── SettingsContext.tsx   # Reactive appearance, repo preferences, attachment config
│   ├── AuthContext.tsx       # PAT session lifecycle, validation, persistence switching, 401 expiry handling
│   └── GitHubContext.tsx     # Memoized GitHubClient, paginated repo state, rate limit telemetry, foreground sync
├── services/
│   ├── authService.ts        # PAT format/kind detection, /user verification, isolated web storage
│   ├── settingsService.ts    # Preference normalization, document attribute sync, prefers-color-scheme listener
│   ├── repoService.ts        # Filtering, sorting (default -> favourites -> updated), relative timestamps
│   ├── issueService.ts       # #number query parsing, WCAG label contrast calculation, comment edit permissions
│   ├── templateService.ts    # Built-in coding-agent templates + .github/ISSUE_TEMPLATE (.md & .yml) parser
│   ├── imageOptimizer.ts     # File validation, SHA-256 hashing, canvas resize/compression, chunked Base64
│   ├── attachmentUploader.ts # Orphan branch bootstrap (Git Data API) + GitHub Contents API upload & dedup
│   └── storage/
│       ├── indexedDb.ts      # IndexedDB connection (github-issue-tracker-db v1) with graceful fallback
│       ├── cacheService.ts   # Stale-while-revalidate API cache with ETag & byte stats
│       └── draftService.ts   # Multi-draft CRUD storing binary attachment payloads as portable ArrayBuffers
├── utils/
│   ├── markdown.ts           # marked + strict DOMPurify sanitization + GitHub blob/raw URL parser
│   └── registerSw.ts         # Production registration for app-shell-only Service Worker
├── components/               # Reusable layout, Markdown editor/renderer, AttachmentPicker, QuickRepoSwitcher, ErrorBoundary
└── pages/                    # LoginPage, ReposPage, IssuesPage, IssueDetailPage, IssueComposerPage, DraftsPage, SettingsPage
```

## Key Design Decisions

1. **GitHub as Authoritative Source of Truth**: Every issue, comment, label, assignee, and milestone mutation executes directly against `https://api.github.com`. Cached views are explicitly badged as `Cached` vs `Synced HH:MM` and revalidated in the background or when returning to the foreground (`visibilitychange`).
2. **Coherent Global Font Scaling**: `html[data-font-size]` sets the root font size (`small`: `14px`, `default`: `16px`, `large`: `18px`, `xlarge`: `20px`). Because Tailwind v4 sizing, typography, spacing, and touch targets are `rem`-based, changing font size scales every menu, button, input, dialog, badge, and prose block consistently.
3. **IndexedDB for Drafts & Cache**: Local drafts store binary attachment data as `ArrayBuffer` inside IndexedDB (`drafts` object store) so mobile photos survive page reloads and tab kills without hitting `localStorage` 5 MB limits. API cache lives in a separate `cache` store and is automatically wiped on logout.
4. **App-Shell-Only PWA (`public/sw.js`)**: Pre-caches only same-origin static build assets. Cross-origin requests (`api.github.com`, `github.com`, `raw.githubusercontent.com`), requests with `Authorization` headers, and `./version.json` bypass the Service Worker completely.
5. **Hash Routing (`HashRouter`)**: Guarantees deep links (`#/repos/owner/repo/issues/42`) never produce 404 errors on hard refresh under GitHub Pages' `/githubissuetracker/` subpath.
