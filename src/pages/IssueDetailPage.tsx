import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CircleDot,
  ExternalLink,
  MessageSquare,
  Milestone,
  Tag,
  User as UserIcon,
} from 'lucide-react';
import type { GitHubComment, GitHubIssue, SyncStatus } from '../api/types';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import { SyncStatusBadge } from '../components/common/SyncStatusBadge';
import { LabelPill } from '../components/issues/LabelPill';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import { formatFullDateTime } from '../services/issueService';
import { formatRelativeDate } from '../services/repoService';

export function IssueDetailPage() {
  const { owner = '', repo = '', number = '' } = useParams<{
    owner: string;
    repo: string;
    number: string;
  }>();
  const issueNumber = Number(number);
  const fullName = `${owner}/${repo}`;

  const { client } = useGitHub();
  const { recordRecentRepo } = useSettings();

  const [issue, setIssue] = useState<GitHubIssue | null>(null);
  const [comments, setComments] = useState<GitHubComment[]>([]);
  const [sync, setSync] = useState<SyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
    error: null,
  });

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (owner && repo) recordRecentRepo(fullName);
  }, [owner, repo, fullName, recordRecentRepo]);

  const loadIssueAndComments = useCallback(async () => {
    if (!client || !owner || !repo || !Number.isInteger(issueNumber) || issueNumber <= 0) {
      setSync({ state: 'error', lastSyncedAt: null, error: 'Invalid issue number.' });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSync((prev) => ({
      state: prev.lastSyncedAt ? 'refreshing' : 'loading',
      lastSyncedAt: prev.lastSyncedAt,
      error: null,
    }));

    try {
      const [issueRes, commentsRes] = await Promise.all([
        client.getIssue(owner, repo, issueNumber, controller.signal),
        client.listComments(owner, repo, issueNumber, 1, 100, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setIssue(issueRes.data);
      setComments(commentsRes.data);
      setSync({ state: 'synced', lastSyncedAt: Date.now(), error: null });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSync((prev) => ({
        state: 'error',
        lastSyncedAt: prev.lastSyncedAt,
        error: err instanceof Error ? err.message : 'Unable to load issue details.',
      }));
    }
  }, [client, owner, repo, issueNumber]);

  useEffect(() => {
    void loadIssueAndComments();
    return () => abortRef.current?.abort();
  }, [loadIssueAndComments]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/repos/${fullName}/issues`}
          className="touch-btn inline-flex items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="truncate">{fullName}</span>
        </Link>
        <SyncStatusBadge sync={sync} onRefresh={() => void loadIssueAndComments()} />
      </div>

      {sync.error && (
        <div
          role="alert"
          data-testid="issue-detail-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{sync.error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadIssueAndComments()}
            className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
          >
            Retry
          </button>
        </div>
      )}

      {sync.state === 'loading' && !issue && (
        <div className="space-y-3" aria-busy="true">
          <div className="h-24 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse" />
          <div className="h-48 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse" />
        </div>
      )}

      {issue && (
        <>
          {/* Issue Title & Status Header */}
          <header className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h1
                  data-testid="issue-detail-title"
                  className="text-xl font-semibold tracking-tight break-words sm:text-2xl"
                >
                  {issue.title}{' '}
                  <span className="font-mono font-normal text-[var(--text-muted)]">
                    #{issue.number}
                  </span>
                </h1>
              </div>
              <a
                href={issue.html_url}
                target="_blank"
                rel="noreferrer"
                data-testid="issue-github-link"
                className="touch-btn inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <span>Open on GitHub</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span
                data-testid="issue-status-badge"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold capitalize ${
                  issue.state === 'open'
                    ? 'bg-[var(--success-soft)] text-[var(--open-green)]'
                    : 'bg-purple-500/15 text-[var(--closed-purple)]'
                }`}
              >
                {issue.state === 'open' ? (
                  <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {issue.state}
                {issue.state === 'closed' && issue.state_reason
                  ? ` (${issue.state_reason.replace('_', ' ')})`
                  : ''}
              </span>

              {issue.type?.name && (
                <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-1 font-medium">
                  Type: {issue.type.name}
                </span>
              )}

              <span>
                Opened by <strong>@{issue.user?.login || 'unknown'}</strong> ·{' '}
                <time title={formatFullDateTime(issue.created_at)} dateTime={issue.created_at}>
                  {formatRelativeDate(issue.created_at)}
                </time>
              </span>

              <span>
                Updated{' '}
                <time title={formatFullDateTime(issue.updated_at)} dateTime={issue.updated_at}>
                  {formatRelativeDate(issue.updated_at)}
                </time>
              </span>
            </div>
          </header>

          {/* Body + Metadata Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2 min-w-0">
              {/* Issue Description */}
              <article
                data-testid="issue-detail-body"
                className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
              >
                <MarkdownRenderer content={issue.body} />
              </article>

              {/* Comments */}
              <section aria-label="Comments" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <MessageSquare className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>
                    Comments ({comments.length})
                  </span>
                </h2>

                {comments.length === 0 ? (
                  <div className="density-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-muted)]">
                    No comments yet.
                  </div>
                ) : (
                  <ul data-testid="comment-list" className="space-y-3">
                    {comments.map((comment) => (
                      <li
                        key={comment.id}
                        data-testid={`comment-${comment.id}`}
                        className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]">
                          <div className="flex items-center gap-2 min-w-0">
                            <strong className="text-[var(--text-primary)]">
                              @{comment.user?.login || 'unknown'}
                            </strong>
                            {comment.author_association && comment.author_association !== 'NONE' && (
                              <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[0.68rem] uppercase">
                                {comment.author_association}
                              </span>
                            )}
                          </div>
                          <time
                            title={formatFullDateTime(comment.created_at)}
                            dateTime={comment.created_at}
                          >
                            {formatRelativeDate(comment.created_at)}
                            {comment.updated_at !== comment.created_at ? ' (edited)' : ''}
                          </time>
                        </div>
                        <div className="density-card">
                          <MarkdownRenderer
                            content={comment.body}
                            emptyFallback="Empty comment."
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Metadata Panel */}
            <aside className="space-y-3">
              <div className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4 text-sm">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                    Labels
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {issue.labels.length > 0 ? (
                      issue.labels.map((label) => <LabelPill key={label.id} label={label} />)
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">None</span>
                    )}
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    Assignees
                  </h3>
                  <div className="mt-2 space-y-1">
                    {issue.assignees.length > 0 ? (
                      issue.assignees.map((assignee) => (
                        <div key={assignee.id} className="text-xs font-medium">
                          @{assignee.login}
                        </div>
                      ))
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">Unassigned</span>
                    )}
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <Milestone className="h-3.5 w-3.5" aria-hidden="true" />
                    Milestone
                  </h3>
                  <div className="mt-2 text-xs">
                    {issue.milestone ? (
                      <span className="font-medium">{issue.milestone.title}</span>
                    ) : (
                      <span className="text-[var(--text-muted)]">No milestone</span>
                    )}
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    Timestamps
                  </h3>
                  <dl className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
                    <div>
                      <dt className="inline text-[var(--text-muted)]">Created: </dt>
                      <dd className="inline">{formatFullDateTime(issue.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="inline text-[var(--text-muted)]">Updated: </dt>
                      <dd className="inline">{formatFullDateTime(issue.updated_at)}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
