import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { GitHubProvider } from './context/GitHubContext';
import { GoogleSyncProvider } from './context/GoogleSyncContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { DraftsPage } from './pages/DraftsPage';
import { IssueComposerPage } from './pages/IssueComposerPage';
import { IssueDetailPage } from './pages/IssueDetailPage';
import { IssuesPage } from './pages/IssuesPage';
import { LoginPage } from './pages/LoginPage';
import { ReposPage } from './pages/ReposPage';
import { SettingsPage } from './pages/SettingsPage';

function DefaultLandingRedirect() {
  const { settings } = useSettings();
  if (settings.defaultRepo) {
    return <Navigate to={`/repos/${settings.defaultRepo}/issues`} replace />;
  }
  return <Navigate to="/repos" replace />;
}

function AuthenticatedRoutes() {
  const { status } = useAuth();

  if (status === 'initializing') {
    return (
      <div
        role="status"
        className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)] text-sm"
      >
        Validating GitHub session…
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<DefaultLandingRedirect />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<DefaultLandingRedirect />} />
        <Route path="/repos" element={<ReposPage />} />
        <Route path="/issues" element={<IssuesPage />} />
        <Route path="/repos/:owner/:repo/issues" element={<IssuesPage />} />
        <Route path="/repos/:owner/:repo/issues/:number" element={<IssueDetailPage />} />
        <Route path="/new" element={<IssueComposerPage />} />
        <Route path="/repos/:owner/:repo/new" element={<IssueComposerPage />} />
        <Route path="/drafts" element={<DraftsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<DefaultLandingRedirect />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <AuthProvider>
          <GoogleSyncProvider>
            <GitHubProvider>
              <HashRouter>
                <AuthenticatedRoutes />
              </HashRouter>
            </GitHubProvider>
          </GoogleSyncProvider>
        </AuthProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}

export default App;
