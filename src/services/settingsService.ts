import {
  DEFAULT_ATTACHMENT_CONFIG,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  type DensityPreference,
  type FontSizePreference,
  type ResolvedTheme,
  type ThemePreference,
  type UserSettings,
} from '../config/constants';

const VALID_THEMES: readonly ThemePreference[] = ['light', 'dark', 'system'];
const VALID_FONT_SIZES: readonly FontSizePreference[] = ['small', 'default', 'large', 'xlarge'];
const VALID_DENSITIES: readonly DensityPreference[] = ['comfortable', 'compact'];

export interface SettingsLoadResult {
  settings: UserSettings;
  storageWarning: string | null;
}

function sanitizeStringArray(value: unknown, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.includes('/') && !seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (out.length >= maxLen) break;
    }
  }
  return out;
}

export function normalizeSettings(raw: unknown): UserSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS, attachmentConfig: { ...DEFAULT_ATTACHMENT_CONFIG } };
  }
  const obj = raw as Record<string, unknown>;
  const theme = VALID_THEMES.includes(obj.theme as ThemePreference)
    ? (obj.theme as ThemePreference)
    : DEFAULT_SETTINGS.theme;
  const fontSize = VALID_FONT_SIZES.includes(obj.fontSize as FontSizePreference)
    ? (obj.fontSize as FontSizePreference)
    : DEFAULT_SETTINGS.fontSize;
  const density = VALID_DENSITIES.includes(obj.density as DensityPreference)
    ? (obj.density as DensityPreference)
    : DEFAULT_SETTINGS.density;
  const defaultRepo =
    typeof obj.defaultRepo === 'string' && obj.defaultRepo.includes('/') ? obj.defaultRepo : null;

  const rawAttach =
    obj.attachmentConfig && typeof obj.attachmentConfig === 'object'
      ? (obj.attachmentConfig as Record<string, unknown>)
      : {};
  const mode =
    rawAttach.mode === 'central-repo' || rawAttach.mode === 'orphan-branch'
      ? rawAttach.mode
      : DEFAULT_ATTACHMENT_CONFIG.mode;
  const branchName =
    typeof rawAttach.branchName === 'string' && rawAttach.branchName.trim().length > 0
      ? rawAttach.branchName.trim()
      : DEFAULT_ATTACHMENT_CONFIG.branchName;
  const centralRepo =
    typeof rawAttach.centralRepo === 'string' ? rawAttach.centralRepo.trim() : '';
  const compressImages =
    typeof rawAttach.compressImages === 'boolean'
      ? rawAttach.compressImages
      : DEFAULT_ATTACHMENT_CONFIG.compressImages;

  return {
    theme,
    fontSize,
    density,
    defaultRepo,
    favouriteRepos: sanitizeStringArray(obj.favouriteRepos, 100),
    recentRepos: sanitizeStringArray(obj.recentRepos, 12),
    attachmentConfig: {
      mode,
      branchName,
      centralRepo,
      compressImages,
    },
  };
}

export function loadSettings(): SettingsLoadResult {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) {
      return { settings: normalizeSettings(null), storageWarning: null };
    }
    const parsed: unknown = JSON.parse(raw);
    return { settings: normalizeSettings(parsed), storageWarning: null };
  } catch {
    return {
      settings: normalizeSettings(null),
      storageWarning:
        'Local settings storage is unavailable or corrupted. Using default preferences.',
    };
  }
}

export function readSettingsUpdatedAt(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.SETTINGS_UPDATED_AT);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function saveSettings(settings: UserSettings, updatedAt = Date.now()): string | null {
  try {
    window.localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    window.localStorage.setItem(STORAGE_KEYS.SETTINGS_UPDATED_AT, String(updatedAt));
    return null;
  } catch {
    return 'Unable to save settings to browser storage. Preferences may not persist after reload.';
  }
}

export function clearStoredSettings(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.SETTINGS);
    window.localStorage.removeItem(STORAGE_KEYS.SETTINGS_UPDATED_AT);
  } catch {
    // Ignore when storage is blocked
  }
}

export function resolveTheme(theme: ThemePreference): ResolvedTheme {
  if (theme === 'light' || theme === 'dark') return theme;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyAppearanceToDocument(settings: UserSettings): ResolvedTheme {
  const resolved = resolveTheme(settings.theme);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.fontSize = settings.fontSize;
    root.dataset.density = settings.density;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', resolved === 'dark' ? '#0b1120' : '#ffffff');
    }
  }
  return resolved;
}

export function subscribeSystemTheme(onChange: (resolved: ResolvedTheme) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = (event: MediaQueryListEvent) => {
    onChange(event.matches ? 'dark' : 'light');
  };
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}

export function addRepoToRecent(recentRepos: string[], repoFullName: string, limit = 10): string[] {
  const filtered = recentRepos.filter((r) => r.toLowerCase() !== repoFullName.toLowerCase());
  return [repoFullName, ...filtered].slice(0, limit);
}

export function toggleRepoInFavourites(favouriteRepos: string[], repoFullName: string): string[] {
  const exists = favouriteRepos.some((r) => r.toLowerCase() === repoFullName.toLowerCase());
  if (exists) {
    return favouriteRepos.filter((r) => r.toLowerCase() !== repoFullName.toLowerCase());
  }
  return [...favouriteRepos, repoFullName];
}
