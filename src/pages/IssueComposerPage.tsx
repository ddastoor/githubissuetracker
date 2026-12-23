import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Save,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  GitHubIssueType,
  GitHubLabel,
  GitHubMilestone,
  GitHubUser,
} from '../api/types';
import { AttachmentPicker } from '../components/attachments/AttachmentPicker';
import { MarkdownEditor } from '../components/common/MarkdownEditor';
import { IssueTypePill } from '../components/issues/IssueTypePill';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import {
  processAttachmentFiles,
  removeAttachmentReferenceFromMarkdown,
  resolveInlineAttachmentsInMarkdown,
} from '../services/attachmentProcessor';
import { uploadAttachmentToGitHub } from '../services/attachmentUploader';
import { buildRepoMetaCacheKey } from '../services/issueService';
import { clearAllCache, getCached, setCached } from '../services/storage/cacheService';
import {
  createDraftId,
  deleteDraft,
  getDraft,
  saveDraft,
  type DraftAttachmentRecord,
  type IssueDraft,
} from '../services/storage/draftService';
import {
  BUILTIN_TEMPLATES,
  discoverRepoTemplates,
  type IssueTemplate,
} from '../services/templateService';
import type { CachedRepoMetadata } from './IssuesPage';

export function IssueComposerPage() {
  const params = useParams<{ owner?: string; repo?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { client, repositories, findRepository } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();

  const urlDraftId = searchParams.get('draft');
  const [draftId, setDraftId] = useState<string>(() => urlDraftId || createDraftId());
  const [draftCreatedAt, setDraftCreatedAt] = useState<number>(() => Date.now());
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const initialRepo =
    params.owner && params.repo
      ? `${params.owner}/${params.repo}`
      : settings.defaultRepo || repositories[0]?.full_name || '';

  const [selectedRepo, setSelectedRepo] = useState(initialRepo);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [selectedMilestone, setSelectedMilestone] = useState<number | null>(null);
  const [selectedIssueType, setSelectedIssueType] = useState<string>('');
  const [attachments, setAttachments] = useState<DraftAttachmentRecord[]>([]);
  const [compressImages, setCompressImages] = useState(settings.attachmentConfig.compressImages);
  const [showMetadata, setShowMetadata] = useState(false);

  const [repoTemplates, setRepoTemplates] = useState<IssueTemplate[]>([]);
  const [labels, setLabels] = useState<GitHubLabel[]>([]);
  const [assignees, setAssignees] = useState<GitHubUser[]>([]);
  const [milestones, setMilestones] = useState<GitHubMilestone[]>([]);
  const [issueTypes, setIssueTypes] = useState<GitHubIssueType[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const isHydratingDraftRef = useRef(Boolean(urlDraftId));
  const ownAutosavedDraftIdRef = useRef<string | null>(null);

  // Restore saved draft when ?draft=<id> is provided (skipping self-triggered autosave URL sync)
  useEffect(() => {
    if (!urlDraftId) {
      isHydratingDraftRef.current = false;
      return;
    }
    if (ownAutosavedDraftIdRef.current === urlDraftId) {
      isHydratingDraftRef.current = false;
      return;
    }
    let cancelled = false;
    isHydratingDraftRef.current = true;

    void (async () => {
      const existing = await getDraft(urlDraftId);
      if (cancelled) return;
      if (existing) {
        setDraftId(existing.id);
        setDraftCreatedAt(existing.createdAt);
        setDraftSavedAt(existing.updatedAt);
        if (existing.repoFullName) setSelectedRepo(existing.repoFullName);
        setTitle(existing.title);
        setBody(existing.body);
        setSelectedTemplateId(existing.templateId);
        setSelectedLabels(existing.labels);
        setSelectedAssignees(existing.assignees);
        setSelectedMilestone(existing.milestone);
        setSelectedIssueType(existing.issueType);
        setAttachments(existing.attachments);
        setRestoredDraft(true);
      }
      isHydratingDraftRef.current = false;
    })();

    return () => {
      cancelled = true;
    };
  }, [urlDraftId]);

  // Sync repo if route params or default repo become available (when not restoring a draft)
  useEffect(() => {
    if (urlDraftId) return;
    if (params.owner && params.repo) {
      setSelectedRepo(`${params.owner}/${params.repo}`);
    } else if (!selectedRepo && (settings.defaultRepo || repositories[0]?.full_name)) {
      setSelectedRepo(settings.defaultRepo || repositories[0].full_name);
    }
  }, [urlDraftId, params.owner, params.repo, settings.defaultRepo, repositories, selectedRepo]);

  const [owner, repo] = useMemo(() => {
    const parts = selectedRepo.split('/');
    return parts.length === 2 ? [parts[0], parts[1]] : ['', ''];
  }, [selectedRepo]);

  const activeRepoObj = useMemo(
    () => (selectedRepo ? findRepository(selectedRepo) : undefined),
    [selectedRepo, findRepository],
  );

  // Load repo metadata, templates, and org issue types whenever target repository changes
  useEffect(() => {
    if (!client || !owner || !repo) return;
    recordRecentRepo(`${owner}/${repo}`);

    const controller = new AbortController();
    const metaKey = buildRepoMetaCacheKey(owner, repo);

    void (async () => {
      const cached = await getCached<CachedRepoMetadata>(metaKey);
      if (!controller.signal.aborted && cached?.data) {
        setLabels(cached.data.labels || []);
        setAssignees(cached.data.assignees || []);
        setMilestones(cached.data.milestones || []);
        if (cached.data.issueTypes) setIssueTypes(cached.data.issueTypes);
      }

      try {
        const [labelsRes, assigneesRes, milestonesRes, discoveredTemplates, repoIssueTypes] =
          await Promise.all([
            client.listLabels(owner, repo, controller.signal),
            client.listAssignees(owner, repo, controller.signal),
            client.listMilestones(owner, repo, controller.signal),
            discoverRepoTemplates(client, owner, repo, controller.signal),
            client.listRepoIssueTypes(owner, repo, controller.signal),
          ]);
        if (controller.signal.aborted) return;
        let resolvedTypes = repoIssueTypes;
        if (resolvedTypes.length === 0 && activeRepoObj?.owner.type === 'Organization') {
          try {
            resolvedTypes = await client.listOrgIssueTypes(owner, controller.signal);
          } catch {
            resolvedTypes = [];
          }
        }
        if (controller.signal.aborted) return;
        setLabels(labelsRes.data);
        setAssignees(assigneesRes.data);
        setMilestones(milestonesRes.data);
        setRepoTemplates(discoveredTemplates);
        setIssueTypes(resolvedTypes);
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
  }, [client, owner, repo, activeRepoObj?.owner.type, recordRecentRepo]);

  const hasDraftContent =
    title.trim().length > 0 ||
    body.trim().length > 0 ||
    attachments.length > 0 ||
    selectedLabels.length > 0 ||
    selectedAssignees.length > 0 ||
    selectedMilestone !== null ||
    selectedIssueType.length > 0;

  const buildCurrentDraft = useCallback(
    (overrideAttachments?: DraftAttachmentRecord[]): IssueDraft => ({
      id: draftId,
      repoFullName: selectedRepo,
      title,
      body,
      templateId: selectedTemplateId,
      labels: selectedLabels,
      assignees: selectedAssignees,
      milestone: selectedMilestone,
      issueType: selectedIssueType,
      attachments: overrideAttachments ?? attachments,
      createdAt: draftCreatedAt,
      updatedAt: Date.now(),
    }),
    [
      draftId,
      selectedRepo,
      title,
      body,
      selectedTemplateId,
      selectedLabels,
      selectedAssignees,
      selectedMilestone,
      selectedIssueType,
      attachments,
      draftCreatedAt,
    ],
  );

  // Automatic debounced draft save (600ms) into IndexedDB (§11)
  useEffect(() => {
    if (isHydratingDraftRef.current || submitting || !hasDraftContent) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        const res = await saveDraft(buildCurrentDraft());
        setDraftSavedAt(Date.now());
        setDraftWarning(res.warning);
        if (!urlDraftId) {
          ownAutosavedDraftIdRef.current = draftId;
          setSearchParams({ draft: draftId }, { replace: true });
        }
      })();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [hasDraftContent, submitting, buildCurrentDraft, urlDraftId, draftId, setSearchParams]);

  async function handleManualSaveDraft() {
    if (!hasDraftContent) {
      setError('Enter a title, description, or attach a file before saving a draft.');
      return;
    }
    const res = await saveDraft(buildCurrentDraft());
    setDraftSavedAt(Date.now());
    setDraftWarning(res.warning);
    if (!urlDraftId) {
      setSearchParams({ draft: draftId }, { replace: true });
    }
  }

  async function handleDiscardDraft() {
    await deleteDraft(draftId);
    setConfirmDiscard(false);
    setTitle('');
    setBody('');
    setSelectedTemplateId('');
    setSelectedLabels([]);
    setSelectedAssignees([]);
    setSelectedMilestone(null);
    setSelectedIssueType('');
    setAttachments([]);
    setDraftSavedAt(null);
    setRestoredDraft(false);
    const freshId = createDraftId();
    setDraftId(freshId);
    setDraftCreatedAt(Date.now());
    setSearchParams({}, { replace: true });
  }

  const allTemplates = useMemo(
    () => [...repoTemplates, ...BUILTIN_TEMPLATES],
    [repoTemplates],
  );

  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedTemplateId) ?? null,
    [allTemplates, selectedTemplateId],
  );

  function applyTemplate(templateId: string) {
    setSelectedTemplateId(templateId);
    const tpl = allTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    if (tpl.defaultTitle && !title.trim()) {
      setTitle(tpl.defaultTitle);
    }
    setBody(tpl.body);
    if (tpl.labels.length > 0) {
      const available = new Set(labels.map((l) => l.name.toLowerCase()));
      const matching = tpl.labels.filter((l) =>
        available.size === 0 ? true : available.has(l.toLowerCase()),
      );
      if (matching.length > 0) {
        setSelectedLabels((prev) => Array.from(new Set([...prev, ...matching])));
      }
    }
    if (!selectedIssueType && issueTypes.length > 0) {
      const preferredByTemplate: Record<string, string[]> = {
        'builtin-bug': ['bug'],
        'builtin-feature': ['feature'],
        'builtin-improvement': ['feature', 'enhancement'],
        'builtin-task': ['task'],
      };
      const candidates = preferredByTemplate[templateId] ?? [];
      const matchedType = issueTypes.find((t) =>
        candidates.includes(t.name.toLowerCase()),
      );
      if (matchedType) {
        setSelectedIssueType(matchedType.name);
      }
    }
  }

  function toggleLabel(name: string) {
    setSelectedLabels((prev) =>
      prev.includes(name) ? prev.filter((l) => l !== name) : [...prev, name],
    );
  }

  function toggleAssignee(login: string) {
    setSelectedAssignees((prev) =>
      prev.includes(login) ? prev.filter((a) => a !== login) : [...prev, login],
    );
  }

  const uploadSingleAttachment = useCallback(
    async (
      item: DraftAttachmentRecord,
      targetRepoFullName: string,
    ): Promise<DraftAttachmentRecord> => {
      if (!client) throw new Error('Not signed in.');
      if (item.status === 'uploaded' && item.uploadedMarkdown && item.uploadedUrl) {
        return item;
      }

      setAttachments((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, status: 'uploading', error: undefined } : a)),
      );

      try {
        const res = await uploadAttachmentToGitHub(client, {
          issueRepoFullName: targetRepoFullName,
          config: settings.attachmentConfig,
          blob: item.blob,
          name: item.name,
          sha256: item.sha256,
          isImage: item.isImage,
        });
        const updated: DraftAttachmentRecord = {
          ...item,
          status: 'uploaded',
          uploadedUrl: res.url,
          uploadedMarkdown: res.markdown,
          error: undefined,
        };
        setAttachments((prev) => prev.map((a) => (a.id === item.id ? updated : a)));
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed.';
        const failed: DraftAttachmentRecord = {
          ...item,
          status: 'error',
          error: msg,
        };
        setAttachments((prev) => prev.map((a) => (a.id === item.id ? failed : a)));
        return failed;
      }
    },
    [client, settings.attachmentConfig],
  );

  async function handlePasteFiles(files: File[]): Promise<DraftAttachmentRecord[]> {
    setError(null);
    const result = await processAttachmentFiles(files, attachments, {
      compressImages,
      fromClipboard: true,
    });
    if (result.errors.length > 0) {
      setError(result.errors.join(' '));
    }
    if (result.added.length > 0) {
      setAttachments((prev) => [...prev, ...result.added]);
    }
    return [...result.added, ...result.duplicates];
  }

  function handleRemoveAttachment(id: string) {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
    setBody((prev) => removeAttachmentReferenceFromMarkdown(prev, id));
  }

  async function handleRetrySingleAttachment(id: string) {
    const target = attachments.find((a) => a.id === id);
    if (!target || !selectedRepo) return;
    setError(null);
    const updated = await uploadSingleAttachment(target, selectedRepo);
    const nextList = attachments.map((a) => (a.id === id ? updated : a));
    await saveDraft(buildCurrentDraft(nextList));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitLockRef.current) return;

    setError(null);
    if (!client) {
      setError('You must be signed in to create an issue.');
      return;
    }
    if (!owner || !repo) {
      setError('Please select a target repository.');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Please enter a non-empty issue title.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);

    try {
      // Step 1: Upload all pending/failed attachments and verify every upload before creating issue
      let currentAttachments = [...attachments];
      if (currentAttachments.length > 0) {
        setSubmitStatus('Uploading attachments to GitHub…');
        const processed: DraftAttachmentRecord[] = [];
        for (const item of currentAttachments) {
          const result = await uploadSingleAttachment(item, selectedRepo);
          processed.push(result);
        }
        currentAttachments = processed;

        const failedItems = currentAttachments.filter((a) => a.status !== 'uploaded');
        if (failedItems.length > 0) {
          // Never silently discard attachments — preserve draft and show actionable error
          await saveDraft(buildCurrentDraft(currentAttachments));
          setError(
            `${failedItems.length} attachment${failedItems.length === 1 ? '' : 's'} failed to upload (${failedItems[0].error || 'upload error'}). Your draft and attachments are preserved — retry the upload or remove the failed file.`,
          );
          submitLockRef.current = false;
          setSubmitting(false);
          setSubmitStatus(null);
          return;
        }
      }

      // Step 2: Assemble body replacing inline attachment:<id> references at exact positions
      // and appending any remaining picker/camera attachments under ### Attachments
      const { markdown: finalBody } = resolveInlineAttachmentsInMarkdown(
        body,
        currentAttachments,
        { appendHeading: true },
      );

      // Step 3: Create issue on GitHub
      setSubmitStatus('Creating issue on GitHub…');
      const created = await client.createIssue(owner, repo, {
        title: cleanTitle,
        body: finalBody || undefined,
        labels: selectedLabels.length > 0 ? selectedLabels : undefined,
        assignees: selectedAssignees.length > 0 ? selectedAssignees : undefined,
        milestone: selectedMilestone ?? undefined,
        type: selectedIssueType || undefined,
      });

      // Step 4: Delete draft ONLY after GitHub confirms creation
      await deleteDraft(draftId);
      await clearAllCache();
      navigate(`/repos/${owner}/${repo}/issues/${created.data.number}`, { replace: true });
    } catch (err) {
      // Preserve draft safely on submission failure
      await saveDraft(buildCurrentDraft());
      setDraftSavedAt(Date.now());
      setError(
        err instanceof Error
          ? `${err.message} Your local draft has been preserved.`
          : 'Unable to create issue on GitHub. Your local draft has been preserved.',
      );
      submitLockRef.current = false;
      setSubmitting(false);
      setSubmitStatus(null);
    }
  }

  const metadataBadgeCount =
    selectedLabels.length + selectedAssignees.length + (selectedMilestone ? 1 : 0);

  const selectedIssueTypeObj = useMemo(
    () => issueTypes.find((t) => t.name === selectedIssueType) ?? null,
    [issueTypes, selectedIssueType],
  );

  const attachmentTargetSummary =
    settings.attachmentConfig.mode === 'central-repo'
      ? settings.attachmentConfig.centralRepo
        ? `Uploads via GitHub Contents API to ${settings.attachmentConfig.centralRepo} (${settings.attachmentConfig.branchName})`
        : 'Central attachments repo not set — configure in Settings'
      : selectedRepo
        ? `Uploads via GitHub Contents API to ${selectedRepo} (${settings.attachmentConfig.branchName} branch)`
        : 'Select a repository to upload attachments';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={owner && repo ? `/repos/${owner}/${repo}/issues` : '/repos'}
          className="touch-btn inline-flex items-center gap-1.5 rounded-xl px-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{owner && repo ? `${owner}/${repo}` : 'Repositories'}</span>
        </Link>

        {draftSavedAt && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              data-testid="draft-status-badge"
              className="rounded-full border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 py-1 font-medium text-[var(--warning)]"
            >
              Local Draft · Saved{' '}
              {new Date(draftSavedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
        )}
      </div>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New Issue</h1>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Capture a bug, feature, or coding-agent task quickly. Unfinished work autosaves locally.
        </p>
      </div>

      {restoredDraft && (
        <div
          role="status"
          data-testid="draft-restored-banner"
          className="flex items-start gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--accent-soft-text)]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Restored local draft (not yet published on GitHub). Submit when ready to create the
            issue.
          </span>
        </div>
      )}

      {draftWarning && (
        <div
          role="status"
          className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning)]"
        >
          {draftWarning}
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="composer-error"
          className="flex items-start gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start"
      >
        {/* Main Composer Column */}
        <div className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4 lg:col-span-8 xl:col-span-9">
          {/* Title */}
          <div>
            <label htmlFor="composer-title" className="block text-sm font-medium">
              Title <span className="text-[var(--danger)]">*</span>
            </label>
            <input
              id="composer-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Concise summary of the issue or task…"
              disabled={submitting}
              data-testid="composer-title-input"
              className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
            />
          </div>

          {activeTemplate?.isYamlForm && (
            <div
              role="status"
              data-testid="yaml-form-notice"
              className="flex items-start gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]"
            >
              <Info
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-soft-text)]"
                aria-hidden="true"
              />
              <span>
                This repository template is a GitHub YAML Issue Form. Its sections have been
                expanded into a structured Markdown scaffold; GitHub&apos;s native required-field
                validations are not enforced client-side.
              </span>
            </div>
          )}

          {/* WYSIWYG Rich Text Editor with Clipboard Image Paste & Attachment Tray */}
          <MarkdownEditor
            id="composer-body"
            label="Description"
            value={body}
            onChange={setBody}
            rows={10}
            disabled={submitting}
            testIdPrefix="composer-body"
            attachments={attachments}
            onPasteFiles={handlePasteFiles}
            onRemoveAttachment={handleRemoveAttachment}
            footerActions={
              <AttachmentPicker
                attachments={attachments}
                onChange={setAttachments}
                onRemoveItem={handleRemoveAttachment}
                compressImages={compressImages}
                onToggleCompress={setCompressImages}
                disabled={submitting}
                onRetryItem={(id) => void handleRetrySingleAttachment(id)}
                targetSummary={attachmentTargetSummary}
                testIdPrefix="composer-attachments"
              />
            }
          />

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={submitting || !hasDraftContent}
                data-testid="save-draft-button"
                onClick={() => void handleManualSaveDraft()}
                className="touch-btn inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Save draft
              </button>

              {draftSavedAt && !confirmDiscard && (
                <button
                  type="button"
                  disabled={submitting}
                  data-testid="discard-draft-button"
                  onClick={() => setConfirmDiscard(true)}
                  className="touch-btn inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Discard
                </button>
              )}

              {confirmDiscard && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="confirm-discard-draft-button"
                    onClick={() => void handleDiscardDraft()}
                    className="touch-btn rounded-xl bg-[var(--danger-solid)] px-3 text-xs font-semibold text-white"
                  >
                    Confirm discard
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs"
                  >
                    Keep
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={owner && repo ? `/repos/${owner}/${repo}/issues` : '/repos'}
                className="touch-btn inline-flex items-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={submitting}
                data-testid="composer-submit-button"
                className="touch-btn inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {submitStatus || (submitting ? 'Creating issue…' : 'Create Issue')}
              </button>
            </div>
          </div>
        </div>

        {/* Right Sidebar (Desktop) / Stacked Panel (Mobile): Repo, Template & Metadata */}
        <aside className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4 lg:col-span-4 xl:col-span-3 lg:sticky lg:top-6">
          <div>
            <label htmlFor="composer-repo" className="block text-sm font-medium">
              Repository
            </label>
            <select
              id="composer-repo"
              value={selectedRepo}
              onChange={(e) => {
                setSelectedRepo(e.target.value);
                setSelectedLabels([]);
                setSelectedAssignees([]);
                setSelectedMilestone(null);
                setSelectedIssueType('');
              }}
              data-testid="composer-repo-select"
              disabled={submitting}
              className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
            >
              {!selectedRepo && <option value="">Select a repository…</option>}
              {selectedRepo && !repositories.some((r) => r.full_name === selectedRepo) && (
                <option value={selectedRepo}>{selectedRepo}</option>
              )}
              {repositories.map((r) => (
                <option key={r.id} value={r.full_name}>
                  {r.full_name}
                </option>
              ))}
            </select>
          </div>

          {/* Native GitHub Issue Type Dropdown (Jira-style, synced directly with GitHub Issues) */}
          {issueTypes.length > 0 && (
            <div>
              <label htmlFor="composer-issue-type" className="block text-sm font-medium">
                Issue type
              </label>
              <select
                id="composer-issue-type"
                value={selectedIssueType}
                onChange={(e) => setSelectedIssueType(e.target.value)}
                disabled={submitting}
                data-testid="composer-issue-type-select"
                className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
              >
                <option value="">No issue type</option>
                {selectedIssueType &&
                  !issueTypes.some((t) => t.name === selectedIssueType) && (
                    <option value={selectedIssueType}>{selectedIssueType}</option>
                  )}
                {issueTypes.map((t) => (
                  <option key={t.id} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
              {selectedIssueTypeObj && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <IssueTypePill
                    type={selectedIssueTypeObj}
                    testId="composer-issue-type-pill"
                  />
                  {selectedIssueTypeObj.description && (
                    <span>{selectedIssueTypeObj.description}</span>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="composer-template"
              className="flex items-center gap-1.5 text-sm font-medium"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-soft-text)]" aria-hidden="true" />
              Template (optional)
            </label>
            <select
              id="composer-template"
              value={selectedTemplateId}
              onChange={(e) => applyTemplate(e.target.value)}
              data-testid="composer-template-select"
              disabled={submitting}
              className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
            >
              <option value="">Blank issue</option>
              {repoTemplates.length > 0 && (
                <optgroup label="Repository Templates">
                  {repoTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                      {tpl.isYamlForm ? ' (Issue Form scaffold)' : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Built-in Templates">
                {BUILTIN_TEMPLATES.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Collapsible Metadata Controls */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <button
              type="button"
              onClick={() => setShowMetadata((v) => !v)}
              aria-expanded={showMetadata}
              data-testid="composer-metadata-toggle"
              className="touch-btn flex w-full items-center justify-between px-3 text-sm font-medium"
            >
              <span className="truncate">
                Metadata{metadataBadgeCount > 0 ? ` (${metadataBadgeCount})` : ''}
              </span>
              {showMetadata ? (
                <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </button>

            {showMetadata && (
              <div className="border-t border-[var(--border-subtle)] p-3 space-y-4">
                <div>
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Labels
                  </span>
                  {labels.length === 0 ? (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      No labels loaded for this repository.
                    </p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {labels.map((label) => {
                        const active = selectedLabels.includes(label.name);
                        return (
                          <button
                            key={label.id}
                            type="button"
                            onClick={() => toggleLabel(label.name)}
                            aria-pressed={active}
                            data-testid={`composer-label-${label.name}`}
                            className={`min-h-8 rounded-full border px-2.5 text-xs font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                                : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {label.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <span className="block text-xs font-medium text-[var(--text-secondary)]">
                    Assignees
                  </span>
                  {assignees.length === 0 ? (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      No assignable users loaded.
                    </p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {assignees.map((user) => {
                        const active = selectedAssignees.includes(user.login);
                        return (
                          <button
                            key={user.id}
                            type="button"
                            onClick={() => toggleAssignee(user.login)}
                            aria-pressed={active}
                            data-testid={`composer-assignee-${user.login}`}
                            className={`min-h-8 rounded-full border px-2.5 text-xs font-medium ${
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

                <div>
                  <label
                    htmlFor="composer-milestone"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Milestone
                  </label>
                  <select
                    id="composer-milestone"
                    value={selectedMilestone ?? ''}
                    onChange={(e) =>
                      setSelectedMilestone(e.target.value ? Number(e.target.value) : null)
                    }
                    data-testid="composer-milestone-select"
                    className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm"
                  >
                    <option value="">No milestone</option>
                    {milestones.map((m) => (
                      <option key={m.id} value={m.number}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        </aside>
      </form>
    </div>
  );
}
