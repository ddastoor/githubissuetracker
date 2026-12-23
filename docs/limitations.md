# Known Limitations & Honest Trade-Offs

Because GitHub Issue Tracker is intentionally a **100% static Single Page Application hosted on GitHub Pages** with zero custom backend infrastructure, the following platform constraints apply:

1. **Authentication Uses Personal Access Tokens (Not Browser OAuth)**:
   - GitHub's OAuth token exchange (`github.com/login/oauth/access_token`) and OAuth Device Flow endpoints do not emit browser CORS headers, and OAuth client secrets cannot be placed in static frontend code.
   - Fine-grained and classic PATs are used instead, with explicit `sessionStorage` vs `localStorage` choice. Client-side storage does not match server-side `HttpOnly` cookie isolation; use least-privilege expiring fine-grained PATs.
2. **Attachment Uploads Use the GitHub Contents API (Not `uploads.github.com`)**:
   - GitHub's browser drag-and-drop upload domain (`uploads.github.com/user-attachments/assets`) blocks browser CORS from third-party static SPAs.
   - Instead, uploads go through the official GitHub Contents API (`PUT /repos/{owner}/{repo}/contents/{path}`) onto a dedicated **orphan branch** (`issue-attachments`, keeping `main` history clean) or an optional single **central attachments repository** configured in Settings.
   - Requires `Contents: Read and write` permission on the target attachment repository. Files are capped at 10 MB each.
   - Private-repository attachments render natively on `github.com` for authenticated users and are resolved inside this SPA via authenticated GitHub Contents API (`application/vnd.github.raw+json`) fetches; unauthenticated viewers cannot view private-repo attachments.
3. **GitHub YAML Issue Forms (`.github/ISSUE_TEMPLATE/*.yml`)**:
   - Discovered `.yml`/`.yaml` Issue Forms are parsed into clean, structured Markdown scaffolds with an explicit UI notice.
   - GitHub's native server-side form input widgets and required-field validations are not replicated identically as locked native form fields.
4. **Native GitHub Issue Types**:
   - Enabled GitHub Issue Types (e.g., `Bug`, `Feature`, `Task`, or custom types defined in your GitHub Account/Organization Settings → Planning → Issue types) are fetched automatically for both personal and organization repositories via `GET /repos/{owner}/{repo}/issue-types`. If a repository has Issue Types disabled or unavailable (`403`/`404`), the Issue Type selector is silently omitted.
5. **Issues Only (Pull Requests Excluded by Design)**:
   - GitHub's `/issues` endpoint returns both issues and pull requests; this app intentionally filters out pull requests (`!item.pull_request`) to stay focused on personal issue/backlog management.
6. **GitHub API Rate Limits**:
   - Authenticated PATs have a 5,000 requests/hour core API quota (and 30 requests/minute on `/search/issues`). Heavy searching or frequent manual refreshes can approach the search quota; searches are debounced (`300ms`) and live core quota status is displayed in Settings.
7. **Browser Storage Limits & Private Browsing**:
   - Local drafts and pending photo blobs are stored in IndexedDB (`github-issue-tracker-db`). If browser storage is restricted or full, the app degrades gracefully to in-memory storage with a visible warning rather than crashing.
8. **Google Cloud Sync 1-Hour Browser Token Limit & Text-Only Draft Sync**:
   - Because Google Identity Services (GIS) in a zero-backend static SPA issues ~1-hour access tokens without long-lived refresh tokens, silent token renewal may occasionally require a 1-tap **Reconnect Google Sync** click when browser cookie policies block background renewal (you stay seamlessly signed into GitHub).
   - Binary photo attachments in unsent drafts stay local in IndexedDB and are not uploaded to Google Drive `appDataFolder`; only text drafts, settings, and the GitHub PAT sync across devices.
   - If you enable the optional client-side AES-256-GCM vault passphrase, forgotten passphrases cannot be recovered because decryption occurs solely in your browser.
