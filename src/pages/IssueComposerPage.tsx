import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Info,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  GitHubIssueType,
  GitHubLabel,
  GitHubMilestone,
  GitHubUser,
} from '../api/types';
import { MarkdownEditor } from '../components/common/MarkdownEditor';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import { buildRepoMetaCacheKey } from '../services/issueService';
import { clearAllCache, getCached, setCached } from '../services/storage/cacheService';
import {
  BUILTIN_TEMPLATES,
  discoverRepoTemplates,
  type IssueTemplate,
} from '../services/templateService';
import type { CachedRepoMetadata } from './IssuesPage';

export function IssueComposerPage() {
  const params = useParams<{ owner?: string; repo?: string }>();
  const navigate = useNavigate();
  const { client, repositories, findRepository } = useGitHub();
  const { settings, recordRecentRepo } = useSettings();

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
  const [showMetadata, setShowMetadata] = useState(false);

  const [repoTemplates, setRepoTemplates] = useState<IssueTemplate[]>([]);
  const [labels, setLabels] = useState<GitHubLabel[]>([]);
  const [assignees, setAssignees] = useState<GitHubUser[]>([]);
  const [milestones, setMilestones] = useState<GitHubMilestone[]>([]);
  const [issueTypes, setIssueTypes] = useState<GitHubIssueType[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  // Sync repo if route params or default repo become available
  useEffect(() => {
    if (params.owner && params.repo) {
      setSelectedRepo(`${params.owner}/${params.repo}`);
    } else if (!selectedRepo && (settings.defaultRepo || repositories[0]?.full_name)) {
      setSelectedRepo(settings.defaultRepo || repositories[0].full_name);
    }
  }, [params.owner, params.repo, settings.defaultRepo, repositories, selectedRepo]);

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
      }

      try {
        const [labelsRes, assigneesRes, milestonesRes, discoveredTemplates] = await Promise.all([
          client.listLabels(owner, repo, controller.signal),
          client.listAssignees(owner, repo, controller.signal),
          client.listMilestones(owner, repo, controller.signal),
          discoverRepoTemplates(client, owner, repo, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setLabels(labelsRes.data);
        setAssignees(assigneesRes.data);
        setMilestones(milestonesRes.data);
        setRepoTemplates(discoveredTemplates);
        await setCached<CachedRepoMetadata>(metaKey, {
          labels: labelsRes.data,
          assignees: assigneesRes.data,
          milestones: milestonesRes.data,
        });
      } catch {
        // Non-fatal: issue creation still works with manual fields
      }

      if (activeRepoObj?.owner.type === 'Organization') {
        try {
          const types = await client.listOrgIssueTypes(owner, controller.signal);
          if (!controller.signal.aborted) setIssueTypes(types);
        } catch {
          if (!controller.signal.aborted) setIssueTypes([]);
        }
      } else {
        setIssueTypes([]);
      }
    })();

    return () => controller.abort();
  }, [client, owner, repo, activeRepoObj?.owner.type, recordRecentRepo]);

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
      const payload = {
        title: cleanTitle,
        body: body.trim() || undefined,
        labels: selectedLabels.length > 0 ? selectedLabels : undefined,
        assignees: selectedAssignees.length > 0 ? selectedAssignees : undefined,
        milestone: selectedMilestone ?? undefined,
        type: selectedIssueType || undefined,
      };
      const created = await client.createIssue(owner, repo, payload);
      await clearAllCache();
      navigate(`/repos/${owner}/${repo}/issues/${created.data.number}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create issue on GitHub.');
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  const metadataBadgeCount =
    selectedLabels.length +
    selectedAssignees.length +
    (selectedMilestone ? 1 : 0) +
    (selectedIssueType ? 1 : 0);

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
      </div>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New Issue</h1>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Capture a bug, feature, or coding-agent task quickly and publish straight to GitHub.
        </p>
      </div>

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
        className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4"
      >
        {/* Target Repository & Template Row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

          <div>
            <label htmlFor="composer-template" className="flex items-center gap-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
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
        </div>

        {activeTemplate?.isYamlForm && (
          <div
            role="status"
            data-testid="yaml-form-notice"
            className="flex items-start gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>
              This repository template is a GitHub YAML Issue Form. Its sections have been expanded
              into a structured Markdown scaffold; GitHub&apos;s native required-field validations
              are not enforced client-side.
            </span>
          </div>
        )}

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

        {/* Markdown Editor */}
        <MarkdownEditor
          id="composer-body"
          label="Description"
          value={body}
          onChange={setBody}
          disabled={submitting}
          testIdPrefix="composer-body"
        />

        {/* Collapsible Metadata Controls */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <button
            type="button"
            onClick={() => setShowMetadata((v) => !v)}
            aria-expanded={showMetadata}
            data-testid="composer-metadata-toggle"
            className="touch-btn flex w-full items-center justify-between px-3.5 text-sm font-medium"
          >
            <span>
              Metadata: Labels, Assignees, Milestone{issueTypes.length > 0 ? ', Type' : ''}
              {metadataBadgeCount > 0 ? ` (${metadataBadgeCount} selected)` : ''}
            </span>
            {showMetadata ? (
              <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showMetadata && (
            <div className="border-t border-[var(--border-subtle)] p-3.5 space-y-4">
              {issueTypes.length > 0 && (
                <div>
                  <label htmlFor="composer-issue-type" className="block text-xs font-medium text-[var(--text-secondary)]">
                    Issue type
                  </label>
                  <select
                    id="composer-issue-type"
                    value={selectedIssueType}
                    onChange={(e) => setSelectedIssueType(e.target.value)}
                    data-testid="composer-issue-type-select"
                    className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm"
                  >
                    <option value="">No issue type</option>
                    {issueTypes.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)]">
                  Labels
                </span>
                {labels.length === 0 ? (
                  <p className="mt-1 text-xs text-[var(--text-muted)]">No labels loaded for this repository.</p>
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
                  <p className="mt-1 text-xs text-[var(--text-muted)]">No assignable users loaded.</p>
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
                <label htmlFor="composer-milestone" className="block text-xs font-medium text-[var(--text-secondary)]">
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

        {/* Submit Row */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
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
            {submitting ? 'Creating issue…' : 'Create Issue'}
          </button>
        </div>
      </form>
    </div>
  );
}
