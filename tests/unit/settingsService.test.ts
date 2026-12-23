import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from '../../src/config/constants';
import {
  addRepoToRecent,
  applyAppearanceToDocument,
  clearStoredSettings,
  loadSettings,
  normalizeSettings,
  resolveTheme,
  saveSettings,
  subscribeSystemTheme,
  toggleRepoInFavourites,
} from '../../src/services/settingsService';

describe('settingsService', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.dataset.theme = '';
    document.documentElement.dataset.fontSize = '';
    document.documentElement.dataset.density = '';
  });

  it('returns default settings when storage is empty or corrupted', () => {
    expect(loadSettings()).toEqual({ settings: DEFAULT_SETTINGS, storageWarning: null });

    window.localStorage.setItem(STORAGE_KEYS.SETTINGS, '{not valid json');
    const loaded = loadSettings();
    expect(loaded.settings).toEqual(DEFAULT_SETTINGS);
    expect(loaded.storageWarning).toMatch(/unavailable or corrupted/i);
  });

  it('normalizes invalid fields gracefully', () => {
    const normalized = normalizeSettings({
      theme: 'neon',
      fontSize: 'giant',
      density: 'huge',
      defaultRepo: 'invalid-no-slash',
      favouriteRepos: ['owner/a', 'owner/a', 'bad', 123],
      attachmentConfig: { mode: 'central-repo', branchName: '', centralRepo: ' org/assets ', compressImages: false },
    });

    expect(normalized.theme).toBe('system');
    expect(normalized.fontSize).toBe('default');
    expect(normalized.density).toBe('comfortable');
    expect(normalized.defaultRepo).toBeNull();
    expect(normalized.favouriteRepos).toEqual(['owner/a']);
    expect(normalized.attachmentConfig).toEqual({
      mode: 'central-repo',
      branchName: 'issue-attachments',
      centralRepo: 'org/assets',
      compressImages: false,
    });
  });

  it('saves, loads, applies appearance attributes, and clears settings', () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      theme: 'dark' as const,
      fontSize: 'xlarge' as const,
      density: 'compact' as const,
      defaultRepo: 'ddastoor/githubissuetracker',
    };
    expect(saveSettings(custom)).toBeNull();
    expect(loadSettings().settings).toEqual(custom);

    const resolved = applyAppearanceToDocument(custom);
    expect(resolved).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.fontSize).toBe('xlarge');
    expect(document.documentElement.dataset.density).toBe('compact');

    clearStoredSettings();
    expect(window.localStorage.getItem(STORAGE_KEYS.SETTINGS)).toBeNull();
  });

  it('manages favourite and recent repositories cleanly', () => {
    let favs = toggleRepoInFavourites([], 'owner/repo-a');
    expect(favs).toEqual(['owner/repo-a']);
    favs = toggleRepoInFavourites(favs, 'owner/repo-b');
    expect(favs).toEqual(['owner/repo-a', 'owner/repo-b']);
    favs = toggleRepoInFavourites(favs, 'OWNER/REPO-A');
    expect(favs).toEqual(['owner/repo-b']);

    let recent = addRepoToRecent([], 'owner/one', 3);
    recent = addRepoToRecent(recent, 'owner/two', 3);
    recent = addRepoToRecent(recent, 'owner/three', 3);
    recent = addRepoToRecent(recent, 'owner/four', 3);
    expect(recent).toEqual(['owner/four', 'owner/three', 'owner/two']);
    recent = addRepoToRecent(recent, 'owner/two', 3);
    expect(recent).toEqual(['owner/two', 'owner/four', 'owner/three']);
  });

  it('resolves system theme and subscribes to prefers-color-scheme changes', () => {
    let changeHandler: ((ev: MediaQueryListEvent) => void) | null = null;
    const removeSpy = vi.fn();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: (_event: string, fn: (ev: MediaQueryListEvent) => void) => {
          changeHandler = fn;
        },
        removeEventListener: removeSpy,
      }),
    });

    expect(resolveTheme('system')).toBe('dark');
    const observed: string[] = [];
    const unsub = subscribeSystemTheme((next) => observed.push(next));
    expect(changeHandler).not.toBeNull();
    changeHandler!({ matches: false } as MediaQueryListEvent);
    expect(observed).toEqual(['light']);
    unsub();
    expect(removeSpy).toHaveBeenCalledTimes(1);
  });
});
