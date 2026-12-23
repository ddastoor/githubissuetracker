# Android App & Screenshot Share Workflow

GitHub Issue Tracker ships as a native **Android APK** (`io.github.ddastoor.issuetracker`, launcher name **GH Issues**) built with **Capacitor 7** wrapping the exact same React + TypeScript + Vite SPA — guaranteeing permanent **100% 1:1 feature parity** with the web app — plus **Web Share Target** support for Android Chrome installed PWAs.

## Installing on Your Android Phone

### Option 1: Install the Signed Android APK (Recommended)
1. Open the latest release at https://github.com/ddastoor/githubissuetracker/releases/latest on your Android phone.
2. Download `github-issue-tracker-vX.Y.Z.apk` from **Assets**.
3. Tap the downloaded APK to install (enable "Install unknown apps" for your browser once if Android prompts).
4. Future releases are signed with the same persistent release keystore, so new APKs update in place without losing settings or drafts. The APK also checks GitHub Releases on launch and shows an optional update banner when a newer release is available.

### Option 2: Install as a Chrome PWA (WebAPK)
1. Open https://ddastoor.github.io/githubissuetracker/ in **Google Chrome** on Android.
2. Tap **Menu (⋮) → Install app** (or **Add to Home screen → Install**).
3. Chrome compiles a WebAPK with `share_target` support so **GH Issues** appears directly in your Android Share Sheet and updates automatically whenever GitHub Pages deploys.

---

## Sharing Screenshots & Files to GH Issues

1. Take a screenshot (or select 1 or multiple images, PDFs, text/log/JSON/CSV files, or a URL in any app).
2. Tap **Share → GH Issues**.
3. The **Share to GitHub Issue** popup opens automatically:
   - Preview (and remove individual items from) the shared files.
   - Choose any accessible personal or organization **Repository** (pre-filled with your Default / last-used repo).
   - Pick any of three destinations:
     - **New Issue**: Opens the WYSIWYG Rich Text Composer with your shared screenshot(s) inserted inline and saved as a local draft.
     - **Add Comment**: Pick an existing issue, add an optional note, then tap **Post Comment Now** (1-tap upload & comment) or **Open in Editor**.
     - **Append Body**: Pick an existing issue, then tap **Append & Save Now** (fetches latest issue body and appends inline image links) or **Open in Editor** (opens Edit Issue with images inserted inline).
4. If you share while signed out, the files are safely queued in IndexedDB and the popup opens automatically right after you sign in.

---

## One-Time Google Cloud Setup for Native Android Google Sign-In

To use **Continue with Google** inside the native Android APK and sync the **exact same Google Drive `appDataFolder` vault** (`github-issue-tracker-vault-v1.json`) as your PC web browser:

1. Open [Google Cloud Console → Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) in your existing project (`GitHub Issue Tracker`, project number `127930374164`).
2. Click **Create client**.
3. Choose **Application type**: **Android**.
4. Enter:
   - **Name**: `GitHub Issue Tracker Android`
   - **Package name**: `io.github.ddastoor.issuetracker`
   - **SHA-1 certificate fingerprint**: `88:67:FB:18:B0:52:A0:6B:66:AD:02:2F:61:D3:34:BA:BE:D2:73:ED`
5. Click **Create** (no Client ID needs to be pasted into the app — Google Play Services matches the APK automatically by Package Name + SHA-1).

*Note: Signing in with a GitHub PAT works immediately inside the APK even without completing the Google Cloud Android client step.*

---

## Local Build & Release Signing

- Toolchain: **Node 22 LTS**, **JDK 21** (`~/.local/jdk-21`), **Android SDK API 35** (`~/Android/Sdk`).
- Release keystore: stored strictly outside git at `~/.android-keys/githubissuetracker-release.jks` (`chmod 600`) with credentials in `~/.android-keys/githubissuetracker-signing.env` (`chmod 600`), and mirrored into encrypted GitHub Actions Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
- Commands:
  - `npm run android:build:debug` — build debug APK
  - `npm run android:build:release` — build & `apksigner`-verify signed release APK
  - `cd android && ./gradlew testDebugUnitTest --no-daemon` — run native Java unit tests
