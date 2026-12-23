import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const pkg = JSON.parse(
  readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
) as { version: string };

test.describe('Headless Chromium smoke test (§19.1)', () => {
  test('launches headlessly, executes JS, inspects DOM, interacts, captures screenshot, and verifies version metadata', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const requestedUrls: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => requestedUrls.push(req.url()));

    await page.goto('./');

    // Verify JS execution & synchronized version
    const windowVersion = await page.evaluate(() => window.__APP_VERSION__);
    expect(windowVersion).toBe(pkg.version);

    // Inspect Login DOM elements
    await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
    await expect(page.getByTestId('app-version')).toContainText(`v${pkg.version}`);

    // Verify version.json and manifest.webmanifest match package.json
    const versionResponse = await page.request.get('./version.json');
    expect(versionResponse.ok()).toBe(true);
    const versionJson = (await versionResponse.json()) as { version: string };
    expect(versionJson.version).toBe(pkg.version);

    const manifestResponse = await page.request.get('./manifest.webmanifest');
    expect(manifestResponse.ok()).toBe(true);
    const manifestJson = (await manifestResponse.json()) as { version: string };
    expect(manifestJson.version).toBe(pkg.version);
    expect(requestedUrls.length).toBeGreaterThan(0);

    // Simulate user interaction (toggle theme on Login & verify PAT guide visible on desktop)
    await expect(page.getByText(/grant only these minimum/i)).toBeVisible();
    await page.getByTestId('login-theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByTestId('login-theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Capture screenshot
    const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');
    mkdirSync(screenshotDir, { recursive: true });
    const screenshotPath = resolve(screenshotDir, 'smoke-test.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });
    expect(existsSync(screenshotPath)).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
