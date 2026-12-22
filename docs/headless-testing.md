# Headless Ubuntu Server Setup & Browser Testing

This project is developed and tested on a headless **Ubuntu 26.04.1 LTS** server with no X server, Wayland session, or graphical desktop.

## 1. User-Space Node.js 22 LTS Installation (No `sudo` Required)

Install the official verified Node.js 22 LTS Linux x64 binary into `~/.local/node` and symlink executables into `~/.local/bin`:

```bash
mkdir -p ~/.local/node ~/.local/bin
NODE_TARBALL=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk '/linux-x64\.tar\.xz$/ {print $2; exit}')
NODE_SHA=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | awk '/linux-x64\.tar\.xz$/ {print $1; exit}')
TMP_DIR=$(mktemp -d)
curl -fsSL "https://nodejs.org/dist/latest-v22.x/${NODE_TARBALL}" -o "${TMP_DIR}/${NODE_TARBALL}"
echo "${NODE_SHA}  ${TMP_DIR}/${NODE_TARBALL}" | sha256sum -c -
tar -xJf "${TMP_DIR}/${NODE_TARBALL}" -C ~/.local/node --strip-components=1
rm -rf "${TMP_DIR}"
ln -sf ~/.local/node/bin/node ~/.local/bin/node
ln -sf ~/.local/node/bin/npm ~/.local/bin/npm
ln -sf ~/.local/node/bin/npx ~/.local/bin/npx
ln -sf ~/.local/node/bin/corepack ~/.local/bin/corepack
export PATH="$HOME/.local/bin:$PATH"
node -v && npm -v
```

Add `export PATH="$HOME/.local/bin:$PATH"` to `~/.bashrc` or `~/.profile` for persistent shell access.

## 2. Dependencies & Headless Chromium

```bash
npm install
```

Playwright's Chromium binary is checked automatically in `~/.cache/ms-playwright/`. If Chromium is not yet installed on a fresh Ubuntu server, run:

```bash
npx playwright install chromium
# If shared libraries are missing on a fresh machine (requires sudo):
sudo npx playwright install-deps chromium
```

On the current Ubuntu 26.04.1 LTS server, `~/.cache/ms-playwright/chromium-1260` is present and all shared libraries (`ldd`) are satisfied.

## 3. Running Headless Tests

```bash
# Browser smoke test (verifies Chromium launch, JS execution, DOM, interactions, screenshot, console/network)
npm run build && npm run test:smoke

# Full mocked test suite (typecheck + unit + integration + build + Playwright E2E)
npm run test:all
```

Screenshots are saved to `test-results/screenshots/` (gitignored). HTML Playwright reports are generated in `playwright-report/`.
