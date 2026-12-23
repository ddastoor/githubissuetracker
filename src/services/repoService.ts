import type { GitHubRepository } from '../api/types';

export type RepoFilterMode = 'all' | 'favourites' | 'recent' | 'personal' | 'organizations' | 'private';

export function filterAndSortRepositories(
  repositories: GitHubRepository[],
  options: {
    query: string;
    filter: RepoFilterMode;
    favouriteRepos: string[];
    recentRepos: string[];
    defaultRepo: string | null;
    currentUserLogin?: string;
  },
): GitHubRepository[] {
  const q = options.query.trim().toLowerCase();
  const favSet = new Set(options.favouriteRepos.map((r) => r.toLowerCase()));
  const recentOrder = new Map(
    options.recentRepos.map((r, idx) => [r.toLowerCase(), idx]),
  );
  const defaultLower = options.defaultRepo?.toLowerCase() ?? null;
  const userLoginLower = options.currentUserLogin?.toLowerCase() ?? null;

  const filtered = repositories.filter((repo) => {
    const fullLower = repo.full_name.toLowerCase();

    if (options.filter === 'favourites' && !favSet.has(fullLower)) return false;
    if (options.filter === 'recent' && !recentOrder.has(fullLower)) return false;
    if (options.filter === 'private' && !repo.private) return false;
    if (options.filter === 'organizations') {
      const isOrg =
        repo.owner.type === 'Organization' ||
        (userLoginLower !== null && repo.owner.login.toLowerCase() !== userLoginLower);
      if (!isOrg) return false;
    }
    if (options.filter === 'personal') {
      const isPersonal =
        repo.owner.type !== 'Organization' &&
        (userLoginLower === null || repo.owner.login.toLowerCase() === userLoginLower);
      if (!isPersonal) return false;
    }

    if (!q) return true;
    return (
      fullLower.includes(q) ||
      repo.name.toLowerCase().includes(q) ||
      repo.owner.login.toLowerCase().includes(q) ||
      (repo.description ? repo.description.toLowerCase().includes(q) : false)
    );
  });

  return [...filtered].sort((a, b) => {
    if (options.filter === 'recent') {
      const ra = recentOrder.get(a.full_name.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
      const rb = recentOrder.get(b.full_name.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
      return ra - rb;
    }
    const aDef = a.full_name.toLowerCase() === defaultLower ? 1 : 0;
    const bDef = b.full_name.toLowerCase() === defaultLower ? 1 : 0;
    if (aDef !== bDef) return bDef - aDef;

    const aFav = favSet.has(a.full_name.toLowerCase()) ? 1 : 0;
    const bFav = favSet.has(b.full_name.toLowerCase()) ? 1 : 0;
    if (aFav !== bFav) return bFav - aFav;

    return Date.parse(b.updated_at || '') - Date.parse(a.updated_at || '');
  });
}

export function formatRelativeDate(isoDate: string | null | undefined): string {
  if (!isoDate) return 'unknown';
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'unknown';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
