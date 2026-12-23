import {
  idbRequest,
  idbTransactionDone,
  openAppDb,
  STORE_PENDING_SHARES,
} from './storage/indexedDb';

export interface PendingShareFile {
  name: string;
  type: string;
  size: number;
  blob: Blob;
}

export interface PendingShareRecord {
  id: string;
  receivedAt: number;
  source: 'android-native' | 'pwa-share-target' | 'manual';
  title?: string;
  text?: string;
  url?: string;
  files: PendingShareFile[];
  warnings?: string[];
}

// In-memory fallback when IndexedDB is unavailable (e.g., restricted private mode)
const memoryShares = new Map<string, PendingShareRecord>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

export function subscribePendingShareChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function createShareId(prefix = 'share'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function enqueueIncomingShare(
  record: Omit<PendingShareRecord, 'id' | 'receivedAt'> & {
    id?: string;
    receivedAt?: number;
  },
): Promise<PendingShareRecord> {
  const normalized: PendingShareRecord = {
    ...record,
    id: record.id || createShareId(record.source === 'android-native' ? 'native-share' : 'share'),
    receivedAt: record.receivedAt ?? Date.now(),
    files: Array.isArray(record.files) ? record.files : [],
  };

  memoryShares.set(normalized.id, normalized);

  const db = await openAppDb();
  if (db) {
    try {
      const tx = db.transaction(STORE_PENDING_SHARES, 'readwrite');
      tx.objectStore(STORE_PENDING_SHARES).put(normalized);
      await idbTransactionDone(tx);
    } catch {
      // Keep in memory fallback if IndexedDB write fails
    }
  }

  notifyListeners();
  return normalized;
}

export async function listPendingShares(): Promise<PendingShareRecord[]> {
  const merged = new Map<string, PendingShareRecord>(memoryShares);
  const db = await openAppDb();
  if (db) {
    try {
      const tx = db.transaction(STORE_PENDING_SHARES, 'readonly');
      const all = await idbRequest<PendingShareRecord[]>(
        tx.objectStore(STORE_PENDING_SHARES).getAll(),
      );
      for (const item of all) {
        if (item && typeof item.id === 'string') {
          merged.set(item.id, item);
        }
      }
    } catch {
      // Fall back to memory map
    }
  }
  return Array.from(merged.values()).sort((a, b) => b.receivedAt - a.receivedAt);
}

export async function getPendingShareById(id: string): Promise<PendingShareRecord | null> {
  if (!id) return null;
  const db = await openAppDb();
  if (db) {
    try {
      const tx = db.transaction(STORE_PENDING_SHARES, 'readonly');
      const found = await idbRequest<PendingShareRecord | undefined>(
        tx.objectStore(STORE_PENDING_SHARES).get(id),
      );
      if (found) return found;
    } catch {
      // Fall back to memory
    }
  }
  return memoryShares.get(id) ?? null;
}

export async function getLatestPendingShare(): Promise<PendingShareRecord | null> {
  const all = await listPendingShares();
  return all.length > 0 ? all[0] : null;
}

export async function deletePendingShare(id: string): Promise<void> {
  memoryShares.delete(id);
  const db = await openAppDb();
  if (db) {
    try {
      const tx = db.transaction(STORE_PENDING_SHARES, 'readwrite');
      tx.objectStore(STORE_PENDING_SHARES).delete(id);
      await idbTransactionDone(tx);
    } catch {
      // Ignore cleanup failures
    }
  }
  notifyListeners();
}

export async function clearPendingShares(): Promise<void> {
  memoryShares.clear();
  const db = await openAppDb();
  if (db) {
    try {
      const tx = db.transaction(STORE_PENDING_SHARES, 'readwrite');
      tx.objectStore(STORE_PENDING_SHARES).clear();
      await idbTransactionDone(tx);
    } catch {
      // Ignore
    }
  }
  notifyListeners();
}

export function pendingShareFilesToFiles(items: PendingShareFile[]): File[] {
  return items.map((item) => {
    if (item.blob instanceof File && item.blob.name === item.name) {
      return item.blob;
    }
    return new File([item.blob], item.name, {
      type: item.type || item.blob.type || 'application/octet-stream',
      lastModified: Date.now(),
    });
  });
}

export function buildSharedTextSnippet(share: Pick<PendingShareRecord, 'text' | 'url'>): string {
  const parts: string[] = [];
  const cleanText = share.text?.trim();
  const cleanUrl = share.url?.trim();
  if (cleanText) {
    parts.push(cleanText);
  }
  if (cleanUrl && (!cleanText || !cleanText.includes(cleanUrl))) {
    parts.push(cleanUrl);
  }
  return parts.join('\n\n');
}
