import { ExternalLink, LogOut, Monitor, Moon, Sun } from 'lucide-react';
import {
  FONT_SIZE_OPTIONS,
  type DensityPreference,
  type ThemePreference,
} from '../config/constants';
import { getVersionInfo } from '../config/version';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';

export function SettingsPage() {
  const { settings, resolvedTheme, storageWarning, setTheme, setFontSize, setDensity } =
    useSettings();
  const { session, switchPersistence, logout } = useAuth();
  const versionInfo = getVersionInfo();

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
          Customize appearance, authentication storage, and inspect application details.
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
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Interface density">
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

      {/* Authentication */}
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
                className="inline-flex items-center gap-1 text-[var(--accent-primary)] underline"
              >
                ddastoor/githubissuetracker
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
