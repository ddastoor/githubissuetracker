import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { AuthPersistence } from '../config/constants';
import { getVersionInfo } from '../config/version';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';

export function LoginPage() {
  const { login, authNotice, preferredPersistence } = useAuth();
  const { resolvedTheme, setTheme } = useSettings();
  const versionInfo = getVersionInfo();

  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [persistence, setPersistence] = useState<AuthPersistence>(preferredPersistence);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMobileGuide, setShowMobileGuide] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(token, persistence);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const guideContent = (
    <div className="space-y-3.5 text-sm text-[var(--text-secondary)]">
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          Open{' '}
          <a
            href="https://github.com/settings/personal-access-tokens/new"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-[var(--accent-soft-text)] underline"
          >
            GitHub Fine-Grained PAT settings
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          .
        </li>
        <li>
          Choose <strong>Resource owner</strong> (your account or organization) and select{' '}
          <strong>All repositories</strong> or specific repositories.
        </li>
        <li>
          Grant only these minimum <strong>Repository permissions</strong>:
          <ul className="mt-1.5 space-y-1.5 pl-1">
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--open-green)]"
                aria-hidden="true"
              />
              <span>
                <strong>Metadata</strong>: Read-only (auto-selected)
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--open-green)]"
                aria-hidden="true"
              />
              <span>
                <strong>Issues</strong>: Read and write (listing, creating, editing, comments,
                labels, milestones)
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--open-green)]"
                aria-hidden="true"
              />
              <span>
                <strong>Contents</strong>: Read and write (screenshot uploads &amp; repo issue
                templates)
              </span>
            </li>
          </ul>
        </li>
        <li>
          For organization repositories with SAML SSO or approval policies, authorize or approve
          the token for that organization.
        </li>
      </ol>
      <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-muted)]">
        Classic PATs are also supported (<code>repo</code> for private repos or{' '}
        <code>public_repo</code> for public repos, plus optional <code>read:org</code>).
      </p>
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col justify-between bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 py-5 sm:px-6 lg:px-10 lg:py-8">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--accent-contrast)] shadow-xs">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block truncate text-base font-semibold tracking-tight sm:text-lg">
              GitHub Issue Tracker
            </span>
            <span className="hidden text-xs text-[var(--text-muted)] sm:block">
              Fast, mobile-first personal front end for GitHub Issues
            </span>
          </div>
        </div>
        <button
          type="button"
          data-testid="login-theme-toggle"
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="touch-btn shrink-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {resolvedTheme === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </header>

      <main className="mx-auto my-6 w-full max-w-6xl lg:my-10">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
          {/* Primary Sign-In Card */}
          <section className="density-card rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-sm sm:p-7 lg:col-span-7">
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight">Sign in with GitHub</h1>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Connect directly to the GitHub REST API from your browser using a Personal Access
                Token. No custom backend or third-party server ever sees your token.
              </p>
            </div>

            {(authNotice || error) && (
              <div
                role="alert"
                data-testid="auth-error"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3.5 text-sm text-[var(--danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{error || authNotice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              <div>
                <label htmlFor="github-pat-input" className="block text-sm font-medium">
                  Personal Access Token (Fine-grained or Classic)
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="github-pat-input"
                    name="token"
                    type={showToken ? 'text' : 'password'}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="github_pat_... or ghp_..."
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={submitting}
                    className="touch-btn w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] pl-4 pr-12 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    aria-label={showToken ? 'Hide token' : 'Show token'}
                    className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {showToken ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <fieldset className="space-y-2.5">
                <legend className="text-sm font-medium">Token storage on this browser</legend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                      persistence === 'session'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="persistence"
                      value="session"
                      checked={persistence === 'session'}
                      onChange={() => setPersistence('session')}
                      className="mt-1 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">Session only</span>
                      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
                        Cleared when this browser tab or window closes. Safer on shared devices.
                      </span>
                    </span>
                  </label>

                  <label
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                      persistence === 'persistent'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-canvas)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="persistence"
                      value="persistent"
                      checked={persistence === 'persistent'}
                      onChange={() => setPersistence('persistent')}
                      className="mt-1 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">Remember on device</span>
                      <span className="mt-0.5 block text-xs text-[var(--text-secondary)]">
                        Saved in localStorage across reloads. Convenient on your personal phone.
                      </span>
                    </span>
                  </label>
                </div>
              </fieldset>

              <button
                type="submit"
                disabled={submitting}
                data-testid="login-submit-button"
                className="touch-btn flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Validating with GitHub…' : 'Sign in'}
              </button>
            </form>

            <div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-soft-text)]"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  <strong>Security note:</strong> Client-side browser storage does not equal
                  server-side HTTP-only session cookies. Use a least-privilege fine-grained PAT
                  with an expiration date, and sign out on shared machines.
                </p>
              </div>
            </div>

            {/* Mobile-only collapsible guide inside sign-in card */}
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-3 lg:hidden">
              <button
                type="button"
                onClick={() => setShowMobileGuide((v) => !v)}
                aria-expanded={showMobileGuide}
                className="touch-btn flex w-full items-center justify-between text-left text-sm font-medium text-[var(--text-primary)]"
              >
                <span>How to create a minimal Fine-Grained PAT</span>
                {showMobileGuide ? (
                  <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
              </button>
              {showMobileGuide && <div className="mt-3">{guideContent}</div>}
            </div>
          </section>

          {/* Desktop Right Column: Always-visible Setup & Permissions Guide */}
          <aside className="hidden lg:block lg:col-span-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-7 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                How to create a minimal Fine-Grained PAT
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Takes less than a minute — grant only the minimum permissions required.
              </p>
            </div>
            {guideContent}
          </aside>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
        <span>Static GitHub Pages SPA — direct to api.github.com</span>
        <span data-testid="app-version">
          GitHub Issue Tracker · v{versionInfo.version} ({versionInfo.commit})
        </span>
      </footer>
    </div>
  );
}
