import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  CircleSlash,
  Clock,
  ExternalLink,
  Filter,
  FolderGit2,
  Layers,
  MessageSquare,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  GitHubIssue,
  GitHubIssueType,
  GitHubLabel,
  GitHubMilestone,
  GitHubUser,
  PaginationInfo,
  SyncStatus,
  UserIssuesFilter,
} from '../api/types';
import { GitHubApiError } from '../api/githubClient';
import { SyncStatusBadge } from '../components/common/SyncStatusBadge';
import { IssueTypePill } from '../components/issues/IssueTypePill';
import { LabelPill } from '../components/issues/LabelPill';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import {
  buildIssueListCacheKey,
  buildRepoMetaCacheKey,
  buildUserIssuesCacheKey,
  extractIssueRepoFullName,
  IN_PROGRESS_LABEL_NAME,
  parseIssueNumberQuery,
} from '../services/issueService';
import { formatRelativeDate } from '../services/repoService';
import { getCached, setCached } from '../services/storage/cacheService';

export interface CachedRepoMetadata {
  labels: GitHubLabel[];
  assignees: GitHubUser[];
  milestones: GitHubMilestone[];
  issueTypes?: GitHubIssueType[];
}

type IssueStatusTab = 'open' | 'in_progress' | 'closed' | 'all';

const STATUS_TABS: ReadonlyArray<{ value: IssueStatusTab; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
];

const FOREGROUND_STALE_MS = 45_000;

