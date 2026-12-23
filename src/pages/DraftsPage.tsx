import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  FileEdit,
  Paperclip,
  Plus,
  Trash2,
} from 'lucide-react';
import { formatFullDateTime } from '../services/issueService';
import { formatRelativeDate } from '../services/repoService';
import {
  deleteDraft,
  listDrafts,
  type IssueDraft,
} from '../services/storage/draftService';

export function DraftsPage() {
  const [drafts, setDrafts] = useState<IssueDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [corruptedCount, setCorruptedCount] = useState(0);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const res = await listDrafts();
    setDrafts(res.drafts);
    setCorruptedCount(res.corruptedCount);
    setStorageAvailable(res.storageAvailable);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleConfirmDelete(id: string) {
    await deleteDraft(id);
    setConfirmDeleteId(null);
    await loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Local Drafts</h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Drafts are stored locally on this browser only and have not been submitted to GitHub
            yet.
          </p>
        </div>
        <Link
          to="/new"
          className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Issue
        </Link>
      </div>

      {!storageAvailable && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Browser IndexedDB storage is restricted or unavailable. Drafts shown here are held in
            memory only for this tab session.
          </span>
        </div>
      )}

      {corruptedCount > 0 && (
        <div
          role="status"
          data-testid="corrupted-drafts-warning"
          className="flex items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Skipped {corruptedCount} corrupted local draft record
            {corruptedCount === 1 ? '' : 's'}. You can clear saved drafts in Settings if needed.
          </span>
        </div>
      )}

      {loading && (
        <div className="space-y-2" aria-busy="true">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-24 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] animate-pulse"
            />
          ))}
        </div>
      )}

      {!loading && drafts.length === 0 && (
        <div
          data-testid="drafts-empty"
          className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] py-10 text-center space-y-2"
        >
          <FileEdit className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          <h2 className="text-base font-semibold">No saved drafts</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Unfinished issues and pending screenshot attachments are automatically saved here so
            you never lose work if your browser closes.
          </p>
        </div>
      )}

      {!loading && drafts.length > 0 && (
        <ul data-testid="drafts-list" className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {drafts.map((draft) => {
            const resumeUrl = draft.repoFullName
              ? `/repos/${draft.repoFullName}/new?draft=${encodeURIComponent(draft.id)}`
              : `/new?draft=${encodeURIComponent(draft.id)}`;
            const isConfirming = confirmDeleteId === draft.id;

            return (
              <li
                key={draft.id}
                data-testid={`draft-card-${draft.id}`}
                className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2 py-0.5 text-[0.7rem] font-semibold text-[var(--warning)]">
                        Local Draft · Not on GitHub
                      </span>
                      {draft.repoFullName && (
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-mono text-[var(--text-secondary)]">
                          {draft.repoFullName}
                        </span>
                      )}
                    </div>

                    <h2 className="text-base font-semibold break-words">
                      {draft.title.trim() || 'Untitled draft'}
                    </h2>

                    {draft.body.trim() && (
                      <p className="text-sm text-[var(--text-secondary)] line-clamp-2">
                        {draft.body.trim()}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Saved{' '}
                        <time title={formatFullDateTime(new Date(draft.updatedAt).toISOString())}>
                          {formatRelativeDate(new Date(draft.updatedAt).toISOString())}
                        </time>
                      </span>
                      {draft.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                          {draft.attachments.length} attachment
                          {draft.attachments.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={resumeUrl}
                      data-testid={`resume-draft-${draft.id}`}
                      className="touch-btn inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
                    >
                      <FileEdit className="h-3.5 w-3.5" aria-hidden="true" />
                      Resume
                    </Link>

                    {!isConfirming ? (
                      <button
                        type="button"
                        data-testid={`delete-draft-${draft.id}`}
                        onClick={() => setConfirmDeleteId(draft.id)}
                        aria-label={`Delete draft ${draft.title || 'Untitled draft'}`}
                        className="touch-btn inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`confirm-delete-draft-${draft.id}`}
                          onClick={() => void handleConfirmDelete(draft.id)}
                          className="touch-btn rounded-xl bg-[var(--danger-solid)] px-3 text-xs font-semibold text-white"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
