import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Edit3,
  ExternalLink,
  MessageSquare,
  Milestone,
  RotateCcw,
  Send,
  Tag,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  GitHubComment,
  GitHubIssue,
  GitHubIssueType,
  GitHubLabel,
  GitHubMilestone,
  GitHubUser,
  SyncStatus,
} from '../api/types';
import { AttachmentPicker } from '../components/attachments/AttachmentPicker';
import { MarkdownEditor } from '../components/common/MarkdownEditor';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer';
import { SyncStatusBadge } from '../components/common/SyncStatusBadge';
import { IssueTypePill } from '../components/issues/IssueTypePill';
import { LabelPill } from '../components/issues/LabelPill';
import { useAuth } from '../context/AuthContext';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import {
  ATTACHMENT_URI_PREFIX,
  processAttachmentFiles,
  removeAttachmentReferenceFromMarkdown,
  resolveInlineAttachmentsInMarkdown,
} from '../services/attachmentProcessor';
import { uploadAttachmentToGitHub } from '../services/attachmentUploader';
import {
  buildSharedTextSnippet,
  deletePendingShare,
  getPendingShareById,
  pendingShareFilesToFiles,
} from '../services/shareQueueService';
import {
  buildRepoMetaCacheKey,
  canEditComment,
  formatFullDateTime,
  hasInProgressLabel,
  IN_PROGRESS_LABEL_NAME,
  IN_PROGRESS_LABEL_SPEC,
} from '../services/issueService';
import { formatRelativeDate } from '../services/repoService';
import { clearAllCache, getCached, setCached } from '../services/storage/cacheService';
import type { DraftAttachmentRecord } from '../services/storage/draftService';
import type { CachedRepoMetadata } from './IssuesPage';

