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
  saveSettings,
  subscribeSystemTheme,
  toggleRepoInFavourites,
} from '../services/settingsService';

interface SettingsContextValue {
  settings: UserSettings;
  resolvedTheme: ResolvedTheme;
  storageWarning: string | null;
  setTheme: (theme: ThemePreference) => void;
  setFontSize: (fontSize: FontSizePreference) => void;
  setDensity: (density: DensityPreference) => void;
  setDefaultRepo: (repoFullName: string | null) => void;
  toggleFavouriteRepo: (repoFullName: string) => void;
  recordRecentRepo: (repoFullName: string) => void;
  updateAttachmentConfig: (patch: Partial<AttachmentConfig>) => void;
  resetPreferences: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => loadSettings(), []);
  const [settings, setSettings] = useState<UserSettings>(initial.settings);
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
    setSettings((prev) => {
      const next = updater(prev);
      const warning = saveSettings(next);
      setStorageWarning(warning);
      return next;
    });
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

  const resetPreferences = useCallback(() => {
    clearStoredSettings();
    const defaults: UserSettings = {
      ...DEFAULT_SETTINGS,
      attachmentConfig: { ...DEFAULT_ATTACHMENT_CONFIG },
    };
    setSettings(defaults);
    setStorageWarning(null);
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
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
    }),
    [
      settings,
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
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
