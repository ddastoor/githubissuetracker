import type { GitHubComment, GitHubIssue, GitHubRepoPermissions, UserIssuesFilter } from '../api/types';

export const IN_PROGRESS_LABEL_NAME = 'in progress';
export const IN_PROGRESS_LABEL_SPEC = {
  name: IN_PROGRESS_LABEL_NAME,
  color: 'fbca04',
  description: 'Actively being worked on',
} as const;

export function hasInProgressLabel(issue: Pick<GitHubIssue, 'labels'>): boolean {
  return issue.labels.some((l) => l.name.toLowerCase() === IN_PROGRESS_LABEL_NAME);
}

export function extractIssueRepoFullName(
  issue: Partial<Pick<GitHubIssue, 'repository' | 'repository_url' | 'html_url'>>,
): string | null {
  if (issue.repository?.full_name) {
    return issue.repository.full_name;
  }
  if (issue.repository_url) {
    const match = /\/repos\/([^/]+\/[^/]+?)(?:\/|$)/.exec(issue.repository_url);
    if (match) return match[1];
  }
  if (issue.html_url) {
    const match = /github\.com\/([^/]+\/[^/]+)\/issues\/\d+/.exec(issue.html_url);
    if (match) return match[1];
  }
  return null;
}

export function buildUserIssuesCacheKey(params: {
  filter: UserIssuesFilter;
  state: 'open' | 'closed' | 'all';
  inProgressOnly: boolean;
  sort: 'created' | 'updated';
  direction: 'asc' | 'desc';
  page: number;
}): string {
  return `user-issues:${params.filter}:${params.state}:${params.inProgressOnly ? 'ip' : 'any'}:${params.sort}:${params.direction}:${params.page}`;
}

/**
 * Parses "#42" or "42" for instant direct issue number lookup.
 */
export function parseIssueNumberQuery(query: string): number | null {
  const trimmed = query.trim();
  const match = /^#?(\d+)$/.exec(trimmed);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Calculates WCAG contrast text color (#0f172a vs #ffffff) for a 6-digit GitHub label hex.
 */
export function getLabelTextColor(hexColor: string): '#0f172a' | '#ffffff' {
  const cleaned = hexColor.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return '#0f172a';
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;

  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.36 ? '#0f172a' : '#ffffff';
}

export function normalizeHexColor(hexColor: string): string {
  const cleaned = hexColor.replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? `#${cleaned}` : '#e2e8f0';
}

export function getIssueTypeDotClass(color?: string | null): string {
  switch ((color || '').toLowerCase()) {
    case 'red':
      return 'bg-red-500';
    case 'blue':
      return 'bg-blue-500';
    case 'yellow':
      return 'bg-amber-500';
    case 'green':
      return 'bg-emerald-500';
    case 'purple':
      return 'bg-purple-500';
    case 'orange':
      return 'bg-orange-500';
    case 'pink':
      return 'bg-pink-500';
    default:
      return 'bg-slate-400';
  }
}

export function buildIssueListCacheKey(params: {
  owner: string;
  repo: string;
  state: 'open' | 'closed' | 'all';
  sort: 'created' | 'updated';
  direction: 'asc' | 'desc';
  labels: string[];
  assignee: string;
  type?: string;
  page: number;
}): string {
  const sortedLabels = [...params.labels].sort().join(',');
  const typeSegment = params.type ? `:type=${params.type.toLowerCase()}` : '';
  return `issues:${params.owner.toLowerCase()}/${params.repo.toLowerCase()}:${params.state}:${params.sort}:${params.direction}:${sortedLabels}:${params.assignee}${typeSegment}:${params.page}`;
}

export function buildRepoMetaCacheKey(owner: string, repo: string): string {
  return `repo-meta:${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

export function canEditComment(
  comment: GitHubComment,
  currentUserLogin: string | undefined,
  repoPermissions?: GitHubRepoPermissions,
): boolean {
  if (!currentUserLogin) return false;
  if (comment.user?.login?.toLowerCase() === currentUserLogin.toLowerCase()) return true;
  return Boolean(repoPermissions?.admin || repoPermissions?.maintain || repoPermissions?.push);
}

export function formatFullDateTime(isoDate: string | null | undefined): string {
  if (!isoDate) return 'Unknown date';
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Unknown date';
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
