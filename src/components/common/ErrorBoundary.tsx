import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally suppress raw stack traces or credentials from user-visible UI
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] p-6 text-[var(--text-primary)]">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center space-y-3 shadow-sm">
            <AlertTriangle className="mx-auto h-8 w-8 text-[var(--danger)]" aria-hidden="true" />
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="text-sm text-[var(--text-secondary)]">
              The interface encountered an unexpected error. Your GitHub issues and saved local
              drafts are safe. Reload the page to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="touch-btn inline-flex items-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 text-sm font-semibold text-[var(--accent-contrast)]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
