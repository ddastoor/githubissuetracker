import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  Building2,
  CircleDot,
  ExternalLink,
  FolderGit2,
  Lock,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import { SyncStatusBadge } from '../components/common/SyncStatusBadge';
import { useAuth } from '../context/AuthContext';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import {
  filterAndSortRepositories,
  formatRelativeDate,
  type RepoFilterMode,
} from '../services/repoService';

const FILTER_TABS: ReadonlyArray<{ value: RepoFilterMode; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'favourites', label: 'Favourites' },
  { value: 'recent', label: 'Recent' },
  { value: 'personal', label: 'Personal' },
  { value: 'organizations', label: 'Orgs' },
  { value: 'private', label: 'Private' },
];

export function ReposPage() {
  const { session } = useAuth();
  const { repositories, repoSync, refreshRepositories } = useGitHub();
  const { settings, toggleFavouriteRepo, setDefaultRepo, recordRecentRepo } = useSettings();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RepoFilterMode>('all');

  const favSet = useMemo(
    () => new Set(settings.favouriteRepos.map((r) => r.toLowerCase())),
    [settings.favouriteRepos],
  );

  const visibleRepos = useMemo(
    () =>
      filterAndSortRepositories(repositories, {
        query,
        filter,
        favouriteRepos: settings.favouriteRepos,
        recentRepos: settings.recentRepos,
        defaultRepo: settings.defaultRepo,
        currentUserLogin: session?.user.login,
      }),
    [
      repositories,
      query,
      filter,
      settings.favouriteRepos,
      settings.recentRepos,
      settings.defaultRepo,
      session?.user.login,
    ],
  );

  function openRepoIssues(fullName: string) {
    recordRecentRepo(fullName);
    navigate(`/repos/${fullName}/issues`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Repositories</h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Choose a personal or organization repository to view or create issues.
          </p>
        </div>
        <SyncStatusBadge sync={repoSync} onRefresh={() => void refreshRepositories()} />
      </div>

      {repoSync.error && (
        <div
          role="alert"
          data-testid="repos-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{repoSync.error}</span>
          </div>
          <button
            type="button"
            onClick={() => void refreshRepositories()}
            className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-xl">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by owner, repository name, or description…"
            aria-label="Search repositories"
            data-testid="repo-search-input"
            className="touch-btn w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] pl-10 pr-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter repositories">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`repo-filter-${tab.value}`}
                onClick={() => setFilter(tab.value)}
                className={`min-h-9 rounded-full border px-3 text-xs font-medium ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading Skeleton */}
      {repoSync.state === 'loading' && repositories.length === 0 && (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="density-card h-20 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Empty States */}
      {repoSync.state !== 'loading' && repositories.length === 0 && !repoSync.error && (
        <div
          data-testid="repos-empty"
          className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-center space-y-2 py-8"
        >
          <FolderGit2 className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          <h2 className="text-base font-semibold">No repositories available</h2>
          <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
            Your GitHub token does not currently have access to any repositories. If you use a
            fine-grained PAT, verify which repositories are selected under Repository access.
          </p>
        </div>
      )}

      {repositories.length > 0 && visibleRepos.length === 0 && (
        <div
          data-testid="repos-filter-empty"
          className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-center space-y-2 py-8"
        >
          <h2 className="text-base font-semibold">No matching repositories</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Try clearing your search text or switching back to the All filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
            className="touch-btn mt-1 inline-flex items-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            Reset filters
          </button>
        </div>
      )}

      {/* Repository List */}
      {visibleRepos.length > 0 && (
        <ul data-testid="repo-list" className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {visibleRepos.map((repo) => {
            const isFav = favSet.has(repo.full_name.toLowerCase());
            const isDefault =
              settings.defaultRepo !== null &&
              settings.defaultRepo.toLowerCase() === repo.full_name.toLowerCase();

            return (
              <li
                key={repo.id}
                data-testid={`repo-card-${repo.full_name}`}
                className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col justify-between gap-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openRepoIssues(repo.full_name)}
                      className="min-w-0 text-left text-base font-semibold text-[var(--text-primary)] hover:text-[var(--accent-soft-text)] hover:underline break-words"
                    >
                      <span className="text-[var(--text-secondary)] font-normal">
                        {repo.owner.login}/
                      </span>
                      {repo.name}
                    </button>

                    {repo.private && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[0.7rem] font-medium text-[var(--text-secondary)]">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Private
                      </span>
                    )}

                    {repo.owner.type === 'Organization' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[0.7rem] font-medium text-[var(--text-secondary)]">
                        <Building2 className="h-3 w-3" aria-hidden="true" />
                        Org
                      </span>
                    )}

                    {isDefault && (
                      <span
                        data-testid={`default-badge-${repo.full_name}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[0.7rem] font-semibold text-[var(--accent-soft-text)]"
                      >
                        Default
                      </span>
                    )}

                    {repo.archived && (
                      <span className="rounded-full border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2 py-0.5 text-[0.7rem] font-medium text-[var(--warning)]">
                        Archived
                      </span>
                    )}
                  </div>

                  {repo.description && (
                    <p className="text-sm text-[var(--text-secondary)] line-clamp-2">
                      {repo.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <CircleDot className="h-3.5 w-3.5 text-[var(--open-green)]" aria-hidden="true" />
                      {repo.open_issues_count} open
                    </span>
                    <span>Updated {formatRelativeDate(repo.updated_at)}</span>
                    {!repo.has_issues && (
                      <span className="text-[var(--warning)]">Issues disabled</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--border-subtle)] pt-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleFavouriteRepo(repo.full_name)}
                    aria-pressed={isFav}
                    aria-label={isFav ? `Remove ${repo.full_name} from favourites` : `Add ${repo.full_name} to favourites`}
                    data-testid={`fav-repo-${repo.full_name}`}
                    className={`touch-btn inline-flex items-center justify-center rounded-xl border px-2.5 text-xs font-medium ${
                      isFav
                        ? 'border-amber-400 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Star
                      className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDefaultRepo(isDefault ? null : repo.full_name)}
                    aria-pressed={isDefault}
                    aria-label={isDefault ? `Default repository: ${repo.full_name} (click to unset)` : `Set default repository: ${repo.full_name}`}
                    data-testid={`default-repo-${repo.full_name}`}
                    className={`touch-btn inline-flex items-center gap-1 rounded-xl border px-2.5 text-xs font-medium ${
                      isDefault
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isDefault ? 'Default' : 'Set default'}</span>
                  </button>

                  <Link
                    to={`/repos/${repo.full_name}/new`}
                    onClick={() => recordRecentRepo(repo.full_name)}
                    aria-label={`New issue in ${repo.full_name}`}
                    className="touch-btn inline-flex items-center gap-1 rounded-xl bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>New</span>
                  </Link>

                  <a
                    href={repo.html_url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${repo.full_name} on GitHub`}
                    title="Open on GitHub"
                    className="touch-btn inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
