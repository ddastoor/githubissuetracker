import { AlertCircle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import type { SyncStatus } from '../../api/types';

export function SyncStatusBadge({
  sync,
  onRefresh,
  compact = false,
}: {
  sync: SyncStatus;
  onRefresh?: () => void;
  compact?: boolean;
}) {
  const timeLabel = sync.lastSyncedAt
    ? new Date(sync.lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {sync.state === 'loading' && (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[var(--text-secondary)]"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Loading from GitHub…</span>
        </span>
      )}

      {sync.state === 'refreshing' && (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent-soft-text)]"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>{timeLabel ? `Cached (${timeLabel}) · Refreshing…` : 'Refreshing…'}</span>
        </span>
      )}

      {sync.state === 'synced' && (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-[var(--success)]"
        >
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{timeLabel && !compact ? `Synced ${timeLabel}` : 'Synced'}</span>
        </span>
      )}

      {sync.state === 'cached' && (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 py-1 text-[var(--warning)]"
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{timeLabel ? `Cached (${timeLabel})` : 'Cached'}</span>
        </span>
      )}

      {sync.state === 'error' && (
        <span
          data-testid="sync-status"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2.5 py-1 text-[var(--danger)]"
        >
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Sync failed</span>
        </span>
      )}

      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={sync.state === 'loading' || sync.state === 'refreshing'}
          data-testid="refresh-button"
          aria-label="Refresh from GitHub"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              sync.state === 'loading' || sync.state === 'refreshing' ? 'animate-spin' : ''
            }`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      )}
    </div>
  );
}
