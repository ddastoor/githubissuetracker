import { describe, expect, it } from 'vitest';
import type { GitHubComment } from '../../src/api/types';
import {
  buildIssueListCacheKey,
  buildUserIssuesCacheKey,
  canEditComment,
  extractIssueRepoFullName,
  formatFullDateTime,
  getIssueTypeDotClass,
  getLabelTextColor,
  hasInProgressLabel,
  normalizeHexColor,
  parseIssueNumberQuery,
} from '../../src/services/issueService';

describe('issueService', () => {
  it('parses direct issue numbers with or without # prefix', () => {
    expect(parseIssueNumberQuery('#42')).toBe(42);
    expect(parseIssueNumberQuery(' 108 ')).toBe(108);
    expect(parseIssueNumberQuery('#0')).toBeNull();
    expect(parseIssueNumberQuery('bug #42')).toBeNull();
    expect(parseIssueNumberQuery('')).toBeNull();
  });

  it('selects WCAG-contrasting text colors for light and dark label hex values', () => {
    expect(getLabelTextColor('ffffff')).toBe('#0f172a');
    expect(getLabelTextColor('fef2c0')).toBe('#0f172a');
    expect(getLabelTextColor('0e8a16')).toBe('#ffffff');
    expect(getLabelTextColor('b60205')).toBe('#ffffff');
    expect(getLabelTextColor('invalid')).toBe('#0f172a');
    expect(normalizeHexColor('b60205')).toBe('#b60205');
    expect(normalizeHexColor('nope')).toBe('#e2e8f0');
  });

  it('builds deterministic cache keys regardless of label order', () => {
    const k1 = buildIssueListCacheKey({
      owner: 'Dev',
      repo: 'App',
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      labels: ['ui', 'bug'],
      assignee: 'dev',
      page: 1,
    });
    const k2 = buildIssueListCacheKey({
      owner: 'dev',
      repo: 'app',
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      labels: ['bug', 'ui'],
      assignee: 'dev',
      page: 1,
    });
    expect(k1).toBe(k2);
  });

  it('checks comment edit permission accurately', () => {
    const comment: GitHubComment = {
      id: 1,
      body: 'Hi',
      html_url: '',
      user: { id: 1, login: 'alice', avatar_url: '', html_url: '' },
      created_at: '2026-12-22T00:00:00Z',
      updated_at: '2026-12-22T00:00:00Z',
    };
    expect(canEditComment(comment, 'alice')).toBe(true);
    expect(canEditComment(comment, 'bob')).toBe(false);
    expect(canEditComment(comment, 'bob', { push: true })).toBe(true);
    expect(canEditComment(comment, undefined, { admin: true })).toBe(false);
  });

  it('formats dates gracefully', () => {
    expect(formatFullDateTime(null)).toBe('Unknown date');
    expect(formatFullDateTime('2026-12-22T18:30:00Z')).not.toBe('Unknown date');
  });

  it('maps GitHub issue type colors and includes type in cache key when set', () => {
    expect(getIssueTypeDotClass('red')).toBe('bg-red-500');
    expect(getIssueTypeDotClass('BLUE')).toBe('bg-blue-500');
    expect(getIssueTypeDotClass('yellow')).toBe('bg-amber-500');
    expect(getIssueTypeDotClass('green')).toBe('bg-emerald-500');
    expect(getIssueTypeDotClass('purple')).toBe('bg-purple-500');
    expect(getIssueTypeDotClass('orange')).toBe('bg-orange-500');
    expect(getIssueTypeDotClass('pink')).toBe('bg-pink-500');
    expect(getIssueTypeDotClass(null)).toBe('bg-slate-400');

    const withType = buildIssueListCacheKey({
      owner: 'dev',
      repo: 'app',
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      labels: [],
      assignee: '',
      type: 'Bug',
      page: 1,
    });
    const withoutType = buildIssueListCacheKey({
      owner: 'dev',
      repo: 'app',
      state: 'open',
      sort: 'updated',
      direction: 'desc',
      labels: [],
      assignee: '',
      page: 1,
    });
    expect(withType).not.toBe(withoutType);
    expect(withType).toContain(':type=bug:');
  });

  it('extracts repo full name, detects in progress label, and builds user issues cache keys', () => {
    expect(
      extractIssueRepoFullName({
        repository: { id: 1, name: 'app', full_name: 'dev/app' },
      }),
    ).toBe('dev/app');
    expect(
      extractIssueRepoFullName({
        repository_url: 'https://api.github.com/repos/acme/platform',
      }),
    ).toBe('acme/platform');
    expect(
      extractIssueRepoFullName({
        html_url: 'https://github.com/octo/repo/issues/42',
      }),
    ).toBe('octo/repo');
    expect(extractIssueRepoFullName({ html_url: '' })).toBeNull();

    expect(
      hasInProgressLabel({
        labels: [{ id: 1, name: 'In Progress', color: 'fbca04', description: null }],
      }),
    ).toBe(true);
    expect(
      hasInProgressLabel({
        labels: [{ id: 1, name: 'bug', color: 'd73a4a', description: null }],
      }),
    ).toBe(false);

    expect(
      buildUserIssuesCacheKey({
        filter: 'all',
        state: 'closed',
        inProgressOnly: false,
        sort: 'updated',
        direction: 'desc',
        page: 1,
      }),
    ).toBe('user-issues:all:closed:any:updated:desc:1');
  });
});