export function IssueDetailPage() {
  const { owner = '', repo = '', number = '' } = useParams<{
    owner: string;
    repo: string;
    number: string;
  }>();
  const issueNumber = Number(number);
  const fullName = `${owner}/${repo}`;

  const { session } = useAuth();
  const { client, findRepository } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const repoObj = findRepository(fullName);
  const consumedShareNonceRef = useRef<number | null>(null);

  const [issue, setIssue] = useState<GitHubIssue | null>(null);
  const [comments, setComments] = useState<GitHubComment[]>([]);
  const [sync, setSync] = useState<SyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
    error: null,
  });

  // Repo metadata for inline management
  const [availableLabels, setAvailableLabels] = useState<GitHubLabel[]>([]);
  const [availableAssignees, setAvailableAssignees] = useState<GitHubUser[]>([]);
  const [availableMilestones, setAvailableMilestones] = useState<GitHubMilestone[]>([]);
  const [availableTypes, setAvailableTypes] = useState<GitHubIssueType[]>([]);

  // Issue editing state + conflict detection + pasted/attached images
  const [editingIssue, setEditingIssue] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editAttachments, setEditAttachments] = useState<DraftAttachmentRecord[]>([]);
  const [editOpenedUpdatedAt, setEditOpenedUpdatedAt] = useState<string | null>(null);
  const [conflictIssue, setConflictIssue] = useState<GitHubIssue | null>(null);
  const [savingIssue, setSavingIssue] = useState(false);

  // State change / metadata mutation state
  const [mutatingState, setMutatingState] = useState(false);
  const [mutatingMeta, setMutatingMeta] = useState(false);
  const [editingLabels, setEditingLabels] = useState(false);
  const [editingAssignees, setEditingAssignees] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Comment composer & comment inline editing
  const [newCommentBody, setNewCommentBody] = useState('');
  const [commentAttachments, setCommentAttachments] = useState<DraftAttachmentRecord[]>([]);
  const [submittingComment, setSubmittingComment] = useState(false);
  const commentLockRef = useRef(false);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editCommentBody, setEditCommentBody] = useState('');
  const [savingComment, setSavingComment] = useState(false);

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

  // Consume incoming shared screenshots handed off from ShareReceiveModal ("Open in Editor")
  useEffect(() => {
    if (!issue) return;
    const state = location.state as {
      incomingShareId?: string;
      incomingShareMode?: 'comment' | 'edit-body';
      incomingShareNote?: string;
      incomingShareNonce?: number;
    } | null;
    if (!state?.incomingShareId || !state.incomingShareMode) return;
    const nonce = state.incomingShareNonce ?? 0;
    if (consumedShareNonceRef.current === nonce) return;
    consumedShareNonceRef.current = nonce;

    let cancelled = false;
    void (async () => {
      const share = await getPendingShareById(state.incomingShareId!);
      if (cancelled || !share) return;

      const rawFiles = pendingShareFilesToFiles(share.files);
      const processed = await processAttachmentFiles(rawFiles, [], {
        compressImages: settings.attachmentConfig.compressImages,
        fromClipboard: true,
      });
      if (cancelled) return;

      if (processed.errors.length > 0) {
        setActionError(processed.errors.join(' '));
      }

      const inlineImages = processed.added
        .filter((att) => att.isImage)
        .map((att) => `![${att.name}](${ATTACHMENT_URI_PREFIX}${att.id})`)
        .join('\n\n');

      if (state.incomingShareMode === 'edit-body') {
        const sharedText = buildSharedTextSnippet(share);
        const addition = [sharedText, inlineImages].filter(Boolean).join('\n\n');
        const baseBody = (issue.body ?? '').trimEnd();
        const combined = baseBody && addition ? `${baseBody}\n\n${addition}` : baseBody || addition;
        setConflictIssue(null);
        setEditTitle(issue.title);
        setEditBody(combined);
        setEditAttachments(processed.added);
        setEditOpenedUpdatedAt(issue.updated_at);
        setEditingIssue(true);
      } else {
        const note = (state.incomingShareNote ?? buildSharedTextSnippet(share)).trim();
        const combined = [note, inlineImages].filter(Boolean).join('\n\n');
        setNewCommentBody((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${combined}` : combined));
        setCommentAttachments((prev) => [...prev, ...processed.added]);
      }

      await deletePendingShare(share.id);
      navigate(location.pathname, { replace: true, state: null });
    })();

    return () => {
      cancelled = true;
    };
  }, [
    issue,
    location.pathname,
    location.state,
    navigate,
    settings.attachmentConfig.compressImages,
  ]);

  // Load repo metadata (labels, assignees, milestones, org issue types)
  useEffect(() => {
    if (!client || !owner || !repo) return;
    const controller = new AbortController();
    const metaKey = buildRepoMetaCacheKey(owner, repo);

    void (async () => {
      const cached = await getCached<CachedRepoMetadata>(metaKey);
      if (!controller.signal.aborted && cached?.data) {
        setAvailableLabels(cached.data.labels || []);
        setAvailableAssignees(cached.data.assignees || []);
        setAvailableMilestones(cached.data.milestones || []);
        if (cached.data.issueTypes) setAvailableTypes(cached.data.issueTypes);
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
        setAvailableLabels(labelsRes.data);
        setAvailableAssignees(assigneesRes.data);
        setAvailableMilestones(milestonesRes.data);
        setAvailableTypes(resolvedTypes);
        await setCached<CachedRepoMetadata>(metaKey, {
          labels: labelsRes.data,
          assignees: assigneesRes.data,
          milestones: milestonesRes.data,
          issueTypes: resolvedTypes,
        });
      } catch {
        // Non-fatal
      }
    })();

    return () => controller.abort();
  }, [client, owner, repo, repoObj?.owner.type]);

  function startEditingIssue() {
    if (!issue) return;
    setActionError(null);
    setConflictIssue(null);
    setEditTitle(issue.title);
    setEditBody(issue.body ?? '');
    setEditAttachments([]);
    setEditOpenedUpdatedAt(issue.updated_at);
    setEditingIssue(true);
  }

  async function handlePasteEditFiles(files: File[]): Promise<DraftAttachmentRecord[]> {
    setActionError(null);
    const result = await processAttachmentFiles(files, editAttachments, {
      compressImages: settings.attachmentConfig.compressImages,
      fromClipboard: true,
    });
    if (result.errors.length > 0) {
      setActionError(result.errors.join(' '));
    }
    if (result.added.length > 0) {
      setEditAttachments((prev) => [...prev, ...result.added]);
    }
    return [...result.added, ...result.duplicates];
  }

  function handleRemoveEditAttachment(id: string) {
    setEditAttachments((prev) => prev.filter((item) => item.id !== id));
    setEditBody((prev) => removeAttachmentReferenceFromMarkdown(prev, id));
  }

  async function handlePasteCommentFiles(files: File[]): Promise<DraftAttachmentRecord[]> {
    setActionError(null);
    const result = await processAttachmentFiles(files, commentAttachments, {
      compressImages: settings.attachmentConfig.compressImages,
      fromClipboard: true,
    });
    if (result.errors.length > 0) {
      setActionError(result.errors.join(' '));
    }
    if (result.added.length > 0) {
      setCommentAttachments((prev) => [...prev, ...result.added]);
    }
    return [...result.added, ...result.duplicates];
  }

  function handleRemoveCommentAttachment(id: string) {
    setCommentAttachments((prev) => prev.filter((item) => item.id !== id));
    setNewCommentBody((prev) => removeAttachmentReferenceFromMarkdown(prev, id));
  }

  async function saveIssueEdit(forceOverwrite = false) {
    if (!client || !issue) return;
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setActionError('Issue title cannot be empty.');
      return;
    }

    setActionError(null);
    setSavingIssue(true);

    try {
      // Check for remote edits before saving unless user explicitly chose Overwrite (§12 & §21)
      if (!forceOverwrite && editOpenedUpdatedAt) {
        const latest = await client.getIssue(owner, repo, issue.number);
        if (latest.data.updated_at !== editOpenedUpdatedAt) {
          setConflictIssue(latest.data);
          setSavingIssue(false);
          return;
        }
      }

      // Upload any pasted or attached images before updating issue body
      let processedEditAttachments = [...editAttachments];
      if (processedEditAttachments.length > 0) {
        const uploadedList: DraftAttachmentRecord[] = [];
        for (const item of processedEditAttachments) {
          if (item.status === 'uploaded' && item.uploadedMarkdown) {
            uploadedList.push(item);
            continue;
          }
          setEditAttachments((prev) =>
            prev.map((a) => (a.id === item.id ? { ...a, status: 'uploading', error: undefined } : a)),
          );
          try {
            const uploaded = await uploadAttachmentToGitHub(client, {
              issueRepoFullName: fullName,
              config: settings.attachmentConfig,
              blob: item.blob,
              name: item.name,
              sha256: item.sha256,
              isImage: item.isImage,
            });
            const okItem: DraftAttachmentRecord = {
              ...item,
              status: 'uploaded',
              uploadedUrl: uploaded.url,
              uploadedMarkdown: uploaded.markdown,
              error: undefined,
            };
            uploadedList.push(okItem);
            setEditAttachments((prev) => prev.map((a) => (a.id === item.id ? okItem : a)));
          } catch (err) {
            const failedItem: DraftAttachmentRecord = {
              ...item,
              status: 'error',
              error: err instanceof Error ? err.message : 'Upload failed.',
            };
            uploadedList.push(failedItem);
            setEditAttachments((prev) => prev.map((a) => (a.id === item.id ? failedItem : a)));
          }
        }
        processedEditAttachments = uploadedList;
        const failed = processedEditAttachments.filter((a) => a.status !== 'uploaded');
        if (failed.length > 0) {
          setActionError(
            `Attachment upload failed: ${failed[0].error || 'Check permissions and try again.'}`,
          );
          setSavingIssue(false);
          return;
        }
      }

      const { markdown: finalEditBody } = resolveInlineAttachmentsInMarkdown(
        editBody,
        processedEditAttachments,
        { appendHeading: true },
      );

      const updated = await client.updateIssue(owner, repo, issue.number, {
        title: cleanTitle,
        body: finalEditBody,
      });
      setIssue(updated.data);
      setEditAttachments([]);
      setEditingIssue(false);
      setConflictIssue(null);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save issue changes.');
    } finally {
      setSavingIssue(false);
    }
  }

  async function handleToggleIssueState(stateReason?: 'completed' | 'not_planned' | 'reopened') {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingState(true);
    try {
      const nextState = issue.state === 'open' ? 'closed' : 'open';
      const cleanedLabels =
        nextState === 'closed' && hasInProgressLabel(issue)
          ? issue.labels
              .map((l) => l.name)
              .filter((name) => name.toLowerCase() !== IN_PROGRESS_LABEL_NAME)
          : undefined;
      const updated = await client.updateIssue(owner, repo, issue.number, {
        state: nextState,
        state_reason:
          stateReason ?? (nextState === 'closed' ? 'completed' : 'reopened'),
        ...(cleanedLabels !== undefined ? { labels: cleanedLabels } : {}),
      });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update issue status.');
    } finally {
      setMutatingState(false);
    }
  }

  async function handleToggleInProgress() {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingMeta(true);
    try {
      const currentlyInProgress = hasInProgressLabel(issue);
      const currentLabels = issue.labels.map((l) => l.name);
      let nextLabels: string[];
      if (currentlyInProgress) {
        nextLabels = currentLabels.filter((name) => name.toLowerCase() !== IN_PROGRESS_LABEL_NAME);
      } else {
        if (!availableLabels.some((l) => l.name.toLowerCase() === IN_PROGRESS_LABEL_NAME)) {
          try {
            await client.ensureLabelExists(owner, repo, IN_PROGRESS_LABEL_SPEC);
          } catch {
            // Non-fatal: GitHub PATCH /issues also auto-creates labels if token allows it
          }
        }
        nextLabels = [...currentLabels, IN_PROGRESS_LABEL_NAME];
      }
      const updated = await client.updateIssue(owner, repo, issue.number, { labels: nextLabels });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update In Progress status.',
      );
    } finally {
      setMutatingMeta(false);
    }
  }

  async function handleToggleLabel(labelName: string) {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingMeta(true);
    try {
      const current = issue.labels.map((l) => l.name);
      const next = current.includes(labelName)
        ? current.filter((l) => l !== labelName)
        : [...current, labelName];
      const updated = await client.updateIssue(owner, repo, issue.number, { labels: next });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update labels.');
    } finally {
      setMutatingMeta(false);
    }
  }

  async function handleToggleAssignee(login: string) {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingMeta(true);
    try {
      const current = issue.assignees.map((a) => a.login);
      const next = current.includes(login)
        ? current.filter((a) => a !== login)
        : [...current, login];
      const updated = await client.updateIssue(owner, repo, issue.number, { assignees: next });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update assignees.');
    } finally {
      setMutatingMeta(false);
    }
  }

  async function handleMilestoneChange(milestoneNumber: number | null) {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingMeta(true);
    try {
      const updated = await client.updateIssue(owner, repo, issue.number, {
        milestone: milestoneNumber,
      });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update milestone.');
    } finally {
      setMutatingMeta(false);
    }
  }

  async function handleIssueTypeChange(typeName: string) {
    if (!client || !issue) return;
    setActionError(null);
    setMutatingMeta(true);
    try {
      const updated = await client.updateIssue(owner, repo, issue.number, {
        type: typeName || null,
      });
      setIssue(updated.data);
      await clearAllCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update issue type.');
    } finally {
      setMutatingMeta(false);
    }
  }

  async function handleAddComment(event: FormEvent) {
    event.preventDefault();
    if (commentLockRef.current || !client || !issue) return;
    const trimmed = newCommentBody.trim();
    if (!trimmed && commentAttachments.length === 0) {
      setActionError('Please enter a comment or attach an image/file before posting.');
      return;
    }

    setActionError(null);
    commentLockRef.current = true;
    setSubmittingComment(true);
    try {
      const processed: DraftAttachmentRecord[] = [];
      for (const item of commentAttachments) {
        if (item.status === 'uploaded' && item.uploadedMarkdown) {
          processed.push(item);
          continue;
        }
        setCommentAttachments((prev) =>
          prev.map((a) => (a.id === item.id ? { ...a, status: 'uploading', error: undefined } : a)),
        );
        try {
          const uploaded = await uploadAttachmentToGitHub(client, {
            issueRepoFullName: fullName,
            config: settings.attachmentConfig,
            blob: item.blob,
            name: item.name,
            sha256: item.sha256,
            isImage: item.isImage,
          });
          const okItem: DraftAttachmentRecord = {
            ...item,
            status: 'uploaded',
            uploadedUrl: uploaded.url,
            uploadedMarkdown: uploaded.markdown,
            error: undefined,
          };
          processed.push(okItem);
          setCommentAttachments((prev) => prev.map((a) => (a.id === item.id ? okItem : a)));
        } catch (err) {
          const failedItem: DraftAttachmentRecord = {
            ...item,
            status: 'error',
            error: err instanceof Error ? err.message : 'Upload failed.',
          };
          processed.push(failedItem);
          setCommentAttachments((prev) => prev.map((a) => (a.id === item.id ? failedItem : a)));
        }
      }

      const failed = processed.filter((a) => a.status !== 'uploaded');
      if (failed.length > 0) {
        setActionError(
          `Attachment upload failed: ${failed[0].error || 'Check permissions and try again.'}`,
        );
        commentLockRef.current = false;
        setSubmittingComment(false);
        return;
      }

      const { markdown: finalCommentBody } = resolveInlineAttachmentsInMarkdown(
        trimmed,
        processed,
        { appendHeading: false },
      );

      const created = await client.createComment(owner, repo, issue.number, finalCommentBody);
      setComments((prev) => [...prev, created.data]);
      setNewCommentBody('');
      setCommentAttachments([]);
      setIssue((prev) => (prev ? { ...prev, comments: prev.comments + 1 } : prev));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to post comment.');
    } finally {
      commentLockRef.current = false;
      setSubmittingComment(false);
    }
  }

  async function handleSaveCommentEdit(commentId: number) {
    if (!client) return;
    const trimmed = editCommentBody.trim();
    if (!trimmed) {
      setActionError('Comment text cannot be empty.');
      return;
    }
    setActionError(null);
    setSavingComment(true);
    try {
      const updated = await client.updateComment(owner, repo, commentId, trimmed);
      setComments((prev) => prev.map((c) => (c.id === commentId ? updated.data : c)));
      setEditingCommentId(null);
      setEditCommentBody('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update comment.');
    } finally {
      setSavingComment(false);
    }
  }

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

      {(sync.error || actionError) && (
        <div
          role="alert"
          data-testid="issue-detail-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{actionError || sync.error}</span>
          </div>
          {sync.error && (
            <button
              type="button"
              onClick={() => void loadIssueAndComments()}
              className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
            >
              Retry
            </button>
          )}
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
          {/* Issue Title & Action Header */}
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
              <div className="flex max-w-full flex-wrap items-center gap-2">
                {!editingIssue && (
                  <button
                    type="button"
                    data-testid="edit-issue-button"
                    onClick={startEditingIssue}
                    className="touch-btn inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}

                {issue.state === 'open' && (
                  <button
                    type="button"
                    disabled={mutatingMeta}
                    data-testid="toggle-in-progress-button"
                    onClick={() => void handleToggleInProgress()}
                    className={`touch-btn inline-flex items-center gap-1.5 rounded-xl border px-3 text-xs font-medium disabled:opacity-60 ${
                      hasInProgressLabel(issue)
                        ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)] hover:opacity-90'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{hasInProgressLabel(issue) ? 'In Progress' : 'Mark In Progress'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={mutatingState}
                  data-testid="toggle-issue-state-button"
                  onClick={() => void handleToggleIssueState()}
                  className={`touch-btn inline-flex items-center gap-1.5 rounded-xl border px-3 text-xs font-medium disabled:opacity-60 ${
                    issue.state === 'open'
                      ? 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--closed-purple)] hover:bg-[var(--bg-subtle)]'
                      : 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--open-green)] hover:opacity-90'
                  }`}
                >
                  {issue.state === 'open' ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{mutatingState ? 'Closing…' : 'Close issue'}</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{mutatingState ? 'Reopening…' : 'Reopen issue'}</span>
                    </>
                  )}
                </button>

                <a
                  href={issue.html_url}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="issue-github-link"
                  className="touch-btn inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <span>GitHub</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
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
                <IssueTypePill type={issue.type} testId="issue-detail-type-pill" />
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
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            <div className="space-y-4 lg:col-span-8 xl:col-span-9 min-w-0">
              {/* Issue Description OR Inline Edit Form */}
              {editingIssue ? (
                <section
                  data-testid="edit-issue-form"
                  className="density-card rounded-2xl border border-[var(--accent-primary)] bg-[var(--bg-surface)] space-y-4"
                >
                  {conflictIssue && (
                    <div
                      role="alert"
                      data-testid="edit-conflict-banner"
                      className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)] space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          <strong>Edit conflict detected:</strong> This issue was updated elsewhere
                          on GitHub ({formatFullDateTime(conflictIssue.updated_at)}). Reload the
                          latest version or overwrite with your edits.
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          data-testid="conflict-reload-button"
                          onClick={() => {
                            setIssue(conflictIssue);
                            setEditTitle(conflictIssue.title);
                            setEditBody(conflictIssue.body ?? '');
                            setEditOpenedUpdatedAt(conflictIssue.updated_at);
                            setConflictIssue(null);
                          }}
                          className="min-h-9 rounded-lg border border-[var(--warning-border)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)]"
                        >
                          Reload latest
                        </button>
                        <button
                          type="button"
                          data-testid="conflict-overwrite-button"
                          onClick={() => void saveIssueEdit(true)}
                          className="min-h-9 rounded-lg bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-contrast)]"
                        >
                          Overwrite anyway
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="edit-issue-title" className="block text-sm font-medium">
                      Title
                    </label>
                    <input
                      id="edit-issue-title"
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      disabled={savingIssue}
                      data-testid="edit-issue-title-input"
                      className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm"
                    />
                  </div>

                  <MarkdownEditor
                    id="edit-issue-body"
                    label="Description"
                    value={editBody}
                    onChange={setEditBody}
                    disabled={savingIssue}
                    testIdPrefix="edit-issue-body"
                    attachments={editAttachments}
                    onPasteFiles={handlePasteEditFiles}
                    onRemoveAttachment={handleRemoveEditAttachment}
                    footerActions={
                      <AttachmentPicker
                        attachments={editAttachments}
                        onChange={setEditAttachments}
                        onRemoveItem={handleRemoveEditAttachment}
                        compressImages={settings.attachmentConfig.compressImages}
                        disabled={savingIssue}
                        testIdPrefix="edit-issue-attachments"
                      />
                    }
                  />

                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      disabled={savingIssue}
                      onClick={() => {
                        setEditingIssue(false);
                        setConflictIssue(null);
                      }}
                      className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 text-sm font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={savingIssue}
                      data-testid="save-issue-edit-button"
                      onClick={() => void saveIssueEdit(false)}
                      className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      {savingIssue ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </section>
              ) : (
                <article
                  data-testid="issue-detail-body"
                  className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
                >
                  <MarkdownRenderer content={issue.body} />
                </article>
              )}

              {/* Comments Section */}
              <section aria-label="Comments" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <MessageSquare
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    aria-hidden="true"
                  />
                  <span>Comments ({comments.length})</span>
                </h2>

                {comments.length === 0 ? (
                  <div className="density-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-muted)]">
                    No comments yet.
                  </div>
                ) : (
                  <ul data-testid="comment-list" className="space-y-3">
                    {comments.map((comment) => {
                      const editable = canEditComment(
                        comment,
                        session?.user.login,
                        repoObj?.permissions,
                      );
                      const isEditingThis = editingCommentId === comment.id;

                      return (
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
                              {comment.author_association &&
                                comment.author_association !== 'NONE' && (
                                  <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[0.68rem] uppercase">
                                    {comment.author_association}
                                  </span>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                              <time
                                title={formatFullDateTime(comment.created_at)}
                                dateTime={comment.created_at}
                              >
                                {formatRelativeDate(comment.created_at)}
                                {comment.updated_at !== comment.created_at ? ' (edited)' : ''}
                              </time>
                              {editable && !isEditingThis && (
                                <button
                                  type="button"
                                  data-testid={`edit-comment-${comment.id}`}
                                  onClick={() => {
                                    setEditingCommentId(comment.id);
                                    setEditCommentBody(comment.body);
                                  }}
                                  className="rounded-md px-2 py-1 text-xs font-medium text-[var(--accent-soft-text)] hover:bg-[var(--bg-surface)]"
                                >
                                  Edit
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="density-card">
                            {isEditingThis ? (
                              <div className="space-y-3">
                                <MarkdownEditor
                                  id={`edit-comment-body-${comment.id}`}
                                  label="Edit comment"
                                  value={editCommentBody}
                                  onChange={setEditCommentBody}
                                  rows={4}
                                  disabled={savingComment}
                                  testIdPrefix={`edit-comment-${comment.id}`}
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={savingComment}
                                    onClick={() => setEditingCommentId(null)}
                                    className="min-h-9 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingComment}
                                    data-testid={`save-comment-${comment.id}`}
                                    onClick={() => void handleSaveCommentEdit(comment.id)}
                                    className="min-h-9 rounded-xl bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-contrast)] disabled:opacity-60"
                                  >
                                    {savingComment ? 'Saving…' : 'Update comment'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <MarkdownRenderer
                                content={comment.body}
                                emptyFallback="Empty comment."
                              />
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Add Comment Composer */}
                <form
                  onSubmit={handleAddComment}
                  className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-3"
                >
                  <MarkdownEditor
                    id="new-comment-body"
                    label="Add a comment"
                    value={newCommentBody}
                    onChange={setNewCommentBody}
                    placeholder="Write a comment or paste a screenshot…"
                    rows={4}
                    disabled={submittingComment}
                    testIdPrefix="new-comment"
                    attachments={commentAttachments}
                    onPasteFiles={handlePasteCommentFiles}
                    onRemoveAttachment={handleRemoveCommentAttachment}
                    footerActions={
                      <AttachmentPicker
                        attachments={commentAttachments}
                        onChange={setCommentAttachments}
                        onRemoveItem={handleRemoveCommentAttachment}
                        compressImages={settings.attachmentConfig.compressImages}
                        disabled={submittingComment}
                        testIdPrefix="comment-attachments"
                      />
                    }
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingComment}
                      data-testid="post-comment-button"
                      className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      {submittingComment ? 'Posting…' : 'Comment'}
                    </button>
                  </div>
                </form>
              </section>
            </div>

            {/* Interactive Metadata Sidebar */}
            <aside className="space-y-3 lg:col-span-4 xl:col-span-3 lg:sticky lg:top-6">
              <div className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4 text-sm">
                {/* Native GitHub Issue Type Management (Personal & Org repos) */}
                {(availableTypes.length > 0 || issue.type?.name) && (
                  <div className="border-b border-[var(--border-subtle)] pb-4">
                    <label
                      htmlFor="detail-type-select"
                      className="block text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                    >
                      Issue Type
                    </label>
                    <select
                      id="detail-type-select"
                      disabled={mutatingMeta}
                      value={issue.type?.name ?? ''}
                      onChange={(e) => void handleIssueTypeChange(e.target.value)}
                      data-testid="detail-type-select"
                      className="touch-btn mt-2 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">No issue type</option>
                      {issue.type?.name &&
                        !availableTypes.some((t) => t.name === issue.type?.name) && (
                          <option value={issue.type.name}>{issue.type.name}</option>
                        )}
                      {availableTypes.map((t) => (
                        <option key={t.id} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Labels Management */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                      Labels
                    </h3>
                    {availableLabels.length > 0 && (
                      <button
                        type="button"
                        data-testid="manage-labels-toggle"
                        onClick={() => setEditingLabels((v) => !v)}
                        className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
                      >
                        {editingLabels ? 'Done' : 'Manage'}
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {issue.labels.length > 0 ? (
                      issue.labels.map((label) => <LabelPill key={label.id} label={label} />)
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">None</span>
                    )}
                  </div>
                  {editingLabels && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                      {availableLabels.map((label) => {
                        const active = issue.labels.some((l) => l.name === label.name);
                        return (
                          <button
                            key={label.id}
                            type="button"
                            disabled={mutatingMeta}
                            aria-pressed={active}
                            data-testid={`detail-label-toggle-${label.name}`}
                            onClick={() => void handleToggleLabel(label.name)}
                            className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {active && <X className="h-3 w-3" aria-hidden="true" />}
                            {label.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Assignees Management */}
                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      Assignees
                    </h3>
                    {availableAssignees.length > 0 && (
                      <button
                        type="button"
                        data-testid="manage-assignees-toggle"
                        onClick={() => setEditingAssignees((v) => !v)}
                        className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline"
                      >
                        {editingAssignees ? 'Done' : 'Manage'}
                      </button>
                    )}
                  </div>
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
                  {editingAssignees && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                      {availableAssignees.map((user) => {
                        const active = issue.assignees.some((a) => a.login === user.login);
                        return (
                          <button
                            key={user.id}
                            type="button"
                            disabled={mutatingMeta}
                            aria-pressed={active}
                            data-testid={`detail-assignee-toggle-${user.login}`}
                            onClick={() => void handleToggleAssignee(user.login)}
                            className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                            }`}
                          >
                            @{user.login}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Milestone Management */}
                <div className="border-t border-[var(--border-subtle)] pt-3">
                  <label
                    htmlFor="detail-milestone-select"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]"
                  >
                    <Milestone className="h-3.5 w-3.5" aria-hidden="true" />
                    Milestone
                  </label>
                  <select
                    id="detail-milestone-select"
                    disabled={mutatingMeta}
                    value={issue.milestone?.number ?? ''}
                    onChange={(e) =>
                      void handleMilestoneChange(e.target.value ? Number(e.target.value) : null)
                    }
                    data-testid="detail-milestone-select"
                    className="touch-btn mt-2 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="">No milestone</option>
                    {issue.milestone &&
                      !availableMilestones.some((m) => m.number === issue.milestone?.number) && (
                        <option value={issue.milestone.number}>{issue.milestone.title}</option>
                      )}
                    {availableMilestones.map((m) => (
                      <option key={m.id} value={m.number}>
                        {m.title}
                      </option>
                    ))}
                  </select>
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
