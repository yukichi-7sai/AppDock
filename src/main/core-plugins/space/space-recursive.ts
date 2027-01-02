import { EventEmitter } from 'node:events';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { spaceContains, spaceIdentity, spaceParent, validSpaceKey } from '../../../shared/space';
import type {
  SpaceDirectoryEntry,
  SpaceDirectorySnapshot,
  SpaceDirectoryBatch,
} from './space-directory';

interface DirectoryResult {
  key: string;
  entries: Map<string, SpaceDirectoryEntry>;
  children: Map<string, string>;
  partial: boolean;
  error?: string;
}

/** One active view. Directory links are never queued, and watch changes rescan only affected directories. */
export class SpaceRecursiveListing extends EventEmitter {
  private directories = new Map<string, DirectoryResult>();
  private queue = new Map<string, string>();
  private requests = new Map<string, number>();
  private lifetime = new AbortController();
  private running?: Promise<void>;
  private provisional?: DirectoryResult;
  private revision = 0;
  private pendingChanges = 0;
  private initialized = false;
  private retainProjection = false;
  private keepingDirectListing: boolean;
  private value: SpaceDirectorySnapshot;
  constructor(
    readonly key: string,
    private options: {
      read(key: string, active: () => boolean): AsyncIterable<SpaceDirectoryBatch>;
      diagnostic?(error: unknown): void;
      showHidden?: boolean;
      includeDirectories?: boolean;
    },
    direct?: SpaceDirectorySnapshot,
  ) {
    super();
    if (!validSpaceKey(key)) throw Error('INVALID_PATH');
    const cached =
      direct?.state === 'ready' && spaceIdentity(direct.key) === spaceIdentity(key)
        ? direct
        : undefined;
    const entries = cached?.entries ?? [];
    this.value = {
      key,
      revision: 0,
      state: 'loading',
      entries: options.showHidden ? entries : entries.filter((entry) => !entry.hidden),
      partial: cached?.partial,
    };
    this.keepingDirectListing = this.value.entries.length > 0;
  }
  snapshot() {
    return structuredClone(this.value);
  }
  currentSnapshot() {
    return this.value;
  }
  get state() {
    return this.value.state;
  }
  private enqueue(key: string) {
    const id = spaceIdentity(key);
    this.requests.set(id, (this.requests.get(id) ?? 0) + 1);
    this.queue.set(id, key);
  }
  invalidate(changed?: string) {
    if (this.lifetime.signal.aborted) return;
    if (changed === undefined || spaceContains(changed, this.key)) {
      this.retainProjection = this.initialized;
      for (const [id, request] of this.requests) this.requests.set(id, request + 1);
      this.directories.clear();
      this.queue.clear();
      this.provisional = undefined;
      this.enqueue(this.key);
    } else if (validSpaceKey(changed) && spaceContains(this.key, changed)) {
      const parent = spaceParent(changed);
      if (this.directories.has(spaceIdentity(parent)) || this.provisional?.key === parent)
        this.enqueue(parent);
      if (this.directories.has(spaceIdentity(changed))) this.enqueue(changed);
    } else return;
    if (!this.queue.size) return;
    // Keep the last complete projection until new batches arrive.
    this.value = { ...this.value, state: 'loading', revision: ++this.revision };
    this.emit('changed');
    this.pump();
  }
  private prune(key: string) {
    for (const [id, value] of this.directories)
      if (spaceContains(key, value.key)) this.directories.delete(id);
    for (const [id, value] of this.queue) if (spaceContains(key, value)) this.queue.delete(id);
  }
  private publish(complete = false, force = false) {
    if (this.lifetime.signal.aborted) return;
    // A rescan must not replace a complete view with a partially rebuilt tree.
    // The first listing still publishes batches so it can show files promptly.
    if ((this.retainProjection || this.keepingDirectListing) && !complete) return;
    // Batch size grows with the projection; this is not a result count or time limit.
    if (
      !complete &&
      !force &&
      this.pendingChanges < Math.max(128, Math.ceil(this.value.entries.length / 8))
    )
      return;
    const entries = new Map<string, SpaceDirectoryEntry>();
    let partial = false;
    for (const directory of this.directories.values()) {
      for (const [id, entry] of directory.entries) entries.set(id, entry);
      partial ||= directory.partial || !!directory.error;
    }
    if (this.provisional) {
      for (const [id, entry] of this.provisional.entries) entries.set(id, entry);
      partial ||= this.provisional.partial;
    }
    const error = this.directories.get(spaceIdentity(this.key))?.error;
    if (complete) {
      this.initialized = true;
      this.retainProjection = false;
    }
    this.value = {
      key: this.key,
      entries: [...entries.values()],
      revision: ++this.revision,
      state: error ? 'unavailable' : complete ? 'ready' : 'loading',
      partial,
      ...(error ? { error } : {}),
    };
    this.pendingChanges = 0;
    this.emit('changed');
  }
  private pump() {
    if (this.running) return;
    this.running = Promise.resolve()
      .then(async () => {
        while (this.queue.size && !this.lifetime.signal.aborted) {
          const [id, key] = this.queue.entries().next().value!;
          this.queue.delete(id);
          const request = this.requests.get(id);
          const active = () => !this.lifetime.signal.aborted && this.requests.get(id) === request;
          const next: DirectoryResult = {
            key,
            entries: new Map(),
            children: new Map(),
            partial: false,
          };
          this.provisional = next;
          try {
            for await (const batch of this.options.read(key, active)) {
              if (!active()) break;
              next.partial ||= batch.partial;
              for (const entry of batch.entries) {
                if (entry.hidden && !this.options.showHidden) continue;
                if (entry.directory) {
                  // Only the current folder's immediate children are navigation items.
                  // Keep them in the same snapshot as the files for atomic rescans.
                  if (this.options.includeDirectories || spaceIdentity(key) === spaceIdentity(this.key))
                    next.entries.set(spaceIdentity(entry.key), entry);
                  if (entry.navigable && !entry.link)
                    next.children.set(spaceIdentity(entry.key), entry.key);
                } else next.entries.set(spaceIdentity(entry.key), entry);
              }
              this.pendingChanges += batch.entries.length;
              this.publish();
              await yieldTurn();
            }
          } catch (error) {
            if (active()) {
              next.error = (error as NodeJS.ErrnoException).code ?? 'EIO';
              next.partial = true;
              this.options.diagnostic?.(error);
            }
          }
          if (!active()) {
            if (this.provisional === next) this.provisional = undefined;
            continue;
          }
          const previous = this.directories.get(id);
          this.directories.set(id, next);
          for (const [childId, child] of previous?.children ?? [])
            if (!next.children.has(childId)) this.prune(child);
          for (const [childId, child] of next.children)
            if (!this.directories.has(childId) && !this.queue.has(childId)) this.enqueue(child);
          this.provisional = undefined;
          // Reconcile the whole direct listing before replacing what was already visible.
          const replacedDirect = this.keepingDirectListing && id === spaceIdentity(this.key);
          if (replacedDirect) this.keepingDirectListing = false;
          this.publish(
            false,
            replacedDirect || (!this.value.entries.length && next.entries.size > 0),
          );
        }
        this.publish(true);
      })
      .finally(() => {
        this.running = undefined;
        if (this.queue.size && !this.lifetime.signal.aborted) this.pump();
      });
  }
  close() {
    this.lifetime.abort();
    this.queue.clear();
    this.directories.clear();
    this.provisional = undefined;
    this.removeAllListeners();
  }
}
