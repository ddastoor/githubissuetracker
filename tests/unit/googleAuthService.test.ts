import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getConfiguredGoogleClientId, GOOGLE_GIS_SCRIPT_URL } from '../../src/config/constants';
import * as nativeBridge from '../../src/services/nativeBridge';
import {
  clearGoogleProfileHint,
  fetchGoogleUserProfile,
  GoogleAuthError,
  loadGoogleIdentityScript,
  readGoogleProfileHint,
  requestGoogleAccessToken,
  resetGisLoaderForTests,
  revokeGoogleToken,
  saveGoogleClientIdOverride,
  saveGoogleProfileHint,
} from '../../src/services/googleAuthService';

type MockOAuth2 = NonNullable<NonNullable<NonNullable<Window['google']>['accounts']>['oauth2']>;

function installMockGis(oauth2: MockOAuth2): void {
  window.google = { accounts: { oauth2 } };
}

describe('googleAuthService', () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete window.google;
    resetGisLoaderForTests();
    document.querySelectorAll(`script[src="${GOOGLE_GIS_SCRIPT_URL}"]`).forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects requestGoogleAccessToken when Client ID is blank', async () => {
    await expect(requestGoogleAccessToken({ clientId: '   ' })).rejects.toMatchObject({
      name: 'GoogleAuthError',
      code: 'missing_client_id',
    });
  });

  it('requests an access token via GIS initTokenClient and returns expiry metadata', async () => {
    const requestAccessToken = vi.fn();
    const initTokenClient = vi.fn((config) => {
      requestAccessToken.mockImplementation(() => {
        config.callback({
          access_token: 'ya29.mock-access-token',
          expires_in: 3600,
          scope: 'openid email profile https://www.googleapis.com/auth/drive.appdata',
        });
      });
      return { requestAccessToken };
    });

    installMockGis({ initTokenClient, revoke: vi.fn() });

    const session = await requestGoogleAccessToken({
      clientId: '12345-abc.apps.googleusercontent.com',
      prompt: '',
      loginHint: 'user@example.com',
    });

    expect(session.accessToken).toBe('ya29.mock-access-token');
    expect(session.expiresAt).toBeGreaterThan(Date.now() + 3_500_000);
    expect(initTokenClient).toHaveBeenCalledWith(
      expect.objectContaining({
        client_id: '12345-abc.apps.googleusercontent.com',
        hint: 'user@example.com',
      }),
    );
    expect(requestAccessToken).toHaveBeenCalledWith({
      prompt: '',
      hint: 'user@example.com',
    });
  });

  it('maps GIS callback errors and popup errors to typed GoogleAuthError codes', async () => {
    const makeFailingGis = (response: Record<string, unknown>) => {
      installMockGis({
        initTokenClient: (config) => ({
          requestAccessToken: () => config.callback(response),
        }),
        revoke: vi.fn(),
      });
    };

    makeFailingGis({ error: 'access_denied' });
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'access_denied',
    });

    makeFailingGis({ error: 'interaction_required' });
    await expect(requestGoogleAccessToken({ clientId: 'cid', prompt: '' })).rejects.toMatchObject({
      code: 'interaction_required',
    });

    makeFailingGis({ error: 'consent_required' });
    await expect(requestGoogleAccessToken({ clientId: 'cid', prompt: '' })).rejects.toMatchObject({
      code: 'interaction_required',
    });

    makeFailingGis({ error: 'server_error', error_description: 'Temporary outage' });
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'unknown',
      message: 'Temporary outage',
    });

    makeFailingGis({});
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'unknown',
    });

    // Missing drive.appdata scope (granular permission checkbox left unchecked)
    makeFailingGis({
      access_token: 'ya29.scopeless',
      expires_in: 3600,
      scope: 'openid email profile',
    });
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'missing_drive_scope',
    });

    installMockGis({
      initTokenClient: (config) => ({
        requestAccessToken: () => config.error_callback?.({ type: 'popup_closed' }),
      }),
      revoke: vi.fn(),
    });
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'popup_closed',
    });

    installMockGis({
      initTokenClient: (config) => ({
        requestAccessToken: () => config.error_callback?.({ type: 'popup_failed_to_open' }),
      }),
      revoke: vi.fn(),
    });
    await expect(requestGoogleAccessToken({ clientId: 'cid' })).rejects.toMatchObject({
      code: 'popup_closed',
    });
  });

  it('loads the GIS script lazily and handles load and error events', async () => {
    const promise = loadGoogleIdentityScript();
    const script = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_GIS_SCRIPT_URL}"]`,
    );
    expect(script).not.toBeNull();

    installMockGis({ initTokenClient: vi.fn(), revoke: vi.fn() });
    script?.onload?.(new Event('load'));
    await expect(promise).resolves.toBeUndefined();

    // Test failure path
    delete window.google;
    resetGisLoaderForTests();
    document.querySelectorAll(`script[src="${GOOGLE_GIS_SCRIPT_URL}"]`).forEach((el) => el.remove());

    const failPromise = loadGoogleIdentityScript();
    const script2 = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_GIS_SCRIPT_URL}"]`,
    );
    script2?.onerror?.(new Event('error'));
    await expect(failPromise).rejects.toBeInstanceOf(GoogleAuthError);
    await expect(failPromise).rejects.toMatchObject({ code: 'script_load_failed' });
  });

  it('fetches Google userinfo and handles 401, incomplete profile, and network errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            sub: '10001',
            email: 'dev@gmail.com',
            name: 'Dev User',
            picture: 'https://lh3.googleusercontent.com/pic',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const profile = await fetchGoogleUserProfile('ya29.token');
    expect(profile).toEqual({
      sub: '10001',
      email: 'dev@gmail.com',
      name: 'Dev User',
      picture: 'https://lh3.googleusercontent.com/pic',
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    await expect(fetchGoogleUserProfile('ya29.expired')).rejects.toMatchObject({
      code: 'interaction_required',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ name: 'Missing email' }), { status: 200 })),
    );
    await expect(fetchGoogleUserProfile('ya29.token')).rejects.toMatchObject({
      code: 'unknown',
    });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(fetchGoogleUserProfile('ya29.token')).rejects.toMatchObject({
      code: 'network',
    });
  });

  it('revokes tokens safely and persists profile hint & Client ID override', async () => {
    const revoke = vi.fn((_token: string, done?: () => void) => done?.());
    installMockGis({ initTokenClient: vi.fn(), revoke });

    await revokeGoogleToken('ya29.secret');
    expect(revoke).toHaveBeenCalledWith('ya29.secret', expect.any(Function));

    delete window.google;
    await expect(revokeGoogleToken('ya29.secret')).resolves.toBeUndefined();

    saveGoogleProfileHint({
      sub: '999',
      email: 'me@gmail.com',
      name: 'Me',
      picture: '',
    });
    expect(readGoogleProfileHint()?.email).toBe('me@gmail.com');
    clearGoogleProfileHint();
    expect(readGoogleProfileHint()).toBeNull();

    saveGoogleClientIdOverride('  custom-client-id.apps.googleusercontent.com  ');
    expect(getConfiguredGoogleClientId()).toBe('custom-client-id.apps.googleusercontent.com');
    saveGoogleClientIdOverride('');
    expect(getConfiguredGoogleClientId()).toBe('');
  });

  it('uses NativeGoogleAuth on Android APK without requiring a Web Client ID and checks drive.appdata scope', async () => {
    vi.spyOn(nativeBridge, 'isNativeAndroid').mockReturnValue(true);
    vi.spyOn(nativeBridge, 'authorizeNativeAndroidGoogle').mockResolvedValueOnce({
      accessToken: 'ya29.android-native-token',
      grantedScopes: ['openid', 'email', 'https://www.googleapis.com/auth/drive.appdata'],
      expiresIn: 3500,
    });

    const session = await requestGoogleAccessToken({ clientId: '' });
    expect(session.accessToken).toBe('ya29.android-native-token');
    expect(session.scope).toContain('drive.appdata');

    vi.spyOn(nativeBridge, 'authorizeNativeAndroidGoogle').mockResolvedValueOnce({
      accessToken: 'ya29.no-drive',
      grantedScopes: ['openid', 'email'],
    });
    await expect(requestGoogleAccessToken({ clientId: '' })).rejects.toMatchObject({
      code: 'missing_drive_scope',
    });

    vi.spyOn(nativeBridge, 'authorizeNativeAndroidGoogle').mockRejectedValueOnce({
      code: 'popup_closed',
      message: 'Cancelled by user',
    });
    await expect(requestGoogleAccessToken({ clientId: '' })).rejects.toMatchObject({
      code: 'popup_closed',
    });
  });
});
