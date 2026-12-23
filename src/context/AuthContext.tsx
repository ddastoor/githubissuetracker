import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthPersistence } from '../config/constants';
import { clearAllCache } from '../services/storage/cacheService';
import {
  AuthError,
  clearStoredCredentials,
  detectTokenKind,
  readAuthUpdatedAt,
  readPreferredPersistence,
  readStoredCredentials,
  saveStoredCredentials,
  verifyGitHubToken,
  type AuthSession,
} from '../services/authService';

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  session: AuthSession | null;
  authUpdatedAt: number;
  authRevision: number;
  authNotice: string | null;
  storageWarning: string | null;
  preferredPersistence: AuthPersistence;
  login: (token: string, persistence: AuthPersistence) => Promise<void>;
  loginFromSync: (
    token: string,
    persistence: AuthPersistence,
    updatedAt: number,
  ) => Promise<void>;
  logout: (notice?: string) => void;
  switchPersistence: (nextPersistence: AuthPersistence) => void;
  handleAuthExpired: (reason?: string) => void;
  clearAuthNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('initializing');
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authUpdatedAt, setAuthUpdatedAt] = useState<number>(() => readAuthUpdatedAt());
  const [authRevision, setAuthRevision] = useState<number>(0);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [preferredPersistence, setPreferredPersistence] = useState<AuthPersistence>(() =>
    readPreferredPersistence(),
  );

  useEffect(() => {
    const stored = readStoredCredentials();
    if (!stored) {
      setStatus('unauthenticated');
      return;
    }

    const existingUpdatedAt = readAuthUpdatedAt() || Date.now();
    const controller = new AbortController();
    verifyGitHubToken(stored.token, controller.signal)
      .then(({ user, scopes, tokenKind }) => {
        if (controller.signal.aborted) return;
        const warn = saveStoredCredentials(stored.token, stored.persistence, user, existingUpdatedAt);
        setStorageWarning(warn);
        setAuthUpdatedAt(existingUpdatedAt);
        setSession({
          token: stored.token,
          persistence: stored.persistence,
          user,
          scopes,
          tokenKind,
        });
        setPreferredPersistence(stored.persistence);
        setStatus('authenticated');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof AuthError && err.code === 'network' && stored.cachedUser) {
          // Offline resilience: retain cached user session while marking network offline cleanly
          setSession({
            token: stored.token,
            persistence: stored.persistence,
            user: stored.cachedUser,
            scopes: [],
            tokenKind: detectTokenKind(stored.token),
          });
          setStatus('authenticated');
          return;
        }
        clearStoredCredentials();
        setSession(null);
        setAuthUpdatedAt(0);
        setStatus('unauthenticated');
        setAuthNotice(
          err instanceof Error
            ? err.message
            : 'Your saved GitHub token could not be validated. Please sign in again.',
        );
      });

    return () => controller.abort();
  }, []);

  const login = useCallback(async (rawToken: string, persistence: AuthPersistence) => {
    const trimmed = rawToken.trim();
    const { user, scopes, tokenKind } = await verifyGitHubToken(trimmed);
    const now = Date.now();
    const warn = saveStoredCredentials(trimmed, persistence, user, now);
    setStorageWarning(warn);
    setPreferredPersistence(persistence);
    setAuthUpdatedAt(now);
    setSession({
      token: trimmed,
      persistence,
      user,
      scopes,
      tokenKind,
    });
    setAuthNotice(null);
    setStatus('authenticated');
    setAuthRevision((r) => r + 1);
  }, []);

  const loginFromSync = useCallback(
    async (rawToken: string, persistence: AuthPersistence, updatedAt: number) => {
      const trimmed = rawToken.trim();
      const { user, scopes, tokenKind } = await verifyGitHubToken(trimmed);
      const stamp = updatedAt > 0 ? updatedAt : Date.now();
      const warn = saveStoredCredentials(trimmed, persistence, user, stamp);
      setStorageWarning(warn);
      setPreferredPersistence(persistence);
      setAuthUpdatedAt(stamp);
      setSession({
        token: trimmed,
        persistence,
        user,
        scopes,
        tokenKind,
      });
      setAuthNotice(null);
      setStatus('authenticated');
    },
    [],
  );

  const logout = useCallback((notice?: string) => {
    clearStoredCredentials();
    void clearAllCache();
    setSession(null);
    setAuthUpdatedAt(0);
    setStorageWarning(null);
    setAuthNotice(notice ?? null);
    setStatus('unauthenticated');
  }, []);

  const handleAuthExpired = useCallback(
    (reason?: string) => {
      logout(
        reason ||
          'Your GitHub token expired or was revoked. Please enter a valid token to continue.',
      );
    },
    [logout],
  );

  const switchPersistence = useCallback(
    (nextPersistence: AuthPersistence) => {
      setPreferredPersistence(nextPersistence);
      if (!session) return;
      const warn = saveStoredCredentials(
        session.token,
        nextPersistence,
        session.user,
        authUpdatedAt || Date.now(),
      );
      setStorageWarning(warn);
      setSession((prev) => (prev ? { ...prev, persistence: nextPersistence } : prev));
    },
    [session, authUpdatedAt],
  );

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      authUpdatedAt,
      authRevision,
      authNotice,
      storageWarning,
      preferredPersistence,
      login,
      loginFromSync,
      logout,
      switchPersistence,
      handleAuthExpired,
      clearAuthNotice,
    }),
    [
      status,
      session,
      authUpdatedAt,
      authRevision,
      authNotice,
      storageWarning,
      preferredPersistence,
      login,
      loginFromSync,
      logout,
      switchPersistence,
      handleAuthExpired,
      clearAuthNotice,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
