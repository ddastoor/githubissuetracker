import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_ATTACHMENT_CONFIG,
  DEFAULT_SETTINGS,
  type AttachmentConfig,
  type DensityPreference,
  type FontSizePreference,
  type ResolvedTheme,
  type ThemePreference,
  type UserSettings,
} from '../config/constants';
import {
  addRepoToRecent,
  applyAppearanceToDocument,
  clearStoredSettings,
  loadSettings,
  normalizeSettings,
  readSettingsUpdatedAt,
  saveSettings,
  subscribeSystemTheme,
  toggleRepoInFavourites,
} from '../services/settingsService';

interface SettingsContextValue {
  settings: UserSettings;
  settingsUpdatedAt: number;
  settingsRevision: number;
  resolvedTheme: ResolvedTheme;
  storageWarning: string | null;
  setTheme: (theme: ThemePreference) => void;
  setFontSize: (fontSize: FontSizePreference) => void;
  setDensity: (density: DensityPreference) => void;
  setDefaultRepo: (repoFullName: string | null) => void;
  toggleFavouriteRepo: (repoFullName: string) => void;
  recordRecentRepo: (repoFullName: string) => void;
  updateAttachmentConfig: (patch: Partial<AttachmentConfig>) => void;
  resetPreferences: (opts?: { silent?: boolean }) => void;
  replaceSettingsFromSync: (nextSettings: UserSettings, updatedAt: number) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => loadSettings(), []);
  const [settings, setSettings] = useState<UserSettings>(initial.settings);
  const [settingsUpdatedAt, setSettingsUpdatedAt] = useState<number>(() => readSettingsUpdatedAt());
  const [settingsRevision, setSettingsRevision] = useState<number>(0);
  const [storageWarning, setStorageWarning] = useState<string | null>(initial.storageWarning);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    applyAppearanceToDocument(initial.settings),
  );

  useEffect(() => {
    setResolvedTheme(applyAppearanceToDocument(settings));
  }, [settings]);

  useEffect(() => {
    if (settings.theme !== 'system') return;
    return subscribeSystemTheme((next) => {
      document.documentElement.dataset.theme = next;
      setResolvedTheme(next);
    });
  }, [settings.theme]);

  const commitSettings = useCallback((updater: (prev: UserSettings) => UserSettings) => {
    const now = Date.now();
    setSettings((prev) => {
      const next = updater(prev);
      const warning = saveSettings(next, now);
      setStorageWarning(warning);
      return next;
    });
    setSettingsUpdatedAt(now);
    setSettingsRevision((r) => r + 1);
  }, []);

  const setTheme = useCallback(
    (theme: ThemePreference) => commitSettings((prev) => ({ ...prev, theme })),
    [commitSettings],
  );

  const setFontSize = useCallback(
    (fontSize: FontSizePreference) => commitSettings((prev) => ({ ...prev, fontSize })),
    [commitSettings],
  );

  const setDensity = useCallback(
    (density: DensityPreference) => commitSettings((prev) => ({ ...prev, density })),
    [commitSettings],
  );

  const setDefaultRepo = useCallback(
    (defaultRepo: string | null) => commitSettings((prev) => ({ ...prev, defaultRepo })),
    [commitSettings],
  );

  const toggleFavouriteRepo = useCallback(
    (repoFullName: string) =>
      commitSettings((prev) => ({
        ...prev,
        favouriteRepos: toggleRepoInFavourites(prev.favouriteRepos, repoFullName),
      })),
    [commitSettings],
  );

  const recordRecentRepo = useCallback(
    (repoFullName: string) =>
      commitSettings((prev) => ({
        ...prev,
        recentRepos: addRepoToRecent(prev.recentRepos, repoFullName),
      })),
    [commitSettings],
  );

  const updateAttachmentConfig = useCallback(
    (patch: Partial<AttachmentConfig>) =>
      commitSettings((prev) => ({
        ...prev,
        attachmentConfig: { ...prev.attachmentConfig, ...patch },
      })),
    [commitSettings],
  );

  const resetPreferences = useCallback((opts?: { silent?: boolean }) => {
    clearStoredSettings();
    const defaults: UserSettings = {
      ...DEFAULT_SETTINGS,
      attachmentConfig: { ...DEFAULT_ATTACHMENT_CONFIG },
    };
    const now = Date.now();
    setSettings(defaults);
    setSettingsUpdatedAt(opts?.silent ? 0 : now);
    setStorageWarning(null);
    if (!opts?.silent) {
      setSettingsRevision((r) => r + 1);
    }
  }, []);

  const replaceSettingsFromSync = useCallback((nextSettings: UserSettings, updatedAt: number) => {
    const normalized = normalizeSettings(nextSettings);
    const warning = saveSettings(normalized, updatedAt);
    setSettings(normalized);
    setSettingsUpdatedAt(updatedAt);
    setStorageWarning(warning);
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      settingsUpdatedAt,
      settingsRevision,
      resolvedTheme,
      storageWarning,
      setTheme,
      setFontSize,
      setDensity,
      setDefaultRepo,
      toggleFavouriteRepo,
      recordRecentRepo,
      updateAttachmentConfig,
      resetPreferences,
      replaceSettingsFromSync,
    }),
    [
      settings,
      settingsUpdatedAt,
      settingsRevision,
      resolvedTheme,
      storageWarning,
      setTheme,
      setFontSize,
      setDensity,
      setDefaultRepo,
      toggleFavouriteRepo,
      recordRecentRepo,
      updateAttachmentConfig,
      resetPreferences,
      replaceSettingsFromSync,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