function IssueListRow({
  issue,
  repoFullName,
  showRepoBadge = false,
  testId,
}: {
  issue: GitHubIssue;
  repoFullName: string;
  showRepoBadge?: boolean;
  testId: string;
}) {
  const isClosed = issue.state === 'closed';
  const isNotPlanned = isClosed && issue.state_reason === 'not_planned';

  return (
    <li data-testid={testId}>
      <Link
        to={`/repos/${repoFullName}/issues/${issue.number}`}
        className="density-row flex items-start gap-3 hover:bg-[var(--bg-subtle)]"
      >
        <div className="mt-1 shrink-0">
          {!isClosed ? (
            <CircleDot
              className="h-4 w-4 text-[var(--open-green)]"
              aria-label="Open issue"
            />
          ) : isNotPlanned ? (
            <CircleSlash
              className="h-4 w-4 text-[var(--text-muted)]"
              aria-label="Closed as not planned"
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4 text-[var(--closed-purple)]"
              aria-label="Closed as completed"
            />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {showRepoBadge && (
              <span className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-secondary)] break-all">
                {repoFullName}
              </span>
            )}
            <span className="font-semibold text-[var(--text-primary)] break-words">
              {issue.title}
            </span>
            <span className="text-xs font-mono text-[var(--text-muted)]">#{issue.number}</span>
            {issue.type?.name && (
              <IssueTypePill
                type={issue.type}
                testId={`${testId}-type`}
              />
            )}
            {isClosed && (
              <span
                data-testid={`${testId}-closed-reason`}
                className={`rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 py-0.5 text-xs font-medium ${
                  isNotPlanned ? 'text-[var(--text-secondary)]' : 'text-[var(--closed-purple)]'
                }`}
              >
                {isNotPlanned ? 'Not planned' : 'Completed'}
              </span>
            )}
          </div>

          {issue.labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {issue.labels.map((label) => (
                <LabelPill key={label.id} label={label} />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
            <span>
              Opened {formatRelativeDate(issue.created_at)}
              {issue.user ? ` by @${issue.user.login}` : ''}
            </span>
            {isClosed && issue.closed_at && (
              <span>Closed {formatRelativeDate(issue.closed_at)}</span>
            )}
            <span>Updated {formatRelativeDate(issue.updated_at)}</span>
            {issue.milestone && <span>Milestone: {issue.milestone.title}</span>}
            {issue.assignees.length > 0 && (
              <span>Assigned: {issue.assignees.map((a) => `@${a.login}`).join(', ')}</span>
            )}
            {issue.comments > 0 && (
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                {issue.comments}
              </span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}

export function IssuesPage() {
  const params = useParams<{ owner?: string; repo?: string }>();
  const { client, repositories, findRepository } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();

  if (params.owner && params.repo) {
    const fullName = `${params.owner}/${params.repo}`;
    return (
      <RepoIssuesView
        key={fullName}
        owner={params.owner}
        repo={params.repo}
        client={client}
        findRepository={findRepository}
        recordRecentRepo={recordRecentRepo}
      />
    );
  }

  return (
    <AllIssuesView
      client={client}
      repositories={repositories}
      defaultRepo={settings.defaultRepo}
    />
  );
}

function AllIssuesView({
  client,
  repositories,
  defaultRepo,
}: {
  client: ReturnType<typeof useGitHub>['client'];
  repositories: ReturnType<typeof useGitHub>['repositories'];
  defaultRepo: string | null;
}) {
  const navigate = useNavigate();

  const [statusTab, setStatusTab] = useState<IssueStatusTab>('open');
  const [scopeFilter, setScopeFilter] = useState<UserIssuesFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'created'>('updated');
  const [direction, setDirection] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [pagination, setPagination] = useState<PaginationInfo | null>(null);
  const [sync, setSync] = useState<SyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
    error: null,
  });

  const abortRef = useRef<AbortController | null>(null);
  const lastSyncRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const apiState: 'open' | 'closed' | 'all' = statusTab === 'in_progress' ? 'open' : statusTab;
  const inProgressOnly = statusTab === 'in_progress';

  const loadIssues = useCallback(
    async (opts: { hydrateCache?: boolean } = {}) => {
      if (!client) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const isSearch = debouncedQuery.length > 0;
      const cacheKey = buildUserIssuesCacheKey({
        filter: scopeFilter,
        state: apiState,
        inProgressOnly,
        sort: sortBy,
        direction,
        page,
      });

      let hadCached = false;
      let cachedEtag: string | undefined;

      if (!isSearch && opts.hydrateCache) {
        const cached = await getCached<{ issues: GitHubIssue[]; pagination: PaginationInfo | null }>(
          cacheKey,
        );
        if (!controller.signal.aborted && cached?.data) {
          hadCached = true;
          cachedEtag = cached.etag ?? undefined;
          setIssues(cached.data.issues);
          setPagination(cached.data.pagination);
          lastSyncRef.current = cached.cachedAt;
          setSync({ state: 'refreshing', lastSyncedAt: cached.cachedAt, error: null });
        }
      }

      if (!hadCached) {
        setSync((prev) => ({
          state: prev.lastSyncedAt ? 'refreshing' : 'loading',
          lastSyncedAt: prev.lastSyncedAt,
          error: null,
        }));
      }

      try {
        if (isSearch) {
          const res = await client.searchUserIssues({
            query: debouncedQuery,
            filter: scopeFilter,
            state: apiState,
            labels: inProgressOnly ? [IN_PROGRESS_LABEL_NAME] : undefined,
            sort: sortBy,
            direction,
            page,
            perPage: 30,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const now = Date.now();
          setIssues(res.data.items);
          setPagination(res.pagination);
          lastSyncRef.current = now;
          setSync({ state: 'synced', lastSyncedAt: now, error: null });
          return;
        }

        const res = await client.listUserIssues({
          filter: scopeFilter,
          state: apiState,
          labels: inProgressOnly ? [IN_PROGRESS_LABEL_NAME] : undefined,
          sort: sortBy,
          direction,
          page,
          perPage: 30,
          etag: opts.hydrateCache ? cachedEtag : undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const now = Date.now();
        if (res.notModified) {
          lastSyncRef.current = now;
          setSync({ state: 'synced', lastSyncedAt: now, error: null });
          return;
        }
        setIssues(res.data);
        setPagination(res.pagination);
        lastSyncRef.current = now;
        setSync({ state: 'synced', lastSyncedAt: now, error: null });
        await setCached(cacheKey, { issues: res.data, pagination: res.pagination }, res.etag);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message = err instanceof Error ? err.message : 'Unable to load issues from GitHub.';
        setSync((prev) => ({
          state: hadCached || prev.lastSyncedAt ? 'cached' : 'error',
          lastSyncedAt: prev.lastSyncedAt,
          error: message,
        }));
      }
    },
    [client, scopeFilter, apiState, inProgressOnly, debouncedQuery, sortBy, direction, page],
  );

  useEffect(() => {
    void loadIssues({ hydrateCache: true });
    return () => abortRef.current?.abort();
  }, [loadIssues]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      const last = lastSyncRef.current ?? 0;
      if (Date.now() - last > FOREGROUND_STALE_MS) {
        void loadIssues({ hydrateCache: false });
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadIssues]);

  function clearFilters() {
    setSearchInput('');
    setDebouncedQuery('');
    setScopeFilter('all');
    setSortBy('updated');
    setDirection('desc');
    setPage(1);
  }

  const activeFilterCount = scopeFilter !== 'all' ? 1 : 0;
  const newIssueHref = defaultRepo ? `/repos/${defaultRepo}/new` : '/new';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 data-testid="all-issues-heading" className="text-2xl font-semibold tracking-tight">
              All Issues
            </h1>
            <Link
              to="/repos"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <FolderGit2 className="h-3 w-3" aria-hidden="true" />
              Browse repos
            </Link>
          </div>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Track open, in-progress, and closed issues across all your GitHub repositories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SyncStatusBadge sync={sync} onRefresh={() => void loadIssues({ hydrateCache: false })} />
          <Link
            to={newIssueHref}
            data-testid="issues-new-button"
            className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Issue</span>
          </Link>
        </div>
      </div>

      {/* Error Banner */}
      {sync.error && (
        <div
          role="alert"
          data-testid="issues-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{sync.error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadIssues({ hydrateCache: false })}
            className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search, Status Tabs & Filter Toolbar */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search issues across all repositories…"
              aria-label="Search issues across all repositories"
              data-testid="issue-search-input"
              className="touch-btn w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex flex-wrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5"
              role="tablist"
              aria-label="Issue status filter"
            >
              {STATUS_TABS.map((tab) => {
                const active = statusTab === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`issue-state-${tab.value}`}
                    onClick={() => {
                      setStatusTab(tab.value);
                      setPage(1);
                    }}
                    className={`min-h-9 rounded-lg px-3 text-xs font-medium ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              data-testid="toggle-filters-button"
              className={`touch-btn inline-flex items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                showFilters || activeFilterCount > 0
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Filters, Repo Jump & Sort */}
        {showFilters && (
          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="all-issues-repo-jump"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Repository
                </label>
                <select
                  id="all-issues-repo-jump"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      navigate(`/repos/${e.target.value}/issues`);
                    }
                  }}
                  data-testid="all-issues-repo-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="">All repositories</option>
                  {repositories.map((r) => (
                    <option key={r.id} value={r.full_name}>
                      {r.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="all-issues-scope"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Scope
                </label>
                <select
                  id="all-issues-scope"
                  value={scopeFilter}
                  onChange={(e) => {
                    setScopeFilter(e.target.value as UserIssuesFilter);
                    setPage(1);
                  }}
                  data-testid="scope-filter-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="all">All my issues</option>
                  <option value="created">Created by me</option>
                  <option value="assigned">Assigned to me</option>
                  <option value="mentioned">Mentioned</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="all-issues-sort"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Sort by
                </label>
                <select
                  id="all-issues-sort"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as 'updated' | 'created');
                    setPage(1);
                  }}
                  data-testid="sort-by-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="updated">Last updated</option>
                  <option value="created">Creation date</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="all-issues-direction"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Order
                </label>
                <select
                  id="all-issues-direction"
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value as 'desc' | 'asc');
                    setPage(1);
                  }}
                  data-testid="sort-direction-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="desc">Newest first</option>
                  <option value="asc">Oldest first</option>
                </select>
              </div>
            </div>

            {(activeFilterCount > 0 || debouncedQuery) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear all filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {sync.state === 'loading' && issues.length === 0 && (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-20 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Empty State */}
      {sync.state !== 'loading' && issues.length === 0 && !sync.error && (
        <div
          data-testid="issues-empty"
          className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] py-10 text-center space-y-2"
        >
          {statusTab === 'in_progress' ? (
            <Clock className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <CircleDot className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          )}
          <h2 className="text-base font-semibold">
            {debouncedQuery || activeFilterCount > 0
              ? 'No issues match your filters'
              : statusTab === 'in_progress'
                ? 'No issues marked In Progress'
                : statusTab === 'closed'
                  ? 'No closed issues found'
                  : statusTab === 'open'
                    ? 'No open issues found'
                    : 'No issues found'}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {statusTab === 'in_progress'
              ? 'Open any issue and click "Mark In Progress" (or add the "in progress" label) to track active work here.'
              : 'Switch status tabs above, pick a specific repository in Repos, or create a new issue.'}
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2">
            {(debouncedQuery || activeFilterCount > 0) && (
              <button
                type="button"
                onClick={clearFilters}
                className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 text-sm font-medium hover:bg-[var(--bg-subtle)]"
              >
                Reset filters
              </button>
            )}
            <Link
              to={newIssueHref}
              className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Issue
            </Link>
          </div>
        </div>
      )}

      {/* Cross-Repo Issue Rows */}
      {issues.length > 0 && (
        <ul
          data-testid="issue-list"
          className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          {issues.map((issue) => {
            const repoFullName = extractIssueRepoFullName(issue);
            if (!repoFullName) return null;
            return (
              <IssueListRow
                key={`${repoFullName}#${issue.id}`}
                issue={issue}
                repoFullName={repoFullName}
                showRepoBadge
                testId={`all-issue-row-${repoFullName}#${issue.number}`}
              />
            );
          })}
        </ul>
      )}

      {/* Pagination Controls */}
      {pagination && (pagination.hasPrev || pagination.hasNext) && (
        <nav
          aria-label="Issue list pagination"
          className="flex items-center justify-between gap-2 pt-1"
        >
          <button
            type="button"
            disabled={!pagination.hasPrev}
            data-testid="issues-prev-page"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="touch-btn inline-flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Previous
          </button>

          <span className="text-xs text-[var(--text-secondary)]">
            Page {pagination.page}
            {pagination.lastPage ? ` of ${pagination.lastPage}` : ''}
          </span>

          <button
            type="button"
            disabled={!pagination.hasNext}
            data-testid="issues-next-page"
            onClick={() => setPage((p) => pagination.nextPage ?? p + 1)}
            className="touch-btn inline-flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  );
}

function RepoIssuesView({
  owner,
  repo,
  client,
  findRepository,
  recordRecentRepo,
}: {
  owner: string;
  repo: string;
  client: ReturnType<typeof useGitHub>['client'];
  findRepository: ReturnType<typeof useGitHub>['findRepository'];
  recordRecentRepo: (fullName: string) => void;
}) {
  const fullName = `${owner}/${repo}`;
  const repoObj = findRepository(fullName);

  const [statusTab, setStatusTab] = useState<IssueStatusTab>('open');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [selectedAssignee, setSelectedAssignee] = useState('');
  const [selectedIssueType, setSelectedIssueType] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'created'>('updated');
  const [direction, setDirection] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [pagination, setPagination] = useState<PaginationInfo | null>(null);
  const [sync, setSync] = useState<SyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
    error: null,
  });

  const [labels, setLabels] = useState<GitHubLabel[]>([]);
  const [assignees, setAssignees] = useState<GitHubUser[]>([]);
  const [issueTypes, setIssueTypes] = useState<GitHubIssueType[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const lastSyncRef = useRef<number | null>(null);

  useEffect(() => {
    recordRecentRepo(fullName);
  }, [fullName, recordRecentRepo]);

  // Debounce search input (300ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Load repository labels, assignees & native GitHub issue types
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    const metaKey = buildRepoMetaCacheKey(owner, repo);

    void (async () => {
      const cached = await getCached<CachedRepoMetadata>(metaKey);
      if (!controller.signal.aborted && cached?.data) {
        setLabels(cached.data.labels || []);
        setAssignees(cached.data.assignees || []);
        if (cached.data.issueTypes) setIssueTypes(cached.data.issueTypes);
      }

      try {
        const [labelsRes, assigneesRes, milestonesRes, repoIssueTypes] = await Promise.all([
          client.listLabels(owner, repo, controller.signal),
          client.listAssignees(owner, repo, controller.signal),
          client.listMilestones(owner, repo, controller.signal),
          client.listRepoIssueTypes(owner, repo, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        let resolvedTypes = repoIssueTypes;
        if (resolvedTypes.length === 0 && repoObj?.owner.type === 'Organization') {
          try {
            resolvedTypes = await client.listOrgIssueTypes(owner, controller.signal);
          } catch {
            resolvedTypes = [];
          }
        }
        if (controller.signal.aborted) return;
        setLabels(labelsRes.data);
        setAssignees(assigneesRes.data);
        setIssueTypes(resolvedTypes);
        await setCached<CachedRepoMetadata>(metaKey, {
          labels: labelsRes.data,
          assignees: assigneesRes.data,
          milestones: milestonesRes.data,
          issueTypes: resolvedTypes,
        });
      } catch {
        // Non-fatal: filter options remain empty or cached
      }
    })();

    return () => controller.abort();
  }, [client, owner, repo, repoObj?.owner.type]);

  const apiState: 'open' | 'closed' | 'all' = statusTab === 'in_progress' ? 'open' : statusTab;
  const effectiveLabels =
    statusTab === 'in_progress'
      ? Array.from(new Set([IN_PROGRESS_LABEL_NAME, ...selectedLabels]))
      : selectedLabels;

  const loadIssues = useCallback(
    async (opts: { hydrateCache?: boolean } = {}) => {
      if (!client) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const isSearch = debouncedQuery.length > 0;
      const cacheKey = buildIssueListCacheKey({
        owner,
        repo,
        state: apiState,
        sort: sortBy,
        direction,
        labels: effectiveLabels,
        assignee: selectedAssignee,
        type: selectedIssueType || undefined,
        page,
      });

      let hadCached = false;
      let cachedEtag: string | undefined;

      if (!isSearch && opts.hydrateCache) {
        const cached = await getCached<{ issues: GitHubIssue[]; pagination: PaginationInfo | null }>(
          cacheKey,
        );
        if (!controller.signal.aborted && cached?.data) {
          hadCached = true;
          cachedEtag = cached.etag ?? undefined;
          setIssues(cached.data.issues);
          setPagination(cached.data.pagination);
          lastSyncRef.current = cached.cachedAt;
          setSync({ state: 'refreshing', lastSyncedAt: cached.cachedAt, error: null });
        }
      }

      if (!hadCached) {
        setSync((prev) => ({
          state: prev.lastSyncedAt ? 'refreshing' : 'loading',
          lastSyncedAt: prev.lastSyncedAt,
          error: null,
        }));
      }

      try {
        if (isSearch) {
          const directNumber = parseIssueNumberQuery(debouncedQuery);
          if (directNumber !== null) {
            try {
              const single = await client.getIssue(owner, repo, directNumber, controller.signal);
              if (!controller.signal.aborted) {
                const matched = single.data.pull_request ? [] : [single.data];
                const now = Date.now();
                setIssues(matched);
                setPagination(null);
                lastSyncRef.current = now;
                setSync({ state: 'synced', lastSyncedAt: now, error: null });
                return;
              }
            } catch (err) {
              if (!(err instanceof GitHubApiError && err.status === 404)) {
                throw err;
              }
              // If direct issue #number wasn't found, fall back to text search
            }
          }

          const res = await client.searchIssues(owner, repo, {
            query: debouncedQuery,
            state: apiState,
            labels: effectiveLabels,
            assignee: selectedAssignee || undefined,
            type: selectedIssueType || undefined,
            sort: sortBy,
            direction,
            page,
            perPage: 30,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          const now = Date.now();
          setIssues(res.data.items);
          setPagination(res.pagination);
          lastSyncRef.current = now;
          setSync({ state: 'synced', lastSyncedAt: now, error: null });
          return;
        }

        const res = await client.listIssues(owner, repo, {
          state: apiState,
          labels: effectiveLabels,
          assignee: selectedAssignee || undefined,
          type: selectedIssueType || undefined,
          sort: sortBy,
          direction,
          page,
          perPage: 30,
          etag: opts.hydrateCache ? cachedEtag : undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const now = Date.now();
        if (res.notModified) {
          lastSyncRef.current = now;
          setSync({ state: 'synced', lastSyncedAt: now, error: null });
          return;
        }
        setIssues(res.data);
        setPagination(res.pagination);
        lastSyncRef.current = now;
        setSync({ state: 'synced', lastSyncedAt: now, error: null });
        await setCached(cacheKey, { issues: res.data, pagination: res.pagination }, res.etag);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message = err instanceof Error ? err.message : 'Unable to load issues from GitHub.';
        setSync((prev) => ({
          state: hadCached || prev.lastSyncedAt ? 'cached' : 'error',
          lastSyncedAt: prev.lastSyncedAt,
          error: message,
        }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      client,
      owner,
      repo,
      apiState,
      statusTab,
      debouncedQuery,
      selectedLabels,
      selectedAssignee,
      selectedIssueType,
      sortBy,
      direction,
      page,
    ],
  );

  useEffect(() => {
    void loadIssues({ hydrateCache: true });
    return () => abortRef.current?.abort();
  }, [loadIssues]);

  // Foreground refresh on return to tab
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      const last = lastSyncRef.current ?? 0;
      if (Date.now() - last > FOREGROUND_STALE_MS) {
        void loadIssues({ hydrateCache: false });
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadIssues]);

  function toggleLabelFilter(labelName: string) {
    setPage(1);
    setSelectedLabels((prev) =>
      prev.includes(labelName) ? prev.filter((l) => l !== labelName) : [...prev, labelName],
    );
  }

  function clearFilters() {
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedLabels([]);
    setSelectedAssignee('');
    setSelectedIssueType('');
    setSortBy('updated');
    setDirection('desc');
    setPage(1);
  }

  const activeFilterCount =
    selectedLabels.length + (selectedAssignee ? 1 : 0) + (selectedIssueType ? 1 : 0);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight break-all">
              <span className="font-normal text-[var(--text-secondary)]">{owner}/</span>
              {repo}
            </h1>
            <Link
              to="/issues"
              data-testid="back-to-all-issues-link"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <Layers className="h-3 w-3" aria-hidden="true" />
              All repos
            </Link>
            <a
              href={repoObj?.html_url || `https://github.com/${fullName}/issues`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${fullName} on GitHub`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          {repoObj?.description && (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{repoObj.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SyncStatusBadge sync={sync} onRefresh={() => void loadIssues({ hydrateCache: false })} />
          <Link
            to={`/repos/${fullName}/new`}
            data-testid="issues-new-button"
            className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New Issue</span>
          </Link>
        </div>
      </div>

      {/* Error Banner */}
      {sync.error && (
        <div
          role="alert"
          data-testid="issues-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{sync.error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadIssues({ hydrateCache: false })}
            className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Search, State Tabs & Filter Toolbar */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title or enter #number…"
              aria-label="Search issues by title or number"
              data-testid="issue-search-input"
              className="touch-btn w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex flex-wrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5"
              role="tablist"
              aria-label="Issue status filter"
            >
              {STATUS_TABS.map((tab) => {
                const active = statusTab === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`issue-state-${tab.value}`}
                    onClick={() => {
                      setStatusTab(tab.value);
                      setPage(1);
                    }}
                    className={`min-h-9 rounded-lg px-3 text-xs font-medium ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              data-testid="toggle-filters-button"
              className={`touch-btn inline-flex items-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                showFilters || activeFilterCount > 0
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                  : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Filters & Sort */}
        {showFilters && (
          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-3">
            <div
              className={`grid grid-cols-1 gap-3 ${
                issueTypes.length > 0 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
              }`}
            >
              {issueTypes.length > 0 && (
                <div>
                  <label
                    htmlFor="issue-type-filter"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Issue type
                  </label>
                  <select
                    id="issue-type-filter"
                    value={selectedIssueType}
                    onChange={(e) => {
                      setSelectedIssueType(e.target.value);
                      setPage(1);
                    }}
                    data-testid="type-filter-select"
                    className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                  >
                    <option value="">Any type</option>
                    {issueTypes.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="issue-assignee-filter"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Assignee
                </label>
                <select
                  id="issue-assignee-filter"
                  value={selectedAssignee}
                  onChange={(e) => {
                    setSelectedAssignee(e.target.value);
                    setPage(1);
                  }}
                  data-testid="assignee-filter-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="">Any assignee</option>
                  {assignees.map((u) => (
                    <option key={u.id} value={u.login}>
                      @{u.login}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="issue-sort-select"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Sort by
                </label>
                <select
                  id="issue-sort-select"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as 'updated' | 'created');
                    setPage(1);
                  }}
                  data-testid="sort-by-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="updated">Last updated</option>
                  <option value="created">Creation date</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="issue-direction-select"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Order
                </label>
                <select
                  id="issue-direction-select"
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value as 'desc' | 'asc');
                    setPage(1);
                  }}
                  data-testid="sort-direction-select"
                  className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-sm text-[var(--text-primary)]"
                >
                  <option value="desc">Newest first</option>
                  <option value="asc">Oldest first</option>
                </select>
              </div>
            </div>

            {labels.length > 0 && (
              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)]">
                  Labels
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {labels.map((label) => {
                    const selected = selectedLabels.includes(label.name);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        onClick={() => toggleLabelFilter(label.name)}
                        aria-pressed={selected}
                        data-testid={`label-filter-${label.name}`}
                        className={`min-h-8 rounded-full border px-2.5 text-xs font-medium ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                            : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        {label.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(activeFilterCount > 0 || debouncedQuery) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear all filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {sync.state === 'loading' && issues.length === 0 && (
        <div className="space-y-2" aria-busy="true">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-20 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse"
            />
          ))}
        </div>
      )}

      {/* Empty State */}
      {sync.state !== 'loading' && issues.length === 0 && !sync.error && (
        <div
          data-testid="issues-empty"
          className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] py-10 text-center space-y-2"
        >
          {statusTab === 'in_progress' ? (
            <Clock className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <CircleDot className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          )}
          <h2 className="text-base font-semibold">
            {debouncedQuery || activeFilterCount > 0
              ? 'No issues match your filters'
              : statusTab === 'in_progress'
                ? 'No issues marked In Progress'
                : `No ${statusTab === 'all' ? '' : `${statusTab} `}issues found`}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {debouncedQuery || activeFilterCount > 0
              ? 'Adjust your search query, status tab, or label/assignee filters.'
              : statusTab === 'in_progress'
                ? 'Open an issue and click "Mark In Progress" to track active work here.'
                : 'Capture your first issue or switch status filters above.'}
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2">
            {(debouncedQuery || activeFilterCount > 0) && (
              <button
                type="button"
                onClick={clearFilters}
                className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 text-sm font-medium hover:bg-[var(--bg-subtle)]"
              >
                Reset filters
              </button>
            )}
            <Link
              to={`/repos/${fullName}/new`}
              className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create Issue
            </Link>
          </div>
        </div>
      )}

      {/* Issue Rows */}
      {issues.length > 0 && (
        <ul
          data-testid="issue-list"
          className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
        >
          {issues.map((issue) => (
            <IssueListRow
              key={issue.id}
              issue={issue}
              repoFullName={fullName}
              testId={`issue-row-${issue.number}`}
            />
          ))}
        </ul>
      )}

      {/* Pagination Controls */}
      {pagination && (pagination.hasPrev || pagination.hasNext) && (
        <nav
          aria-label="Issue list pagination"
          className="flex items-center justify-between gap-2 pt-1"
        >
          <button
            type="button"
            disabled={!pagination.hasPrev}
            data-testid="issues-prev-page"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="touch-btn inline-flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Previous
          </button>

          <span className="text-xs text-[var(--text-secondary)]">
            Page {pagination.page}
            {pagination.lastPage ? ` of ${pagination.lastPage}` : ''}
          </span>

          <button
            type="button"
            disabled={!pagination.hasNext}
            data-testid="issues-next-page"
            onClick={() => setPage((p) => pagination.nextPage ?? p + 1)}
            className="touch-btn inline-flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-medium disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  );
}
