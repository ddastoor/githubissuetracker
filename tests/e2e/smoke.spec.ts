import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const pkg = JSON.parse(
  readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
) as { version: string };

test.describe('Headless Chromium smoke test (§19.1)', () => {
  test('launches headlessly, executes JS, inspects DOM, interacts, captures screenshot, and tracks console/network', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const requestedUrls: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('request', (req) => {
      requestedUrls.push(req.url());
    });

    await page.goto('./');

    // Verify JavaScript execution & version injection
    const windowVersion = await page.evaluate(() => window.__APP_VERSION__);
    expect(windowVersion).toBe(pkg.version);

    // Inspect DOM elements
    await expect(page.getByRole('heading', { name: /github issue tracker/i })).toBeVisible();
    await expect(page.getByTestId('app-version')).toHaveText(`v${pkg.version}`);

    // Inspect network requests (page + script/css assets loaded cleanly)
    const versionResponse = await page.request.get('./version.json');
    expect(versionResponse.ok()).toBe(true);
    const versionJson = (await versionResponse.json()) as { version: string };
    expect(versionJson.version).toBe(pkg.version);
    expect(requestedUrls.length).toBeGreaterThan(0);

    // Simulate user interaction
    const actionBtn = page.getByTestId('smoke-action-button');
    await expect(actionBtn).toContainText('Interactive check: 0');
    await actionBtn.click();
    await expect(actionBtn).toContainText('Interactive check: 1');

    // Capture screenshot
    const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');
    mkdirSync(screenshotDir, { recursive: true });
    const screenshotPath = resolve(screenshotDir, 'smoke-test.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });
    expect(existsSync(screenshotPath)).toBe(true);

    // Verify zero console/page errors
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
