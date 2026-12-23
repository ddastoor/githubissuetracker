import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSharedTextSnippet,
  clearPendingShares,
  deletePendingShare,
  enqueueIncomingShare,
  getLatestPendingShare,
  getPendingShareById,
  listPendingShares,
  pendingShareFilesToFiles,
  subscribePendingShareChanges,
} from '../../src/services/shareQueueService';
import { resetDbConnectionForTests } from '../../src/services/storage/indexedDb';

describe('shareQueueService', () => {
  beforeEach(async () => {
    resetDbConnectionForTests();
    await clearPendingShares();
  });

  it('enqueues, retrieves, and deletes shared multi-file payloads in IndexedDB', async () => {
    const onChange = vi.fn();
    const unsub = subscribePendingShareChanges(onChange);

    const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const saved = await enqueueIncomingShare({
      source: 'android-native',
      title: 'Bug screenshot',
      text: 'Crashes on settings save',
      files: [{ name: 'screen-1.png', type: 'image/png', size: 4, blob }],
    });

    expect(saved.id).toMatch(/^native-share-/);
    expect(onChange).toHaveBeenCalledTimes(1);

    const byId = await getPendingShareById(saved.id);
    expect(byId?.title).toBe('Bug screenshot');
    expect(byId?.files).toHaveLength(1);

    const latest = await getLatestPendingShare();
    expect(latest?.id).toBe(saved.id);

    const files = pendingShareFilesToFiles(latest!.files);
    expect(files[0]).toBeInstanceOf(File);
    expect(files[0].name).toBe('screen-1.png');
    expect(files[0].type).toBe('image/png');

    await deletePendingShare(saved.id);
    expect(await listPendingShares()).toHaveLength(0);
    expect(await getLatestPendingShare()).toBeNull();
    unsub();
  });

  it('returns the most recent pending share first and builds deduplicated text/URL snippets', async () => {
    await enqueueIncomingShare({
      id: 'share-old',
      receivedAt: 1000,
      source: 'pwa-share-target',
      text: 'Old note',
      files: [],
    });
    await enqueueIncomingShare({
      id: 'share-new',
      receivedAt: 2000,
      source: 'android-native',
      text: 'Check https://example.com/issue',
      url: 'https://example.com/issue',
      files: [],
    });

    const latest = await getLatestPendingShare();
    expect(latest?.id).toBe('share-new');
    expect(buildSharedTextSnippet(latest!)).toBe('Check https://example.com/issue');
    expect(
      buildSharedTextSnippet({ text: 'Found a bug', url: 'https://example.com/bug' }),
    ).toBe('Found a bug\n\nhttps://example.com/bug');
  });
});
