# Authentication & GitHub Permissions

## Why Personal Access Tokens (PAT)?

Because this application is a **pure static SPA hosted on GitHub Pages** with no backend server:
- Standard GitHub OAuth Apps require a `client_secret` during code exchange, which cannot be stored safely in client-side JavaScript.
- Even with PKCE or GitHub's OAuth Device Flow, GitHub's token endpoints (`https://github.com/login/oauth/access_token` and `https://github.com/login/device/code`) omit `Access-Control-Allow-Origin` headers and are blocked by browser CORS policy.

Authenticating directly against `https://api.github.com` with a **Fine-Grained Personal Access Token** (or Classic PAT) keeps the app 100% backend-free and ensures your token is transmitted **only** to `https://api.github.com` (and optionally synced to your own private Google Drive `appDataFolder` if you enable [Google Cloud Sync](google-sync.md)).

## Cross-Device Sync via Google Account (Optional)

Instead of manually pasting your GitHub PAT on every browser or phone, you can click **Continue with Google** on the sign-in screen (or **Connect Google Account** in Settings):
- Uses Google Identity Services (GIS) with the non-sensitive `drive.appdata` scope to store your GitHub PAT, settings, and text drafts in your own hidden Google Drive `appDataFolder`.
- Supports an optional client-side **AES-256-GCM vault passphrase** (Web Crypto `PBKDF2-SHA-256`, 600,000 iterations) so Google Drive only ever stores authenticated ciphertext.
- Standalone local PAT-only login remains fully supported with zero Google calls if you prefer not to use cloud sync. See [Google Account Sign-In & Cloud Sync](google-sync.md) for setup details.

## Recommended Setup: Fine-Grained PAT (Least Privilege)

1. Open [GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. Choose a short, clear **Token name** (e.g., `github-issue-tracker-mobile`) and an **Expiration** date.
3. Select the **Resource owner** (your personal account or an organization) and choose **All repositories** or **Only select repositories**.
4. Under **Repository permissions**, grant only:

| Permission | Access Level | Why It Is Needed |
| :--- | :--- | :--- |
| **Metadata** | Read-only | Automatically granted; required to list repositories |
| **Issues** | Read and write | List, search, create, edit, close/reopen issues; manage comments, labels, assignees, milestones |
| **Contents** | Read and write | Upload image/file attachments to the `issue-attachments` orphan branch (or central attachments repo), load private-repo attachments in-app, and read `.github/ISSUE_TEMPLATE` files |

5. Generate the token and paste it into the sign-in screen.

> **Using Classic PATs**: Classic tokens are also supported (`repo` for private + public repos, or `public_repo` for public repos only, plus optional `read:org` for organization metadata/issue types).

## Organization Access & SAML SSO

- If an organization requires fine-grained token approval, an organization admin must approve the token before its repositories appear.
- If an organization enforces **SAML SSO** on classic tokens, authorize the token for that organization in GitHub's token settings. When GitHub returns `403` with an `X-GitHub-SSO` header, the application surfaces a specific SAML SSO notice.

## Storage Modes & Security Trade-Offs

On sign-in (and anytime in **Settings → Authentication**), you can choose between:

- **Session only (`sessionStorage`)**: Credentials are cleared automatically when the browser tab or window closes. Recommended on shared or desktop machines.
- **Remember on device (`localStorage`)**: Credentials persist across browser restarts. Convenient on a personal Android phone.

**Important Security Note**: Client-side browser storage (`sessionStorage` or `localStorage`) does **not** offer the same isolation as server-side `HttpOnly` cookies. Any script running in the page origin can read browser storage. To mitigate XSS risk, all rendered Markdown is strictly sanitized via `DOMPurify` (no scripts, iframes, inline event handlers, or `javascript:` URLs), tokens are never logged or included in errors/traces, and signing out clears both stored credentials and cached GitHub API data immediately.
