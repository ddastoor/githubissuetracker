import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

/**
 * Locate an already-installed Playwright Chromium binary if Playwright's default
 * browser revision does not match the cached revision on this Ubuntu server.
 */
function findCachedChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const cacheDir = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cacheDir)) return undefined;
  const entries = readdirSync(cacheDir)
    .filter((name) => name.startsWith('chromium-'))
    .sort()
    .reverse();
  for (const entry of entries) {
    const candidate = join(cacheDir, entry, 'chrome-linux64', 'chrome');
    if (existsSync(candidate)) return candidate;
    const altCandidate = join(cacheDir, entry, 'chrome-linux', 'chrome');
    if (existsSync(altCandidate)) return altCandidate;
  }
  return undefined;
}

const cachedExecutable = findCachedChromiumExecutable();
const port = Number(process.env.PLAYWRIGHT_PORT || 4173);
const basePath = process.env.VITE_BASE_PATH || '/';
const normalizedBasePath = basePath.endsWith('/') ? basePath : `${basePath}/`;
const baseURL = `http://127.0.0.1:${port}${normalizedBasePath}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      ...(cachedExecutable ? { executablePath: cachedExecutable } : {}),
      args: ['--disable-dev-shm-usage'],
    },
  },
  projects: [
    {
      name: 'mocked',
      testDir: './tests/e2e',
      use: {
        browserName: 'chromium',
      },
    },
    {
      name: 'live',
      testDir: './tests/live',
      workers: 1,
      retries: 0,
      use: {
        browserName: 'chromium',
        // Never persist traces/videos/screenshots for live tests to avoid leaking credentials or private repo data
        trace: 'off',
        video: 'off',
        screenshot: 'off',
      },
    },
  ],
  webServer: {
    command: `npm run preview -- --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
