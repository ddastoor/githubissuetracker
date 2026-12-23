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
});
