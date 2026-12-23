import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  GOOGLE_GIS_SCRIPT_URL,
  GOOGLE_OAUTH_SCOPES,
  STORAGE_KEYS,
} from '../config/constants';
import { authorizeNativeAndroidGoogle, isNativeAndroid } from './nativeBridge';

export interface GoogleUserProfile {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export interface GoogleTokenSession {
  accessToken: string;
  expiresAt: number; // epoch ms
  scope: string;
}

export class GoogleAuthError extends Error {
  readonly code:
    | 'missing_client_id'
    | 'script_load_failed'
    | 'popup_closed'
    | 'access_denied'
    | 'missing_drive_scope'
    | 'interaction_required'
    | 'network'
    | 'unknown';

  constructor(code: GoogleAuthError['code'], message: string) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
  }
}

export function hasGrantedDriveAppDataScope(response: { scope?: string }): boolean {
  const oauth2 = typeof window !== 'undefined' ? window.google?.accounts?.oauth2 : undefined;
  if (oauth2?.hasGrantedAllScopes) {
    try {
      return oauth2.hasGrantedAllScopes(response, GOOGLE_DRIVE_APPDATA_SCOPE);
    } catch {
      // Fall through to string check
    }
  }
  if (!response.scope) return false;
  return response.scope
    .split(/\s+/)
    .map((s) => s.trim())
    .includes(GOOGLE_DRIVE_APPDATA_SCOPE);
}

let gisLoadPromise: Promise<void> | null = null;

export function resetGisLoaderForTests(): void {
  gisLoadPromise = null;
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window !== 'undefined' && window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    if (typeof document === 'undefined') {
      gisLoadPromise = null;
      reject(
        new GoogleAuthError('script_load_failed', 'Google Sign-In requires a browser environment.'),
      );
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_GIS_SCRIPT_URL}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(
            new GoogleAuthError(
              'script_load_failed',
              'Could not load Google Sign-In script. Check your connection or ad/tracker blocker.',
            ),
          );
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GOOGLE_GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(
          new GoogleAuthError(
            'script_load_failed',
            'Google Identity Services loaded but OAuth2 client was unavailable.',
          ),
        );
      }
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(
        new GoogleAuthError(
          'script_load_failed',
          'Could not load Google Sign-In script. Check your internet connection or tracker blocker.',
        ),
      );
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(options: {
  clientId: string;
  prompt?: '' | 'consent' | 'select_account';
  loginHint?: string;
}): Promise<GoogleTokenSession> {
  // Native Android APK uses Google Play Services AuthorizationClient (no WebView popup!)
  if (isNativeAndroid()) {
    try {
      const nativeResult = await authorizeNativeAndroidGoogle();
      const grantedList = Array.isArray(nativeResult.grantedScopes)
        ? nativeResult.grantedScopes
        : [];
      const scopeString = grantedList.join(' ') || GOOGLE_OAUTH_SCOPES;
      if (!nativeResult.accessToken) {
        throw new GoogleAuthError('unknown', 'Google did not return an access token.');
      }
      if (grantedList.length > 0 && !grantedList.includes(GOOGLE_DRIVE_APPDATA_SCOPE)) {
        throw new GoogleAuthError(
          'missing_drive_scope',
          'Google Drive App Data permission was not granted. Please tap Continue with Google again and allow configuration data access in Google Drive.',
        );
      }
      const expiresInSec =
        typeof nativeResult.expiresIn === 'number' && nativeResult.expiresIn > 0
          ? nativeResult.expiresIn
          : 3500;
      return {
        accessToken: nativeResult.accessToken,
        expiresAt: Date.now() + expiresInSec * 1000,
        scope: scopeString,
      };
    } catch (err) {
      if (err instanceof GoogleAuthError) throw err;
      const capErr = err as { code?: string; message?: string };
      const code = capErr?.code;
      const msg = capErr?.message || 'Android Google sign-in could not be completed.';
      if (code === 'popup_closed') {
        throw new GoogleAuthError('popup_closed', msg);
      }
      if (code === 'missing_drive_scope') {
        throw new GoogleAuthError('missing_drive_scope', msg);
      }
      if (code === 'missing_client_id') {
        throw new GoogleAuthError('missing_client_id', msg);
      }
      if (code === 'network') {
        throw new GoogleAuthError('network', msg);
      }
      throw new GoogleAuthError('unknown', msg);
    }
  }

  const clientId = options.clientId.trim();
  if (!clientId) {
    throw new GoogleAuthError(
      'missing_client_id',
      'Google OAuth Client ID is not configured yet.',
    );
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new GoogleAuthError(
      'script_load_failed',
      'Google Identity Services OAuth client is unavailable.',
    );
  }

  return new Promise<GoogleTokenSession>((resolve, reject) => {
    let settled = false;
    const finishError = (err: GoogleAuthError) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    try {
      const tokenClient = oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_OAUTH_SCOPES,
        hint: options.loginHint,
        callback: (response) => {
          if (settled) return;
          if (response.error) {
            const errCode = response.error;
            if (errCode === 'access_denied') {
              finishError(
                new GoogleAuthError(
                  'access_denied',
                  'Google sign-in permission was declined. Approve Drive App Data access to sync your settings and token.',
                ),
              );
              return;
            }
            if (
              errCode === 'interaction_required' ||
              errCode === 'login_required' ||
              errCode === 'consent_required'
            ) {
              finishError(
                new GoogleAuthError(
                  'interaction_required',
                  'Google session renewal needs a quick tap to reconnect.',
                ),
              );
              return;
            }
            finishError(
              new GoogleAuthError(
                'unknown',
                response.error_description || `Google sign-in failed (${errCode}).`,
              ),
            );
            return;
          }

          if (!response.access_token) {
            finishError(
              new GoogleAuthError('unknown', 'Google did not return an access token.'),
            );
            return;
          }

          if (!hasGrantedDriveAppDataScope(response)) {
            void revokeGoogleToken(response.access_token);
            finishError(
              new GoogleAuthError(
                'missing_drive_scope',
                'Google Drive App Data permission was not granted. Click "Continue with Google" again and check the box for "See, create, and delete its own configuration data in your Google Drive" (also ensure drive.appdata is added under Google Auth Platform → Data Access).',
              ),
            );
            return;
          }

          settled = true;
          const expiresInSec =
            typeof response.expires_in === 'number' && response.expires_in > 0
              ? response.expires_in
              : 3600;
          resolve({
            accessToken: response.access_token,
            expiresAt: Date.now() + expiresInSec * 1000,
            scope: response.scope || GOOGLE_OAUTH_SCOPES,
          });
        },
        error_callback: (err) => {
          const type = err?.type || '';
          if (type === 'popup_closed') {
            finishError(
              new GoogleAuthError('popup_closed', 'Google sign-in popup was closed before completing.'),
            );
            return;
          }
          if (type === 'popup_failed_to_open') {
            finishError(
              new GoogleAuthError(
                'popup_closed',
                'Browser blocked the Google sign-in popup. Please allow popups for this site and try again.',
              ),
            );
            return;
          }
          finishError(
            new GoogleAuthError('unknown', err?.message || 'Google sign-in could not be completed.'),
          );
        },
      });

      tokenClient.requestAccessToken({
        prompt: options.prompt ?? 'select_account',
        ...(options.loginHint ? { hint: options.loginHint } : {}),
      });
    } catch (err) {
      finishError(
        new GoogleAuthError(
          'unknown',
          err instanceof Error ? err.message : 'Unable to start Google sign-in.',
        ),
      );
    }
  });
}

