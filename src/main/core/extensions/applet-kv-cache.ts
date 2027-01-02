import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { CacheHit, CacheStatus } from '../../../shared/applet-cache';
import { validateJson } from '../../../shared/custom-commands';
import type { ExtensionInstance } from './extensions';
import type { KvCache } from '../storage/kv-cache';
import { rowDigest, type BatchRow, type BatchWrite } from '../storage/kv-batch-row';

const signingKey = randomBytes(32);
function invalid(): never {
  throw Error('INVALID_CACHE_ARGUMENTS');
}
function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    invalid();
  return value as Record<string, unknown>;
}
function string(value: unknown) {
  return typeof value === 'string' && value.length > 0 ? value : invalid();
}
function signature(binding: unknown[], epoch: string, observed: string) {
  return createHmac('sha256', signingKey)
    .update(JSON.stringify([...binding, epoch, observed]))
    .digest('base64url');
}

// Keys and values stay inside the authenticated runtime and its host-owned namespace.
export async function appletCacheBatch(
  cache: KvCache,
  e: ExtensionInstance,
  write: boolean,
  params: unknown,
) {
  const p = fields(params, ['collection', 'version', 'items', 'runId']);
  const collection = string(p.collection);
  const version = p.version;
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Array.isArray(p.items)
  )
    invalid();
  const run = p.runId === undefined ? null : string(p.runId);
  const session = e.runtimeSession;
  if (!session) throw Error('CACHE_SESSION_CLOSED');
  const namespace = 'applet:' + JSON.stringify([e.manifest.id, collection]);
  const epoch = run === null ? String(cache.generation) : 'memory';
  const memory = run === null ? undefined : (e.cacheRows ??= new Map());
  const memoryKey = (key: string) => JSON.stringify([namespace, version, run, key]);
  const active = () =>
    session === e.runtimeSession && (e.state === 'starting' || e.state === 'running');
  if (!active()) throw Error('CACHE_SESSION_CLOSED');
  const items = p.items.map((item: unknown) => {
    const row = fields(item, write ? ['key', 'revision', 'ticket', 'value'] : ['key', 'revision']);
    const key = string(row.key);
    const revision = row.revision === undefined ? null : string(row.revision);
    const binding = [session, namespace, version, run, key, revision];
    return { key, revision, binding, row };
  });
  if (!items.length) return { items: [] };
  if (!write) {
    const miss = () => ({ items: items.map(() => ({ hit: false, ticket: null })) });
    if (!memory && !cache.writable) return miss();
    const keys = [...new Set(items.map((i) => i.key))];
    let rows: (BatchRow | undefined)[];
    try {
      rows = memory
        ? keys.map((key) => memory.get(memoryKey(key)))
        : ((await cache.request({ kind: 'getMany', namespace, version, keys })) as (
            BatchRow | undefined
          )[]);
    } catch (error) {
      cache.failure('batch.get', error);
      return miss();
    }
    if (!active()) throw Error('CACHE_SESSION_CLOSED');
    if (!memory && (String(cache.generation) !== epoch || !cache.writable)) return miss();
    const lookup = new Map(keys.map((k, i) => [k, rows[i]]));
    return {
      items: items.map(({ key, revision, binding }): CacheHit => {
        const stored = lookup.get(key);
        const observed = rowDigest(stored);
        const ticket = [epoch, observed, signature(binding, epoch, observed)].join('.');
        if (stored && stored.revision === revision) {
          try {
            const value: unknown = JSON.parse(stored.json);
            if (!memory) cache.touch({ namespace, version, key, revision });
            return { hit: true, value, ticket };
          } catch (error) {
            cache.failure('batch.decode', error);
          }
        }
        return { hit: false, ticket };
      }),
    };
  }

  const unique = new Map<string, BatchWrite & { current: boolean }>();
  for (const { key, revision, binding, row } of items) {
    try {
      validateJson(row.value, true);
    } catch {
      invalid();
    }
    const ticket = string(row.ticket);
    const [issued, expected, mac] = ticket.split('.');
    if (
      !/^(?:memory|\d+)\.(?:-|[A-Za-z0-9_-]{43})\.[A-Za-z0-9_-]{43}$/.test(ticket) ||
      !timingSafeEqual(Buffer.from(mac), Buffer.from(signature(binding, issued, expected)))
    )
      invalid();
    const entry = {
      key,
      revision,
      expected,
      json: JSON.stringify(row.value),
      current: issued === epoch,
    };
    const prior = unique.get(key);
    if (
      prior &&
      (prior.revision !== revision ||
        prior.expected !== expected ||
        prior.current !== entry.current ||
        !isDeepStrictEqual(JSON.parse(prior.json), row.value))
    )
      invalid();
    unique.set(key, entry);
  }
  const writes = [...unique.values()].filter((row) => row.current);
  const result = new Map<string, CacheStatus>();
  if (writes.length && (memory || cache.writable)) {
    try {
      const statuses = memory
        ? writes.map((row) => {
            const key = memoryKey(row.key);
            if (rowDigest(memory.get(key)) !== row.expected) return 'skipped';
            memory.set(key, { revision: row.revision, json: row.json });
            return 'saved';
          })
        : ((await cache.request({
            kind: 'setMany',
            namespace,
            version,
            rows: writes,
            used: cache.timestamp(),
          })) as CacheStatus[]);
      writes.forEach((row, i) => result.set(row.key, statuses[i]));
    } catch (error) {
      cache.failure('batch.set', error);
      for (const row of writes) result.set(row.key, 'failed');
    }
  }
  return { items: items.map((row) => result.get(row.key) ?? 'skipped') };
}
