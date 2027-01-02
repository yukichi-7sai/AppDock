import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { EventEmitter, addAbortListener } from 'node:events';
import type { CacheKey, CacheOperation, Touch } from './kv-cache-worker';

type Options = { runId?: string; revision?: string; signal?: AbortSignal };
type Format<T> = { namespace: string; version: number; valid(value: unknown): value is T };
type Hit<T> = { hit: true; value: T } | { hit: false };
type Stored = { memory: boolean; disk: 'saved' | 'skipped' | 'failed' };
type Pending = { resolve(value: unknown): void; reject(error: Error): void };
const day = 86_400_000;

export class KvCache extends EventEmitter {
  private worker?: Worker;
  private pending = new Map<number, Pending>();
  private sequence = 0;
  private latest = new Map<string, { revision: number; users: number }>();
  private touches = new Map<string, Touch>();
  private flushing?: NodeJS.Immediate;
  private maintenance?: NodeJS.Timeout;
  private failures = new Map<string, string>();
  private days = 0;
  private cleaning?: Promise<void>;
  private closed = false;
  enabled = true;
  generation = 0;

  constructor(
    private local: string,
    private diagnostic: (stage: string, code: string) => void,
    private now = Date.now,
  ) {
    super();
  }

  namespace<T>(format: Format<T>, page = false) {
    if (format.namespace.startsWith('applet:')) throw Error('Reserved Applet namespace');
    return new KvNamespace(this, format, page);
  }

  configure(enabled: boolean, days: number) {
    if (this.enabled === enabled && this.days === days) return;
    if (this.enabled !== enabled) this.generation++;
    this.enabled = enabled;
    this.days = days;
    clearInterval(this.maintenance);
    if (enabled && days > 0 && !this.closed) {
      void this.prune();
      this.maintenance = setInterval(() => void this.prune(), day);
      this.maintenance.unref();
    } else if (!enabled) this.touches.clear();
  }

  get writable() {
    return this.enabled && !this.closed && !this.cleaning;
  }
  timestamp() {
    return this.now();
  }
  track(id: string, update: boolean) {
    const state = this.latest.get(id) ?? { revision: 0, users: 0 };
    state.users++;
    if (update) state.revision++;
    const revision = state.revision;
    this.latest.set(id, state);
    return {
      current: () => state.revision === revision,
      done: () => {
        if (!--state.users) this.latest.delete(id);
      },
    };
  }

  async request(op: CacheOperation): Promise<unknown> {
    if (!this.worker) {
      const worker = new Worker(path.join(__dirname, 'kv-cache-worker.js'), {
        workerData: path.join(this.local, 'kv-cache'),
      });
      this.worker = worker;
      const fail = (error: Error) => {
        if (this.worker !== worker) return;
        this.worker = undefined;
        for (const entry of this.pending.values()) entry.reject(error);
        this.pending.clear();
      };
      worker.on('error', fail);
      worker.on('exit', () => fail(Error('CACHE_WORKER_EXIT')));
      worker.on('message', ({ id, error, sqliteCode, value }) => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (error) entry.reject(Object.assign(Error(error), { code: error, sqliteCode }));
        else entry.resolve(value);
        if (!this.pending.size) worker.unref();
      });
    }
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      this.pending.set(id, { resolve, reject });
      worker.ref();
      try {
        worker.postMessage({ id, op });
      } catch (error) {
        this.pending.delete(id);
        if (!this.pending.size) worker.unref();
        reject(error);
      }
    });
  }

  failure(stage: string, error: unknown) {
    const cause = error as NodeJS.ErrnoException & { sqliteCode?: number };
    const code = [cause.code ?? cause.name, cause.sqliteCode]
      .filter((v) => v !== undefined)
      .join('/');
    if (this.failures.get(stage) === code) return;
    this.failures.set(stage, code);
    this.diagnostic(stage, code);
  }

  touch(key: CacheKey) {
    if (!this.writable) return;
    this.touches.set(JSON.stringify(key), { ...key, used: this.now() });
    this.flushing ??= setImmediate(() => void this.flush());
  }

  private async flush() {
    clearImmediate(this.flushing);
    this.flushing = undefined;
    const rows = [...this.touches.values()];
    this.touches.clear();
    if (rows.length)
      await this.request({ kind: 'touch', rows }).catch((e) => this.failure('touch', e));
  }

  async prune() {
    const days = this.days;
    if (!days || !this.writable) return;
    const before = this.now() - days * day;
    try {
      while (this.writable && this.days === days) {
        await this.flush();
        if (!this.writable || this.days !== days) return;
        if (!(await this.request({ kind: 'prune', before }))) return;
      }
    } catch (error) {
      this.failure('prune', error);
    }
  }

  async size() {
    return (await this.request({ kind: 'size' })) as number;
  }
  clear() {
    if (this.cleaning) return this.cleaning;
    this.generation++;
    this.touches.clear();
    this.cleaning = this.request({ kind: 'clear' })
      .then(() => {
        this.failures.clear();
      })
      .finally(() => {
        this.cleaning = undefined;
      });
    this.emit('clear');
    return this.cleaning;
  }
  async close() {
    this.closed = true;
    this.generation++;
    clearInterval(this.maintenance);
    await this.flush();
    const worker = this.worker;
    if (worker) {
      try {
        await this.request({ kind: 'close' });
      } finally {
        await worker.terminate();
      }
    }
  }
}

type Flight<T> = {
  promise: Promise<T>;
  controller: AbortController;
  users: number;
  current(): boolean;
};

