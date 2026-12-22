# Release & Version Synchronization Process

All development happens directly on `main` using Semantic Versioning (`MAJOR.MINOR.PATCH`). Every completed milestone commit pushed to `main` gets a corresponding GitHub Release, and the application's reported version always matches the latest GitHub Release.

## Single Source of Truth

1. `package.json` `"version"` is the authoritative version source.
2. `vite.config.ts` injects `__APP_VERSION__`, `__BUILD_DATE__`, and `__GIT_COMMIT__` into the application bundle and emits `dist/version.json`.
3. `src/config/version.ts` exposes `APP_VERSION` across the UI (header/about/settings/footer) and `window.__APP_VERSION__`.
4. `npm run verify:version` verifies that `dist/version.json` (and `dist/manifest.webmanifest` when present) match `package.json`.

## Automated Release Command

Use `scripts/release.mjs` via `npm run release`:

```bash
export PATH="$HOME/.local/bin:$PATH"

# Bump minor version, verify everything, commit to main, push, create & verify GitHub Release:
npm run release -- --bump minor --title "v0.2.0 — App Shell & Auth" --notes-file release-notes.md

# Or specify an explicit version:
npm run release -- --version 0.2.0 --title "v0.2.0 — App Shell & Auth" --notes "..."
```

### Safety Checks Enforced by `scripts/release.mjs`

- Refuses to run on any branch other than `main`.
- Requires a clean working tree (unless `--commit-message` is explicitly provided).
- Runs `git fetch origin main --tags` and aborts if local `main` is behind `origin/main` (never force-pushes).
- Rejects duplicate Git tags or existing GitHub Releases.
- Executes `npm run test:all` and `npm run verify:version`; restores `package.json` / `package-lock.json` cleanly on any failure.
- Creates the GitHub Release only **after** `git push origin main` succeeds.
- Confirms the release exists via `gh release view` and verifies `package.json` matches the release tag before exiting `0`.
