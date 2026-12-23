import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { STORAGE_KEYS } from '../../src/config/constants';
import { clearAllCache } from '../../src/services/storage/cacheService';
import { clearAllDrafts, createDraftId, listDrafts, saveDraft } from '../../src/services/storage/draftService';

describe('multi-module integration workflows (§20.2)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/';
    await clearAllCache();
    await clearAllDrafts();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('restores a saved local draft, submits it to GitHub, deletes the draft, and refreshes the issue list', async () => {
    const user = userEvent.setup();

    window.sessionStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, 'github_pat_int_token_12345');

    const draftId = createDraftId();
    await saveDraft({
      id: draftId,
      repoFullName: 'dev/tracker',
      title: 'Restored draft issue',
      body: '## Objective\nShip clean integration test.',
      templateId: '',
      labels: [],
      assignees: [],
      milestone: null,
      issueType: '',
      attachments: [],
      createdAt: Date.now() - 5000,
      updatedAt: Date.now(),
    });

    const issues: Array<Record<string, unknown>> = [
      {
        id: 1,
        number: 1,
        title: 'Existing issue',
        body: 'Initial',
        state: 'open',
        html_url: 'https://github.com/dev/tracker/issues/1',
        user: { id: 1, login: 'dev', avatar_url: '', html_url: '' },
        labels: [],
        assignees: [],
        milestone: null,
        comments: 0,
        created_at: '2026-12-22T00:00:00Z',
        updated_at: '2026-12-22T00:00:00Z',
        closed_at: null,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';

        if (url.endsWith('/user')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ id: 1, login: 'dev', name: 'Dev', avatar_url: '', html_url: '' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/user/repos')) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: 10,
                  name: 'tracker',
                  full_name: 'dev/tracker',
                  private: false,
                  description: 'Tracker',
                  html_url: 'https://github.com/dev/tracker',
                  default_branch: 'main',
                  open_issues_count: issues.length,
                  updated_at: '2026-12-23T00:00:00Z',
                  pushed_at: '2026-12-23T00:00:00Z',
                  archived: false,
                  has_issues: true,
                  owner: { id: 1, login: 'dev', avatar_url: '', html_url: '', type: 'User' },
                },
              ]),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/repos/dev/tracker/issues') && method === 'POST') {
          const payload = JSON.parse(String(init?.body)) as { title: string; body?: string };
          const created = {
            id: 2,
            number: 2,
            title: payload.title,
            body: payload.body ?? '',
            state: 'open',
            html_url: 'https://github.com/dev/tracker/issues/2',
            user: { id: 1, login: 'dev', avatar_url: '', html_url: '' },
            labels: [],
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-23T05:00:00Z',
            updated_at: '2026-12-23T05:00:00Z',
            closed_at: null,
          };
          issues.unshift(created);
          return Promise.resolve(
            new Response(JSON.stringify(created), {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.endsWith('/repos/dev/tracker/issues/2')) {
          return Promise.resolve(
            new Response(JSON.stringify(issues[0]), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        if (url.includes('/repos/dev/tracker/issues?')) {
          return Promise.resolve(
            new Response(JSON.stringify(issues), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    window.location.hash = `#/repos/dev/tracker/new?draft=${draftId}`;
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('composer-title-input')).toHaveValue('Restored draft issue');
    });

    await user.click(screen.getByTestId('composer-submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('issue-detail-title')).toHaveTextContent('Restored draft issue');
    });

    // Draft deleted after successful creation
    const remainingDrafts = await listDrafts();
    expect(remainingDrafts.drafts).toHaveLength(0);

    // Navigating back to issue list shows the newly created issue #2
    await user.click(screen.getByRole('link', { name: /dev\/tracker/i }));
    await waitFor(() => {
      expect(screen.getByTestId('issue-row-2')).toBeInTheDocument();
      expect(screen.getByTestId('issue-row-1')).toBeInTheDocument();
    });
  });
});
