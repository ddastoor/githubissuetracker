import { STORAGE_KEYS } from '../../config/constants';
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
const draftChangeListeners = new Set<() => void>();

export function subscribeDraftChanges(listener: () => void): () => void {
  draftChangeListeners.add(listener);
  return () => {
    draftChangeListeners.delete(listener);
  };
}

function notifyDraftChanged(): void {
  for (const listener of draftChangeListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function readDeletedDraftTombstones(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.DELETED_DRAFTS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveDeletedDraftTombstones(tombstones: Record<string, number>): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.DELETED_DRAFTS, JSON.stringify(tombstones));
  } catch {
    // Ignore storage limits
  }
}

function recordDraftDeletion(id: string): void {
  const current = readDeletedDraftTombstones();
  current[id] = Date.now();
  saveDeletedDraftTombstones(current);
}

function clearDraftDeletion(id: string): void {
  const current = readDeletedDraftTombstones();
  if (id in current) {
    delete current[id];
    saveDeletedDraftTombstones(current);
  }
}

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
  opts: { preserveUpdatedAt?: boolean; silent?: boolean } = {},
): Promise<{ saved: boolean; warning: string | null }> {
  const stamped: IssueDraft = {
    ...draft,
    updatedAt: opts.preserveUpdatedAt ? draft.updatedAt : Date.now(),
  };
  clearDraftDeletion(stamped.id);
  memoryDrafts.set(stamped.id, stamped);
  try {
    const db = await openAppDb();
    if (!db) {
      if (!opts.silent) notifyDraftChanged();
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
    if (!opts.silent) notifyDraftChanged();
    return { saved: true, warning: null };
  } catch {
    if (!opts.silent) notifyDraftChanged();
    return {
      saved: false,
      warning: 'Could not persist draft to IndexedDB (storage may be full or restricted).',
    };
  }
}

export async function deleteDraft(
  id: string,
  opts: { recordTombstone?: boolean; silent?: boolean } = {},
): Promise<void> {
  if (opts.recordTombstone !== false) {
    recordDraftDeletion(id);
  }
  memoryDrafts.delete(id);
  try {
    const db = await openAppDb();
    if (!db) {
      if (!opts.silent) notifyDraftChanged();
      return;
    }
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).delete(id);
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
  if (!opts.silent) notifyDraftChanged();
}

export async function clearAllDrafts(opts: { recordTombstones?: boolean } = {}): Promise<void> {
  if (opts.recordTombstones) {
    const existing = await listDrafts();
    const tombstones = readDeletedDraftTombstones();
    const now = Date.now();
    for (const d of existing.drafts) {
      tombstones[d.id] = now;
    }
    saveDeletedDraftTombstones(tombstones);
  }
  memoryDrafts.clear();
  try {
    const db = await openAppDb();
    if (!db) {
      notifyDraftChanged();
      return;
    }
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).clear();
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
  notifyDraftChanged();
}

export async function replaceDraftsFromSync(
  mergedDrafts: IssueDraft[],
  tombstones: Record<string, number>,
): Promise<void> {
  saveDeletedDraftTombstones(tombstones);
  memoryDrafts.clear();
  for (const draft of mergedDrafts) {
    memoryDrafts.set(draft.id, draft);
  }
  try {
    const db = await openAppDb();
    if (!db) return;
    const serializedAll = await Promise.all(mergedDrafts.map(serializeDraftForDb));
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    const store = tx.objectStore(STORE_DRAFTS);
    store.clear();
    for (const item of serializedAll) {
      store.put(item);
    }
    await idbTransactionDone(tx);
  } catch {
    // Keep memory state cleanly
  }
}

export async function getDraftCount(): Promise<number> {
  const { drafts } = await listDrafts();
  return drafts.length;
}
