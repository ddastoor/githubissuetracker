import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

test.describe('Settings local data clearing and error/edge-case handling (§15, §21)', () => {
  test('configures attachment target, selectively clears cache/drafts/all data with explicit warnings', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.route('https://api.github.com/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/user') {
        return fulfillGitHubJson(route, {
          id: 1,
          login: 'ddastoor',
          name: 'Dev',
          avatar_url: '',
          html_url: 'https://github.com/ddastoor',
        });
      }
      if (url.pathname === '/user/repos') {
        return fulfillGitHubJson(route, [
          {
            id: 101,
            name: 'githubissuetracker',
            full_name: 'ddastoor/githubissuetracker',
            private: false,
            description: 'Tracker',
            html_url: 'https://github.com/ddastoor/githubissuetracker',
            default_branch: 'main',
            open_issues_count: 1,
            updated_at: '2026-12-23T04:00:00Z',
            pushed_at: '2026-12-23T04:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();

    // Save a draft so we can verify cache clearing does NOT erase drafts
    await page.getByRole('link', { name: /new issue in ddastoor\/githubissuetracker/i }).click();
    await page.getByTestId('composer-title-input').fill('Important unfinished draft');
    await page.getByTestId('save-draft-button').click();
    await expect(page.getByTestId('draft-status-badge')).toBeVisible();

    // Go to Settings
    await page.getByRole('link', { name: /^settings$/i }).first().click();
    await expect(page.getByTestId('draft-stats-summary')).toContainText('1 draft');

    // Configure central attachments repo & default repo
    await page.getByTestId('settings-default-repo-select').selectOption('ddastoor/githubissuetracker');
    await page.getByTestId('attachment-mode-central').click();
    await page.getByTestId('attachment-central-repo-input').fill('ddastoor/issue-assets');

    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'settings-full.png'), fullPage: true });

    // Clear cache only -> confirmation explains drafts & login stay intact
    await page.getByTestId('clear-cache-button').click();
    await expect(page.getByTestId('clear-confirm-dialog')).toContainText(/will NOT be affected/i);
    await page.getByTestId('clear-confirm-button').click();
    await expect(page.getByTestId('cache-stats-summary')).toContainText('0 entries');
    await expect(page.getByTestId('draft-stats-summary')).toContainText('1 draft');

    // Clear drafts -> confirmation explains permanent loss
    await page.getByTestId('clear-drafts-button').click();
    await expect(page.getByTestId('clear-confirm-dialog')).toContainText(/cannot be recovered/i);
    await page.getByTestId('clear-confirm-button').click();
    await expect(page.getByTestId('draft-stats-summary')).toContainText('0 drafts');

    // Clear ALL data -> explicitly warns user will be signed out -> logs out
    await page.getByTestId('clear-all-data-button').click();
    await expect(page.getByTestId('clear-confirm-dialog')).toContainText(/authenticate again/i);
    await page.getByTestId('clear-confirm-button').click();
    await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
    await expect(page.getByTestId('auth-error')).toContainText(/sign in again/i);

    expect(consoleErrors).toEqual([]);
  });

  test('handles rate limit (403), deleted issue (404), server error (500), and expired token (401) cleanly', async ({
    page,
  }) => {
    let failReposWith: number | null = null;

    await page.route('https://api.github.com/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/user') {
        return fulfillGitHubJson(route, {
          id: 1,
          login: 'ddastoor',
          name: 'Dev',
          avatar_url: '',
          html_url: 'https://github.com/ddastoor',
        });
      }
      if (url.pathname === '/user/repos') {
        if (failReposWith === 403) {
          return fulfillGitHubJson(
            route,
            { message: 'API rate limit exceeded' },
            {
              status: 403,
              headers: {
                'X-RateLimit-Limit': '5000',
                'X-RateLimit-Remaining': '0',
                'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600),
              },
            },
          );
        }
        if (failReposWith === 500) {
          return fulfillGitHubJson(route, { message: 'Internal Server Error' }, { status: 500 });
        }
        if (failReposWith === 401) {
          return fulfillGitHubJson(route, { message: 'Bad credentials' }, { status: 401 });
        }
        return fulfillGitHubJson(route, []);
      }
      if (url.pathname === '/repos/ddastoor/deleted/issues/999') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await expect(page.getByTestId('repos-empty')).toBeVisible();

    // 403 rate limit
    failReposWith = 403;
    await page.getByTestId('refresh-button').click();
    await expect(page.getByTestId('repos-error')).toContainText(/rate limit reached/i);

    // 500 server error
    failReposWith = 500;
    await page.getByTestId('refresh-button').click();
    await expect(page.getByTestId('repos-error')).toContainText(/temporary server error/i);

    // 404 deleted issue
    await page.goto('./#/repos/ddastoor/deleted/issues/999');
    await expect(page.getByTestId('issue-detail-error')).toContainText(/not found/i);

    // 401 expired token triggers re-authentication flow cleanly
    failReposWith = 401;
    await page.goto('./#/repos');
    await page.getByTestId('refresh-button').click();
    await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
    await expect(page.getByTestId('auth-error')).toContainText(/expired, or has been revoked/i);
  });
});
