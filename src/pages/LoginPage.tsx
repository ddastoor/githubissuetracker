import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Share2,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import type { AuthPersistence } from '../config/constants';
import { getVersionInfo } from '../config/version';
import { useAuth } from '../context/AuthContext';
import { useGoogleSync } from '../context/GoogleSyncContext';
import { useSettings } from '../context/SettingsContext';
import { useShareReceive } from '../context/ShareReceiveContext';
import { isNativeAndroid } from '../services/nativeBridge';

function GoogleGIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11A11.99 11.99 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.28 6.62l4 3.11c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { login, authNotice, preferredPersistence } = useAuth();
  const { resolvedTheme, setTheme } = useSettings();
  const {
    status: googleStatus,
    profile: googleProfile,
    syncError,
    configuredClientId,
    setClientIdOverride,
    signInWithGoogle,
    unlockVault,
    cancelVaultUnlock,
    completeFirstTimePatSetup,
    clearSyncError,
  } = useGoogleSync();
  const { pendingShare } = useShareReceive();
  const versionInfo = getVersionInfo();
  const nativeAndroid = isNativeAndroid();

  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [persistence, setPersistence] = useState<AuthPersistence>(preferredPersistence);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMobileGuide, setShowMobileGuide] = useState(false);

  // Vault unlock passphrase state
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Optional custom Client ID input when VITE_GOOGLE_CLIENT_ID is not bundled yet
  const [showClientIdConfig, setShowClientIdConfig] = useState(false);
  const [clientIdDraft, setClientIdDraft] = useState(configuredClientId);

  const isGoogleConnecting = googleStatus === 'connecting' || googleStatus === 'syncing';
  const needsPassphrase = googleStatus === 'locked_needs_passphrase';
  const needsPatForGoogle = googleStatus === 'needs_github_pat';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    clearSyncError();
    setSubmitting(true);
    try {
      if (needsPatForGoogle) {
        await completeFirstTimePatSetup(token, persistence);
      } else {
        await login(token, persistence);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    clearSyncError();
    if (!configuredClientId && !nativeAndroid) {
      setShowClientIdConfig(true);
      return;
    }
    await signInWithGoogle();
  }

  async function handleSaveClientIdAndSignIn(event: FormEvent) {
    event.preventDefault();
    const trimmed = clientIdDraft.trim();
    setClientIdOverride(trimmed);
    if (trimmed) {
      await signInWithGoogle({ clientIdOverride: trimmed });
    }
  }

  async function handleUnlockVault(event: FormEvent) {
    event.preventDefault();
    setUnlocking(true);
    try {
      await unlockVault(vaultPassphrase);
      setVaultPassphrase('');
    } finally {
      setUnlocking(false);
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

  const combinedError = error || syncError || authNotice;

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
            <div className="mb-5">
              <h1 className="text-2xl font-semibold tracking-tight">Sign in with GitHub</h1>
              <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                Continue with Google to sync your GitHub token, settings, and text drafts across PC
                and phone via private Google Drive App Data — or sign in locally with a GitHub PAT.
              </p>
            </div>

            {pendingShare && (
              <div
                role="status"
                data-testid="login-pending-share-banner"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3 text-sm text-[var(--accent-soft-text)]"
              >
                <Share2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong>
                    {pendingShare.files.length > 0
                      ? `${pendingShare.files.length} shared file${pendingShare.files.length === 1 ? '' : 's'} queued`
                      : 'Shared content queued'}
                  </strong>{' '}
                  — sign in below to choose a repository and attach it to a new or existing issue.
                </span>
              </div>
            )}

            {combinedError && (
              <div
                role="alert"
                data-testid="auth-error"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3.5 text-sm text-[var(--danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{combinedError}</span>
              </div>
            )}

            {/* Google Account Cloud Sync Section */}
            <div
              data-testid="google-signin-section"
              className="mb-6 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4 space-y-3"
            >
              {needsPassphrase ? (
                <form
                  onSubmit={handleUnlockVault}
                  data-testid="vault-unlock-form"
                  className="space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Lock
                      className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-soft-text)]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold">Unlock Encrypted Google Vault</h2>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Signed in as <strong>{googleProfile?.email}</strong>. Enter your vault
                        passphrase to decrypt your GitHub token, settings, and drafts locally in
                        your browser.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="vault-unlock-passphrase"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Vault passphrase
                    </label>
                    <input
                      id="vault-unlock-passphrase"
                      type="password"
                      value={vaultPassphrase}
                      onChange={(e) => setVaultPassphrase(e.target.value)}
                      placeholder="Enter your AES-256-GCM vault passphrase"
                      autoComplete="current-password"
                      disabled={unlocking}
                      data-testid="vault-unlock-input"
                      className="touch-btn mt-1 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={unlocking || !vaultPassphrase}
                      data-testid="vault-unlock-submit"
                      className="touch-btn inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                    >
                      <Unlock className="h-4 w-4" aria-hidden="true" />
                      {unlocking ? 'Decrypting vault…' : 'Unlock & Sign in'}
                    </button>
                    <button
                      type="button"
                      onClick={cancelVaultUnlock}
                      data-testid="vault-unlock-cancel"
                      className="touch-btn rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : needsPatForGoogle ? (
                <div
                  data-testid="google-pat-onboarding-banner"
                  className="flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Cloud
                      className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-soft-text)]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold">
                        Connected to Google ({googleProfile?.email})
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Paste your GitHub Personal Access Token once below. We will verify it with
                        GitHub and back it up to your private Google Drive App Data folder so your
                        other devices sign in with one tap.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={cancelVaultUnlock}
                    className="text-xs font-medium text-[var(--accent-soft-text)] underline shrink-0"
                  >
                    Switch Google account
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    disabled={isGoogleConnecting}
                    data-testid="google-signin-button"
                    className="touch-btn flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-semibold text-[var(--text-primary)] shadow-xs hover:bg-[var(--bg-subtle)] disabled:opacity-60"
                  >
                    <GoogleGIcon />
                    <span>
                      {isGoogleConnecting
                        ? 'Connecting to Google Drive…'
                        : 'Continue with Google'}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span>
                      Syncs your GitHub PAT, appearance settings, and text drafts via hidden Google
                      Drive App Data.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setClientIdDraft(configuredClientId);
                        setShowClientIdConfig((v) => !v);
                      }}
                      data-testid="google-client-id-toggle"
                      className="font-medium text-[var(--accent-soft-text)] hover:underline shrink-0"
                    >
                      {configuredClientId ? 'Custom Client ID' : 'Configure Client ID'}
                    </button>
                  </div>

                  {showClientIdConfig && (
                    <form
                      onSubmit={handleSaveClientIdAndSignIn}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5"
                    >
                      <label
                        htmlFor="google-client-id-input"
                        className="block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Google OAuth Web Client ID (public — no secret required)
                      </label>
                      <input
                        id="google-client-id-input"
                        type="text"
                        value={clientIdDraft}
                        onChange={(e) => setClientIdDraft(e.target.value)}
                        placeholder="1234567890-xxxx.apps.googleusercontent.com"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        data-testid="google-client-id-input"
                        className="touch-btn w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-[var(--text-muted)]">
                          Stored locally in this browser (or set <code>VITE_GOOGLE_CLIENT_ID</code>{' '}
                          in GitHub Actions Variables).
                        </span>
                        <button
                          type="submit"
                          data-testid="google-client-id-save"
                          className="touch-btn rounded-xl bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)]"
                        >
                          Save &amp; Continue with Google
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>

            {!needsPassphrase && (
              <>
                <div className="relative mb-5 flex items-center">
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                  <span className="px-3 text-xs text-[var(--text-muted)]">
                    {needsPatForGoogle
                      ? 'Step 2: Connect your GitHub PAT'
                      : 'or sign in locally with a GitHub PAT'}
                  </span>
                  <div className="flex-1 border-t border-[var(--border-subtle)]" />
                </div>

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
                    {submitting
                      ? 'Validating with GitHub…'
                      : needsPatForGoogle
                        ? 'Save to Google & Sign in'
                        : 'Sign in'}
                  </button>
                </form>
              </>
            )}

            <div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs text-[var(--text-secondary)]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-soft-text)]"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  <strong>Security note:</strong> Client-side browser storage does not equal
                  server-side HTTP-only session cookies. Google Cloud Sync stores your vault only in
                  your private Google Drive <code>appDataFolder</code> (invisible to other apps) and
                  supports optional AES-256-GCM passphrase encryption in Settings.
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
          <aside className="hidden lg:block lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-7 shadow-sm space-y-4">
              <div>
                <h2 className="text-lg font-semibold tracking-tight">
                  How to create a minimal Fine-Grained PAT
                </h2>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Takes less than a minute — grant only the minimum permissions required.
                </p>
              </div>
              {guideContent}
            </div>

            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm space-y-2.5 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Cloud className="h-4 w-4 text-[var(--accent-soft-text)]" aria-hidden="true" />
                <h2>How Google Cloud Sync works</h2>
              </div>
              <p>
                Your app data is stored directly inside your own Google Drive&apos;s hidden{' '}
                <code>appDataFolder</code> using the non-sensitive <code>drive.appdata</code> scope.
                This app cannot view or modify any of your normal Google Drive files.
              </p>
              <p>
                For zero-knowledge protection, enable the optional{' '}
                <strong>AES-256-GCM vault passphrase</strong> in Settings after signing in.
              </p>
            </div>
          </aside>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          <span>Static GitHub Pages SPA — direct to GitHub &amp; Google Drive APIs</span>
          <a
            href="./privacy.html"
            className="font-medium text-[var(--accent-soft-text)] hover:underline"
          >
            Privacy Policy
          </a>
        </div>
        <span data-testid="app-version">
          GitHub Issue Tracker · v{versionInfo.version} ({versionInfo.commit})
        </span>
      </footer>
    </div>
  );
}
