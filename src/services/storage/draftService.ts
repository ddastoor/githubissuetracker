import { readBlobAsArrayBuffer } from '../imageOptimizer';
import { idbRequest, idbTransactionDone, openAppDb, STORE_DRAFTS } from './indexedDb';

export interface DraftAttachmentRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  originalSize: number;
  wasCompressed: boolean;
  isImage: boolean;
  sha256: string;
  blob: Blob;
  status: 'pending' | 'uploading' | 'uploaded' | 'error';
  uploadedUrl?: string;
  uploadedMarkdown?: string;
  error?: string;
}

interface StoredAttachmentRecord extends Omit<DraftAttachmentRecord, 'blob'> {
  bytes?: ArrayBuffer | Uint8Array;
  blob?: Blob;
}

interface StoredIssueDraft extends Omit<IssueDraft, 'attachments'> {
  attachments: StoredAttachmentRecord[];
}

export interface IssueDraft {
  id: string;
  repoFullName: string;
  title: string;
  body: string;
  templateId: string;
  labels: string[];
  assignees: string[];
  milestone: number | null;
  issueType: string;
  attachments: DraftAttachmentRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface DraftListResult {
  drafts: IssueDraft[];
  corruptedCount: number;
  storageAvailable: boolean;
}

const memoryDrafts = new Map<string, IssueDraft>();

export function createDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isValidDraftRecord(raw: unknown): raw is StoredIssueDraft {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.repoFullName === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.body === 'string' &&
    typeof obj.updatedAt === 'number' &&
    Number.isFinite(obj.updatedAt)
  );
}

function isArrayBufferCrossRealm(value: unknown): value is ArrayBuffer {
  return (
    value instanceof ArrayBuffer ||
    Object.prototype.toString.call(value) === '[object ArrayBuffer]'
  );
}

function hydrateAttachment(raw: StoredAttachmentRecord): DraftAttachmentRecord | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : 'application/octet-stream';

  let blob: Blob | null = null;
  if (isArrayBufferCrossRealm(raw.bytes)) {
    blob = new Blob([new Uint8Array(raw.bytes)], { type: mimeType });
  } else if (ArrayBuffer.isView(raw.bytes)) {
    const copy = new Uint8Array(raw.bytes.byteLength);
    copy.set(new Uint8Array(raw.bytes.buffer, raw.bytes.byteOffset, raw.bytes.byteLength));
    blob = new Blob([copy], { type: mimeType });
  } else if (raw.blob instanceof Blob) {
    blob = raw.blob;
  }

  if (!blob) return null;

  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : 'attachment',
    mimeType,
    size: typeof raw.size === 'number' ? raw.size : blob.size,
    originalSize: typeof raw.originalSize === 'number' ? raw.originalSize : blob.size,
    wasCompressed: Boolean(raw.wasCompressed),
    isImage: Boolean(raw.isImage),
    sha256: typeof raw.sha256 === 'string' ? raw.sha256 : '',
    blob,
    status: raw.status === 'uploading' ? 'pending' : raw.status || 'pending',
    uploadedUrl: raw.uploadedUrl,
    uploadedMarkdown: raw.uploadedMarkdown,
    error: raw.error,
  };
}

function normalizeDraftRecord(draft: StoredIssueDraft): IssueDraft {
  const hydratedAttachments = Array.isArray(draft.attachments)
    ? draft.attachments
        .map((a) => hydrateAttachment(a))
        .filter((a): a is DraftAttachmentRecord => a !== null)
    : [];

  return {
    id: draft.id,
    repoFullName: draft.repoFullName,
    title: draft.title,
    body: draft.body,
    templateId: typeof draft.templateId === 'string' ? draft.templateId : '',
    labels: Array.isArray(draft.labels) ? draft.labels.filter((x) => typeof x === 'string') : [],
    assignees: Array.isArray(draft.assignees)
      ? draft.assignees.filter((x) => typeof x === 'string')
      : [],
    milestone: typeof draft.milestone === 'number' ? draft.milestone : null,
    issueType: typeof draft.issueType === 'string' ? draft.issueType : '',
    attachments: hydratedAttachments,
    createdAt: typeof draft.createdAt === 'number' ? draft.createdAt : draft.updatedAt,
    updatedAt: draft.updatedAt,
  };
}

async function serializeDraftForDb(draft: IssueDraft): Promise<StoredIssueDraft> {
  const storedAttachments: StoredAttachmentRecord[] = await Promise.all(
    draft.attachments.map(async (att) => {
      const bytes = await readBlobAsArrayBuffer(att.blob);
      const { blob: _ignoredBlob, ...rest } = att;
      return {
        ...rest,
        status: rest.status === 'uploading' ? 'pending' : rest.status,
        bytes,
      };
    }),
  );

  return {
    ...draft,
    attachments: storedAttachments,
  };
}

export async function listDrafts(): Promise<DraftListResult> {
  try {
    const db = await openAppDb();
    if (!db) {
      const drafts = Array.from(memoryDrafts.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      return { drafts, corruptedCount: 0, storageAvailable: false };
    }
    const tx = db.transaction(STORE_DRAFTS, 'readonly');
    const rawAll = await idbRequest<unknown[]>(tx.objectStore(STORE_DRAFTS).getAll());
    const valid: IssueDraft[] = [];
    let corruptedCount = 0;

    for (const item of rawAll) {
      if (isValidDraftRecord(item)) {
        valid.push(normalizeDraftRecord(item));
      } else {
        corruptedCount += 1;
      }
    }

    valid.sort((a, b) => b.updatedAt - a.updatedAt);
    return { drafts: valid, corruptedCount, storageAvailable: true };
  } catch {
    const drafts = Array.from(memoryDrafts.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    return { drafts, corruptedCount: 0, storageAvailable: false };
  }
}

export async function getDraft(id: string): Promise<IssueDraft | null> {
  try {
    const db = await openAppDb();
    if (!db) {
      return memoryDrafts.get(id) ?? null;
    }
    const tx = db.transaction(STORE_DRAFTS, 'readonly');
    const raw = await idbRequest<unknown>(tx.objectStore(STORE_DRAFTS).get(id));
    if (!isValidDraftRecord(raw)) return null;
    return normalizeDraftRecord(raw);
  } catch {
    return memoryDrafts.get(id) ?? null;
  }
}

export async function saveDraft(
  draft: IssueDraft,
): Promise<{ saved: boolean; warning: string | null }> {
  const stamped: IssueDraft = { ...draft, updatedAt: Date.now() };
  memoryDrafts.set(stamped.id, stamped);
  try {
    const db = await openAppDb();
    if (!db) {
      return {
        saved: false,
        warning:
          'Browser IndexedDB storage is unavailable. Draft is held in memory for this session only.',
      };
    }
    const serialized = await serializeDraftForDb(stamped);
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).put(serialized);
    await idbTransactionDone(tx);
    return { saved: true, warning: null };
  } catch {
    return {
      saved: false,
      warning: 'Could not persist draft to IndexedDB (storage may be full or restricted).',
    };
  }
}

export async function deleteDraft(id: string): Promise<void> {
  memoryDrafts.delete(id);
  try {
    const db = await openAppDb();
    if (!db) return;
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).delete(id);
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
}

export async function clearAllDrafts(): Promise<void> {
  memoryDrafts.clear();
  try {
    const db = await openAppDb();
    if (!db) return;
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).clear();
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
}

export async function getDraftCount(): Promise<number> {
  const { drafts } = await listDrafts();
  return drafts.length;
}
