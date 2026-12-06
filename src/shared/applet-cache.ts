export type CacheItem = { key: string; revision?: string };
export type CacheWrite = CacheItem & { ticket: string; value: unknown };
export type CacheBatch<T> = { collection: string; version: number; runId?: string; items: T[] };
export type CacheHit =
  { hit: true; value: unknown; ticket: string } | { hit: false; ticket: string | null };
export type CacheStatus = 'saved' | 'skipped' | 'failed';
export interface AppletCacheApi {
  getMany(params: CacheBatch<CacheItem>, signal?: AbortSignal): Promise<{ items: CacheHit[] }>;
  setMany(params: CacheBatch<CacheWrite>, signal?: AbortSignal): Promise<{ items: CacheStatus[] }>;
}