export async function fetchGoogleUserProfile(
  accessToken: string,
  signal?: AbortSignal,
): Promise<GoogleUserProfile> {
  let response: Response;
  try {
    response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GoogleAuthError(
      'network',
      'Unable to fetch Google account profile. Check your internet connection.',
    );
  }

  if (!response.ok) {
    throw new GoogleAuthError(
      response.status === 401 ? 'interaction_required' : 'unknown',
      `Google profile request failed (${response.status}).`,
    );
  }

  const data = (await response.json()) as Partial<GoogleUserProfile>;
  if (!data.email || !data.sub) {
    throw new GoogleAuthError('unknown', 'Google returned an incomplete user profile.');
  }
  return {
    sub: data.sub,
    email: data.email,
    name: data.name || data.email,
    picture: data.picture || '',
  };
}

export function revokeGoogleToken(accessToken: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const revoke = window.google?.accounts?.oauth2?.revoke;
    if (!revoke || !accessToken) {
      resolve();
      return;
    }
    try {
      revoke(accessToken, () => resolve());
    } catch {
      resolve();
    }
  });
}

export function saveGoogleProfileHint(profile: GoogleUserProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.GOOGLE_PROFILE_HINT, JSON.stringify(profile));
  } catch {
    // Non-fatal
  }
}

export function readGoogleProfileHint(): GoogleUserProfile | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.GOOGLE_PROFILE_HINT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleUserProfile>;
    if (typeof parsed.email === 'string' && typeof parsed.sub === 'string') {
      return {
        sub: parsed.sub,
        email: parsed.email,
        name: typeof parsed.name === 'string' ? parsed.name : parsed.email,
        picture: typeof parsed.picture === 'string' ? parsed.picture : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearGoogleProfileHint(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.GOOGLE_PROFILE_HINT);
  } catch {
    // Ignore
  }
}

export function saveGoogleClientIdOverride(clientId: string): void {
  try {
    const trimmed = clientId.trim();
    if (trimmed) {
      window.localStorage.setItem(STORAGE_KEYS.GOOGLE_CLIENT_ID_OVERRIDE, trimmed);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.GOOGLE_CLIENT_ID_OVERRIDE);
    }
  } catch {
    // Ignore
  }
}
