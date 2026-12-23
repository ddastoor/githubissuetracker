import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/constants';
import {
  AuthError,
  clearStoredCredentials,
  detectTokenKind,
  readPreferredPersistence,
  readStoredCredentials,
  saveStoredCredentials,
  validateTokenFormat,
  verifyGitHubToken,
} from '../../src/services/authService';

describe('authService', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects fine-grained, classic, and unknown token kinds', () => {
    expect(detectTokenKind('github_pat_1234567890')).toBe('fine-grained');
    expect(detectTokenKind('ghp_1234567890')).toBe('classic');
    expect(detectTokenKind('gho_1234567890')).toBe('classic');
    expect(detectTokenKind('custom_token_value')).toBe('unknown');
  });

  it('validates token format without leaking token values in errors', () => {
    expect(() => validateTokenFormat('   ')).toThrow(AuthError);
    expect(() => validateTokenFormat('ghp_abc def')).toThrow(/spaces/i);
    expect(() => validateTokenFormat('short')).toThrow(/too short/i);
    expect(validateTokenFormat('  github_pat_valid12345  ')).toBe('github_pat_valid12345');
  });

  it('isolates sessionStorage and localStorage when saving and switching persistence', () => {
    const user = {
      id: 1,
      login: 'octocat',
      name: 'Octocat',
      avatar_url: '',
      html_url: 'https://github.com/octocat',
    };

    saveStoredCredentials('github_pat_session123', 'session', user);
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBe('github_pat_session123');
    expect(window.localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBeNull();
    expect(readPreferredPersistence()).toBe('session');
    expect(readStoredCredentials()?.persistence).toBe('session');

    saveStoredCredentials('github_pat_session123', 'persistent', user);
    expect(window.localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBe('github_pat_session123');
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBeNull();
    expect(readPreferredPersistence()).toBe('persistent');
    expect(readStoredCredentials()?.persistence).toBe('persistent');

    clearStoredCredentials();
    expect(readStoredCredentials()).toBeNull();
  });

  it('verifies a valid token against GitHub /user and parses scopes', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 42,
          login: 'ddastoor',
          name: 'Developer',
          avatar_url: 'https://avatars.example/42',
          html_url: 'https://github.com/ddastoor',
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-OAuth-Scopes': 'repo, read:org',
          },
        },
      ),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = await verifyGitHubToken('ghp_validtoken123456');
    expect(result.user.login).toBe('ddastoor');
    expect(result.scopes).toEqual(['repo', 'read:org']);
    expect(result.tokenKind).toBe('classic');
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.github.com/user',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer ghp_validtoken123456',
        }),
      }),
    );
  });

  it('maps 401, 403 SSO, 403 rate limit, and network errors cleanly without leaking token', async () => {
    const secret = 'github_pat_SUPERSECRET_99999';

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    await expect(verifyGitHubToken(secret)).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(AuthError);
      expect((err as AuthError).code).toBe('expired_or_revoked');
      expect((err as AuthError).message).not.toContain(secret);
      return true;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('', { status: 403, headers: { 'X-GitHub-SSO': 'required; url=https://example' } }),
      ),
    );
    await expect(verifyGitHubToken(secret)).rejects.toMatchObject({ code: 'sso_required' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('', { status: 403, headers: { 'X-RateLimit-Remaining': '0' } }),
      ),
    );
    await expect(verifyGitHubToken(secret)).rejects.toMatchObject({ code: 'rate_limited' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(verifyGitHubToken(secret)).rejects.toMatchObject({ code: 'network' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 403 })));
    await expect(verifyGitHubToken(secret)).rejects.toMatchObject({ code: 'forbidden', status: 403 });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    await expect(verifyGitHubToken(secret)).rejects.toMatchObject({ code: 'network', status: 500 });
  });
});
