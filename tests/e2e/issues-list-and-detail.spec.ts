import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

const MOCK_ISSUES_PAGE_1 = [
  {
    id: 1001,
    number: 42,
    title: 'Fix mobile touch targets on Android Chrome',
    body: '## Context\nButtons on 360px screens need 44px height.\n\n<script>window.__xssTriggered=true</script>\n\n- [x] Inspect layout\n- [ ] Ship fix',
    state: 'open',
    state_reason: null,
    html_url: 'https://github.com/ddastoor/githubissuetracker/issues/42',
    user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
    labels: [
      { id: 1, name: 'bug', color: 'd73a4a', description: 'Something is broken' },
      { id: 2, name: 'mobile', color: '0075ca', description: 'Mobile UI' },
    ],
    assignees: [{ id: 1, login: 'ddastoor', avatar_url: '', html_url: '' }],
    milestone: { id: 10, number: 1, title: 'v0.5 Milestone', description: null, state: 'open', open_issues: 2, closed_issues: 1, due_on: null, html_url: '' },
    comments: 1,
    created_at: '2026-12-22T10:00:00Z',
    updated_at: '2026-12-23T03:00:00Z',
    closed_at: null,
    type: { id: 5, name: 'Bug' },
  },
  {
    id: 1002,
    number: 43,
    title: 'Pull request that must be hidden',
    body: 'PR body',
    state: 'open',
    html_url: 'https://github.com/ddastoor/githubissuetracker/pull/43',
    user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
    labels: [],
    assignees: [],
    milestone: null,
    comments: 0,
    created_at: '2026-12-22T11:00:00Z',
    updated_at: '2026-12-23T02:00:00Z',
    closed_at: null,
    pull_request: { url: 'https://api.github.com/repos/ddastoor/githubissuetracker/pulls/43' },
  },
];

const MOCK_ISSUES_PAGE_2 = [
  {
    id: 1003,
    number: 41,
    title: 'Older backlog issue on page 2',
    body: 'Details for issue 41',
    state: 'open',
    html_url: 'https://github.com/ddastoor/githubissuetracker/issues/41',
    user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
    labels: [],
    assignees: [],
    milestone: null,
    comments: 0,
    created_at: '2026-12-20T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
    closed_at: null,
  },
];

const MOCK_CLOSED_ISSUES = [
  {
    id: 1004,
    number: 12,
    title: 'Already completed setup task',
    body: 'All done!',
    state: 'closed',
    state_reason: 'completed',
    html_url: 'https://github.com/ddastoor/githubissuetracker/issues/12',
    user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
    labels: [],
    assignees: [],
    milestone: null,
    comments: 0,
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-19T10:00:00Z',
    closed_at: '2026-12-19T10:00:00Z',
  },
];

