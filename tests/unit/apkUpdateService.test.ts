import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkForApkUpdate, compareSemver } from '../../src/services/apkUpdateService';

describe('apkUpdateService', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('compares semantic versions accurately with or without leading v', () => {
    expect(compareSemver('0.17.0', '0.16.0')).toBe(1);
    expect(compareSemver('v1.0.0', '0.99.99')).toBe(1);
    expect(compareSemver('0.16.0', 'v0.16.0')).toBe(0);
    expect(compareSemver('0.15.9', '0.16.0')).toBe(-1);
  });

  it('returns APK download metadata when a newer release with an .apk asset exists and caches per session', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: 'v0.17.0',
        html_url: 'https://github.com/ddastoor/githubissuetracker/releases/tag/v0.17.0',
        published_at: '2026-12-24T00:00:00Z',
        assets: [
          {
            name: 'github-issue-tracker-v0.17.0.apk',
            browser_download_url:
              'https://github.com/ddastoor/githubissuetracker/releases/download/v0.17.0/github-issue-tracker-v0.17.0.apk',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const update = await checkForApkUpdate('0.16.0');
    expect(update).toMatchObject({
      currentVersion: '0.16.0',
      latestVersion: '0.17.0',
      tagName: 'v0.17.0',
      apkName: 'github-issue-tracker-v0.17.0.apk',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second call uses sessionStorage cache
    const cached = await checkForApkUpdate('0.16.0');
    expect(cached?.tagName).toBe('v0.17.0');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null when already on the latest version or network fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ tag_name: 'v0.16.0', assets: [] }),
      }),
    );
    expect(await checkForApkUpdate('0.16.0', { force: true })).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await checkForApkUpdate('0.16.0', { force: true })).toBeNull();
  });
});
