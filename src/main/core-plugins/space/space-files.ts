import path from 'node:path';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import type { FolderSourceSnapshot } from '../../../shared/folder-sources';
import {
  standardSpaceRoot,
  validSpaceLocation,
  validSpaceKey,
  type SpaceEntry,
  type SpaceFolderSnapshot,
  type SpaceLocation,
  type SpaceRootSnapshot,
} from '../../../shared/space';
import {
  SpaceDirectory,
  type SpaceDirectoryEntry,
  type SpaceDirectorySnapshot,
} from './space-directory';
import { SpaceRecursiveListing } from './space-recursive';
import type { FolderSourceRegistry } from '../../core/storage/folder-source-registry';
import type { FileWatchAssistance } from '../../core/storage/file-watch-assistance';
import type { watchDirectory } from '../../platform/directory-watch';

const emptyPageEntries: SpaceEntry[] = [];
const failure = (code: string) => Object.assign(Error(code), { code });
type Directory = { files: SpaceDirectory; generation: string; start?: Promise<void> };
/** Root identity belongs here; a slow external directory never gates another root. */
export class SpaceFiles extends EventEmitter {
  readonly directory: string;
  private directories = new Map<string, Directory>();
  private projections = new WeakMap<SpaceDirectorySnapshot, SpaceFolderSnapshot>();
  private locatedEntries = new WeakMap<SpaceDirectoryEntry, SpaceEntry>();
  private standardGeneration = randomUUID();
  private standardPolicy: string;
  private stopped = false;
  private writers = new Set<object>();
  private listingConsumers?: Set<() => readonly SpaceLocation[]>;
  /** Include every window's current folder and tree, not just the foreground window. */
  retainListings(locations: () => readonly SpaceLocation[]) {
    const consumers = (this.listingConsumers ??= new Set());
    consumers.add(locations);
    return () => consumers.delete(locations);
  }
  setOperationBusy(owner: object, busy: boolean) {
    if (busy) this.writers.add(owner);
    else this.writers.delete(owner);
  }
  get operationBusy() { return this.writers.size > 0; }
  private revision = 0;
  private standardState: SpaceRootSnapshot['state'] = 'loading';
  private recursive = new Map<string, {
    rootId: string;
    owners: Set<string>;
    generation: string;
    showHidden: boolean;
    includeDirectories: boolean;
    listing: SpaceRecursiveListing;
  }>();
  constructor(
    directory: string,
    private options: {
      registry?: FolderSourceRegistry;
      assistance?: FileWatchAssistance;
      diagnostic?(error: unknown): void;
      watch?: typeof watchDirectory;
      attributes?(folder: SpaceLocation, names: string[]): Promise<number[]>;
    } = {},
  ) {
    super();
    // Every open Space window subscribes to the same file catalogue.
    this.setMaxListeners(0);
    this.directory = path.resolve(directory);
    this.standardPolicy = this.standardPolicyKey();
    options.registry?.on('changed', this.configured);
  }
  standardRoot(): FolderSourceSnapshot {
    const saved = this.options.registry?.standardFolder();
    return {
      id: standardSpaceRoot,
      name: saved?.name ?? hostText('space.title'),
      path: this.directory,
      access: saved?.access ?? 'read-write',
      showInTree: saved?.showInTree ?? true,
      state: this.standardState,
      generation: this.standardGeneration,
    };
  }
  private standardPolicyKey() {
    const { access, showInTree } = this.standardRoot();
    return JSON.stringify([access, showInTree]);
  }
  folderSources(): FolderSourceSnapshot[] {
    const { registry } = this.options;
    const rows = registry?.snapshots() ?? [];
    rows.splice(registry?.standardFolder()?.index ?? 0, 0, this.standardRoot());
    return rows;
  }
  roots(): SpaceRootSnapshot[] {
    return this.folderSources().filter((source) => source.showInTree);
  }
  fallbackRoot(id: string) {
    const sources = this.folderSources();
    const pivot = sources.findIndex((source) => source.id === id) + 1;
    const visible = [...sources.slice(pivot), ...sources.slice(0, pivot)]
      .filter((source) => source.showInTree);
    return visible.find((source) => source.state === 'ready') ?? visible[0];
  }
  root(location: SpaceLocation) {
    if (!validSpaceLocation(location)) throw failure('INVALID_PATH');
    const root = this.roots().find((root) => root.id === location.rootId);
    if (!root) throw failure('STALE');
    return root;
  }
  hasRoot(id: string) {
    return this.roots().some((root) => root.id === id);
  }
  canWrite(location: SpaceLocation) {
    const root = this.roots().find((root) => root.id === location.rootId);
    return !!root && root.state === 'ready' && root.access === 'read-write';
  }
  absolute(location: SpaceLocation) {
    return path.join(this.root(location).path, ...location.key.split('/'));
  }
  locate(absolute: string): SpaceLocation | undefined {
    const canonical = new Map(
      (this.options.registry?.nativeState().sources ?? []).map((source) => [
        source.id,
        source.canonical,
      ]),
    );
    for (const root of this.roots()) {
      for (const directory of [
        root.path,
        canonical.get(root.id),
        this.directories.get(root.id)?.files.actualRoot,
      ]) {
        if (!directory) continue;
        const key = path.relative(directory, absolute).split(path.sep).join('/');
        if (validSpaceKey(key)) return { rootId: root.id, key };
      }
    }
  }
  private configured = () => {
    const policy = this.standardPolicyKey();
    if (policy !== this.standardPolicy) {
      this.standardPolicy = policy;
      this.standardGeneration = randomUUID();
    }
    const roots = this.roots();
    const standard = this.standardRoot();
    for (const [id, directory] of this.directories) {
      const root = id === standardSpaceRoot ? standard : roots.find((root) => root.id === id);
      if (!root || root.generation !== directory.generation) {
        directory.files.close();
        this.directories.delete(id);
      }
    }
    for (const [id, scan] of this.recursive) {
      if (!roots.some((root) => root.id === scan.rootId && root.state === 'ready' && root.generation === scan.generation))
        this.stopScan(id);
    }
    this.revision++;
    this.emit('roots');
    this.emit('changed');
  };
  private instance(root: SpaceRootSnapshot): Directory {
    let directory = this.directories.get(root.id);
    if (!directory) {
      const files = new SpaceDirectory(root.path, {
        assistance: this.options.assistance,
        retainedFolders: () => this.listingConsumers && [...this.listingConsumers].flatMap(
          (locations) => locations().filter((location) => location.rootId === root.id).map((location) => location.key),
        ),
        watch: this.options.watch,
        diagnostic: this.options.diagnostic,
        attributes:
          this.options.attributes &&
          ((key, names) => this.options.attributes!({ rootId: root.id, key }, names)),
        external: root.id !== standardSpaceRoot,
        validateRoot:
          root.id === standardSpaceRoot
            ? undefined
            : () => this.options.registry!.resolve(root.id, root.generation),
      });
      directory = { files, generation: root.generation };
      this.directories.set(root.id, directory);
      files.on('changed', (key: string) => {
        if (!this.stopped && this.directories.get(root.id)?.files === files)
          this.emit('changed', { rootId: root.id, key });
      });
      files.on('invalidated', (key?: string) => {
        for (const scan of this.recursive.values())
          if (scan.rootId === root.id && scan.generation === root.generation) scan.listing.invalidate(key);
      });
    }
    return directory;
  }
  private async started(root: SpaceRootSnapshot) {
    const directory = this.instance(root);
    directory.start ??= directory.files.start().catch((error) => {
      directory.start = undefined;
      throw error;
    });
    await directory.start;
    if (this.stopped || this.directories.get(root.id) !== directory) throw failure('STALE');
    return directory.files;
  }
  async start() {
    const root = this.standardRoot();
    await this.started(root);
    if (this.standardState !== 'ready') {
      this.standardState = 'ready';
      this.emit('roots');
    }
  }
  async resolve(location: SpaceLocation, follow = true, write = false) {
    const root = this.root(location);
    if (write && root.access !== 'read-write') throw failure('READ_ONLY');
    if (root.id !== standardSpaceRoot)
      await this.options.registry!.resolve(root.id, root.generation, write);
    const files = await this.started(root);
    const result = await files.resolve(location.key, follow);
    if (this.root(location).generation !== root.generation) throw failure('STALE');
    return result;
  }
  async verify(
    entry: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>,
    write = false,
    handle?: import('node:fs/promises').FileHandle,
  ) {
    const root = this.root(entry);
    if (!entry.key) throw failure('ROOT_PROTECTED');
    if (!entry.generation.startsWith(root.generation + '|')) throw failure('STALE');
    await this.resolve(entry, false, write);
    const result = await this.instance(root).files.verify(
      { key: entry.key, generation: entry.generation.slice(root.generation.length + 1) },
      handle,
    );
    if (this.root(entry).generation !== root.generation) throw failure('STALE');
    return result;
  }
  /** Read-only recovery may follow newer contents of the same filesystem object. */
  async revalidateRead(entry: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>) {
    const root = this.root(entry);
    if (!entry.generation.startsWith(root.generation + '|')) throw failure('STALE');
    await this.resolve(entry, false);
    await (await this.started(root)).refresh(entry.key);
    const folder = { rootId: entry.rootId, key: entry.key.split('/').slice(0, -1).join('/') };
    const current = (await this.list(folder)).entries.find((item) => item.key === entry.key);
    const identity = (generation: string) => {
      const [root, stat] = generation.split('|');
      const [device, inode] = (stat ?? '').split(':');
      return root && device && inode && inode !== '0' ? `${root}|${device}:${inode}` : undefined;
    };
    if (
      !current ||
      !identity(entry.generation) ||
      identity(current.generation) !== identity(entry.generation)
    )
      throw failure('STALE');
    await this.verify(current);
    return current;
  }
  async nearestFolder(location: SpaceLocation): Promise<SpaceLocation> {
    const root = this.root(location);
    // A disconnected root is a retained location, not an absent child folder.
    if (root.id !== standardSpaceRoot && root.state !== 'ready') return { ...location };
    try {
      const files = await this.started(root);
      return { rootId: root.id, key: await files.nearestFolder(location.key) };
    } catch (error) {
      if (root.id !== standardSpaceRoot) {
        try {
          await this.options.registry!.resolve(root.id, root.generation);
        } catch {
          void this.options.registry?.refresh(root.id);
          return { ...location };
        }
      }
      throw error;
    }
  }
  private project(
    root: SpaceRootSnapshot,
    snapshot: ReturnType<SpaceDirectory['snapshot']>,
  ): SpaceFolderSnapshot | undefined {
    if (!snapshot) return;
    let value = this.projections.get(snapshot);
    if (!value) {
      // Each directory and its entry objects belong to one root generation.
      const entries = snapshot.entries.map((entry) => {
        let located = this.locatedEntries.get(entry);
        if (!located) {
          located = {
            ...entry,
            rootId: root.id,
            fileRevision: entry.generation,
            generation: root.generation + '|' + entry.generation,
          };
          this.locatedEntries.set(entry, located);
        }
        return located;
      });
      value = { ...snapshot, rootId: root.id, entries };
      this.projections.set(snapshot, value);
    }
    return value;
  }
  snapshot(location: SpaceLocation): SpaceFolderSnapshot | undefined {
    const value = this.pageSnapshot(location);
    return value && structuredClone(value);
  }
  pageSnapshot(location: SpaceLocation, recursive = false, owner = ''): SpaceFolderSnapshot | undefined {
    const root = this.root(location);
    if (root.state !== 'ready' && root.id !== standardSpaceRoot)
      return {
        ...location,
        entries: emptyPageEntries,
        revision: this.revision,
        state: root.state === 'loading' ? 'loading' : 'unavailable',
        error: root.state === 'disconnected' ? 'DISCONNECTED' : 'BOUNDARY',
      };
    if (recursive) {
      const current = [...this.recursive.values()].find((scan) => scan.rootId === root.id && scan.listing.key === location.key && scan.owners.has(owner));
      if (
        current?.generation === root.generation &&
        current.listing.key === location.key
      )
        return this.project(root, current.listing.currentSnapshot());
      return;
    }
    return this.project(root, this.directories.get(root.id)?.files.currentSnapshot(location.key));
  }
  async list(location: SpaceLocation): Promise<SpaceFolderSnapshot> {
    const root = this.root(location);
    if (root.state !== 'ready' && root.id !== standardSpaceRoot) return this.snapshot(location)!;
    const files = await this.started(root);
    const snapshot = await files.list(location.key);
    if (this.root(location).generation !== root.generation) throw failure('STALE');
    return this.project(root, snapshot)!;
  }
  private stopScan(id: string) {
    this.recursive.get(id)?.listing.close();
    this.recursive.delete(id);
  }
  /** Identical searches share a listing until the last page releases it. */
  descendants(locations: readonly SpaceLocation[] = [], showHidden = false, includeDirectories = false, owner = '') {
    const requested = new Set<string>();
    for (const location of locations) {
      const root = this.roots().find((entry) => entry.id === location.rootId);
      if (root?.state !== 'ready') continue;
      const key = JSON.stringify([root.id, root.generation, location.key, showHidden, includeDirectories]);
      requested.add(key);
      const existing = this.recursive.get(key);
      if (existing) existing.owners.add(owner);
      else this.startScan(key, owner, root, location, showHidden, includeDirectories);
    }
    for (const [key, scan] of this.recursive) {
      if (!requested.has(key)) scan.owners.delete(owner);
      if (!scan.owners.size) this.stopScan(key);
    }
  }
  private startScan(key: string, owner: string, root: SpaceRootSnapshot, location: SpaceLocation, showHidden: boolean, includeDirectories: boolean) {
    const directory = this.directories.get(root.id);
    const direct =
      directory?.generation === root.generation
        ? directory.files.currentSnapshot(location.key)
        : undefined;
    const listing = new SpaceRecursiveListing(
      location.key,
      {
        read: (key, active) => this.enumerate(root, key, active, location.key),
        diagnostic: this.options.diagnostic,
        showHidden,
        includeDirectories,
      },
      direct,
    );
    this.recursive.set(key, { rootId: root.id, owners: new Set([owner]), generation: root.generation, showHidden, includeDirectories, listing });
    listing.on('changed', () => {
      if (this.recursive.get(key)?.listing !== listing || this.stopped) return;
      this.emit('changed', location);
      if (root.id !== standardSpaceRoot && listing.state === 'unavailable')
        void this.options.registry?.refresh(root.id);
    });
    listing.invalidate();
  }
  private async *enumerate(
    root: SpaceRootSnapshot,
    key: string,
    active: () => boolean,
    base: string,
  ) {
    const files = await this.started(root);
    if (!active()) return;
    yield* files.enumerate(key, active, base);
  }
  descendantSnapshot(location: SpaceLocation): SpaceFolderSnapshot | undefined {
    const value = this.pageSnapshot(location, true);
    return value && structuredClone(value);
  }
  async refresh(location?: SpaceLocation) {
    this.revision++;
    if (location?.rootId !== standardSpaceRoot)
      await this.options.registry?.refresh(location?.rootId);
    const jobs = [...this.directories.entries()]
      .filter(([id]) => !location || id === location.rootId)
      .map(async ([id, directory]) => {
        await directory.files.refresh();
        this.emit('changed', { rootId: id, key: '' });
      });
    if (location) await Promise.all(jobs);
    else for (const job of jobs) void job.catch(this.options.diagnostic ?? (() => {}));
  }
  async refreshEntry(location: SpaceLocation) {
    await (await this.started(this.root(location))).refresh(location.key);
  }
  close() {
    this.stopped = true;
    for (const key of this.recursive.keys()) this.stopScan(key);
    this.options.registry?.off('changed', this.configured);
    for (const directory of this.directories.values()) directory.files.close();
    this.directories.clear();
    this.listingConsumers?.clear();
    this.removeAllListeners();
  }
}
