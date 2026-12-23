export const GITHUB_API_BASE = 'https://api.github.com';
export const GITHUB_API_VERSION = '2022-11-28';

export const GOOGLE_DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_OAUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  GOOGLE_DRIVE_APPDATA_SCOPE,
].join(' ');
export const GOOGLE_DRIVE_VAULT_FILENAME = 'githubissuetracker-vault-v1.json';
export const GOOGLE_GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

export const STORAGE_KEYS = {
  AUTH_TOKEN: 'git_auth_token_v1',
  AUTH_PERSISTENCE: 'git_auth_persistence_v1',
  AUTH_USER: 'git_auth_user_v1',
  AUTH_UPDATED_AT: 'git_auth_updated_at_v1',
  SETTINGS: 'git_settings_v1',
  SETTINGS_UPDATED_AT: 'git_settings_updated_at_v1',
  DELETED_DRAFTS: 'git_deleted_drafts_v1',
  GOOGLE_CLIENT_ID_OVERRIDE: 'git_google_client_id_override_v1',
  GOOGLE_PROFILE_HINT: 'git_google_profile_hint_v1',
} as const;

export function getConfiguredGoogleClientId(): string {
  try {
    if (typeof window !== 'undefined') {
      const override = window.localStorage.getItem(STORAGE_KEYS.GOOGLE_CLIENT_ID_OVERRIDE)?.trim();
      if (override) return override;
    }
  } catch {
    // Ignore storage errors
  }
  const envId =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()
      : '';
  return envId;
}

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type FontSizePreference = 'small' | 'default' | 'large' | 'xlarge';
export type DensityPreference = 'comfortable' | 'compact';
export type AuthPersistence = 'session' | 'persistent';
export type AttachmentTargetMode = 'orphan-branch' | 'central-repo';

export interface AttachmentConfig {
  mode: AttachmentTargetMode;
  branchName: string;
  centralRepo: string;
  compressImages: boolean;
}

export interface UserSettings {
  theme: ThemePreference;
  fontSize: FontSizePreference;
  density: DensityPreference;
  defaultRepo: string | null;
  favouriteRepos: string[];
  recentRepos: string[];
  attachmentConfig: AttachmentConfig;
}

export const DEFAULT_ATTACHMENT_CONFIG: AttachmentConfig = {
  mode: 'orphan-branch',
  branchName: 'issue-attachments',
  centralRepo: '',
  compressImages: true,
};

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'system',
  fontSize: 'default',
  density: 'comfortable',
  defaultRepo: null,
  favouriteRepos: [],
  recentRepos: [],
  attachmentConfig: DEFAULT_ATTACHMENT_CONFIG,
};

export const FONT_SIZE_OPTIONS: ReadonlyArray<{
  value: FontSizePreference;
  label: string;
  rootPx: number;
  description: string;
}> = [
  { value: 'small', label: 'Small', rootPx: 14, description: 'Compact 14px base text' },
  { value: 'default', label: 'Default', rootPx: 16, description: 'Standard 16px base text' },
  { value: 'large', label: 'Large', rootPx: 18, description: 'Larger 18px base text' },
  { value: 'xlarge', label: 'Extra Large', rootPx: 20, description: 'Maximum 20px readability' },
];

export const ATTACHMENT_LIMITS = {
  MAX_FILE_BYTES: 10 * 1024 * 1024, // 10 MB per file
  COMPRESS_THRESHOLD_BYTES: 1.5 * 1024 * 1024, // 1.5 MB
  MAX_IMAGE_DIMENSION: 2048,
  IMAGE_QUALITY: 0.85,
  ALLOWED_IMAGE_TYPES: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as readonly string[],
  ALLOWED_NON_IMAGE_TYPES: [
    'application/pdf',
    'text/plain',
    'text/markdown',
    'application/json',
    'text/csv',
  ] as readonly string[],
  ALLOWED_EXTENSIONS: [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.pdf',
    '.txt',
    '.log',
    '.md',
    '.json',
    '.csv',
  ] as readonly string[],
} as const;
