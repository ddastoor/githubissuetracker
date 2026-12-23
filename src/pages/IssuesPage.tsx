import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  ExternalLink,
  Filter,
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

const FOREGROUND_STALE_MS = 45_000;

export function IssuesPage() {
  const params = useParams<{ owner?: string; repo?: string }>();
  const { client, findRepository } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();

  const resolvedFullName =
    params.owner && params.repo
      ? `${params.owner}/${params.repo}`
      : settings.defaultRepo;

  if (!resolvedFullName) {
    return <Navigate to="/repos" replace />;
  }

  const [owner, repo] = resolvedFullName.split('/');

  return <RepoIssuesView key={resolvedFullName} owner={owner} repo={repo} client={client} findRepository={findRepository} recordRecentRepo={recordRecentRepo} />;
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

  const [issueState, setIssueState] = useState<'open' | 'closed' | 'all'>('open');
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

  // Load repository labels & assignees for filter pickers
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
        state: issueState,
        sort: sortBy,
        direction,
        labels: selectedLabels,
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
            state: issueState,
            labels: selectedLabels,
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
          state: issueState,
          labels: selectedLabels,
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
    [client, owner, repo, issueState, debouncedQuery, selectedLabels, selectedAssignee, selectedIssueType, sortBy, direction, page],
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
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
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
              className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5"
              role="tablist"
              aria-label="Issue status filter"
            >
              {(['open', 'closed', 'all'] as const).map((st) => {
                const active = issueState === st;
                return (
                  <button
                    key={st}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`issue-state-${st}`}
                    onClick={() => {
                      setIssueState(st);
                      setPage(1);
                    }}
                    className={`min-h-9 rounded-lg px-3 text-xs font-medium capitalize ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {st}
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
                <label htmlFor="issue-assignee-filter" className="block text-xs font-medium text-[var(--text-secondary)]">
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
                <label htmlFor="issue-sort-select" className="block text-xs font-medium text-[var(--text-secondary)]">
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
                <label htmlFor="issue-direction-select" className="block text-xs font-medium text-[var(--text-secondary)]">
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
          <CircleDot className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          <h2 className="text-base font-semibold">
            {debouncedQuery || activeFilterCount > 0
              ? 'No issues match your filters'
              : `No ${issueState === 'all' ? '' : `${issueState} `}issues found`}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {debouncedQuery || activeFilterCount > 0
              ? 'Adjust your search query, status tab, or label/assignee filters.'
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
            <li key={issue.id} data-testid={`issue-row-${issue.number}`}>
              <Link
                to={`/repos/${fullName}/issues/${issue.number}`}
                className="density-row flex items-start gap-3 hover:bg-[var(--bg-subtle)]"
              >
                <div className="mt-1 shrink-0">
                  {issue.state === 'open' ? (
                    <CircleDot
                      className="h-4 w-4 text-[var(--open-green)]"
                      aria-label="Open issue"
                    />
                  ) : (
                    <CheckCircle2
                      className="h-4 w-4 text-[var(--closed-purple)]"
                      aria-label="Closed issue"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="font-semibold text-[var(--text-primary)] break-words">
                      {issue.title}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      #{issue.number}
                    </span>
                    {issue.type?.name && (
                      <IssueTypePill
                        type={issue.type}
                        testId={`issue-row-${issue.number}-type`}
                      />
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
                    <span>Updated {formatRelativeDate(issue.updated_at)}</span>
                    {issue.milestone && <span>Milestone: {issue.milestone.title}</span>}
                    {issue.assignees.length > 0 && (
                      <span>
                        Assigned: {issue.assignees.map((a) => `@${a.login}`).join(', ')}
                      </span>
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
