import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GitHubApiError,
  GitHubClient,
  parseLinkHeader,
  parseRateLimitHeaders,
} from '../../src/api/githubClient';

describe('githubClient utilities', () => {
  it('parses RFC 5988 Link pagination headers', () => {
    const header =
      '<https://api.github.com/user/repos?page=2&per_page=100>; rel="next", <https://api.github.com/user/repos?page=4&per_page=100>; rel="last"';
    expect(parseLinkHeader(header, 1, 100)).toEqual({
      page: 1,
      perPage: 100,
      hasNext: true,
      hasPrev: false,
      nextPage: 2,
      prevPage: null,
      lastPage: 4,
    });
    expect(parseLinkHeader(null, 2, 30)).toEqual({
      page: 2,
      perPage: 30,
      hasNext: false,
      hasPrev: true,
      nextPage: null,
      prevPage: 1,
      lastPage: null,
    });
  });

  it('parses X-RateLimit headers cleanly', () => {
    const headers = new Headers({
      'X-RateLimit-Limit': '5000',
      'X-RateLimit-Remaining': '4992',
      'X-RateLimit-Used': '8',
      'X-RateLimit-Reset': '1800000000',
      'X-RateLimit-Resource': 'core',
    });
    expect(parseRateLimitHeaders(headers)).toEqual({
      limit: 5000,
      remaining: 4992,
      used: 8,
      resetAt: 1800000000 * 1000,
      resource: 'core',
    });
    expect(parseRateLimitHeaders(new Headers())).toBeNull();
  });
});

