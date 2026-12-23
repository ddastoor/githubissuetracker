import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

test.describe('Repository selector and pagination', () => {
  test('loads paginated personal & org repositories, filters, sets favourite & default, and switches via quick modal', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.route('https://api.github.com/user', async (route) => {
      await fulfillGitHubJson(route, {
        id: 1,
        login: 'ddastoor',
        name: 'Dev User',
        avatar_url: '',
        html_url: 'https://github.com/ddastoor',
      });
    });

    await page.route('https://api.github.com/user/repos*', async (route) => {
      const url = new URL(route.request().url());
      const pageNum = url.searchParams.get('page') || '1';
      if (pageNum === '1') {
        await fulfillGitHubJson(
          route,
          [
            {
              id: 101,
              name: 'githubissuetracker',
              full_name: 'ddastoor/githubissuetracker',
              private: false,
              description: 'Personal mobile-first GitHub Issues SPA',
              html_url: 'https://github.com/ddastoor/githubissuetracker',
              default_branch: 'main',
              open_issues_count: 5,
              updated_at: '2026-12-23T04:00:00Z',
              pushed_at: '2026-12-23T04:00:00Z',
              archived: false,
              has_issues: true,
              owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
            },
          ],
          {
            headers: {
              Link: '<https://api.github.com/user/repos?page=2&per_page=100>; rel="next"',
            },
          },
        );
        return;
      }

      await fulfillGitHubJson(route, [
        {
          id: 202,
          name: 'org-backend',
          full_name: 'acme-corp/org-backend',
          private: true,
          description: 'Organization microservices platform',
          html_url: 'https://github.com/acme-corp/org-backend',
          default_branch: 'main',
          open_issues_count: 14,
          updated_at: '2026-12-22T12:00:00Z',
          pushed_at: '2026-12-22T12:00:00Z',
          archived: false,
          has_issues: true,
          owner: { id: 2, login: 'acme-corp', avatar_url: '', html_url: '', type: 'Organization' },
        },
      ]);
    });

    await page.route('https://api.github.com/repos/acme-corp/org-backend/*', async (route) => {
      await fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page, 'github_pat_repo_e2e_token');

    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await expect(page.getByTestId('repo-card-acme-corp/org-backend')).toBeVisible();
    await expect(page.getByTestId('sync-status')).toContainText(/synced/i);

    // Mark favourite and set default
    await page.getByTestId('fav-repo-acme-corp/org-backend').click();
    await page.getByTestId('default-repo-ddastoor/githubissuetracker').click();
    await expect(page.getByTestId('default-badge-ddastoor/githubissuetracker')).toBeVisible();

    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'repo-selector.png'), fullPage: true });

    // Search & filter
    await page.getByTestId('repo-filter-favourites').click();
    await expect(page.getByTestId('repo-card-acme-corp/org-backend')).toBeVisible();
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toHaveCount(0);

    // Quick repo switcher dialog
    await page.getByTestId('desktop-repo-switcher').click();
    const dialog = page.getByRole('dialog', { name: /switch repository/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /acme-corp\/org-backend/i }).click();
    await expect(page).toHaveURL(/#\/repos\/acme-corp\/org-backend\/issues/);

    expect(consoleErrors).toEqual([]);
  });
});
