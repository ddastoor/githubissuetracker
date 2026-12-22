import { useState } from 'react';
import { getVersionInfo } from './config/version';

export function App() {
  const versionInfo = getVersionInfo();
  const [checkedCount, setCheckedCount] = useState(0);

  return (
    <div className="min-h-dvh flex flex-col justify-between bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <h1 className="text-lg font-semibold tracking-tight">GitHub Issue Tracker</h1>
          <span
            data-testid="app-version"
            className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]"
          >
            v{versionInfo.version}
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm">
          <h2 className="text-xl font-semibold">Foundation Ready</h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Lightweight, mobile-first personal GitHub Issues tracker.
          </p>
          <button
            type="button"
            data-testid="smoke-action-button"
            onClick={() => setCheckedCount((c) => c + 1)}
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-sm font-medium text-[var(--accent-contrast)] hover:bg-[var(--accent-primary-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] focus:ring-offset-2"
          >
            Interactive check: {checkedCount}
          </button>
        </div>
      </main>

      <footer className="border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 text-center text-xs text-[var(--text-secondary)]">
        GitHub Issue Tracker · Version {versionInfo.version} ({versionInfo.commit})
      </footer>
    </div>
  );
}

export default App;