describe('GitHubClient requests and error handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('paginates through all personal and organization repositories via Link headers', async () => {
    const onRateLimit = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 1, name: 'alpha', full_name: 'dev/alpha', owner: { id: 1, login: 'dev', avatar_url: '', html_url: '', type: 'User' } },
          ]),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              Link: '<https://api.github.com/user/repos?page=2>; rel="next"',
              'X-RateLimit-Limit': '5000',
              'X-RateLimit-Remaining': '4999',
              'X-RateLimit-Reset': '1800000000',
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 2, name: 'org-app', full_name: 'acme/org-app', owner: { id: 2, login: 'acme', avatar_url: '', html_url: '', type: 'Organization' } },
          ]),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitHubClient({ token: 'github_pat_unit_test', onRateLimit });
    const result = await client.listAllRepositories();
    expect(result.repositories.map((r) => r.full_name)).toEqual(['dev/alpha', 'acme/org-app']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onRateLimit).toHaveBeenCalledWith(expect.objectContaining({ remaining: 4999 }));
  });

  it('excludes pull requests from listIssues and searchIssues', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { id: 10, number: 1, title: 'Real Bug', state: 'open', labels: [], assignees: [] },
            { id: 11, number: 2, title: 'PR item', state: 'open', labels: [], assignees: [], pull_request: { url: 'https://api.github.com/pr/2' } },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"abc"' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            total_count: 2,
            items: [
              { id: 10, number: 1, title: 'Real Bug', state: 'open', labels: [], assignees: [] },
              { id: 12, number: 3, title: 'Search PR', state: 'open', labels: [], assignees: [], pull_request: {} },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const listRes = await client.listIssues('dev', 'alpha', { state: 'open', labels: ['bug'] });
    expect(listRes.data).toHaveLength(1);
    expect(listRes.data[0].title).toBe('Real Bug');
    expect(listRes.etag).toBe('"abc"');

    const searchRes = await client.searchIssues('dev', 'alpha', { query: 'Bug', state: 'open' });
    expect(searchRes.data.items).toHaveLength(1);
    expect(searchRes.data.items[0].number).toBe(1);
  });

  it('handles 304 Not Modified responses for conditional ETag requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 304, headers: { ETag: '"same"' } })),
    );
    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const res = await client.listIssues('dev', 'alpha', { etag: '"same"' });
    expect(res.notModified).toBe(true);
    expect(res.etag).toBe('"same"');
  });

  it('maps 401, 403 rate limit, 403 SSO, 404, 422, 500, and network failures accurately', async () => {
    const onUnauthorized = vi.fn();
    const client = new GitHubClient({ token: 'github_pat_secret_never_log', onUnauthorized });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 })));
    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'API rate limit exceeded' }), {
          status: 403,
          headers: { 'X-RateLimit-Limit': '5000', 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 300) },
        }),
      ),
    );
    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: 'rate_limited', status: 403 });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('', { status: 403, headers: { 'X-GitHub-SSO': 'required' } }),
      ),
    );
    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: 'sso_required' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    await expect(client.getRepository('dev', 'missing')).rejects.toMatchObject({ code: 'not_found' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Validation Failed', errors: [{ field: 'title', code: 'missing_field' }] }), { status: 422 }),
      ),
    );
    await expect(client.createIssue('dev', 'alpha', { title: '' })).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(GitHubApiError);
      expect((err as GitHubApiError).code).toBe('validation');
      expect((err as GitHubApiError).message).toContain('title');
      expect((err as GitHubApiError).message).not.toContain('github_pat_secret_never_log');
      return true;
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 502 })));
    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: 'server', status: 502 });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('gracefully returns empty array when org issue types return 404 or 403', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    expect(await client.listOrgIssueTypes('acme')).toEqual([]);
  });

  it('supports issue CRUD, comments, metadata endpoints, raw content blobs, and 409/403 errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/issues/5') && method === 'GET') {
          return Promise.resolve(new Response(JSON.stringify({ id: 5, number: 5, title: 'Issue 5', labels: [], assignees: [] }), { status: 200 }));
        }
        if (url.endsWith('/issues/5') && method === 'PATCH') {
          return Promise.resolve(new Response(JSON.stringify({ id: 5, number: 5, title: 'Updated', state: 'closed', labels: [], assignees: [] }), { status: 200 }));
        }
        if (url.includes('/issues/5/comments') && method === 'GET') {
          return Promise.resolve(new Response(JSON.stringify([{ id: 1, body: 'Hello' }]), { status: 200 }));
        }
        if (url.includes('/issues/5/comments') && method === 'POST') {
          return Promise.resolve(new Response(JSON.stringify({ id: 2, body: 'New comment' }), { status: 201 }));
        }
        if (url.includes('/issues/comments/2') && method === 'PATCH') {
          return Promise.resolve(new Response(JSON.stringify({ id: 2, body: 'Edited' }), { status: 200 }));
        }
        if (url.includes('/labels')) {
          return Promise.resolve(new Response(JSON.stringify([{ id: 1, name: 'bug', color: 'ff0000' }]), { status: 200 }));
        }
        if (url.includes('/assignees')) {
          return Promise.resolve(new Response(JSON.stringify([{ id: 1, login: 'dev' }]), { status: 200 }));
        }
        if (url.includes('/milestones')) {
          return Promise.resolve(new Response(JSON.stringify([{ id: 1, number: 1, title: 'v1' }]), { status: 200 }));
        }
        if (url.includes('/orgs/acme/issue-types')) {
          return Promise.resolve(new Response(JSON.stringify([{ id: 1, name: 'Bug', is_enabled: true }, { id: 2, name: 'Old', is_enabled: false }]), { status: 200 }));
        }
        if (url.includes('/repos/dev/app/issue-types')) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                { id: 10, name: 'Bug', color: 'red', is_enabled: true },
                { id: 11, name: 'Feature', color: 'blue', is_enabled: true },
                { id: 12, name: 'Disabled', color: 'gray', is_enabled: false },
              ]),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/repos/dev/app/issues?')) {
          return Promise.resolve(
            new Response(
              JSON.stringify([{ id: 100, number: 1, title: 'Typed Bug', state: 'open', labels: [], assignees: [], type: { id: 10, name: 'Bug', color: 'red' } }]),
              { status: 200 },
            ),
          );
        }
        if (url.includes('/contents/img.png')) {
          return Promise.resolve(new Response('IMG', { status: 200, headers: { 'Content-Type': 'image/png' } }));
        }
        if (url.includes('/conflict')) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Repository is empty' }), { status: 409 }));
        }
        if (url.includes('/forbidden')) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Forbidden resource' }), { status: 403 }));
        }
        return Promise.resolve(new Response('', { status: 404 }));
      }),
    );

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    expect((await client.getIssue('dev', 'app', 5)).data.number).toBe(5);
    expect((await client.updateIssue('dev', 'app', 5, { state: 'closed' })).data.state).toBe('closed');
    expect((await client.listComments('dev', 'app', 5)).data).toHaveLength(1);
    expect((await client.createComment('dev', 'app', 5, 'New comment')).data.id).toBe(2);
    expect((await client.updateComment('dev', 'app', 2, 'Edited')).data.body).toBe('Edited');
    expect((await client.listLabels('dev', 'app')).data[0].name).toBe('bug');
    expect((await client.listAssignees('dev', 'app')).data[0].login).toBe('dev');
    expect((await client.listMilestones('dev', 'app')).data[0].title).toBe('v1');
    expect((await client.listOrgIssueTypes('acme')).map((t) => t.name)).toEqual(['Bug']);
    expect((await client.listRepoIssueTypes('dev', 'app')).map((t) => t.name)).toEqual([
      'Bug',
      'Feature',
    ]);
    expect(await client.listRepoIssueTypes('dev', 'missing')).toEqual([]);
    expect((await client.listIssues('dev', 'app', { type: 'Bug' })).data[0].type?.name).toBe(
      'Bug',
    );

    const blob = await client.getRawContentBlob('dev', 'app', 'img.png', 'main');
    expect(blob.size).toBe(3);

    await expect(client.getRepository('dev', 'conflict')).rejects.toMatchObject({ code: 'conflict', status: 409 });
    await expect(client.getRepository('dev', 'forbidden')).rejects.toMatchObject({ code: 'forbidden', status: 403 });
  });

  it('lists and searches cross-repository user issues (open/closed/in-progress) and ensures labels idempotently', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/issues?') && !url.includes('/repos/') && !url.includes('/search/')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 501,
                number: 1,
                title: 'Closed cross-repo issue',
                state: 'closed',
                state_reason: 'completed',
                labels: [],
                assignees: [],
                repository: { id: 1, name: 'app', full_name: 'dev/app' },
              },
              {
                id: 502,
                number: 2,
                title: 'PR to skip',
                state: 'closed',
                labels: [],
                assignees: [],
                pull_request: { url: 'https://api.github.com/pr/2' },
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('/search/issues?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              total_count: 1,
              items: [
                {
                  id: 503,
                  number: 7,
                  title: 'Matching cross-repo search',
                  state: 'open',
                  labels: [{ id: 9, name: 'in progress', color: 'fbca04', description: null }],
                  assignees: [],
                  repository_url: 'https://api.github.com/repos/dev/other',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (url.includes('/repos/dev/existing/labels') && method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ message: 'Validation Failed' }), { status: 422 }),
        );
      }
      if (url.includes('/repos/dev/fresh/labels') && method === 'POST') {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 9, name: 'in progress', color: 'fbca04' }), {
            status: 201,
          }),
        );
      }
      return Promise.resolve(new Response('', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const closedRes = await client.listUserIssues({ filter: 'all', state: 'closed' });
    expect(closedRes.data).toHaveLength(1);
    expect(closedRes.data[0].title).toBe('Closed cross-repo issue');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/issues?filter=all&state=closed');

    const searchRes = await client.searchUserIssues({
      query: 'search',
      filter: 'created',
      state: 'open',
      labels: ['in progress'],
    });
    expect(searchRes.data.items).toHaveLength(1);
    expect(new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('q')).toContain(
      'author:@me is:open label:"in progress" search',
    );

    await expect(
      client.ensureLabelExists('dev', 'fresh', { name: 'in progress', color: '#fbca04' }),
    ).resolves.toBeUndefined();
    // 422 already_exists succeeds idempotently
    await expect(
      client.ensureLabelExists('dev', 'existing', { name: 'in progress', color: '#fbca04' }),
    ).resolves.toBeUndefined();
  });
});
