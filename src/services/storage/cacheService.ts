import { idbRequest, idbTransactionDone, openAppDb, STORE_CACHE } from './indexedDb';

export interface CacheEntry<T = unknown> {
  key: string;
  data: T;
  etag: string | null;
  cachedAt: number;
}

export interface CacheStats {
  entryCount: number;
  approxBytes: number;
  storageAvailable: boolean;
}

const memoryFallback = new Map<string, CacheEntry>();

export async function getCached<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const db = await openAppDb();
    if (!db) {
      return (memoryFallback.get(key) as CacheEntry<T> | undefined) ?? null;
    }
    const tx = db.transaction(STORE_CACHE, 'readonly');
    const store = tx.objectStore(STORE_CACHE);
    const result = await idbRequest<CacheEntry<T> | undefined>(store.get(key));
    return result ?? null;
  } catch {
    return (memoryFallback.get(key) as CacheEntry<T> | undefined) ?? null;
  }
}

export async function setCached<T>(
  key: string,
  data: T,
  etag: string | null = null,
): Promise<void> {
  const entry: CacheEntry<T> = {
    key,
    data,
    etag,
    cachedAt: Date.now(),
  };
  memoryFallback.set(key, entry);
  try {
    const db = await openAppDb();
    if (!db) return;
    const tx = db.transaction(STORE_CACHE, 'readwrite');
    tx.objectStore(STORE_CACHE).put(entry);
    await idbTransactionDone(tx);
  } catch {
    // Keep memory fallback quietly when IndexedDB write fails
  }
}

export async function deleteCached(key: string): Promise<void> {
  memoryFallback.delete(key);
  try {
    const db = await openAppDb();
    if (!db) return;
    const tx = db.transaction(STORE_CACHE, 'readwrite');
    tx.objectStore(STORE_CACHE).delete(key);
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
}

export async function clearAllCache(): Promise<void> {
  memoryFallback.clear();
  try {
    const db = await openAppDb();
    if (!db) return;
    const tx = db.transaction(STORE_CACHE, 'readwrite');
    tx.objectStore(STORE_CACHE).clear();
    await idbTransactionDone(tx);
  } catch {
    // Ignore
  }
}

export async function getCacheStats(): Promise<CacheStats> {
  try {
    const db = await openAppDb();
    if (!db) {
      const approxBytes = Array.from(memoryFallback.values()).reduce(
        (sum, entry) => sum + JSON.stringify(entry).length * 2,
        0,
      );
      return { entryCount: memoryFallback.size, approxBytes, storageAvailable: false };
    }
    const tx = db.transaction(STORE_CACHE, 'readonly');
    const all = await idbRequest<CacheEntry[]>(tx.objectStore(STORE_CACHE).getAll());
    const approxBytes = all.reduce((sum, entry) => {
      try {
        return sum + JSON.stringify(entry).length * 2;
      } catch {
        return sum;
      }
    }, 0);
    return { entryCount: all.length, approxBytes, storageAvailable: true };
  } catch {
    return { entryCount: memoryFallback.size, approxBytes: 0, storageAvailable: false };
  }
}
