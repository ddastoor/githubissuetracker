import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Database,
  ExternalLink,
  LogOut,
  Monitor,
  Moon,
  Paperclip,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  FONT_SIZE_OPTIONS,
  type DensityPreference,
  type ThemePreference,
} from '../config/constants';
import { getVersionInfo } from '../config/version';
import { useAuth } from '../context/AuthContext';
import { useGitHub } from '../context/GitHubContext';
import { useSettings } from '../context/SettingsContext';
import { formatBytes } from '../services/imageOptimizer';
import {
  clearAllCache,
  getCacheStats,
  type CacheStats,
} from '../services/storage/cacheService';
import { clearAllDrafts, getDraftCount } from '../services/storage/draftService';

type ClearAction = 'cache' | 'drafts' | 'preferences' | 'all';

export function SettingsPage() {
  const {
    settings,
    resolvedTheme,
    storageWarning,
    setTheme,
    setFontSize,
    setDensity,
    setDefaultRepo,
    toggleFavouriteRepo,
    updateAttachmentConfig,
    resetPreferences,
  } = useSettings();
  const { session, switchPersistence, logout } = useAuth();
  const { repositories, rateLimit } = useGitHub();
  const versionInfo = getVersionInfo();

  const [cacheStats, setCacheStats] = useState<CacheStats>({
    entryCount: 0,
    approxBytes: 0,
    storageAvailable: true,
  });
  const [draftCount, setDraftCount] = useState(0);
  const [pendingClear, setPendingClear] = useState<ClearAction | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const refreshLocalStats = useCallback(async () => {
    const [stats, drafts] = await Promise.all([getCacheStats(), getDraftCount()]);
    setCacheStats(stats);
    setDraftCount(drafts);
  }, []);

  useEffect(() => {
    void refreshLocalStats();
  }, [refreshLocalStats]);

  async function executeClear(action: ClearAction) {
    setStatusMessage(null);
    if (action === 'cache') {
      await clearAllCache();
      setStatusMessage('Cleared all cached GitHub data. Drafts, preferences, and login remain intact.');
    } else if (action === 'drafts') {
      await clearAllDrafts();
      setStatusMessage('Permanently deleted all locally saved issue drafts.');
    } else if (action === 'preferences') {
      resetPreferences();
      setStatusMessage('Reset theme, font size, density, repositories, and attachment settings to defaults.');
    } else if (action === 'all') {
      await clearAllCache();
      await clearAllDrafts();
      resetPreferences();
      logout('All local application data and credentials were cleared. Please sign in again.');
      return;
    }
    setPendingClear(null);
    await refreshLocalStats();
  }

  const clearDescriptions: Record<
    ClearAction,
    { title: string; impact: string; includesAuth: boolean }
  > = {
    cache: {
      title: 'Clear cached data?',
      impact:
        'Removes cached repository lists, labels, and issue snapshots stored locally. Your drafts, settings, and GitHub sign-in will NOT be affected.',
      includesAuth: false,
    },
    drafts: {
      title: 'Delete all saved drafts?',
      impact: `Permanently deletes ${draftCount} locally saved issue draft${draftCount === 1 ? '' : 's'} and any attached photos stored in this browser. Drafts are never synced to GitHub until submitted and cannot be recovered.`,
      includesAuth: false,
    },
    preferences: {
      title: 'Reset local preferences?',
      impact:
        'Resets theme, font size, interface density, default repository, favourite repositories, and attachment configuration back to defaults. Your drafts and GitHub sign-in will stay intact.',
      includesAuth: false,
    },
    all: {
      title: 'Clear ALL application data?',
      impact: `Permanently deletes cached GitHub data, all ${draftCount} saved local draft${draftCount === 1 ? '' : 's'}, all preferences, AND your stored GitHub Personal Access Token. You will be signed out immediately and must authenticate again.`,
      includesAuth: true,
    },
  };

  const themeOptions: ReadonlyArray<{
    value: ThemePreference;
    label: string;
    icon: typeof Sun;
  }> = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  const densityOptions: ReadonlyArray<{
    value: DensityPreference;
    label: string;
    description: string;
  }> = [
    { value: 'comfortable', label: 'Comfortable', description: 'Larger touch targets & padding' },
    { value: 'compact', label: 'Compact', description: 'Tighter rows for scanning backlogs' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Customize appearance, default repositories, attachment uploads, authentication, and local
          browser data.
        </p>
      </div>

      {storageWarning && (
        <div
          role="status"
          className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-sm text-[var(--warning)]"
        >
          {storageWarning}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          data-testid="settings-status-message"
          className="rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] p-3 text-sm text-[var(--success)]"
        >
          {statusMessage}
        </div>
      )}

      {/* 2-column balanced layout on wide PC screens, single column on mobile/tablet */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 xl:items-start">
      {/* Appearance */}
      <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-5">
        <h2 className="text-lg font-semibold">Appearance</h2>

        {/* Theme */}
        <div>
          <span className="block text-sm font-medium">Theme</span>
          <p className="text-xs text-[var(--text-secondary)]">
            Active theme: {resolvedTheme === 'dark' ? 'Dark' : 'Light'}
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const selected = settings.theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`theme-${opt.value}`}
                  onClick={() => setTheme(opt.value)}
                  className={`touch-btn flex items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size */}
        <div>
          <span className="block text-sm font-medium">Font size</span>
          <p className="text-xs text-[var(--text-secondary)]">
            Scales typography, controls, dialogs, and navigation consistently across the whole app.
          </p>
          <div
            className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"
            role="radiogroup"
            aria-label="Font size"
          >
            {FONT_SIZE_OPTIONS.map((opt) => {
              const selected = settings.fontSize === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`font-size-${opt.value}`}
                  onClick={() => setFontSize(opt.value)}
                  className={`touch-btn flex flex-col items-start justify-center rounded-xl border px-3 py-2 text-left ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span className="text-sm font-medium">{opt.label}</span>
                  <span className="text-xs text-[var(--text-secondary)]">{opt.rootPx}px</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Density */}
        <div>
          <span className="block text-sm font-medium">Interface density</span>
          <div
            className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
            role="radiogroup"
            aria-label="Interface density"
          >
            {densityOptions.map((opt) => {
              const selected = settings.density === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  data-testid={`density-${opt.value}`}
                  onClick={() => setDensity(opt.value)}
                  className={`touch-btn flex flex-col items-start justify-center rounded-xl border px-3 py-2 text-left ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <span className="text-sm font-medium">{opt.label}</span>
                  <span className="text-xs text-[var(--text-secondary)]">{opt.description}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Repositories: Default & Favourites */}
      <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
        <h2 className="text-lg font-semibold">Repositories</h2>

        <div>
          <label htmlFor="settings-default-repo" className="block text-sm font-medium">
            Default repository
          </label>
          <p className="text-xs text-[var(--text-secondary)]">
            Automatically opens this repository&apos;s Open Issues list when launching the app.
          </p>
          <select
            id="settings-default-repo"
            value={settings.defaultRepo ?? ''}
            onChange={(e) => setDefaultRepo(e.target.value || null)}
            data-testid="settings-default-repo-select"
            className="touch-btn mt-2 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="">None (open Repositories list)</option>
            {settings.defaultRepo &&
              !repositories.some((r) => r.full_name === settings.defaultRepo) && (
                <option value={settings.defaultRepo}>{settings.defaultRepo}</option>
              )}
            {repositories.map((r) => (
              <option key={r.id} value={r.full_name}>
                {r.full_name}
              </option>
            ))}
          </select>
        </div>

        <div className="border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">
              Favourite repositories ({settings.favouriteRepos.length})
            </span>
            <Link to="/repos" className="text-xs font-medium text-[var(--accent-soft-text)] hover:underline">
              Browse repos
            </Link>
          </div>
          {settings.favouriteRepos.length === 0 ? (
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              No favourite repositories yet. Star repositories in the Repositories screen for quick
              access.
            </p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {settings.favouriteRepos.map((fullName) => (
                <li
                  key={fullName}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-3 pr-1.5 py-1 text-xs font-medium"
                >
                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" aria-hidden="true" />
                  <Link to={`/repos/${fullName}/issues`} className="hover:underline">
                    {fullName}
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleFavouriteRepo(fullName)}
                    aria-label={`Remove ${fullName} from favourites`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Attachment Storage Settings */}
      <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-lg font-semibold">Attachment Uploads</h2>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          Because GitHub&apos;s browser drag-and-drop upload domain blocks cross-origin requests from
          static SPAs, screenshots and files are uploaded via the official GitHub Contents API.
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Attachment storage target">
          <button
            type="button"
            role="radio"
            aria-checked={settings.attachmentConfig.mode === 'orphan-branch'}
            data-testid="attachment-mode-orphan"
            onClick={() => updateAttachmentConfig({ mode: 'orphan-branch' })}
            className={`touch-btn rounded-xl border px-3 py-2 text-left text-sm ${
              settings.attachmentConfig.mode === 'orphan-branch'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
            }`}
          >
            <span className="block font-medium">Orphan branch in target repo</span>
            <span className="block text-xs text-[var(--text-secondary)]">
              Keeps private screenshots inside the same repo without touching main history.
            </span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={settings.attachmentConfig.mode === 'central-repo'}
            data-testid="attachment-mode-central"
            onClick={() => updateAttachmentConfig({ mode: 'central-repo' })}
            className={`touch-btn rounded-xl border px-3 py-2 text-left text-sm ${
              settings.attachmentConfig.mode === 'central-repo'
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
            }`}
          >
            <span className="block font-medium">Single central repository</span>
            <span className="block text-xs text-[var(--text-secondary)]">
              Store all uploads in one dedicated repo instead of adding a branch per repo.
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="attachment-branch-name" className="block text-xs font-medium text-[var(--text-secondary)]">
              Attachment branch name
            </label>
            <input
              id="attachment-branch-name"
              type="text"
              value={settings.attachmentConfig.branchName}
              onChange={(e) => updateAttachmentConfig({ branchName: e.target.value })}
              placeholder="issue-attachments"
              data-testid="attachment-branch-input"
              className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>

          {settings.attachmentConfig.mode === 'central-repo' && (
            <div>
              <label htmlFor="attachment-central-repo" className="block text-xs font-medium text-[var(--text-secondary)]">
                Central attachments repository (owner/repo)
              </label>
              <input
                id="attachment-central-repo"
                type="text"
                list="accessible-repos-datalist"
                value={settings.attachmentConfig.centralRepo}
                onChange={(e) => updateAttachmentConfig({ centralRepo: e.target.value })}
                placeholder="ddastoor/issue-attachments"
                data-testid="attachment-central-repo-input"
                className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
              <datalist id="accessible-repos-datalist">
                {repositories.map((r) => (
                  <option key={r.id} value={r.full_name} />
                ))}
              </datalist>
            </div>
          )}
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.attachmentConfig.compressImages}
            onChange={(e) => updateAttachmentConfig({ compressImages: e.target.checked })}
            data-testid="settings-compress-images-checkbox"
          />
          <span>Auto-compress large photos (&gt; 1.5 MB or &gt; 2048 px) by default</span>
        </label>
      </section>

      {/* Authentication & API Status */}
      {session && (
        <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
          <h2 className="text-lg font-semibold">Authentication</h2>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium">
                Signed in as <span className="font-semibold">@{session.user.login}</span>
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Token type: {session.tokenKind}
                {session.scopes.length > 0 ? ` · Scopes: ${session.scopes.join(', ')}` : ''}
              </div>
              {rateLimit && (
                <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                  GitHub API quota: {rateLimit.remaining} / {rateLimit.limit} remaining (resets{' '}
                  {new Date(rateLimit.resetAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  )
                </div>
              )}
            </div>
            <button
              type="button"
              data-testid="settings-logout-button"
              onClick={() => logout()}
              className="touch-btn inline-flex items-center gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 text-sm font-medium text-[var(--danger)] hover:opacity-90"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <span className="block text-sm font-medium">Token persistence</span>
            <p className="text-xs text-[var(--text-secondary)]">
              Choose whether your PAT stays only in this tab session or persists across browser
              restarts.
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                data-testid="persistence-session"
                onClick={() => switchPersistence('session')}
                className={`touch-btn rounded-xl border px-3 py-2 text-left text-sm ${
                  session.persistence === 'session'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-medium text-[var(--accent-soft-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                }`}
              >
                Session only (sessionStorage)
              </button>
              <button
                type="button"
                data-testid="persistence-persistent"
                onClick={() => switchPersistence('persistent')}
                className={`touch-btn rounded-xl border px-3 py-2 text-left text-sm ${
                  session.persistence === 'persistent'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] font-medium text-[var(--accent-soft-text)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                }`}
              >
                Remember on device (localStorage)
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Local Data Management */}
      <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-lg font-semibold">Local Data Management</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-[var(--text-muted)]">Cached GitHub responses</div>
            <div data-testid="cache-stats-summary" className="mt-0.5 text-sm font-semibold">
              {cacheStats.entryCount} entr{cacheStats.entryCount === 1 ? 'y' : 'ies'} (
              {formatBytes(cacheStats.approxBytes)})
            </div>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[var(--text-muted)]">Saved local drafts</div>
              <div data-testid="draft-stats-summary" className="mt-0.5 text-sm font-semibold">
                {draftCount} draft{draftCount === 1 ? '' : 's'}
              </div>
            </div>
            <Link to="/drafts" className="font-medium text-[var(--accent-soft-text)] hover:underline">
              View drafts
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            data-testid="clear-cache-button"
            onClick={() => setPendingClear('cache')}
            className="touch-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear cached data
          </button>

          <button
            type="button"
            data-testid="clear-drafts-button"
            onClick={() => setPendingClear('drafts')}
            className="touch-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear saved drafts
          </button>

          <button
            type="button"
            data-testid="clear-preferences-button"
            onClick={() => setPendingClear('preferences')}
            className="touch-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Reset local preferences
          </button>

          <button
            type="button"
            data-testid="clear-all-data-button"
            onClick={() => setPendingClear('all')}
            className="touch-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 text-sm font-medium text-[var(--danger)] hover:opacity-90"
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Clear all application data
          </button>
        </div>

        {/* Explicit Confirmation Banner / Dialog explaining exact loss before deleting (§15) */}
        {pendingClear && (
          <div
            role="alertdialog"
            aria-modal="false"
            aria-labelledby="clear-confirm-title"
            aria-describedby="clear-confirm-desc"
            data-testid="clear-confirm-dialog"
            className="rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
              <div className="space-y-1">
                <h3 id="clear-confirm-title" className="text-sm font-semibold text-[var(--danger)]">
                  {clearDescriptions[pendingClear].title}
                </h3>
                <p id="clear-confirm-desc" className="text-xs text-[var(--text-primary)]">
                  {clearDescriptions[pendingClear].impact}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                data-testid="clear-cancel-button"
                onClick={() => setPendingClear(null)}
                className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="clear-confirm-button"
                onClick={() => void executeClear(pendingClear)}
                className="touch-btn rounded-xl bg-[var(--danger-solid)] px-4 text-xs font-semibold text-white"
              >
                {clearDescriptions[pendingClear].includesAuth
                  ? 'Clear everything & sign out'
                  : 'Confirm clear'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* About & Version */}
      <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2">
        <h2 className="text-lg font-semibold">About</h2>
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Application version</dt>
            <dd data-testid="settings-app-version" className="font-mono font-medium">
              {versionInfo.version}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Release tag</dt>
            <dd className="font-mono font-medium">{versionInfo.tag}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Build commit</dt>
            <dd className="font-mono">{versionInfo.commit}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Source repository</dt>
            <dd>
              <a
                href="https://github.com/ddastoor/githubissuetracker"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--accent-soft-text)] underline"
              >
                ddastoor/githubissuetracker
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </dd>
          </div>
        </dl>
      </section>
      </div>
    </div>
  );
}