export class KvNamespace<T> {
  private memory?: Map<string, { revision?: string; value: T; persistent: boolean; run: boolean }>;
  private flights = new Map<string, Flight<T>>();
  private closed = false;
  private invalidate = (id: string, source: KvNamespace<T>) => {
    if (source !== this) this.memory?.delete(id);
  };
  private clearMemory = () => {
    for (const [id, row] of this.memory ?? []) if (!row.run) this.memory!.delete(id);
  };
  constructor(
    private cache: KvCache,
    private format: Format<T>,
    page: boolean,
  ) {
    if (page) {
      this.memory = new Map();
      cache.on('update', this.invalidate);
      cache.on('clear', this.clearMemory);
    }
  }
  private key(key: string, revision?: string): CacheKey {
    return {
      namespace: this.format.namespace,
      version: this.format.version,
      key,
      revision: revision ?? null,
    };
  }
  private id(key: string, runId?: string) {
    return JSON.stringify([
      this.format.namespace,
      this.format.version,
      key,
      runId ?? null,
      runId === undefined ? null : this.scopeId,
    ]);
  }
  touch(key: string, revision?: string) {
    this.cache.touch(this.key(key, revision));
  }

  async get(key: string, options: Options = {}): Promise<Hit<T>> {
    options.signal?.throwIfAborted();
    const id = this.id(key, options.runId);
    const local = this.memory?.get(id);
    if (local && local.revision === options.revision) {
      if (local.persistent) this.touch(key, options.revision);
      return { hit: true, value: local.value };
    }
    if (this.closed || options.runId !== undefined || !this.cache.writable) return { hit: false };
    const generation = this.cache.generation;
    const read = this.cache.track(id, false);
    let json: unknown;
    try {
      json = await this.cache.request({ kind: 'get', ...this.key(key, options.revision) });
      if (
        typeof json !== 'string' ||
        !read.current() ||
        generation !== this.cache.generation ||
        this.closed
      )
        return { hit: false };
      const value: unknown = JSON.parse(json);
      if (!this.format.valid(value)) return { hit: false };
      options.signal?.throwIfAborted();
      this.memory?.set(id, { value, revision: options.revision, persistent: true, run: false });
      this.touch(key, options.revision);
      return { hit: true, value };
    } catch (error) {
      options.signal?.throwIfAborted();
      this.cache.failure('get', error);
      return { hit: false };
    } finally {
      read.done();
    }
  }

  private async store(key: string, value: T, options: Options, disk: boolean): Promise<Stored> {
    const id = this.id(key, options.runId);
    const persistent =
      disk && options.runId === undefined && this.cache.writable && this.format.valid(value);
    const record = {
      value,
      revision: options.revision,
      persistent: false,
      run: options.runId !== undefined,
    };
    this.memory?.set(id, record);
    const memory = !!this.memory;
    if (!record.run) this.cache.emit('update', id, this);
    if (!persistent) return { memory, disk: 'skipped' };
    try {
      await this.cache.request({
        kind: 'set',
        ...this.key(key, options.revision),
        json: JSON.stringify(value),
        used: this.cache.timestamp(),
      });
      record.persistent = true;
      return { memory, disk: 'saved' };
    } catch (error) {
      this.cache.failure('set', error);
      return { memory, disk: 'failed' };
    }
  }
  async set(key: string, value: T, options: Options = {}): Promise<Stored> {
    options.signal?.throwIfAborted();
    if (this.closed) return { memory: false, disk: 'skipped' };
    const ticket = this.cache.track(this.id(key, options.runId), true);
    try {
      return await this.store(key, value, options, true);
    } finally {
      ticket.done();
    }
  }

  getOrLoad(
    key: string,
    load: (signal: AbortSignal) => Promise<T>,
    options: Options = {},
  ): Promise<T> {
    options.signal?.throwIfAborted();
    if (this.closed) throw Error('CACHE_SCOPE_CLOSED');
    const id = this.id(key, options.runId);
    const generation = this.cache.generation;
    const flightId = JSON.stringify([
      id,
      options.revision,
      options.runId === undefined ? generation : null,
    ]);
    let flight = this.flights.get(flightId);
    if (!flight || !flight.current() || flight.controller.signal.aborted) {
      const controller = new AbortController();
      const ticket = this.cache.track(id, true);
      const persist = this.cache.writable;
      const task = async () => {
        const hit = await this.get(key, { ...options, signal: controller.signal });
        controller.signal.throwIfAborted();
        if (hit.hit) return hit.value;
        const value = await load(controller.signal);
        controller.signal.throwIfAborted();
        if (
          ticket.current() &&
          !this.closed &&
          (options.runId !== undefined || generation === this.cache.generation)
        )
          await this.store(key, value, options, persist);
        return value;
      };
      const current: Flight<T> = {
        controller,
        current: ticket.current,
        users: 0,
        promise: task().finally(() => {
          ticket.done();
          if (this.flights.get(flightId) === current) this.flights.delete(flightId);
        }),
      };
      flight = current;
      this.flights.set(flightId, current);
    }
    return this.join(flight, options.signal);
  }
  private readonly scopeId = randomUUID();
  private join(flight: Flight<T>, signal?: AbortSignal) {
    flight.users++;
    return new Promise<T>((resolve, reject) => {
      let waiting = true;
      const leave = () => {
        if (!waiting) return;
        waiting = false;
        if (!--flight.users) flight.controller.abort();
      };
      const lifetime = signal
        ? AbortSignal.any([flight.controller.signal, signal])
        : flight.controller.signal;
      const subscription = addAbortListener(lifetime, () => {
        leave();
        reject(lifetime.reason);
      });
      flight.promise.then(resolve, reject).finally(() => {
        subscription[Symbol.dispose]();
        leave();
      });
    });
  }
  dispose() {
    this.closed = true;
    for (const flight of this.flights.values()) flight.controller.abort();
    this.memory?.clear();
    this.cache.off('clear', this.clearMemory);
    this.cache.off('update', this.invalidate);
  }
}
