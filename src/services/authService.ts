import {
  GITHUB_API_BASE,
  GITHUB_API_VERSION,
  STORAGE_KEYS,
  type AuthPersistence,
} from '../config/constants';

export type TokenKind = 'fine-grained' | 'classic' | 'unknown';

export interface AuthenticatedUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
}

export interface AuthSession {
  token: string;
  persistence: AuthPersistence;
  user: AuthenticatedUser;
  scopes: string[];
  tokenKind: TokenKind;
}

export class AuthError extends Error {
  readonly code: 'invalid_token' | 'expired_or_revoked' | 'sso_required' | 'rate_limited' | 'forbidden' | 'network' | 'storage';
  readonly status?: number;

  constructor(
    code: AuthError['code'],
    message: string,
    status?: number,
  ) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

export function detectTokenKind(token: string): TokenKind {
  const trimmed = token.trim();
  if (trimmed.startsWith('github_pat_')) return 'fine-grained';
  if (/^(ghp|gho|ghu|ghs)_/.test(trimmed)) return 'classic';
  return 'unknown';
}

export function validateTokenFormat(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) {
    throw new AuthError('invalid_token', 'Please enter a GitHub Personal Access Token.');
  }
  if (/\s/.test(trimmed)) {
    throw new AuthError('invalid_token', 'Token must not contain spaces or line breaks.');
  }
  if (trimmed.length < 10) {
    throw new AuthError('invalid_token', 'That token looks too short to be a valid GitHub PAT.');
  }
  return trimmed;
}

function getStorage(persistence: AuthPersistence): Storage {
  return persistence === 'persistent' ? window.localStorage : window.sessionStorage;
}

export function readAuthUpdatedAt(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.AUTH_UPDATED_AT);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function saveStoredCredentials(
  token: string,
  persistence: AuthPersistence,
  user?: AuthenticatedUser,
  updatedAt = Date.now(),
): string | null {
  try {
    const target = getStorage(persistence);
    const other = getStorage(persistence === 'persistent' ? 'session' : 'persistent');
    other.removeItem(STORAGE_KEYS.AUTH_TOKEN);
    other.removeItem(STORAGE_KEYS.AUTH_USER);
    target.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
    if (user) {
      target.setItem(STORAGE_KEYS.AUTH_USER, JSON.stringify(user));
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.AUTH_PERSISTENCE, persistence);
      window.localStorage.setItem(STORAGE_KEYS.AUTH_UPDATED_AT, String(updatedAt));
    } catch {
      // Non-fatal if localStorage is blocked while sessionStorage works
    }
    return null;
  } catch {
    return 'Browser storage is unavailable. Your session will stay in memory until this page is refreshed.';
  }
}

export function readStoredCredentials(): {
  token: string;
  persistence: AuthPersistence;
  cachedUser: AuthenticatedUser | null;
} | null {
  for (const persistence of ['session', 'persistent'] as const) {
    try {
      const storage = getStorage(persistence);
      const token = storage.getItem(STORAGE_KEYS.AUTH_TOKEN);
      if (token) {
        let cachedUser: AuthenticatedUser | null = null;
        try {
          const rawUser = storage.getItem(STORAGE_KEYS.AUTH_USER);
          if (rawUser) cachedUser = JSON.parse(rawUser) as AuthenticatedUser;
        } catch {
          cachedUser = null;
        }
        return { token, persistence, cachedUser };
      }
    } catch {
      // Ignore inaccessible storage
    }
  }
  return null;
}

export function readPreferredPersistence(): AuthPersistence {
  try {
    const val = window.localStorage.getItem(STORAGE_KEYS.AUTH_PERSISTENCE);
    return val === 'persistent' ? 'persistent' : 'session';
  } catch {
    return 'session';
  }
}

export function clearStoredCredentials(): void {
  for (const persistence of ['session', 'persistent'] as const) {
    try {
      const storage = getStorage(persistence);
      storage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
      storage.removeItem(STORAGE_KEYS.AUTH_USER);
    } catch {
      // Ignore storage errors
    }
  }
  try {
    window.localStorage.removeItem(STORAGE_KEYS.AUTH_UPDATED_AT);
  } catch {
    // Ignore storage errors
  }
}

export async function verifyGitHubToken(
  rawToken: string,
  signal?: AbortSignal,
): Promise<{ user: AuthenticatedUser; scopes: string[]; tokenKind: TokenKind }> {
  const token = validateTokenFormat(rawToken);
  const tokenKind = detectTokenKind(token);

  let response: Response;
  try {
    response = await fetch(`${GITHUB_API_BASE}/user`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new AuthError(
      'network',
      'Unable to reach GitHub. Check your network connection and try again.',
    );
  }

  if (response.status === 401) {
    throw new AuthError(
      'expired_or_revoked',
      'GitHub rejected this token (401 Unauthorized). It may be invalid, expired, or revoked.',
      401,
    );
  }

  if (response.status === 403) {
    const ssoHeader = response.headers.get('X-GitHub-SSO');
    if (ssoHeader) {
      throw new AuthError(
        'sso_required',
        'Organization SAML SSO authorization is required for this token.',
        403,
      );
    }
    const remaining = response.headers.get('X-RateLimit-Remaining');
    if (remaining === '0') {
      throw new AuthError(
        'rate_limited',
        'GitHub API rate limit reached. Please wait a few minutes and try again.',
        403,
      );
    }
    throw new AuthError(
      'forbidden',
      'Access denied by GitHub (403). Verify the token permissions and try again.',
      403,
    );
  }

  if (!response.ok) {
    throw new AuthError(
      'network',
      `GitHub returned an unexpected status (${response.status}). Please try again.`,
      response.status,
    );
  }

  const data = (await response.json()) as Partial<AuthenticatedUser>;
  if (!data || typeof data.login !== 'string' || typeof data.id !== 'number') {
    throw new AuthError(
      'network',
      'Received an unexpected user profile response from GitHub.',
      response.status,
    );
  }

  const scopeHeader = response.headers.get('X-OAuth-Scopes') || '';
  const scopes = scopeHeader
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    user: {
      id: data.id,
      login: data.login,
      name: typeof data.name === 'string' ? data.name : null,
      avatar_url: typeof data.avatar_url === 'string' ? data.avatar_url : '',
      html_url:
        typeof data.html_url === 'string' ? data.html_url : `https://github.com/${data.login}`,
    },
    scopes,
    tokenKind,
  };
}
