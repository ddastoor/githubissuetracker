import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, GOOGLE_DRIVE_VAULT_FILENAME } from '../../src/config/constants';
import {
  deleteVaultFile,
  findVaultFile,
  GoogleDriveError,
  mergeVaultWithLocal,
  pruneTombstones,
  readVaultEnvelope,
  stripAttachmentsFromDraft,
  writeVaultEnvelope,
  type LocalSyncState,
} from '../../src/services/googleDriveVaultService';
import type { DraftAttachmentRecord, IssueDraft } from '../../src/services/storage/draftService';
import {
  VAULT_SCHEMA_VERSION,
  wrapPlainVaultEnvelope,
  type CloudVaultPayload,
} from '../../src/services/vaultCrypto';

function makeDraft(overrides: Partial<IssueDraft> = {}): IssueDraft {
  return {
    id: 'draft-1',
    repoFullName: 'owner/repo',
    title: 'Draft title',
    body: 'Draft body',
    templateId: 'bug',
    labels: ['bug'],
    assignees: ['alice'],
    milestone: 1,
    issueType: 'Bug',
    attachments: [],
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeAttachment(id = 'att-1'): DraftAttachmentRecord {
  return {
    id,
    name: 'screenshot.png',
    mimeType: 'image/png',
    size: 128,
    originalSize: 128,
    wasCompressed: false,
    isImage: true,
    sha256: 'abc123',
    blob: new Blob(['fake-image'], { type: 'image/png' }),
    status: 'pending',
  };
}

function makePayload(overrides: Partial<CloudVaultPayload> = {}): CloudVaultPayload {
  return {
    schemaVersion: VAULT_SCHEMA_VERSION,
    updatedAt: 5000,
    github: {
      token: 'github_pat_remote_token_12345',
      updatedAt: 5000,
    },
    settings: {
      data: { ...DEFAULT_SETTINGS, theme: 'dark', fontSize: 'large' },
      updatedAt: 5000,
    },
    drafts: {
      items: [],
      deletedIds: {},
    },
    ...overrides,
  };
}

describe('googleDriveVaultService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('finds and reads a valid vault envelope from Drive appDataFolder', async () => {
    const envelope = wrapPlainVaultEnvelope(makePayload());
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            files: [{ id: 'file-123', name: GOOGLE_DRIVE_VAULT_FILENAME, size: '420' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(envelope), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await readVaultEnvelope('ya29.access');
    expect(result?.file.id).toBe('file-123');
    expect(result?.envelope).toEqual(envelope);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('spaces=appDataFolder');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/files/file-123?alt=media');
  });

  it('returns null when no vault exists and maps 401/403/invalid JSON errors cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ files: [] }), { status: 200 })),
    );
    expect(await readVaultEnvelope('ya29.access')).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    await expect(findVaultFile('ya29.expired')).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: 'Google Drive API has not been used in project' } }),
          { status: 403 },
        ),
      ),
    );
    await expect(findVaultFile('ya29.access')).rejects.toMatchObject({
      code: 'forbidden',
      message: expect.stringMatching(/Google Drive API is not enabled/i),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'Storage quota exceeded' } }), {
          status: 403,
        }),
      ),
    );
    await expect(findVaultFile('ya29.access')).rejects.toMatchObject({ code: 'quota' });

    // Corrupted JSON body
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ files: [{ id: 'file-bad', name: GOOGLE_DRIVE_VAULT_FILENAME }] }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response('not-json{{', { status: 200 })),
    );
    await expect(readVaultEnvelope('ya29.access')).rejects.toMatchObject({
      code: 'invalid_data',
    });

    // Unrecognized schema
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ files: [{ id: 'file-v99', name: GOOGLE_DRIVE_VAULT_FILENAME }] }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ schemaVersion: 99 }), { status: 200 })),
    );
    await expect(readVaultEnvelope('ya29.access')).rejects.toBeInstanceOf(GoogleDriveError);
  });

  it('creates new vault via multipart POST, updates existing via PATCH, and recovers from 404 on PATCH', async () => {
    const envelope = wrapPlainVaultEnvelope(makePayload());

    // 1. Create (POST multipart)
    const postFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'created-1', name: GOOGLE_DRIVE_VAULT_FILENAME }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', postFetch);
    const created = await writeVaultEnvelope('ya29.access', envelope, null);
    expect(created.id).toBe('created-1');
    expect(postFetch.mock.calls[0][1]?.method).toBe('POST');
    expect(String(postFetch.mock.calls[0][1]?.body)).toContain('"parents":["appDataFolder"]');

    // 2. Update (PATCH media)
    const patchFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'created-1', name: GOOGLE_DRIVE_VAULT_FILENAME }), {
        status: 200,
      }),
    );
    vi.stubGlobal('fetch', patchFetch);
    const updated = await writeVaultEnvelope('ya29.access', envelope, 'created-1');
    expect(updated.id).toBe('created-1');
    expect(patchFetch.mock.calls[0][1]?.method).toBe('PATCH');
    expect(String(patchFetch.mock.calls[0][0])).toContain('/created-1?uploadType=media');

    // 3. PATCH 404 falls back to POST create
    const fallbackFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'recreated-2', name: GOOGLE_DRIVE_VAULT_FILENAME }), {
          status: 200,
        }),
      );
    vi.stubGlobal('fetch', fallbackFetch);
    const recreated = await writeVaultEnvelope('ya29.access', envelope, 'gone-id');
    expect(recreated.id).toBe('recreated-2');
    expect(fallbackFetch).toHaveBeenCalledTimes(2);
  });

  it('deletes vault file by ID or discovery and handles missing files gracefully', async () => {
    const delFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', delFetch);
    expect(await deleteVaultFile('ya29.access', 'file-123')).toBe(true);
    expect(delFetch.mock.calls[0][1]?.method).toBe('DELETE');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ files: [] }), { status: 200 })),
    );
    expect(await deleteVaultFile('ya29.access', null)).toBe(false);
  });

  it('strips binary attachments from drafts and prunes tombstones older than 30 days', () => {
    const draft = makeDraft({ attachments: [makeAttachment()] });
    const stripped = stripAttachmentsFromDraft(draft);
    expect('attachments' in stripped).toBe(false);
    expect(stripped.title).toBe('Draft title');

    const now = 100_000_000_000;
    const oldTs = now - 31 * 24 * 60 * 60 * 1000;
    const recentTs = now - 2 * 24 * 60 * 60 * 1000;
    expect(pruneTombstones({ old: oldTs, recent: recentTs }, now)).toEqual({ recent: recentTs });
  });

  it('merges local and remote vaults deterministically while preserving local binary attachments', () => {
    const now = 10_000;

    // Case 1: No remote vault -> pushes local state
    const localInitial: LocalSyncState = {
      githubToken: 'github_pat_local_only',
      githubTokenUpdatedAt: 4000,
      settings: { ...DEFAULT_SETTINGS, theme: 'light' },
      settingsUpdatedAt: 4000,
      drafts: [makeDraft({ id: 'd-local', updatedAt: 4000 })],
      deletedDraftIds: {},
    };
    const noRemote = mergeVaultWithLocal(localInitial, null, now);
    expect(noRemote.needsRemotePush).toBe(true);
    expect(noRemote.githubToken).toBe('github_pat_local_only');
    expect(noRemote.payload.drafts.items).toHaveLength(1);

    // Case 2: Fresh browser (empty PAT) restores remote PAT, settings, and text drafts
    const freshLocal: LocalSyncState = {
      githubToken: null,
      githubTokenUpdatedAt: 0,
      settings: DEFAULT_SETTINGS,
      settingsUpdatedAt: 0,
      drafts: [],
      deletedDraftIds: {},
    };
    const remoteVault = makePayload({
      github: { token: 'github_pat_from_drive', updatedAt: 8000 },
      settings: {
        data: { ...DEFAULT_SETTINGS, theme: 'dark', fontSize: 'xlarge' },
        updatedAt: 8000,
      },
      drafts: {
        items: [stripAttachmentsFromDraft(makeDraft({ id: 'd-remote', title: 'From PC', updatedAt: 7000 }))],
        deletedIds: {},
      },
    });
    const restored = mergeVaultWithLocal(freshLocal, remoteVault, now);
    expect(restored.githubToken).toBe('github_pat_from_drive');
    expect(restored.settings.theme).toBe('dark');
    expect(restored.settings.fontSize).toBe('xlarge');
    expect(restored.mergedDrafts).toHaveLength(1);
    expect(restored.mergedDrafts[0].title).toBe('From PC');
    expect(restored.needsRemotePush).toBe(false);

    // Case 3: Draft conflict + tombstones + local binary attachment preservation
    const localAttachment = makeAttachment('photo-1');
    const localWithConflict: LocalSyncState = {
      githubToken: 'github_pat_older',
      githubTokenUpdatedAt: 3000,
      settings: { ...DEFAULT_SETTINGS, theme: 'light' },
      settingsUpdatedAt: 9000, // local settings newer -> wins & triggers remote push
      drafts: [
        makeDraft({
          id: 'shared-draft',
          title: 'Old local text',
          updatedAt: 5000,
          attachments: [localAttachment],
        }),
        makeDraft({ id: 'deleted-remotely', title: 'Should vanish', updatedAt: 5000 }),
        makeDraft({ id: 'revived-after-delete', title: 'Edited later', updatedAt: 9500 }),
        makeDraft({ id: 'local-only', title: 'New on phone', updatedAt: 8500 }),
      ],
      deletedDraftIds: { 'deleted-locally': 9200 },
    };

    const remoteWithConflict = makePayload({
      github: { token: 'github_pat_newer_remote', updatedAt: 7000 },
      settings: { data: { ...DEFAULT_SETTINGS, theme: 'dark' }, updatedAt: 6000 },
      drafts: {
        items: [
          stripAttachmentsFromDraft(
            makeDraft({ id: 'shared-draft', title: 'Newer remote text', updatedAt: 8000 }),
          ),
          stripAttachmentsFromDraft(
            makeDraft({ id: 'deleted-locally', title: 'Old remote copy', updatedAt: 7000 }),
          ),
        ],
        deletedIds: {
          'deleted-remotely': 8000,
          'revived-after-delete': 6000,
        },
      },
    });

    const merged = mergeVaultWithLocal(localWithConflict, remoteWithConflict, now);
    expect(merged.needsRemotePush).toBe(true);
    expect(merged.githubToken).toBe('github_pat_newer_remote');
    expect(merged.settings.theme).toBe('light');

    const ids = merged.mergedDrafts.map((d) => d.id);
    expect(ids).toEqual(['revived-after-delete', 'local-only', 'shared-draft']);

    const shared = merged.mergedDrafts.find((d) => d.id === 'shared-draft');
    expect(shared?.title).toBe('Newer remote text');
    // Local IndexedDB binary photo attachment MUST be preserved!
    expect(shared?.attachments).toHaveLength(1);
    expect(shared?.attachments[0].id).toBe('photo-1');
  });
});
