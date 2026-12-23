import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  CircleDot,
  Cloud,
  CloudOff,
  Download,
  FileEdit,
  FolderGit2,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import { getVersionInfo } from '../../config/version';
import { useAuth } from '../../context/AuthContext';
import { useGoogleSync } from '../../context/GoogleSyncContext';
import { useSettings } from '../../context/SettingsContext';
import { checkForApkUpdate, type ApkUpdateInfo } from '../../services/apkUpdateService';
import { isNativeAndroid } from '../../services/nativeBridge';
import { QuickRepoSwitcher } from '../repos/QuickRepoSwitcher';

export function AppShell() {
  const { session, logout } = useAuth();
  const { settings } = useSettings();
  const { status: googleStatus, profile: googleProfile, reconnectGoogle } = useGoogleSync();
  const location = useLocation();
  const versionInfo = getVersionInfo();
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [apkUpdate, setApkUpdate] = useState<ApkUpdateInfo | null>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    const controller = new AbortController();
    void checkForApkUpdate(versionInfo.version, { signal: controller.signal }).then((info) => {
      if (!controller.signal.aborted && info) {
        setApkUpdate(info);
      }
    });
    return () => controller.abort();
  }, [versionInfo.version]);

  const activeRepo = useMemo(() => {
    const match = /^\/repos\/([^/]+)\/([^/]+)/.exec(location.pathname);
    if (match) return `${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`;
    return settings.defaultRepo;
  }, [location.pathname, settings.defaultRepo]);

  const issuesHref = '/issues';
  const newIssueHref = activeRepo ? `/repos/${activeRepo}/new` : '/new';
  const showFab = !location.pathname.endsWith('/new') && location.pathname !== '/settings';

  const navItems = [
    { to: issuesHref, label: 'Issues', icon: CircleDot, matchPrefix: '/issues' },
    { to: '/repos', label: 'Repos', icon: FolderGit2, matchPrefix: '/repos' },
    { to: newIssueHref, label: 'New', icon: Plus, matchPrefix: '/new' },
    { to: '/drafts', label: 'Drafts', icon: FileEdit, matchPrefix: '/drafts' },
    { to: '/settings', label: 'Settings', icon: Settings, matchPrefix: '/settings' },
  ];

  function isNavActive(item: (typeof navItems)[number]): boolean {
    if (item.label === 'Issues') {
      return (
        location.pathname === '/issues' ||
        (location.pathname.startsWith('/repos/') && location.pathname.includes('/issues'))
      );
    }
    if (item.label === 'Repos') {
      return location.pathname === '/repos';
    }
    if (item.label === 'New') {
      return location.pathname === '/new' || location.pathname.endsWith('/new');
    }
    return location.pathname.startsWith(item.matchPrefix);
  }

  return (
    <div className="min-h-dvh flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:justify-between border-r border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="p-4">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
            <Link to={issuesHref} className="min-w-0 font-semibold tracking-tight text-base truncate">
              GitHub Issue Tracker
            </Link>
            <span
              data-testid="sidebar-version"
              className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              v{versionInfo.version}
            </span>
          </div>

          <div className="mt-4 space-y-2">
            <QuickRepoSwitcher activeRepo={activeRepo} />
            <Link
              to={newIssueHref}
              className="touch-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-3 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Issue
            </Link>
          </div>

          <nav aria-label="Main navigation" className="mt-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item);
              return (
                <NavLink
                  key={item.label}
                  to={item.to}
                  className={`touch-btn flex items-center gap-3 rounded-xl px-3 text-sm font-medium ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-text)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[var(--border-subtle)] p-4 space-y-3">
          {/* Compact Google Cloud Sync Status Pill */}
          {googleStatus === 'reconnect_needed' && (
            <button
              type="button"
              onClick={() => void reconnectGoogle()}
              data-testid="sidebar-reconnect-google"
              className="touch-btn flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning)] hover:opacity-90"
            >
              <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Reconnect Google Sync</span>
            </button>
          )}
          {(googleStatus === 'synced' ||
            googleStatus === 'syncing' ||
            googleStatus === 'connecting' ||
            googleStatus === 'error') && (
            <Link
              to="/settings"
              data-testid="sidebar-google-status"
              className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              {googleStatus === 'syncing' || googleStatus === 'connecting' ? (
                <RefreshCw
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-soft-text)]"
                  aria-hidden="true"
                />
              ) : (
                <Cloud
                  className={`h-3.5 w-3.5 shrink-0 ${
                    googleStatus === 'error'
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--open-green)]'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="min-w-0 flex-1 truncate">
                {googleStatus === 'syncing' || googleStatus === 'connecting'
                  ? 'Syncing to Google…'
                  : googleStatus === 'error'
                    ? 'Google Sync error'
                    : googleProfile?.email || 'Google Synced'}
              </span>
            </Link>
          )}

          {session && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {session.user.avatar_url ? (
                  <img
                    src={session.user.avatar_url}
                    alt=""
                    className="h-8 w-8 shrink-0 rounded-full border border-[var(--border-subtle)]"
                  />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-xs font-semibold">
                    {session.user.login.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{session.user.login}</div>
                  <div className="truncate text-xs text-[var(--text-muted)]">
                    {session.persistence === 'persistent' ? 'Remembered' : 'Session only'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => logout()}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--danger)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="text-xs text-[var(--text-muted)]">
            Version {versionInfo.version} ({versionInfo.commit})
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 lg:hidden"
          style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
        >
          <QuickRepoSwitcher activeRepo={activeRepo} compact />
          <div className="flex shrink-0 items-center gap-1.5">
            {googleStatus === 'reconnect_needed' && (
              <button
                type="button"
                onClick={() => void reconnectGoogle()}
                data-testid="mobile-reconnect-google"
                aria-label="Reconnect Google Sync"
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning)]"
              >
                <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Reconnect</span>
              </button>
            )}
            {googleStatus === 'synced' && (
              <Link
                to="/settings"
                aria-label="Google Synced"
                title="Google Cloud Sync active"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--open-green)]"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <span
              data-testid="mobile-version"
              className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              v{versionInfo.version}
            </span>
          </div>
        </header>

        {isOffline && (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex items-center justify-center gap-2 border-b border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-1.5 text-xs font-medium text-[var(--warning)]"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>You are offline — showing cached data where available; drafts save locally.</span>
          </div>
        )}

        {apkUpdate && !dismissedUpdateBanner && (
          <div
            role="status"
            data-testid="apk-update-banner"
            className="flex items-center justify-between gap-2 border-b border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent-soft-text)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate font-medium">
                Update {apkUpdate.tagName} available for Android
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <a
                href={apkUpdate.apkDownloadUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-contrast)]"
              >
                Download APK
              </a>
              <button
                type="button"
                onClick={() => setDismissedUpdateBanner(true)}
                aria-label="Dismiss update banner"
                className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-surface)]/40"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[90rem] flex-1 px-3 py-4 pb-24 sm:px-6 lg:px-8 lg:py-6 lg:pb-8 xl:px-10">
          <Outlet />
        </main>

        {/* Subtle desktop footer */}
        <footer className="hidden lg:block border-t border-[var(--border-subtle)] px-8 py-3 text-xs text-[var(--text-muted)] xl:px-10">
          <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span>GitHub Issue Tracker — GitHub is the source of truth</span>
              <a
                href="./privacy.html"
                className="font-medium text-[var(--accent-soft-text)] hover:underline"
              >
                Privacy Policy
              </a>
            </div>
            <span data-testid="app-version">v{versionInfo.version}</span>
          </div>
        </footer>
      </div>

      {/* Mobile Floating Quick-Capture Button */}
      {showFab && (
        <Link
          to={newIssueHref}
          aria-label="Create new issue"
          data-testid="mobile-fab-new-issue"
          className="fixed bottom-20 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)] shadow-lg hover:bg-[var(--accent-primary-hover)] lg:hidden"
        >
          <Plus className="h-6 w-6" aria-hidden="true" />
        </Link>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-20 grid grid-cols-5 border-t border-[var(--border-default)] bg-[var(--bg-surface)] lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item);
          return (
            <NavLink
              key={item.label}
              to={item.to}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[0.6875rem] font-medium ${
                active ? 'text-[var(--accent-soft-text)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
