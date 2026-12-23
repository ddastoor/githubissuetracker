import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

async function expectNoSeriousA11yViolations(page: Page, screenName: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const serious = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(
    serious,
    `Accessibility violations on ${screenName}:\n${serious
      .map((v) => `- [${v.impact}] ${v.id}: ${v.help} (${v.nodes.map((n) => n.html).join(', ')})`)
      .join('\n')}`,
  ).toEqual([]);
}

test.describe('WCAG 2.1 AA accessibility checks with axe-core (§20.4)', () => {
  test('passes axe-core checks on all screens in Light & Dark themes plus keyboard modal handling', async ({
    page,
  }) => {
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
      if (url.pathname === '/issues') {
        return fulfillGitHubJson(route, [
          {
            id: 1,
            number: 5,
            title: 'Accessible cross-repo closed issue',
            body: '## Details\nBody text.',
            state: 'closed',
            state_reason: 'completed',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/5',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [{ id: 1, name: 'bug', color: 'b60205', description: 'Bug' }],
            type: { id: 302, name: 'Bug', color: 'red', description: 'An unexpected problem or behavior' },
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-22T00:00:00Z',
            updated_at: '2026-12-23T00:00:00Z',
            closed_at: '2026-12-23T01:00:00Z',
            repository: { id: 101, name: 'githubissuetracker', full_name: 'ddastoor/githubissuetracker' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issue-types') {
        return fulfillGitHubJson(route, [
          { id: 301, name: 'Task', description: 'A specific piece of work', color: 'yellow', is_enabled: true },
          { id: 302, name: 'Bug', description: 'An unexpected problem or behavior', color: 'red', is_enabled: true },
          { id: 303, name: 'Feature', description: 'A request, idea, or new functionality', color: 'blue', is_enabled: true },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues') {
        return fulfillGitHubJson(route, [
          {
            id: 1,
            number: 5,
            title: 'Accessible issue row',
            body: '## Details\nBody text.',
            state: 'open',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/5',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [{ id: 1, name: 'bug', color: 'b60205', description: 'Bug' }],
            type: { id: 302, name: 'Bug', color: 'red', description: 'An unexpected problem or behavior' },
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-22T00:00:00Z',
            updated_at: '2026-12-23T00:00:00Z',
            closed_at: null,
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/5') {
        return fulfillGitHubJson(route, {
          id: 1,
          number: 5,
          title: 'Accessible issue row',
          body: '## Details\nBody text.',
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/5',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [{ id: 1, name: 'bug', color: 'b60205', description: 'Bug' }],
          type: { id: 302, name: 'Bug', color: 'red', description: 'An unexpected problem or behavior' },
          assignees: [],
          milestone: null,
          comments: 0,
          created_at: '2026-12-22T00:00:00Z',
          updated_at: '2026-12-23T00:00:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    // 1. Login Page (Light)
    await page.goto('./');
    await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Login (Light)');

    // 2. Authenticate -> Repos Page
    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Repositories (Light)');

    // 3. Quick Repo Switcher Dialog + Escape keyboard close
    await page.getByTestId('desktop-repo-switcher').click();
    const dialog = page.getByRole('dialog', { name: /switch repository/i });
    await expect(dialog).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'QuickRepoSwitcher Dialog');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // 4a. All Issues (Cross-Repo)
    await page.goto('./#/issues');
    await expect(page.getByTestId('all-issues-heading')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'All Issues (Light)');

    // 4b. Single-Repo Issue List
    await page.goto('./#/repos/ddastoor/githubissuetracker/issues');
    await expect(page.getByTestId('issue-row-5')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Issues List (Light)');

    // 5. Issue Detail
    await page.goto('./#/repos/ddastoor/githubissuetracker/issues/5');
    await expect(page.getByTestId('issue-detail-title')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Issue Detail (Light)');

    // 6. Issue Composer
    await page.goto('./#/repos/ddastoor/githubissuetracker/new');
    await expect(page.getByTestId('composer-title-input')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Issue Composer (Light)');

    // 7. Drafts Page
    await page.goto('./#/drafts');
    await expect(page.getByRole('heading', { name: /local drafts/i })).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Drafts (Light)');

    // 8. Settings Page (Light & Dark + Clear Confirmation alertdialog)
    await page.goto('./#/settings');
    await expect(page.getByRole('heading', { name: /^settings$/i })).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Settings (Light)');

    await page.getByTestId('theme-dark').click();
    await page.getByTestId('clear-all-data-button').click();
    await expect(page.getByTestId('clear-confirm-dialog')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'Settings + Clear Confirmation (Dark)');
  });
});
