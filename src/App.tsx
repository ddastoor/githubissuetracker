import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { WorkspacePlaceholderPage } from './pages/WorkspacePlaceholderPage';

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
        <Route
          path="/repos"
          element={
            <WorkspacePlaceholderPage
              title="Repositories"
              description="Select a GitHub repository to manage its issues."
            />
          }
        />
        <Route
          path="/issues"
          element={
            <WorkspacePlaceholderPage
              title="Issues"
              description="Browse, filter, and search GitHub Issues."
            />
          }
        />
        <Route
          path="/repos/:owner/:repo/issues"
          element={
            <WorkspacePlaceholderPage
              title="Repository Issues"
              description="Browse, filter, and search issues in this repository."
            />
          }
        />
        <Route
          path="/repos/:owner/:repo/issues/:number"
          element={
            <WorkspacePlaceholderPage
              title="Issue Details"
              description="Inspect and manage an individual GitHub Issue."
            />
          }
        />
        <Route
          path="/new"
          element={
            <WorkspacePlaceholderPage
              title="New Issue"
              description="Quickly capture a new GitHub Issue."
            />
          }
        />
        <Route
          path="/repos/:owner/:repo/new"
          element={
            <WorkspacePlaceholderPage
              title="New Issue"
              description="Quickly capture a new GitHub Issue in this repository."
            />
          }
        />
        <Route
          path="/drafts"
          element={
            <WorkspacePlaceholderPage
              title="Drafts"
              description="Manage locally saved issue drafts."
            />
          }
        />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<DefaultLandingRedirect />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <SettingsProvider>
      <AuthProvider>
        <HashRouter>
          <AuthenticatedRoutes />
        </HashRouter>
      </AuthProvider>
    </SettingsProvider>
  );
}

export default App;
