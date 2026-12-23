import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const pkg = JSON.parse(
  readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
) as { version: string };

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

test.describe('Authentication, themes, font sizes, and persistence', () => {
  test('handles invalid PAT, authenticates with mocked GitHub, switches dark theme & extra-large font, persists on reload, and logs out', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.route('https://api.github.com/user', async (route) => {
      const auth = route.request().headers()['authorization'] || '';
      if (auth === 'Bearer github_pat_valid_e2e_token') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'X-OAuth-Scopes': 'repo' },
          body: JSON.stringify({
            id: 101,
            login: 'test-dev',
            name: 'Test Developer',
            avatar_url: '',
            html_url: 'https://github.com/test-dev',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Bad credentials' }),
      });
    });

    await page.route('https://api.github.com/user/repos*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
    });

    mkdirSync(screenshotDir, { recursive: true });

    await page.goto('./');
    await page.screenshot({ path: resolve(screenshotDir, 'login-light.png'), fullPage: true });

    // Test invalid token handling
    await page.getByLabel(/personal access token/i).fill('github_pat_wrong_token');
    await page.getByTestId('login-submit-button').click();
    await expect(page.getByTestId('auth-error')).toContainText(/401 Unauthorized/i);

    // Sign in with persistent storage selected
    await page.getByLabel(/personal access token/i).fill('github_pat_valid_e2e_token');
    await page.getByLabel(/remember on device/i).check();
    await page.getByTestId('login-submit-button').click();

    await expect(page.getByRole('heading', { name: /^repositories$/i })).toBeVisible();

    // Navigate to Settings
    await page.getByRole('link', { name: /^settings$/i }).first().click();
    await expect(page.getByRole('heading', { name: /^settings$/i })).toBeVisible();
    await expect(page.getByTestId('settings-app-version')).toHaveText(pkg.version);

    // Switch to Dark Theme & Extra Large Font
    await page.getByTestId('theme-dark').click();
    await page.getByTestId('font-size-xlarge').click();
    await page.getByTestId('density-compact').click();

    const appearance = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      fontSize: document.documentElement.dataset.fontSize,
      density: document.documentElement.dataset.density,
      computedRootFontPx: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(appearance).toEqual({
      theme: 'dark',
      fontSize: 'xlarge',
      density: 'compact',
      computedRootFontPx: '20px',
    });

    await page.screenshot({
      path: resolve(screenshotDir, 'settings-dark-xlarge.png'),
      fullPage: true,
    });

    // Reload and verify auth + appearance persist
    await page.reload();
    await expect(page.getByRole('heading', { name: /^settings$/i })).toBeVisible();
    const persisted = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      fontSize: document.documentElement.dataset.fontSize,
      computedRootFontPx: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(persisted).toEqual({
      theme: 'dark',
      fontSize: 'xlarge',
      computedRootFontPx: '20px',
    });

    // Logout clears stored credentials
    await page.getByTestId('settings-logout-button').click();
    await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
    const storedAfterLogout = await page.evaluate(() => ({
      local: localStorage.getItem('git_auth_token_v1'),
      session: sessionStorage.getItem('git_auth_token_v1'),
    }));
    expect(storedAfterLogout).toEqual({ local: null, session: null });

    // Ignore intentional 401 console error from the invalid-token check
    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('401'));
    expect(unexpectedErrors).toEqual([]);
  });
});
