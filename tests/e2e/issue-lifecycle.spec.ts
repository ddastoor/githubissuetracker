import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

function toBase64(text: string): string {
  return Buffer.from(text, 'utf-8').toString('base64');
}

test.describe('Full issue lifecycle (create, templates, edit + conflict, close/reopen, comments, metadata)', () => {
  test('creates an issue with templates & preview, edits with conflict detection, closes/reopens, manages metadata, and creates/edits comments', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const repoLabels = [
      { id: 1, name: 'bug', color: 'd73a4a', description: 'Bug' },
      { id: 2, name: 'enhancement', color: 'a2eeef', description: 'Feature' },
    ];
    const repoMilestones = [
      { id: 10, number: 1, title: 'Sprint 1', description: null, state: 'open', open_issues: 1, closed_issues: 0, due_on: null, html_url: '' },
    ];
    const repoIssueTypes = [
      { id: 301, name: 'Task', description: 'A specific piece of work', color: 'yellow', is_enabled: true },
      { id: 302, name: 'Bug', description: 'An unexpected problem or behavior', color: 'red', is_enabled: true },
      { id: 303, name: 'Feature', description: 'A request, idea, or new functionality', color: 'blue', is_enabled: true },
    ];

    let storedIssue: Record<string, unknown> | null = null;
    let simulateRemoteConflictOnce = false;
    const storedComments: Array<Record<string, unknown>> = [];
    let nextCommentId = 700;

    await page.route('https://api.github.com/**', async (route) => {
      const req = route.request();
      const method = req.method();
      const url = new URL(req.url());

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
            open_issues_count: 1,
            updated_at: '2026-12-23T04:00:00Z',
            pushed_at: '2026-12-23T04:00:00Z',
            archived: false,
            has_issues: true,
            permissions: { admin: true, push: true, pull: true },
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/labels' && method === 'POST') {
        const body = req.postDataJSON() as { name: string; color: string; description?: string };
        const created = {
          id: 99,
          name: body.name,
          color: body.color,
          description: body.description ?? null,
        };
        if (!repoLabels.some((l) => l.name.toLowerCase() === body.name.toLowerCase())) {
          repoLabels.push({ ...created, description: created.description ?? '' });
        }
        return fulfillGitHubJson(route, created, { status: 201 });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/labels') {
        return fulfillGitHubJson(route, repoLabels);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/assignees') {
        return fulfillGitHubJson(route, [
          { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/milestones') {
        return fulfillGitHubJson(route, repoMilestones);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issue-types') {
        return fulfillGitHubJson(route, repoIssueTypes);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
        return fulfillGitHubJson(route, [
          { name: 'agent-task.yml', path: '.github/ISSUE_TEMPLATE/agent-task.yml', type: 'file', sha: 'abc', size: 120 },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE/agent-task.yml') {
        const yml = 'name: Agent Task Form\ndescription: Task form\nbody:\n  - type: textarea\n    attributes:\n      label: Instructions\n      placeholder: Describe the change\n';
        return fulfillGitHubJson(route, {
          name: 'agent-task.yml',
          path: '.github/ISSUE_TEMPLATE/agent-task.yml',
          type: 'file',
          sha: 'abc',
          size: yml.length,
          content: toBase64(yml),
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues' && method === 'GET') {
        const typeParam = url.searchParams.get('type');
        const list = storedIssue ? [storedIssue] : [];
        const filtered = typeParam
          ? list.filter(
              (item) =>
                ((item.type as { name?: string } | null)?.name || '').toLowerCase() ===
                typeParam.toLowerCase(),
            )
          : list;
        return fulfillGitHubJson(route, filtered);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues' && method === 'POST') {
        const payload = req.postDataJSON() as {
          title: string;
          body?: string;
          labels?: string[];
          assignees?: string[];
          milestone?: number;
          type?: string;
        };
        storedIssue = {
          id: 9001,
          number: 99,
          title: payload.title,
          body: payload.body ?? '',
          state: 'open',
          state_reason: null,
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/99',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: repoLabels.filter((l) => (payload.labels ?? []).includes(l.name)),
          assignees: (payload.assignees ?? []).map((login) => ({ id: 1, login, avatar_url: '', html_url: '' })),
          milestone: repoMilestones.find((m) => m.number === payload.milestone) ?? null,
          type: repoIssueTypes.find((t) => t.name === payload.type) ?? null,
          comments: 0,
          created_at: '2026-12-23T05:00:00Z',
          updated_at: '2026-12-23T05:00:00Z',
          closed_at: null,
        };
        return fulfillGitHubJson(route, storedIssue, { status: 201 });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/99' && method === 'GET') {
        if (simulateRemoteConflictOnce && storedIssue) {
          simulateRemoteConflictOnce = false;
          storedIssue = {
            ...storedIssue,
            updated_at: '2026-12-23T05:05:00Z',
          };
        }
        return fulfillGitHubJson(route, storedIssue);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/99' && method === 'PATCH') {
        const patch = req.postDataJSON() as Record<string, unknown>;
        if (storedIssue) {
          const nextLabels = Array.isArray(patch.labels)
            ? repoLabels.filter((l) => (patch.labels as string[]).includes(l.name))
            : storedIssue.labels;
          const nextMilestone =
            'milestone' in patch
              ? repoMilestones.find((m) => m.number === patch.milestone) ?? null
              : storedIssue.milestone;
          const nextType =
            'type' in patch
              ? repoIssueTypes.find((t) => t.name === patch.type) ?? null
              : storedIssue.type;
          storedIssue = {
            ...storedIssue,
            ...patch,
            labels: nextLabels,
            milestone: nextMilestone,
            type: nextType,
            updated_at: '2026-12-23T05:10:00Z',
          };
        }
        return fulfillGitHubJson(route, storedIssue);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/99/comments' && method === 'GET') {
        return fulfillGitHubJson(route, storedComments);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/99/comments' && method === 'POST') {
        const { body } = req.postDataJSON() as { body: string };
        const created = {
          id: ++nextCommentId,
          body,
          html_url: `https://github.com/ddastoor/githubissuetracker/issues/99#issuecomment-${nextCommentId}`,
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          created_at: '2026-12-23T05:11:00Z',
          updated_at: '2026-12-23T05:11:00Z',
          author_association: 'OWNER',
        };
        storedComments.push(created);
        return fulfillGitHubJson(route, created, { status: 201 });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/issues/comments/') && method === 'PATCH') {
        const id = Number(url.pathname.split('/').pop());
        const { body } = req.postDataJSON() as { body: string };
        const idx = storedComments.findIndex((c) => c.id === id);
        if (idx !== -1) {
          storedComments[idx] = {
            ...storedComments[idx],
            body,
            updated_at: '2026-12-23T05:12:00Z',
          };
          return fulfillGitHubJson(route, storedComments[idx]);
        }
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await page.getByRole('link', { name: /new issue in ddastoor\/githubissuetracker/i }).click();

    // Verify blank title validation
    await page.getByTestId('composer-submit-button').click();
    await expect(page.getByTestId('composer-error')).toContainText(/non-empty issue title/i);

    // Select discovered YAML Issue Form template & confirm honest notice
    await expect(page.getByTestId('composer-template-select')).toContainText('Agent Task Form');
    await page.getByTestId('composer-template-select').selectOption('repo-yml-agent-task.yml');
    await expect(page.getByTestId('yaml-form-notice')).toBeVisible();

    // Verify prominent Jira-style native GitHub Issue Type dropdown is immediately visible (no Metadata click needed!)
    await expect(page.getByTestId('composer-issue-type-select')).toBeVisible();
    await expect(page.getByTestId('composer-issue-type-select')).toContainText('Bug');
    await expect(page.getByTestId('composer-issue-type-select')).toContainText('Feature');
    await expect(page.getByTestId('composer-issue-type-select')).toContainText('Task');

    // Switch to built-in Bug Report template -> auto-selects matching GitHub "Bug" Issue Type
    await page.getByTestId('composer-template-select').selectOption('builtin-bug');
    await expect(page.getByTestId('composer-issue-type-select')).toHaveValue('Bug');
    await expect(page.getByTestId('composer-issue-type-pill')).toContainText('Bug');
    await page.getByTestId('composer-title-input').fill('Fix offline retry indicator');

    // Expand metadata and choose label + assignee + milestone
    await page.getByTestId('composer-metadata-toggle').click();
    await page.getByTestId('composer-assignee-ddastoor').click();
    await page.getByTestId('composer-milestone-select').selectOption('1');

    // Rich Text WYSIWYG mode renders formatted template headings directly by default
    await expect(page.getByTestId('composer-body-editor')).toContainText('Acceptance Criteria');
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'issue-create.png'), fullPage: true });

    // Optional Markdown source tab shows clean underlying GFM
    await page.getByTestId('composer-body-markdown-tab').click();
    await expect(page.getByTestId('composer-body-textarea')).toHaveValue(/## Acceptance Criteria/);
    await page.screenshot({ path: resolve(screenshotDir, 'markdown-preview.png'), fullPage: true });
    await page.getByTestId('composer-body-rich-tab').click();

    // Submit issue -> verify GitHub Issue Type "Bug" badge on detail page & live PATCH update to "Feature"
    await page.getByTestId('composer-submit-button').click();
    await expect(page).toHaveURL(/#\/repos\/ddastoor\/githubissuetracker\/issues\/99/);
    await expect(page.getByTestId('issue-detail-title')).toContainText('Fix offline retry indicator');
    await expect(page.getByTestId('issue-detail-type-pill')).toContainText('Bug');
    await expect(page.getByTestId('detail-type-select')).toHaveValue('Bug');

    // Change Issue Type on detail page directly (2-way sync with GitHub)
    await page.getByTestId('detail-type-select').selectOption('Feature');
    await expect(page.getByTestId('issue-detail-type-pill')).toContainText('Feature');

    // Edit issue + test remote edit conflict detection
    await page.getByTestId('edit-issue-button').click();
    await page.getByTestId('edit-issue-title-input').fill('Fix offline retry indicator cleanly');
    simulateRemoteConflictOnce = true;
    await page.getByTestId('save-issue-edit-button').click();
    await expect(page.getByTestId('edit-conflict-banner')).toBeVisible();
    await page.getByTestId('conflict-overwrite-button').click();
    await expect(page.getByTestId('issue-detail-title')).toContainText('Fix offline retry indicator cleanly');

    // Mark issue as In Progress -> adds "in progress" label; closing issue automatically clears it!
    await page.getByTestId('toggle-in-progress-button').click();
    await expect(page.getByTestId('toggle-in-progress-button')).toContainText('In Progress');

    // Close and reopen issue
    await page.getByTestId('toggle-issue-state-button').click();
    await expect(page.getByTestId('issue-status-badge')).toContainText(/closed/i);
    await page.getByTestId('toggle-issue-state-button').click();
    await expect(page.getByTestId('issue-status-badge')).toContainText(/open/i);
    await expect(page.getByTestId('toggle-in-progress-button')).toContainText('Mark In Progress');

    // Manage label inline
    await page.getByTestId('manage-labels-toggle').click();
    await page.getByTestId('detail-label-toggle-enhancement').click();
    await expect(page.getByTestId('detail-label-toggle-enhancement')).toHaveAttribute('aria-pressed', 'true');

    // Add comment in Rich Text WYSIWYG mode and then edit it
    await page.getByTestId('new-comment-editor').click();
    await page.getByTestId('new-comment-editor').fill('Initial comment from mobile.');
    await page.getByTestId('post-comment-button').click();
    await expect(page.getByTestId('comment-701')).toContainText('Initial comment from mobile.');

    await page.getByTestId('edit-comment-701').click();
    await page.getByTestId('edit-comment-701-markdown-tab').click();
    await page.getByTestId('edit-comment-701-textarea').fill('Updated comment with **Markdown**.');
    await page.getByTestId('save-comment-701').click();
    await expect(page.getByTestId('comment-701')).toContainText('Updated comment with Markdown.');

    // Navigate to Issues list and verify color-coded Feature pill + Issue Type filter dropdown
    await page.goto('./#/repos/ddastoor/githubissuetracker/issues');
    await expect(page.getByTestId('issue-row-99-type')).toContainText('Feature');
    await page.getByTestId('toggle-filters-button').click();
    await page.getByTestId('type-filter-select').selectOption('Bug');
    await expect(page.getByTestId('issues-empty')).toBeVisible();
    await page.getByTestId('type-filter-select').selectOption('Feature');
    await expect(page.getByTestId('issue-row-99')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });
});
