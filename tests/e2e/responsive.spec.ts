import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

const VIEWPORTS = [
  { name: 'desktop-1920x1080', width: 1920, height: 1080, isMobile: false },
  { name: 'desktop-1440x900', width: 1440, height: 900, isMobile: false },
  { name: 'desktop-1366x768', width: 1366, height: 768, isMobile: false },
  { name: 'tablet-768x1024', width: 768, height: 1024, isMobile: false },
  { name: 'mobile-360x800', width: 360, height: 800, isMobile: true },
  { name: 'mobile-375x812', width: 375, height: 812, isMobile: true },
  { name: 'mobile-390x844', width: 390, height: 844, isMobile: true },
  { name: 'mobile-412x915', width: 412, height: 915, isMobile: true },
] as const;

async function setupResponsiveMocks(page: Page) {
  await page.route('https://api.github.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/user') {
      return fulfillGitHubJson(route, {
        id: 1,
        login: 'ddastoor',
        name: 'Developer',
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
          description: 'Lightweight mobile-first personal GitHub Issues tracker SPA',
          html_url: 'https://github.com/ddastoor/githubissuetracker',
          default_branch: 'main',
          open_issues_count: 2,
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
          id: 10,
          number: 7,
          title: 'Verify mobile viewport wrapping with long technical issue title and labels',
          body: 'Responsive test',
          state: 'closed',
          state_reason: 'completed',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/7',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [{ id: 1, name: 'bug', color: 'd73a4a', description: null }],
          assignees: [],
          milestone: null,
          comments: 1,
          created_at: '2026-12-22T12:00:00Z',
          updated_at: '2026-12-23T04:00:00Z',
          closed_at: '2026-12-23T04:00:00Z',
          repository: { id: 101, name: 'githubissuetracker', full_name: 'ddastoor/githubissuetracker' },
        },
      ]);
    }
    if (url.pathname === '/repos/ddastoor/githubissuetracker/issues') {
      return fulfillGitHubJson(route, [
        {
          id: 10,
          number: 7,
          title: 'Verify mobile viewport wrapping with long technical issue title and labels',
          body: '## Summary\nResponsive test content with `inline_code_identifier` and checklists.\n\n- [x] Check 360px overflow\n- [x] Check touch targets',
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/7',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [
            { id: 1, name: 'bug', color: 'd73a4a', description: null },
            { id: 2, name: 'android-chrome', color: '0075ca', description: null },
          ],
          assignees: [{ id: 1, login: 'ddastoor', avatar_url: '', html_url: '' }],
          milestone: null,
          comments: 1,
          created_at: '2026-12-22T12:00:00Z',
          updated_at: '2026-12-23T04:00:00Z',
          closed_at: null,
        },
      ]);
    }
    if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/7') {
      return fulfillGitHubJson(route, {
        id: 10,
        number: 7,
        title: 'Verify mobile viewport wrapping with long technical issue title and labels',
        body: '## Summary\nResponsive test content with `inline_code_identifier` and checklists.\n\n- [x] Check 360px overflow\n- [x] Check touch targets',
        state: 'open',
        html_url: 'https://github.com/ddastoor/githubissuetracker/issues/7',
        user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
        labels: [
          { id: 1, name: 'bug', color: 'd73a4a', description: null },
          { id: 2, name: 'android-chrome', color: '0075ca', description: null },
        ],
        assignees: [{ id: 1, login: 'ddastoor', avatar_url: '', html_url: '' }],
        milestone: null,
        comments: 1,
        created_at: '2026-12-22T12:00:00Z',
        updated_at: '2026-12-23T04:00:00Z',
        closed_at: null,
      });
    }
    if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/7/comments') {
      return fulfillGitHubJson(route, [
        {
          id: 99,
          body: 'Confirmed zero horizontal scroll on narrow mobile screens.',
          html_url: '',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          created_at: '2026-12-23T01:00:00Z',
          updated_at: '2026-12-23T01:00:00Z',
          author_association: 'OWNER',
        },
      ]);
    }
    if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
      return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
    }
    return fulfillGitHubJson(route, []);
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe('Responsive viewport matrix (§19.2)', () => {
  for (const vp of VIEWPORTS) {
    test(`verifies zero horizontal overflow & usable controls at ${vp.name}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await setupResponsiveMocks(page);

      // Login screen
      await page.goto('./');
      await expect(page.getByRole('heading', { name: /sign in with github/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:login`);

      await page.getByLabel(/personal access token/i).fill('github_pat_resp_test_12345');
      await page.getByTestId('login-submit-button').click();

      // Repos page
      await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:repos`);

      // Mobile nav & FAB check on mobile widths
      if (vp.isMobile) {
        await expect(page.getByTestId('mobile-fab-new-issue')).toBeVisible();
        const navBox = await page.getByRole('navigation', { name: /mobile navigation/i }).boundingBox();
        expect(navBox).not.toBeNull();
        expect(navBox!.height).toBeGreaterThanOrEqual(52);
      }

      // All Issues (cross-repo)
      await page.goto('./#/issues');
      await expect(page.getByTestId('all-issues-heading')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:all-issues`);

      // Issues list (single repo)
      await page.goto('./#/repos/ddastoor/githubissuetracker/issues');
      await expect(page.getByTestId('issue-row-7')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:issues`);

      if (vp.name === 'mobile-360x800') {
        mkdirSync(screenshotDir, { recursive: true });
        await page.screenshot({ path: resolve(screenshotDir, 'mobile-360-issues.png'), fullPage: true });
      }

      // Issue detail
      await page.goto('./#/repos/ddastoor/githubissuetracker/issues/7');
      await expect(page.getByTestId('issue-detail-title')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:issue-detail`);

      // Composer
      await page.goto('./#/repos/ddastoor/githubissuetracker/new');
      await expect(page.getByTestId('composer-title-input')).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:composer`);

      // Settings
      await page.goto('./#/settings');
      await expect(page.getByRole('heading', { name: /^settings$/i })).toBeVisible();
      await assertNoHorizontalOverflow(page, `${vp.name}:settings`);
    });
  }

  test('verifies 360x800 narrow mobile screen in Dark Theme + Extra Large font (20px) with zero overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await setupResponsiveMocks(page);
    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();

    await page.goto('./#/settings');
    await page.getByTestId('theme-dark').click();
    await page.getByTestId('font-size-xlarge').click();
    await assertNoHorizontalOverflow(page, 'mobile-360-dark-xlarge:settings');

    await page.goto('./#/repos/ddastoor/githubissuetracker/new');
    await expect(page.getByTestId('composer-title-input')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'mobile-360-dark-xlarge:composer');

    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({
      path: resolve(screenshotDir, 'mobile-360-composer-dark-xlarge.png'),
      fullPage: true,
    });
  });
});
