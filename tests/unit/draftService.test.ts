import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllDrafts,
  createDraftId,
  deleteDraft,
  getDraft,
  getDraftCount,
  listDrafts,
  saveDraft,
  type IssueDraft,
} from '../../src/services/storage/draftService';
import { idbTransactionDone, openAppDb, STORE_DRAFTS } from '../../src/services/storage/indexedDb';

function makeDraft(overrides: Partial<IssueDraft> = {}): IssueDraft {
  const now = Date.now();
  return {
    id: createDraftId(),
    repoFullName: 'dev/app',
    title: 'Draft title',
    body: 'Draft markdown body',
    templateId: '',
    labels: ['bug'],
    assignees: [],
    milestone: null,
    issueType: '',
    attachments: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('draftService (IndexedDB)', () => {
  beforeEach(async () => {
    await clearAllDrafts();
  });

  it('saves, lists, restores attachments, updates, and deletes drafts', async () => {
    const imgBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const d1 = makeDraft({
      title: 'Mobile screenshot bug',
      attachments: [
        {
          id: 'att-1',
          name: 'mobile.png',
          mimeType: 'image/png',
          size: 4,
          originalSize: 4,
          wasCompressed: false,
          isImage: true,
          sha256: 'abc123456789',
          blob: imgBlob,
          status: 'uploading',
        },
      ],
    });

    const saveRes = await saveDraft(d1);
    expect(saveRes.saved).toBe(true);
    expect(saveRes.warning).toBeNull();

    const loaded = await getDraft(d1.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.title).toBe('Mobile screenshot bug');
    expect(loaded?.attachments).toHaveLength(1);
    // Transient uploading status should normalize back to pending on reload
    expect(loaded?.attachments[0].status).toBe('pending');

    const d2 = makeDraft({ title: 'Second draft' });
    await saveDraft(d2);

    const listed = await listDrafts();
    expect(listed.drafts).toHaveLength(2);
    expect(listed.corruptedCount).toBe(0);

    await deleteDraft(d1.id);
    expect(await getDraft(d1.id)).toBeNull();
    expect((await listDrafts()).drafts).toHaveLength(1);
  });

  it('recovers gracefully when a corrupted draft record is encountered in IndexedDB', async () => {
    const valid = makeDraft({ title: 'Good draft' });
    await saveDraft(valid);

    const db = await openAppDb();
    expect(db).not.toBeNull();
    if (db) {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put({ id: 'corrupt-1', broken: true });
      await idbTransactionDone(tx);
    }

    const res = await listDrafts();
    expect(res.drafts.map((d) => d.title)).toEqual(['Good draft']);
    expect(res.corruptedCount).toBe(1);
    expect(await getDraftCount()).toBe(1);
  });
});
