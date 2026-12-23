import { describe, expect, it } from 'vitest';
import type { GitHubRepository } from '../../src/api/types';
import { filterAndSortRepositories, formatRelativeDate } from '../../src/services/repoService';

function makeRepo(overrides: Partial<GitHubRepository>): GitHubRepository {
  return {
    id: 1,
    name: 'repo',
    full_name: 'dev/repo',
    private: false,
    description: 'Sample repository',
    html_url: 'https://github.com/dev/repo',
    default_branch: 'main',
    open_issues_count: 3,
    updated_at: '2026-12-20T10:00:00Z',
    pushed_at: '2026-12-20T10:00:00Z',
    archived: false,
    has_issues: true,
    owner: { id: 1, login: 'dev', avatar_url: '', html_url: '', type: 'User' },
    ...overrides,
  };
}

describe('repoService', () => {
  const repos: GitHubRepository[] = [
    makeRepo({ id: 1, name: 'personal-a', full_name: 'dev/personal-a', updated_at: '2026-12-20T10:00:00Z' }),
    makeRepo({ id: 2, name: 'private-b', full_name: 'dev/private-b', private: true, updated_at: '2026-12-22T10:00:00Z', description: 'Secret mobile app' }),
    makeRepo({
      id: 3,
      name: 'org-service',
      full_name: 'acme/org-service',
      private: true,
      updated_at: '2026-12-21T10:00:00Z',
      owner: { id: 9, login: 'acme', avatar_url: '', html_url: '', type: 'Organization' },
    }),
  ];

  it('sorts default first, then favourites, then most recently updated', () => {
    const result = filterAndSortRepositories(repos, {
      query: '',
      filter: 'all',
      favouriteRepos: ['acme/org-service'],
      recentRepos: [],
      defaultRepo: 'dev/personal-a',
      currentUserLogin: 'dev',
    });
    expect(result.map((r) => r.full_name)).toEqual([
      'dev/personal-a',
      'acme/org-service',
      'dev/private-b',
    ]);
  });

  it('filters by favourites, recent order, personal, organizations, private, and search query', () => {
    expect(
      filterAndSortRepositories(repos, {
        query: '',
        filter: 'organizations',
        favouriteRepos: [],
        recentRepos: [],
        defaultRepo: null,
        currentUserLogin: 'dev',
      }).map((r) => r.full_name),
    ).toEqual(['acme/org-service']);

    expect(
      filterAndSortRepositories(repos, {
        query: '',
        filter: 'personal',
        favouriteRepos: [],
        recentRepos: [],
        defaultRepo: null,
        currentUserLogin: 'dev',
      }).map((r) => r.full_name),
    ).toEqual(['dev/private-b', 'dev/personal-a']);

    expect(
      filterAndSortRepositories(repos, {
        query: '',
        filter: 'recent',
        favouriteRepos: [],
        recentRepos: ['dev/personal-a', 'acme/org-service'],
        defaultRepo: null,
      }).map((r) => r.full_name),
    ).toEqual(['dev/personal-a', 'acme/org-service']);

    expect(
      filterAndSortRepositories(repos, {
        query: 'mobile',
        filter: 'private',
        favouriteRepos: [],
        recentRepos: [],
        defaultRepo: null,
      }).map((r) => r.full_name),
    ).toEqual(['dev/private-b']);
  });

  it('formats relative dates cleanly', () => {
    expect(formatRelativeDate(null)).toBe('unknown');
    expect(formatRelativeDate(new Date(Date.now() - 20_000).toISOString())).toBe('just now');
    expect(formatRelativeDate(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5m ago');
    expect(formatRelativeDate(new Date(Date.now() - 3 * 3600_000).toISOString())).toBe('3h ago');
    expect(formatRelativeDate(new Date(Date.now() - 4 * 86400_000).toISOString())).toBe('4d ago');
    expect(formatRelativeDate('2025-01-15T10:00:00Z')).toMatch(/2025/);
  });
});
