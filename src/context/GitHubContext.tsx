import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { GitHubClient } from '../api/githubClient';
import type { GitHubRepository, RateLimitInfo, SyncStatus } from '../api/types';
import { clearAllCache, getCached, setCached } from '../services/storage/cacheService';
import { useAuth } from './AuthContext';

const REPOS_CACHE_KEY_PREFIX = 'repos:';
const FOREGROUND_REFRESH_STALE_MS = 60_000;

interface GitHubContextValue {
  client: GitHubClient | null;
  repositories: GitHubRepository[];
  repoSync: SyncStatus;
  rateLimit: RateLimitInfo | null;
  refreshRepositories: () => Promise<void>;
  findRepository: (fullName: string) => GitHubRepository | undefined;
}

const GitHubContext = createContext<GitHubContextValue | null>(null);

export function GitHubProvider({ children }: { children: ReactNode }) {
  const { session, handleAuthExpired } = useAuth();
  const [repositories, setRepositories] = useState<GitHubRepository[]>([]);
  const [rateLimit, setRateLimit] = useState<RateLimitInfo | null>(null);
  const [repoSync, setRepoSync] = useState<SyncStatus>({
    state: 'idle',
    lastSyncedAt: null,
    error: null,
  });

  const abortRef = useRef<AbortController | null>(null);
  const lastSyncRef = useRef<number | null>(null);

  const client = useMemo(() => {
    if (!session?.token) return null;
    return new GitHubClient({
      token: session.token,
      onRateLimit: (info) => setRateLimit(info),
      onUnauthorized: (reason) => {
        void clearAllCache();
        handleAuthExpired(reason);
      },
    });
  }, [session?.token, handleAuthExpired]);

  const cacheKey = session?.user.login ? `${REPOS_CACHE_KEY_PREFIX}${session.user.login}` : null;

  const fetchRepositories = useCallback(
    async (opts: { silentCacheHydrate?: boolean } = {}) => {
      if (!client || !cacheKey) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      let hadCached = false;
      if (opts.silentCacheHydrate) {
        const cached = await getCached<GitHubRepository[]>(cacheKey);
        if (!controller.signal.aborted && cached && Array.isArray(cached.data)) {
          hadCached = true;
          setRepositories(cached.data);
          lastSyncRef.current = cached.cachedAt;
          setRepoSync({
            state: 'refreshing',
            lastSyncedAt: cached.cachedAt,
            error: null,
          });
        }
      }

      if (!hadCached) {
        setRepoSync((prev) => ({
          state: prev.lastSyncedAt ? 'refreshing' : 'loading',
          lastSyncedAt: prev.lastSyncedAt,
          error: null,
        }));
      }

      try {
        const { repositories: fetched } = await client.listAllRepositories({
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const now = Date.now();
        setRepositories(fetched);
        lastSyncRef.current = now;
        setRepoSync({ state: 'synced', lastSyncedAt: now, error: null });
        await setCached(cacheKey, fetched);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message =
          err instanceof Error ? err.message : 'Unable to load repositories from GitHub.';
        setRepoSync((prev) => ({
          state: hadCached || prev.lastSyncedAt ? 'cached' : 'error',
          lastSyncedAt: prev.lastSyncedAt,
          error: message,
        }));
      }
    },
    [client, cacheKey],
  );

  // Load repositories on authentication
  useEffect(() => {
    if (!client || !cacheKey) {
      abortRef.current?.abort();
      setRepositories([]);
      setRateLimit(null);
      setRepoSync({ state: 'idle', lastSyncedAt: null, error: null });
      lastSyncRef.current = null;
      return;
    }

    void fetchRepositories({ silentCacheHydrate: true });
    return () => {
      abortRef.current?.abort();
    };
  }, [client, cacheKey, fetchRepositories]);

  // Refresh stale repo list when returning to foreground (§12)
  useEffect(() => {
    if (!client || !cacheKey) return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const last = lastSyncRef.current ?? 0;
      if (Date.now() - last > FOREGROUND_REFRESH_STALE_MS) {
        void fetchRepositories();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [client, cacheKey, fetchRepositories]);

  const refreshRepositories = useCallback(async () => {
    await fetchRepositories({ silentCacheHydrate: false });
  }, [fetchRepositories]);

  const findRepository = useCallback(
    (fullName: string) =>
      repositories.find((r) => r.full_name.toLowerCase() === fullName.toLowerCase()),
    [repositories],
  );

  const value = useMemo<GitHubContextValue>(
    () => ({
      client,
      repositories,
      repoSync,
      rateLimit,
      refreshRepositories,
      findRepository,
    }),
    [client, repositories, repoSync, rateLimit, refreshRepositories, findRepository],
  );

  return <GitHubContext.Provider value={value}>{children}</GitHubContext.Provider>;
}

export function useGitHub(): GitHubContextValue {
  const ctx = useContext(GitHubContext);
  if (!ctx) throw new Error('useGitHub must be used inside GitHubProvider');
  return ctx;
}
