import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllCache,
  deleteCached,
  getCached,
  getCacheStats,
  setCached,
} from '../../src/services/storage/cacheService';

describe('cacheService (IndexedDB)', () => {
  beforeEach(async () => {
    await clearAllCache();
  });

  it('stores, retrieves, deletes, reports stats, and clears cached entries', async () => {
    await setCached('repos:dev', [{ id: 1, full_name: 'dev/one' }], '"etag-1"');

    const loaded = await getCached<Array<{ id: number; full_name: string }>>('repos:dev');
    expect(loaded).not.toBeNull();
    expect(loaded?.data).toEqual([{ id: 1, full_name: 'dev/one' }]);
    expect(loaded?.etag).toBe('"etag-1"');

    const stats = await getCacheStats();
    expect(stats.entryCount).toBe(1);
    expect(stats.approxBytes).toBeGreaterThan(0);

    await deleteCached('repos:dev');
    expect(await getCached('repos:dev')).toBeNull();

    await setCached('k1', { a: 1 });
    await setCached('k2', { b: 2 });
    await clearAllCache();
    expect((await getCacheStats()).entryCount).toBe(0);
  });
});
