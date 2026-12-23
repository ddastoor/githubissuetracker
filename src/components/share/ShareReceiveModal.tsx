import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  CircleDot,
  FilePlus2,
  FileText,
  FolderGit2,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  PenLine,
  Search,
  Send,
  Share2,
  Star,
  X,
} from 'lucide-react';
import type { GitHubIssue } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { useGitHub } from '../../context/GitHubContext';
import { useSettings } from '../../context/SettingsContext';
import { useShareReceive } from '../../context/ShareReceiveContext';
import {
  ATTACHMENT_URI_PREFIX,
  processAttachmentFiles,
} from '../../services/attachmentProcessor';
import { uploadAttachmentToGitHub } from '../../services/attachmentUploader';
import { formatBytes } from '../../services/imageOptimizer';
import {
  buildSharedTextSnippet,
  deletePendingShare,
  pendingShareFilesToFiles,
} from '../../services/shareQueueService';
import { clearAllCache } from '../../services/storage/cacheService';
import { createDraftId, saveDraft } from '../../services/storage/draftService';

type ShareActionMode = 'new-issue' | 'comment' | 'append-body';

export function ShareReceiveModal() {
  const { status: authStatus } = useAuth();
  const { client, repositories: repos, refreshRepositories } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();
  const { pendingShare, modalOpen, dismissPendingShare, removeFileAtIndex, setModalOpen } =
    useShareReceive();
  const navigate = useNavigate();

  const [actionMode, setActionMode] = useState<ShareActionMode>('new-issue');
  const [selectedRepo, setSelectedRepo] = useState<string>('');
  const [repoSearch, setRepoSearch] = useState('');

  // New Issue quick title
  const [newTitle, setNewTitle] = useState('');

  // Existing Issue picker state (for Add Comment & Append to Description)
  const [issueStateFilter, setIssueStateFilter] = useState<'open' | 'all'>('open');
  const [issueSearch, setIssueSearch] = useState('');
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [selectedIssueNumber, setSelectedIssueNumber] = useState<number | null>(null);
  const [commentNote, setCommentNote] = useState('');

  // Submission state
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const issueAbortRef = useRef<AbortController | null>(null);
  const activeShareId = pendingShare?.id ?? null;

  const shouldRender = authStatus === 'authenticated' && modalOpen && pendingShare !== null;

  // Initialize form state whenever a new incoming share arrives
  useEffect(() => {
    if (!pendingShare) return;
    setActionMode('new-issue');
    setNewTitle(pendingShare.title || '');
    setCommentNote(buildSharedTextSnippet(pendingShare));
    setError(null);
    setProgressText(null);
    setSelectedIssueNumber(null);
    setIssueSearch('');
  }, [activeShareId, pendingShare]);

  // Ensure repositories are loaded and pre-select default / recent repo
  useEffect(() => {
    if (!shouldRender) return;
    if (repos.length === 0) {
      void refreshRepositories();
    }
  }, [shouldRender, repos.length, refreshRepositories]);

  useEffect(() => {
    if (!shouldRender) return;
    if (selectedRepo && repos.some((r) => r.full_name === selectedRepo)) return;
    const preferred =
      (settings.defaultRepo && repos.some((r) => r.full_name === settings.defaultRepo)
        ? settings.defaultRepo
        : null) ||
      settings.recentRepos.find((r) => repos.some((repo) => repo.full_name === r)) ||
      repos[0]?.full_name ||
      settings.defaultRepo ||
      '';
    if (preferred) setSelectedRepo(preferred);
  }, [shouldRender, selectedRepo, repos, settings.defaultRepo, settings.recentRepos]);

  // Escape key closes modal when not actively uploading
  useEffect(() => {
    if (!shouldRender) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        void dismissPendingShare();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shouldRender, busy, dismissPendingShare]);

  // Preview Object URLs for shared images
  const previewUrls = useMemo(() => {
    const map = new Map<number, string>();
    if (!pendingShare) return map;
    pendingShare.files.forEach((f, idx) => {
      if (f.type.startsWith('image/') && f.blob instanceof Blob && typeof URL !== 'undefined') {
        map.set(idx, URL.createObjectURL(f.blob));
      }
    });
    return map;
  }, [pendingShare]);

  useEffect(() => {
    return () => {
      for (const url of previewUrls.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewUrls]);

  // Load issues for selected repository when user picks Add Comment or Append to Description
  useEffect(() => {
    if (!shouldRender || !client || actionMode === 'new-issue' || !selectedRepo) return;
    const [owner, repo] = selectedRepo.split('/');
    if (!owner || !repo) return;

    issueAbortRef.current?.abort();
    const controller = new AbortController();
    issueAbortRef.current = controller;

    setLoadingIssues(true);
    setIssuesError(null);

    client
      .listIssues(owner, repo, {
        state: issueStateFilter,
        sort: 'updated',
        direction: 'desc',
        page: 1,
        perPage: 40,
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        const onlyIssues = res.data.filter((item) => !item.pull_request);
        setIssues(onlyIssues);
        setSelectedIssueNumber((prev) =>
          prev && onlyIssues.some((i) => i.number === prev)
            ? prev
            : (onlyIssues[0]?.number ?? null),
        );
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setIssuesError(err instanceof Error ? err.message : 'Unable to load issues.');
        setIssues([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingIssues(false);
      });

    return () => controller.abort();
  }, [shouldRender, client, actionMode, selectedRepo, issueStateFilter]);

  const filteredRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    const sorted = [...repos].sort((a, b) => {
      const aFav = settings.favouriteRepos.includes(a.full_name) ? 1 : 0;
      const bFav = settings.favouriteRepos.includes(b.full_name) ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      return a.full_name.localeCompare(b.full_name);
    });
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) ||
        (r.description && r.description.toLowerCase().includes(q)),
    );
  }, [repos, repoSearch, settings.favouriteRepos]);

  const filteredIssues = useMemo(() => {
    const q = issueSearch.trim().toLowerCase();
    if (!q) return issues;
    const numQuery = q.replace(/^#/, '');
    return issues.filter(
      (issue) =>
        issue.title.toLowerCase().includes(q) ||
        String(issue.number) === numQuery ||
        String(issue.number).includes(numQuery),
    );
  }, [issues, issueSearch]);

  if (!shouldRender || !pendingShare) return null;

  const [owner, repo] = selectedRepo.split('/');
  const hasValidRepo = Boolean(owner && repo);
  const selectedIssue =
    issues.find((item) => item.number === selectedIssueNumber) ?? null;

  const sharedSummaryParts: string[] = [];
  const imageCount = pendingShare.files.filter((f) => f.type.startsWith('image/')).length;
  const otherFileCount = pendingShare.files.length - imageCount;
  if (imageCount > 0) {
    sharedSummaryParts.push(`${imageCount} screenshot${imageCount === 1 ? '' : 's'}`);
  }
  if (otherFileCount > 0) {
    sharedSummaryParts.push(`${otherFileCount} file${otherFileCount === 1 ? '' : 's'}`);
  }
  if (pendingShare.text || pendingShare.url) {
    sharedSummaryParts.push('text');
  }
  const sharedSummary = sharedSummaryParts.join(' · ') || 'Shared item';

  async function handleOpenNewIssueComposer() {
    if (!pendingShare || !hasValidRepo) {
      setError('Please select a target repository first.');
      return;
    }
    setBusy(true);
    setError(null);
    setProgressText('Preparing draft…');

    try {
      const rawFiles = pendingShareFilesToFiles(pendingShare.files);
      const processed = await processAttachmentFiles(rawFiles, [], {
        compressImages: settings.attachmentConfig.compressImages,
        fromClipboard: true,
      });

      if (processed.errors.length > 0 && processed.added.length === 0 && rawFiles.length > 0) {
        setError(processed.errors.join(' '));
        setBusy(false);
        setProgressText(null);
        return;
      }

      const inlineImageMarkdown = processed.added
        .filter((att) => att.isImage)
        .map((att) => `![${att.name}](${ATTACHMENT_URI_PREFIX}${att.id})`)
        .join('\n\n');

      const sharedText = buildSharedTextSnippet(pendingShare);
      const bodyParts = [sharedText, inlineImageMarkdown].filter(Boolean);
      const draftId = createDraftId();
      const now = Date.now();

      await saveDraft({
        id: draftId,
        repoFullName: selectedRepo,
        title: newTitle.trim(),
        body: bodyParts.join('\n\n'),
        templateId: '',
        labels: [],
        assignees: [],
        milestone: null,
        issueType: '',
        attachments: processed.added,
        createdAt: now,
        updatedAt: now,
      });

      recordRecentRepo(selectedRepo);
      await deletePendingShare(pendingShare.id);
      setModalOpen(false);
      navigate(`/repos/${owner}/${repo}/new?draft=${encodeURIComponent(draftId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare new issue draft.');
    } finally {
      setBusy(false);
      setProgressText(null);
    }
  }

  async function uploadAllSharedFiles(targetRepoFullName: string): Promise<string[]> {
    if (!client || !pendingShare) throw new Error('Not signed in.');
    const rawFiles = pendingShareFilesToFiles(pendingShare.files);
    if (rawFiles.length === 0) return [];

    const processed = await processAttachmentFiles(rawFiles, [], {
      compressImages: settings.attachmentConfig.compressImages,
      fromClipboard: true,
    });

    if (processed.errors.length > 0 && processed.added.length === 0) {
      throw new Error(processed.errors.join(' '));
    }

    const uploadedMarkdowns: string[] = [];
    for (let i = 0; i < processed.added.length; i += 1) {
      const item = processed.added[i];
      setProgressText(
        `Uploading ${i + 1} of ${processed.added.length} (${item.name}) to GitHub…`,
      );
      const result = await uploadAttachmentToGitHub(client, {
        issueRepoFullName: targetRepoFullName,
        config: settings.attachmentConfig,
        blob: item.blob,
        name: item.name,
        sha256: item.sha256,
        isImage: item.isImage,
      });
      uploadedMarkdowns.push(result.markdown);
    }

    return uploadedMarkdowns;
  }

  async function handlePostCommentImmediately() {
    if (!client || !pendingShare || !hasValidRepo || !selectedIssue) {
      setError('Select a repository and an issue first.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const uploadedMarkdowns = await uploadAllSharedFiles(selectedRepo);
      const note = commentNote.trim();
      const finalBody = [note, ...uploadedMarkdowns].filter(Boolean).join('\n\n').trim();
      if (!finalBody) {
        setError('Add a note or keep at least one shared file before posting.');
        setBusy(false);
        setProgressText(null);
        return;
      }

      setProgressText(`Posting comment on #${selectedIssue.number}…`);
      await client.createComment(owner, repo, selectedIssue.number, finalBody);
      recordRecentRepo(selectedRepo);
      await deletePendingShare(pendingShare.id);
      await clearAllCache();
      setModalOpen(false);
      navigate(`/repos/${owner}/${repo}/issues/${selectedIssue.number}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Your shared files are preserved — retry or tap Open in Editor.`
          : 'Unable to post comment. Your shared files are preserved.',
      );
    } finally {
      setBusy(false);
      setProgressText(null);
    }
  }

  async function handleAppendDescriptionImmediately() {
    if (!client || !pendingShare || !hasValidRepo || !selectedIssue) {
      setError('Select a repository and an issue first.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const uploadedMarkdowns = await uploadAllSharedFiles(selectedRepo);
      const sharedText = buildSharedTextSnippet(pendingShare);
      const addition = [sharedText, ...uploadedMarkdowns].filter(Boolean).join('\n\n').trim();
      if (!addition) {
        setError('Keep at least one shared file or text snippet to append.');
        setBusy(false);
        setProgressText(null);
        return;
      }

      setProgressText(`Fetching latest #${selectedIssue.number} & appending…`);
      const latest = await client.getIssue(owner, repo, selectedIssue.number);
      const existingBody = (latest.data.body ?? '').trimEnd();
      const updatedBody = existingBody ? `${existingBody}\n\n${addition}` : addition;

      await client.updateIssue(owner, repo, selectedIssue.number, {
        body: updatedBody,
      });
      recordRecentRepo(selectedRepo);
      await deletePendingShare(pendingShare.id);
      await clearAllCache();
      setModalOpen(false);
      navigate(`/repos/${owner}/${repo}/issues/${selectedIssue.number}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Your shared files are preserved — retry or tap Open in Editor.`
          : 'Unable to update issue description. Your shared files are preserved.',
      );
    } finally {
      setBusy(false);
      setProgressText(null);
    }
  }

  function handleOpenExistingIssueInEditor() {
    if (!pendingShare || !hasValidRepo || !selectedIssue) {
      setError('Select a repository and an issue first.');
      return;
    }
    recordRecentRepo(selectedRepo);
    setModalOpen(false);
    navigate(`/repos/${owner}/${repo}/issues/${selectedIssue.number}`, {
      state: {
        incomingShareId: pendingShare.id,
        incomingShareMode: actionMode === 'append-body' ? 'edit-body' : 'comment',
        incomingShareNote: actionMode === 'comment' ? commentNote : undefined,
        incomingShareNonce: Date.now(),
      },
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      data-testid="share-receive-modal"
    >
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-soft-text)]">
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="share-modal-title"
                className="truncate text-base font-semibold text-[var(--text-primary)]"
              >
                Share to GitHub Issue
              </h2>
              <p className="truncate text-xs text-[var(--text-muted)]">{sharedSummary}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void dismissPendingShare()}
            aria-label="Cancel share"
            data-testid="share-modal-close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {/* Shared Files / Text Preview Strip */}
          <div className="space-y-2">
            {pendingShare.files.length > 0 && (
              <ul
                data-testid="share-preview-files"
                className="flex gap-2 overflow-x-auto pb-1"
              >
                {pendingShare.files.map((file, idx) => {
                  const thumbUrl = previewUrls.get(idx);
                  return (
                    <li
                      key={`${file.name}-${idx}`}
                      data-testid={`share-preview-file-${idx}`}
                      className="relative flex w-36 shrink-0 flex-col gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2"
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={file.name}
                          className="h-20 w-full rounded-lg border border-[var(--border-subtle)] object-cover"
                        />
                      ) : (
                        <div className="flex h-20 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                          <FileText className="h-7 w-7" aria-hidden="true" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {file.name}
                        </div>
                        <div className="text-[0.68rem] text-[var(--text-muted)]">
                          {formatBytes(file.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void removeFileAtIndex(idx)}
                        aria-label={`Remove ${file.name}`}
                        data-testid={`share-remove-file-${idx}`}
                        className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-red-700 disabled:opacity-40"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {(pendingShare.title || pendingShare.text || pendingShare.url) && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Shared text / link</span>
                </div>
                <p className="mt-1 line-clamp-3 break-words">
                  {[pendingShare.title, pendingShare.text, pendingShare.url]
                    .filter(Boolean)
                    .join(' — ')}
                </p>
              </div>
            )}

            {pendingShare.warnings && pendingShare.warnings.length > 0 && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-2.5 text-xs text-[var(--warning)]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{pendingShare.warnings.join(' ')}</span>
              </div>
            )}
          </div>

          {/* Step 1: Repository Selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="share-repo-select"
              className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
            >
              <FolderGit2 className="h-3.5 w-3.5" aria-hidden="true" />
              1. Choose Repository
            </label>
            {repos.length > 6 && (
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  placeholder="Filter repositories…"
                  aria-label="Filter repositories"
                  data-testid="share-repo-search"
                  disabled={busy}
                  className="min-h-9 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-8 pr-3 text-xs text-[var(--text-primary)]"
                />
              </div>
            )}
            <select
              id="share-repo-select"
              value={selectedRepo}
              onChange={(e) => {
                setSelectedRepo(e.target.value);
                setSelectedIssueNumber(null);
              }}
              disabled={busy}
              data-testid="share-repo-select"
              className="min-h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm font-medium text-[var(--text-primary)]"
            >
              <option value="">Select a repository…</option>
              {filteredRepos.map((r) => {
                const isFav = settings.favouriteRepos.includes(r.full_name);
                return (
                  <option key={r.id} value={r.full_name}>
                    {isFav ? '★ ' : ''}
                    {r.full_name}
                  </option>
                );
              })}
            </select>
          </div>

          {/* Step 2: Action Mode Selector (All 3 options) */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              2. Where should this go?
            </div>
            <div
              role="tablist"
              aria-label="Share destination"
              className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={actionMode === 'new-issue'}
                disabled={busy}
                onClick={() => {
                  setActionMode('new-issue');
                  setError(null);
                }}
                data-testid="share-mode-new-issue"
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                  actionMode === 'new-issue'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                <span>New Issue</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={actionMode === 'comment'}
                disabled={busy}
                onClick={() => {
                  setActionMode('comment');
                  setError(null);
                }}
                data-testid="share-mode-comment"
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                  actionMode === 'comment'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                <span>Add Comment</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={actionMode === 'append-body'}
                disabled={busy}
                onClick={() => {
                  setActionMode('append-body');
                  setError(null);
                }}
                data-testid="share-mode-append-body"
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                  actionMode === 'append-body'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <PenLine className="h-4 w-4" aria-hidden="true" />
                <span>Append Body</span>
              </button>
            </div>
          </div>

          {/* Step 3: Target Details */}
          {actionMode === 'new-issue' ? (
            <div className="space-y-1.5">
              <label
                htmlFor="share-new-title"
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
              >
                Optional Issue Title
              </label>
              <input
                id="share-new-title"
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Quick summary (or add in composer)…"
                disabled={busy}
                data-testid="share-new-title-input"
                className="min-h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              />
              <p className="text-xs text-[var(--text-muted)]">
                Opens the Rich Text Composer with your shared screenshot(s) inserted inline and
                saved as a local draft.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  3. Pick Existing Issue
                </span>
                <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setIssueStateFilter('open')}
                    data-testid="share-issues-filter-open"
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      issueStateFilter === 'open'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssueStateFilter('all')}
                    data-testid="share-issues-filter-all"
                    className={`rounded-md px-2.5 py-1 font-medium ${
                      issueStateFilter === 'all'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Open + Closed
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={issueSearch}
                  onChange={(e) => setIssueSearch(e.target.value)}
                  placeholder="Search issues by title or #number…"
                  aria-label="Search existing issues"
                  data-testid="share-issue-search"
                  disabled={busy || !hasValidRepo}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--text-primary)]"
                />
              </div>

              {!hasValidRepo ? (
                <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
                  Select a repository above to load its issues.
                </p>
              ) : loadingIssues ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Loading issues for {selectedRepo}…</span>
                </div>
              ) : issuesError ? (
                <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
                  {issuesError}
                </div>
              ) : filteredIssues.length === 0 ? (
                <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
                  No matching issues found in {selectedRepo}.
                </p>
              ) : (
                <ul
                  data-testid="share-issue-list"
                  className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-1.5"
                >
                  {filteredIssues.map((item) => {
                    const isSelected = item.number === selectedIssueNumber;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setSelectedIssueNumber(item.number)}
                          data-testid={`share-issue-option-${item.number}`}
                          className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${
                            isSelected
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)] ring-1 ring-[var(--accent-primary)]/40'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          {item.state === 'open' ? (
                            <CircleDot
                              className="h-3.5 w-3.5 shrink-0 text-[var(--open-green)]"
                              aria-hidden="true"
                            />
                          ) : (
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-[var(--closed-purple)]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="shrink-0 font-mono text-[var(--text-muted)]">
                            #{item.number}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
                          {settings.favouriteRepos.includes(selectedRepo) && isSelected && (
                            <Star
                              className="h-3 w-3 shrink-0 fill-current opacity-60"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {actionMode === 'comment' && (
                <div className="space-y-1">
                  <label
                    htmlFor="share-comment-note"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Optional comment note
                  </label>
                  <textarea
                    id="share-comment-note"
                    rows={2}
                    value={commentNote}
                    onChange={(e) => setCommentNote(e.target.value)}
                    placeholder="Add quick context (optional)…"
                    disabled={busy}
                    data-testid="share-comment-note-input"
                    className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              )}
            </div>
          )}

          {/* Progress & Error Alerts */}
          {progressText && (
            <div
              role="status"
              data-testid="share-progress-status"
              className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--accent-soft)] px-3 py-2.5 text-xs font-medium text-[var(--accent-soft-text)]"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>{progressText}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid="share-modal-error"
              className="flex items-start gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-3">
          {actionMode === 'new-issue' ? (
            <button
              type="button"
              disabled={busy || !hasValidRepo}
              onClick={() => void handleOpenNewIssueComposer()}
              data-testid="share-open-composer-btn"
              className="touch-btn inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 sm:flex-initial"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              <span>Open in Issue Composer</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !hasValidRepo || !selectedIssue}
                onClick={handleOpenExistingIssueInEditor}
                data-testid="share-open-editor-btn"
                className="touch-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open in Editor</span>
              </button>

              {actionMode === 'comment' ? (
                <button
                  type="button"
                  disabled={busy || !hasValidRepo || !selectedIssue}
                  onClick={() => void handlePostCommentImmediately()}
                  data-testid="share-post-now-btn"
                  className="touch-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 sm:flex-initial"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Post Comment Now</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || !hasValidRepo || !selectedIssue}
                  onClick={() => void handleAppendDescriptionImmediately()}
                  data-testid="share-append-now-btn"
                  className="touch-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50 sm:flex-initial"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Append &amp; Save Now</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
