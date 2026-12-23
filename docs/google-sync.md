# Google Account Sign-In & Cloud Sync (`appDataFolder`)

GitHub Issue Tracker supports optional **Google Account Cloud Sync** so you can sign in once on your PC and automatically sync your GitHub Personal Access Token (PAT), appearance/repository settings, and text-only issue drafts to your Android phone or other browsers — with **zero custom backend** and **zero OAuth Client Secret** in the frontend code.

## Architecture & Privacy

- **OAuth Engine**: [Google Identity Services (GIS)](https://developers.google.com/identity/oauth2/web/guides/overview) browser token client (`initTokenClient`), loaded lazily from `https://accounts.google.com/gsi/client` only when you click **Continue with Google** or **Connect Google Account**.
- **Storage Location**: A single JSON file (`githubissuetracker-vault-v1.json`) stored in your Google Drive's hidden, app-private **`appDataFolder`** using the non-sensitive `https://www.googleapis.com/auth/drive.appdata` scope (plus `openid email profile`).
  - This app **cannot** list, read, or modify any of your regular Google Drive files or folders.
  - Other apps and Google Drive's normal file list cannot see or modify `githubissuetracker-vault-v1.json`.
- **In-Memory Google Token**: Google's short-lived OAuth access token (~1 hour) is kept strictly in memory (`useRef`) and is **never** written to `localStorage`, `sessionStorage`, IndexedDB, or Service Worker caches.
- **What Syncs vs. What Stays Local**:
  - **Synced to Google Drive `appDataFolder`**: GitHub PAT + update timestamp, all `UserSettings` (theme, font size, density, default/favourite/recent repositories, attachment target config), and text-only issue drafts (with 30-day deletion tombstones).
  - **Stays Local in IndexedDB**: Cached GitHub API responses and heavy binary photo blobs attached to unsent drafts (binary attachments are preserved locally when text drafts merge).
- **Optional Client-Side Vault Encryption (AES-256-GCM)**:
  - By default, sync relies on your Google Account security (2FA) and `appDataFolder` isolation for effortless 1-tap PC ↔ Android Chrome sign-in.
  - In **Settings → Google Account & Cloud Sync**, you can optionally enable **Vault Encryption**: your browser derives a 256-bit key from your passphrase using Web Crypto `PBKDF2-SHA-256` (600,000 iterations, random 16-byte salt) and encrypts the entire vault with `AES-256-GCM` (random 12-byte IV) before uploading to Google Drive.
  - **Warning**: Because encryption happens exclusively in your browser, forgotten passphrases **cannot** be recovered. Store your passphrase in a password manager.

## One-Time Google Cloud Setup (Personal Use — Free, Zero Review)

Follow these steps in [Google Cloud Console](https://console.cloud.google.com/):

1. **Create a Project**: Click the project dropdown → **New Project** → name it e.g. `GitHub Issue Tracker Sync` → **Create**.
2. **Enable Google Drive API**: Open **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. **Configure Google Auth Platform**:
   - Open **Google Auth Platform → Overview** → **Get Started**:
     - App name: `GitHub Issue Tracker`
     - User support email: your Gmail address
     - Audience: **External** (stay in **Testing** mode — no Google app verification or CASA audit is required!)
   - Open **Google Auth Platform → Audience → Test users → Add users**: add your Gmail address (and any other personal Gmail you plan to use).
   - Open **Google Auth Platform → Data Access → Add or remove scopes**: add `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.appdata`.
4. **Create Web OAuth Client ID**:
   - Open **Google Auth Platform → Clients → Create Client**:
     - Application type: **Web application**
     - Name: `GitHub Pages SPA`
     - **Authorized JavaScript origins** (no trailing slash, no path):
       - `https://ddastoor.github.io` (replace with your GitHub Pages origin if forked)
       - `http://localhost:5173` (optional, for local Vite dev)
       - `http://127.0.0.1:4173` (optional, for local preview)
     - Leave **Authorized redirect URIs** empty (GIS token flow uses JavaScript origins only).
   - Copy the generated **Client ID** (`xxxxx-yyyyy.apps.googleusercontent.com`). **Never** copy or store a Client Secret in frontend code.

## Pushing Your Google Auth Platform App from Testing to Production

Because GitHub Issue Tracker requests **only non-sensitive scopes** (`openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.appdata`), pushing your Google Auth Platform app to **In production** requires **no security audit (CASA)** and **no sensitive-scope review**.

1. **Configure Branding (Google Auth Platform → Branding)**:
   - **App name**: `GitHub Issue Tracker`
   - **User support email**: your Gmail address
   - **Application home page**: `https://ddastoor.github.io/githubissuetracker/`
   - **Application privacy policy link**: `https://ddastoor.github.io/githubissuetracker/privacy.html`
   - **Authorized domains**: `ddastoor.github.io` (your exact GitHub Pages subdomain, or your custom domain if configured)
   - Click **Save**.
2. **Verify Scopes (Google Auth Platform → Data Access)**:
   - Confirm only `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.appdata` are listed under **Non-sensitive scopes**.
3. **Publish App to Production (Google Auth Platform → Audience)**:
   - Under **Publishing status**, click **Publish app** → **Confirm**.
   - Your app immediately switches from **Testing** to **In production** (removing the Test Users restriction).
4. **Optional — Remove the "Google hasn't verified this app" Warning (Brand Verification)**:
   - Even in **In production**, Google displays an unverified-app warning on the consent screen unless you complete lightweight **Brand Verification** (which requires proving ownership of your domain in [Google Search Console](https://search.google.com/search-console) — note that Google Search Console works easiest with a custom domain pointed to GitHub Pages, or URL-prefix HTML verification on `https://ddastoor.github.io/githubissuetracker/`).
   - For personal use or small groups, you can click **Advanced → Go to GitHub Issue Tracker** once per browser/account, or complete **Google Auth Platform → Verification Center** for a clean verified badge.

## Configuring Your Client ID

### Option A: Automatic GitHub Pages Build Variable (Recommended)

Store the public Web Client ID as a GitHub Actions **Repository Variable** (not a secret — OAuth Client IDs are public browser identifiers restricted by Authorized JavaScript Origins):

- **Via GitHub Web UI**: Repo **Settings → Secrets and variables → Actions → Variables → New repository variable**:
  - Name: `VITE_GOOGLE_CLIENT_ID`
  - Value: `<your-client-id>.apps.googleusercontent.com`
- **Or via GitHub CLI**:
  ```bash
  gh variable set VITE_GOOGLE_CLIENT_ID --body "<your-client-id>.apps.googleusercontent.com"
  ```
- Re-run the **Deploy to GitHub Pages** workflow (or push a release) so Vite bundles the Client ID automatically on every device.

### Option B: Per-Browser Override (Instant Testing / Self-Hosting)

On the Login screen or in **Settings → Google Account & Cloud Sync**, click **Configure Client ID** and paste your Web Client ID. It is saved in that browser's `localStorage` so you can sign in immediately even before triggering a GitHub Actions build.

## 1-Hour Google Token Expiry & Reconnect Behavior

Google Identity Services browser access tokens expire after ~1 hour (browser-only SPAs do not receive long-lived OAuth refresh tokens). When the Google token expires:

1. **You remain seamlessly logged into GitHub** — your work on issues and drafts is never interrupted.
2. Background auto-sync first attempts silent token renewal (`prompt: ''`).
3. If your browser's third-party cookie settings block silent renewal, the app displays a non-intrusive 1-tap **Reconnect Google Sync** pill in the sidebar/header and Settings.

## Sign Out vs. Deleting Cloud Data

- **Sign out** (or **Clear all local application data**): Clears only the current browser and revokes the in-memory Google session token. Your `githubissuetracker-vault-v1.json` backup in Google Drive remains **intact** so you can sign back in on any device.
- **Delete Google Cloud Backup** (in **Settings → Google Account & Cloud Sync**): Explicitly asks for confirmation, then permanently deletes `githubissuetracker-vault-v1.json` from Google Drive across all devices (while keeping your current browser signed into GitHub).