test.describe('Issue listing, filtering, search, pagination, and sanitized detail view', () => {
  test('filters issues, excludes PRs, supports #number lookup & pagination, and renders sanitized Markdown details', async ({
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
            description: 'Personal GitHub Issues SPA',
            html_url: 'https://github.com/ddastoor/githubissuetracker',
            default_branch: 'main',
            open_issues_count: 3,
            updated_at: '2026-12-23T04:00:00Z',
            pushed_at: '2026-12-23T04:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/labels') {
        return fulfillGitHubJson(route, [
          { id: 1, name: 'bug', color: 'd73a4a', description: 'Bug' },
          { id: 2, name: 'mobile', color: '0075ca', description: 'Mobile' },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/assignees') {
        return fulfillGitHubJson(route, [
          { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/milestones') {
        return fulfillGitHubJson(route, []);
      }
      if (url.pathname === '/issues') {
        const state = url.searchParams.get('state') || 'open';
        const labelsParam = (url.searchParams.get('labels') || '').toLowerCase();
        const crossRepoAll = [
          {
            ...MOCK_ISSUES_PAGE_1[0],
            labels: [
              ...MOCK_ISSUES_PAGE_1[0].labels,
              { id: 9, name: 'in progress', color: 'fbca04', description: 'Actively being worked on' },
            ],
            repository: { id: 101, name: 'githubissuetracker', full_name: 'ddastoor/githubissuetracker' },
          },
          {
            ...MOCK_CLOSED_ISSUES[0],
            repository: { id: 101, name: 'githubissuetracker', full_name: 'ddastoor/githubissuetracker' },
          },
          {
            id: 1005,
            number: 8,
            title: 'Won’t fix legacy experiment',
            body: 'Closed as not planned.',
            state: 'closed',
            state_reason: 'not_planned',
            html_url: 'https://github.com/ddastoor/other-app/issues/8',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [],
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-10T10:00:00Z',
            updated_at: '2026-12-12T10:00:00Z',
            closed_at: '2026-12-12T10:00:00Z',
            repository: { id: 202, name: 'other-app', full_name: 'ddastoor/other-app' },
          },
        ];
        const filtered = crossRepoAll.filter((item) => {
          if (state !== 'all' && item.state !== state) return false;
          if (labelsParam && !item.labels.some((l) => l.name.toLowerCase() === labelsParam)) {
            return false;
          }
          return true;
        });
        return fulfillGitHubJson(route, filtered);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues') {
        const state = url.searchParams.get('state') || 'open';
        const pageNum = url.searchParams.get('page') || '1';
        if (state === 'closed') {
          return fulfillGitHubJson(route, MOCK_CLOSED_ISSUES);
        }
        if (pageNum === '2') {
          return fulfillGitHubJson(route, MOCK_ISSUES_PAGE_2, {
            headers: {
              Link: '<https://api.github.com/repos/ddastoor/githubissuetracker/issues?page=1>; rel="prev"',
            },
          });
        }
        return fulfillGitHubJson(route, MOCK_ISSUES_PAGE_1, {
          headers: {
            Link: '<https://api.github.com/repos/ddastoor/githubissuetracker/issues?page=2>; rel="next", <https://api.github.com/repos/ddastoor/githubissuetracker/issues?page=2>; rel="last"',
          },
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/42') {
        return fulfillGitHubJson(route, MOCK_ISSUES_PAGE_1[0]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/42/comments') {
        return fulfillGitHubJson(route, [
          {
            id: 501,
            body: 'Verified on **Android Chrome** 360×800.',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/42#issuecomment-501',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            created_at: '2026-12-23T02:00:00Z',
            updated_at: '2026-12-23T02:00:00Z',
            author_association: 'OWNER',
          },
        ]);
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);

    // Clicking "Issues" in the sidebar from /repos opens the cross-repo All Issues view (/issues), NOT /repos (Issue #2)
    await page.getByRole('navigation', { name: /main navigation/i }).getByRole('link', { name: 'Issues' }).click();
    await expect(page).toHaveURL(/#\/issues$/);
    await expect(page.getByTestId('all-issues-heading')).toBeVisible();
    await expect(page.getByTestId('all-issue-row-ddastoor/githubissuetracker#42')).toBeVisible();

    // Switch to In Progress tab -> shows active work labeled "in progress"
    await page.getByTestId('issue-state-in_progress').click();
    await expect(page.getByTestId('all-issue-row-ddastoor/githubissuetracker#42')).toBeVisible();

    // Switch to Closed tab -> shows all closed issues across repos with Completed & Not planned badges
    await page.getByTestId('issue-state-closed').click();
    await expect(page.getByTestId('all-issue-row-ddastoor/githubissuetracker#12-closed-reason')).toHaveText('Completed');
    await expect(page.getByTestId('all-issue-row-ddastoor/other-app#8-closed-reason')).toHaveText('Not planned');
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'all-issues-closed.png'), fullPage: true });

    // Switch to All tab -> shows both open & closed issues together
    await page.getByTestId('issue-state-all').click();
    await expect(page.getByTestId('all-issue-row-ddastoor/githubissuetracker#42')).toBeVisible();
    await expect(page.getByTestId('all-issue-row-ddastoor/githubissuetracker#12')).toBeVisible();

    // Go back to Repos and open single-repository Issues view
    await page.getByRole('navigation', { name: /main navigation/i }).getByRole('link', { name: 'Repos' }).click();
    await page.getByRole('button', { name: 'ddastoor/githubissuetracker', exact: true }).click();

    // Open issues list loaded & PR #43 excluded
    await expect(page.getByTestId('issue-row-42')).toBeVisible();
    await expect(page.getByTestId('issue-row-43')).toHaveCount(0);

    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'issue-list.png'), fullPage: true });

    // Pagination Next / Previous
    await page.getByTestId('issues-next-page').click();
    await expect(page.getByTestId('issue-row-41')).toBeVisible();
    await page.getByTestId('issues-prev-page').click();
    await expect(page.getByTestId('issue-row-42')).toBeVisible();

    // Closed issues tab
    await page.getByTestId('issue-state-closed').click();
    await expect(page.getByTestId('issue-row-12')).toBeVisible();
    await page.getByTestId('issue-state-open').click();

    // Search by direct #number
    await page.getByTestId('issue-search-input').fill('#42');
    await expect(page.getByTestId('issue-row-42')).toBeVisible();

    // Open Issue Detail & verify Markdown + XSS sanitization + comments
    await page.getByTestId('issue-row-42').click();
    await expect(page.getByTestId('issue-detail-title')).toContainText('#42');
    await expect(page.getByTestId('issue-detail-body')).toContainText('Buttons on 360px screens');
    await expect(page.getByTestId('comment-501')).toContainText('Verified on Android Chrome');

    const xssTriggered = await page.evaluate(
      () => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered === true,
    );
    expect(xssTriggered).toBe(false);

    await page.screenshot({ path: resolve(screenshotDir, 'issue-detail.png'), fullPage: true });

    expect(consoleErrors).toEqual([]);
  });
});
