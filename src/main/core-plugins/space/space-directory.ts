import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  spaceIdentity,
  spaceContains,
  spaceMedia,
  spaceParent,
  validSpaceKey,
  type SpaceEntry as LocatedSpaceEntry,
  type SpaceFolderSnapshot as LocatedSpaceFolderSnapshot,
} from '../../../shared/space';
import { watchDirectory } from '../../platform/directory-watch';
import type { DirectoryWatcher } from '../../platform/contracts';
import type { FileWatchAssistance } from '../../core/storage/file-watch-assistance';

export type SpaceDirectoryEntry = Omit<LocatedSpaceEntry, 'rootId'>;
type SpaceEntry = SpaceDirectoryEntry;
export interface SpaceDirectoryBatch {
  entries: SpaceDirectoryEntry[];
  partial: boolean;
}
export type SpaceDirectorySnapshot = Omit<LocatedSpaceFolderSnapshot, 'rootId' | 'entries'> & {
  entries: SpaceEntry[];
};
type SpaceFolderSnapshot = SpaceDirectorySnapshot;
const missing = (error: unknown) =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
const within = (root: string, candidate: string) => {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
  );
};
const failure = (code: string) => Object.assign(Error(code), { code });
export const spaceFileSignature = (stat: import('node:fs').BigIntStats) =>
  `${stat.dev}:${stat.ino}:${stat.mode}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
interface Listing {
  value: SpaceFolderSnapshot;
  requested: number;
  running?: Promise<SpaceFolderSnapshot>;
}

/** Lists only requested directories. Shared native watching invalidates those snapshots. */
export class SpaceDirectory extends EventEmitter {
  readonly directory: string;
  private root = '';
  private initialized = false;
  private starting?: Promise<void>;
  private stopped = false;
  private listings = new Map<string, Listing>();
  private watchers = new Map<string, DirectoryWatcher>();
  private unregister?: () => void;
  private watching?: Promise<void>;
  private revision = 0;
  get actualRoot() {
    return this.initialized ? this.root : undefined;
  }
  constructor(
    directory: string,
    private dependencies: {
      assistance?: FileWatchAssistance;
      retainedFolders?(): readonly string[] | undefined;
      external?: boolean;
      validateRoot?(): Promise<unknown>;
      diagnostic?(error: unknown): void;
      watch?: typeof watchDirectory;
      attributes?(folder: string, names: string[]): Promise<number[]>;
    } = {},
  ) {
    super();
    this.directory = path.resolve(directory);
  }
  start(): Promise<void> {
    if (this.stopped) return Promise.reject(failure('CLOSED'));
    if (this.starting) return this.starting;
    if (this.initialized) return Promise.resolve();
    this.starting = (async () => {
      if (!this.dependencies.external) await fs.mkdir(this.directory, { recursive: true });
      await this.dependencies.validateRoot?.();
      this.root = await fs.realpath(this.directory);
      if (this.stopped) throw failure('CLOSED');
      this.initialized = true;
      this.unregister = this.dependencies.assistance?.register(
        'space:' + this.directory,
        async ({ signal }) => {
          if (signal.aborted) return;
          // Discard idle snapshots instead of refreshing every folder ever visited.
          // A later list() must read the disk again even if native events were lost.
          const retained = this.dependencies.retainedFolders?.();
          if (retained) {
            const active = new Set(retained.map(spaceIdentity));
            for (const [key, listing] of this.listings)
              if (!listing.running && !active.has(key)) this.listings.delete(key);
          }
          await this.refresh();
        },
      );
      await this.ensureWatchers();
    })().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }
  /** Does not recreate a root that disappears after initialization. */
  private async rootPath() {
    if (!this.initialized || this.stopped) throw failure('CLOSED');
    await this.dependencies.validateRoot?.();
    const current = await fs.realpath(this.directory);
    if (path.relative(this.root, current) !== '') throw failure('BOUNDARY');
    return current;
  }
  async resolve(key: string, follow = true): Promise<string> {
    if (!validSpaceKey(key)) throw failure('INVALID_PATH');
    const root = await this.rootPath();
    const file = path.join(this.directory, ...key.split('/'));
    const actual = await fs.realpath(follow || !key ? file : path.dirname(file));
    if (!within(root, actual)) throw failure('BOUNDARY');
    return file;
  }
  async verify(
    entry: Pick<SpaceEntry, 'key' | 'generation'>,
    handle?: import('node:fs/promises').FileHandle,
  ): Promise<string> {
    if (!entry.key) throw failure('ROOT_PROTECTED');
    const file = await this.resolve(entry.key, false);
    if (
      spaceFileSignature(await fs.lstat(file, { bigint: true })) !== entry.generation ||
      (handle && spaceFileSignature(await handle.stat({ bigint: true })) !== entry.generation)
    )
      throw failure('STALE');
    return file;
  }
  async nearestFolder(key: string): Promise<string> {
    if (!validSpaceKey(key)) throw failure('INVALID_PATH');
    for (;;) {
      try {
        if ((await fs.stat(await this.resolve(key))).isDirectory()) return key;
        throw failure('ENOTDIR');
      } catch (error) {
        if (!key || !missing(error)) throw error;
        key = spaceParent(key);
      }
    }
  }
  snapshot(key: string): SpaceFolderSnapshot | undefined {
    const value = this.currentSnapshot(key);
    return value && structuredClone(value);
  }
  /** Listings are replaced atomically. Page projections may share their immutable data. */
  currentSnapshot(key: string) {
    return this.listings.get(spaceIdentity(key))?.value;
  }
  async list(key: string): Promise<SpaceFolderSnapshot> {
    if (!validSpaceKey(key)) throw failure('INVALID_PATH');
    let listing = this.listings.get(spaceIdentity(key));
    if (!listing) {
      listing = {
        value: { key, revision: ++this.revision, state: 'loading', entries: [] },
        requested: 1,
      };
      this.listings.set(spaceIdentity(key), listing);
    }
    if (!listing.running && listing.value.state === 'ready') return structuredClone(listing.value);
    return structuredClone(await this.scan(listing));
  }
  async refresh(changed?: string) {
    if (this.stopped) return;
    this.emit('invalidated', changed);
    const pending = [...this.listings.values()]
      .filter(
        (listing) =>
          changed === undefined ||
          spaceIdentity(listing.value.key) === spaceIdentity(spaceParent(changed)) ||
          spaceContains(changed, listing.value.key),
      )
      .map((listing) => {
        listing.requested++;
        return this.scan(listing);
      });
    await Promise.all(pending);
    await this.ensureWatchers();
  }
  /** Metadata only; a cancelled consumer stops between directory/metadata reads. */
  async *enumerate(
    key: string,
    active = () => true,
    recursiveBase?: string,
  ): AsyncGenerator<SpaceDirectoryBatch> {
    const permitted = async () => {
      if (this.stopped || !active()) return false;
      if (recursiveBase !== undefined) {
        const parts = key.split('/').filter(Boolean);
        const first = recursiveBase.split('/').filter(Boolean).length;
        for (let index = first; index < parts.length; index++) {
          if (
            (
              await fs.lstat(path.join(this.directory, ...parts.slice(0, index + 1)))
            ).isSymbolicLink()
          )
            return false;
        }
      }
      return !this.stopped && active();
    };
    if (!(await permitted())) return;
    const folder = await this.resolve(key);
    let entries: SpaceEntry[] = [],
      partial = false;
    const present = async (batch: SpaceEntry[]) => {
      if (!batch.length || !this.dependencies.attributes) return batch;
      const attributes = await this.dependencies.attributes(
        key,
        batch.map((entry) => entry.name),
      );
      if (
        attributes.length !== batch.length ||
        attributes.some((value) => !Number.isInteger(value))
      )
        throw failure('INVALID_ATTRIBUTES');
      if (attributes.includes(-2)) partial = true;
      return batch.flatMap((entry, index) =>
        attributes[index] < 0
          ? []
          : [
              {
                ...entry,
                hidden: (attributes[index] & 2) !== 0,
              },
            ],
      );
    };
    const directory = await fs.opendir(folder);
    for await (const item of directory) {
      if (this.stopped || !active()) return;
      const child = key ? key + '/' + item.name : item.name;
      if (!validSpaceKey(child)) continue;
      try {
        const file = path.join(folder, item.name);
        const stat = await fs.lstat(file, { bigint: true });
        const link = stat.isSymbolicLink();
        let isDirectory = stat.isDirectory(),
          navigable = isDirectory;
        if (link) {
          try {
            const target = await fs.realpath(file);
            isDirectory = (await fs.stat(file)).isDirectory();
            navigable = isDirectory && within(this.root, target);
          } catch (error) {
            if (!missing(error) && (error as NodeJS.ErrnoException).code !== 'ELOOP') throw error;
            navigable = false;
          }
        }
        entries.push({
          key: child,
          name: item.name,
          directory: isDirectory,
          link,
          navigable,
          media: isDirectory ? undefined : spaceMedia(item.name),
          bytes: Number(stat.size),
          modified: Number(stat.mtimeMs),
          generation: spaceFileSignature(stat),
        });
      } catch (error) {
        if (!missing(error)) {
          partial = true;
          this.dependencies.diagnostic?.(error);
        }
      }
      if (entries.length >= 128) {
        await this.resolve(key);
        if (!(await permitted())) return;
        const batch = await present(entries);
        if (!(await permitted())) return;
        yield { entries: batch, partial };
        entries = [];
      }
    }
    await this.resolve(key);
    if (await permitted()) {
      const batch = await present(entries);
      if (await permitted()) yield { entries: batch, partial };
    }
  }
  private scan(listing: Listing): Promise<SpaceFolderSnapshot> {
    if (listing.running) return listing.running;
    listing.running = Promise.resolve()
      .then(async () => {
        let observed: number;
        do {
          observed = listing.requested;
          const key = listing.value.key;
          listing.value = { ...listing.value, state: 'loading', revision: ++this.revision };
          this.emit('changed', key);
          let next: SpaceFolderSnapshot;
          try {
            const entries: SpaceEntry[] = [];
            let partial = false;
            for await (const batch of this.enumerate(key, () => observed === listing.requested)) {
              entries.push(...batch.entries);
              partial ||= batch.partial;
            }
            next = { key, revision: ++this.revision, state: 'ready', entries, partial };
          } catch (error) {
            this.dependencies.diagnostic?.(error);
            next = {
              ...listing.value,
              revision: ++this.revision,
              state: 'unavailable',
              error: (error as NodeJS.ErrnoException).code ?? 'EIO',
            };
          }
          if (this.stopped) break;
          if (observed === listing.requested) {
            listing.value = next;
            this.emit('changed', key);
          }
        } while (!this.stopped && observed !== listing.requested);
        return listing.value;
      })
      .finally(() => {
        listing.running = undefined;
      });
    return listing.running;
  }
  private ensureWatchers(): Promise<void> {
    if (this.watching) return this.watching;
    this.watching = (async () => {
      if (this.stopped) return;
      const desired = new Map<string, boolean>();
      try {
        await this.rootPath();
        desired.set(this.directory, true);
      } catch {
        /* The nearest parent observes reconnection. */
      }
      let ancestor = path.dirname(this.directory);
      for (;;) {
        try {
          if ((await fs.stat(ancestor)).isDirectory()) {
            desired.set(ancestor, false);
            break;
          }
        } catch (error) {
          if (!missing(error)) {
            this.dependencies.diagnostic?.(error);
            break;
          }
        }
        const parent = path.dirname(ancestor);
        if (parent === ancestor) break;
        ancestor = parent;
      }
      for (const [directory, watcher] of this.watchers)
        if (!desired.has(directory)) {
          watcher.close();
          this.watchers.delete(directory);
        }
      for (const [directory, recursive] of desired) {
        if (this.stopped || this.watchers.has(directory)) continue;
        try {
          const watcher = (this.dependencies.watch ?? watchDirectory)(
            directory,
            { recursive, ownerHandlesFailure: true },
            (_event, name) => {
              if (
                !recursive &&
                name &&
                !within(path.resolve(directory, name.toString()), this.directory)
              )
                return;
              const changed =
                recursive && name ? name.toString().split(path.sep).join('/') : undefined;
              void this.refresh(changed && validSpaceKey(changed) ? changed : undefined).catch(
                (error) => this.dependencies.diagnostic?.(error),
              );
            },
          );
          this.watchers.set(directory, watcher);
          watcher.on('error', (error) => {
            if (this.watchers.get(directory) !== watcher) return;
            watcher.close();
            this.watchers.delete(directory);
            this.dependencies.diagnostic?.(error);
            this.emit('invalidated');
            // No feature-specific retry timer. Native events, assistance, or refresh reconnect.
          });
          await watcher.ready;
        } catch (error) {
          this.dependencies.diagnostic?.(error);
        }
      }
    })().finally(() => {
      this.watching = undefined;
    });
    return this.watching;
  }
  close() {
    this.stopped = true;
    this.unregister?.();
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
    this.removeAllListeners();
  }
}
