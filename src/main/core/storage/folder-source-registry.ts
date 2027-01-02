import path from 'node:path';
import fs from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import {
  parseFolderSources,
  sameFolderSource,
  type FolderSource,
  type FolderSourceAccess,
  type FolderSourceOptions,
  type FolderSourceSnapshot,
  type SpaceFolderSettings,
} from '../../../shared/folder-sources';
import {
  folderSourceNameValidation,
  folderSourcePathValidation,
  validFolderSourceName,
} from '../../../shared/folder-source-validation';
import { inputValidationMessage } from '../../../shared/input-validation';
import { OperationIssueError } from '../../../shared/operation-issue';
import { standardSpaceRoot } from '../../../shared/space';
import { SettingsConflictError } from '../settings/settings';
import { watchDirectory } from '../../platform/directory-watch';
import type { DirectoryWatcher } from '../../platform/contracts';
import type { FileWatchAssistance } from './file-watch-assistance';

export const folderContains = (root: string, candidate: string) => {
  const relative = path.relative(
    path.resolve(root).toLowerCase(),
    path.resolve(candidate).toLowerCase(),
  );
  return (
    !relative ||
    (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
  );
};
export const folderOverlaps = (a: string, b: string) =>
  folderContains(a, b) || folderContains(b, a);
export const folderDisconnected = (error: unknown) =>
  [
    'ENOENT',
    'ENOTDIR',
    'ENODEV',
    'ENXIO',
    'ENETDOWN',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'ECONNRESET',
    'EIO',
  ].includes((error as NodeJS.ErrnoException).code ?? '');
const failure = (code: string) => Object.assign(Error(code), { code });
const issue = (field: string, message: string, kind: 'validation' | 'conflict' = 'validation') =>
  new OperationIssueError({ field, message, kind });
interface Connection {
  source: FolderSource;
  state: FolderSourceSnapshot['state'];
  generation: string;
  real?: string;
  pending?: Promise<void>;
  requested: number;
  watchers: Map<string, DirectoryWatcher>;
  detach?: () => void;
}

/** Host-owned registrations and connections. Consumers supply their protected directories. */
export class FolderSourceRegistry extends EventEmitter {
  private connections = new Map<string, Connection>();
  private stopped = false;
  private configuredStandard?: SpaceFolderSettings['standardFolder'];
  constructor(
    private store: {
      readSpaceFolders(): SpaceFolderSettings;
      saveSpaceFolders(next: SpaceFolderSettings, previous: SpaceFolderSettings): void;
    },
    private options: {
      protectedPaths(): string[];
      writable(): void;
      assistance?: FileWatchAssistance;
      watch?: typeof watchDirectory;
      diagnostic?(error: unknown): void;
    },
  ) {
    super();
  }
  records() {
    return this.store.readSpaceFolders().folderSources;
  }
  standardFolder() {
    return this.configuredStandard;
  }
  /** Trusted host/helper catalog, never a renderer-provided authorization list. */
  nativeState() {
    return {
      protectedPaths: this.options.protectedPaths(),
      sources: this.snapshots().map((source) => ({
        ...source,
        canonical: this.connections.get(source.id)?.real,
      })),
    };
  }
  snapshots(): FolderSourceSnapshot[] {
    return [...this.connections.values()].map(({ source, state, generation }) => ({
      ...structuredClone(source),
      state,
      generation,
    }));
  }
  private live(connection: Connection) {
    return !this.stopped && this.connections.get(connection.source.id) === connection;
  }
  private closeConnection(connection: Connection) {
    connection.requested++;
    connection.detach?.();
    for (const watcher of connection.watchers.values()) watcher.close();
    connection.watchers.clear();
  }
  configure() {
    if (this.stopped) return;
    const { folderSources: sources, standardFolder } = this.store.readSpaceFolders();
    let changed = JSON.stringify(this.configuredStandard) !== JSON.stringify(standardFolder);
    this.configuredStandard = standardFolder;
    for (const [id, connection] of this.connections) {
      const source = sources.find((source) => source.id === id);
      if (!source || source.path !== connection.source.path) {
        this.closeConnection(connection);
        this.connections.delete(id);
        changed = true;
      }
    }
    for (const source of sources) {
      let connection = this.connections.get(source.id);
      if (connection) {
        if (!sameFolderSource(connection.source, source)) {
          if (
            connection.source.access !== source.access ||
            connection.source.showInTree !== source.showInTree
          )
            connection.generation = randomUUID();
          connection.source = structuredClone(source);
          changed = true;
        }
      } else {
        connection = {
          source: structuredClone(source),
          state: 'loading',
          generation: randomUUID(),
          requested: 0,
          watchers: new Map(),
        };
        this.connections.set(source.id, connection);
        changed = true;
        connection.detach = this.options.assistance?.register(
          'folder-source:' + source.id,
          async ({ signal }) => {
            if (!signal.aborted) await this.refresh(source.id);
          },
        );
        void this.connect(connection);
      }
    }
    const connectedIds = [...this.connections.keys()];
    if (sources.some((source, index) => source.id !== connectedIds[index])) {
      this.connections = new Map(sources.map(({ id }) => [id, this.connections.get(id)!]));
      changed = true;
    }
    if (changed) {
      this.emit('configured');
      this.emit('changed');
    }
  }
  private async checkOverlap(directory: string, id?: string, actual?: string) {
    const others = this.records().filter((source) => source.id !== id);
    const protectedPaths = this.options.protectedPaths();
    if (
      [...protectedPaths, ...others.map((source) => source.path)].some((other) =>
        folderOverlaps(directory, other),
      )
    )
      throw failure('OVERLAP');
    if (!actual) return;
    const known = [...this.connections.values()]
      .filter((other) => other.source.id !== id && other.real)
      .map((other) => other.real!);
    for (const protectedPath of protectedPaths) {
      try {
        known.push(await fs.realpath(protectedPath));
      } catch (error) {
        if (!folderDisconnected(error)) throw error;
      }
    }
    if (
      [...known, ...protectedPaths, ...others.map((source) => source.path)].some((other) =>
        folderOverlaps(actual, other),
      )
    )
      throw failure('OVERLAP');
  }
  private connect(connection: Connection): Promise<void> {
    connection.requested++;
    if (connection.pending) return connection.pending;
    connection.pending = (async () => {
      let observed: number;
      do {
        observed = connection.requested;
        let state: FolderSourceSnapshot['state'] = 'ready',
          actual: string | undefined;
        try {
          actual = await fs.realpath(connection.source.path);
          if (!(await fs.stat(actual)).isDirectory()) throw failure('ENOTDIR');
          await this.checkOverlap(connection.source.path, connection.source.id, actual);
        } catch (error) {
          state = folderDisconnected(error) ? 'disconnected' : 'unavailable';
          this.options.diagnostic?.(error);
        }
        if (!this.live(connection)) return;
        if (observed !== connection.requested) continue;
        if (connection.state !== state || connection.real !== actual) {
          connection.state = state;
          connection.real = actual;
          connection.generation = randomUUID();
          this.emit('changed', connection.source.id);
        }
        // A newly resolved alias invalidates both sides, regardless of connection order.
        if (actual)
          for (const other of this.connections.values()) {
            if (other !== connection && other.real && folderOverlaps(actual, other.real)) {
              for (const item of [connection, other])
                if (item.state !== 'unavailable') {
                  item.state = 'unavailable';
                  item.generation = randomUUID();
                  this.emit('changed', item.source.id);
                }
            }
          }
        await this.watch(connection);
      } while (this.live(connection) && observed !== connection.requested);
    })().finally(() => {
      connection.pending = undefined;
    });
    return connection.pending;
  }
  private async watch(connection: Connection) {
    const desired = new Set<string>();
    if (connection.state === 'ready') desired.add(connection.source.path);
    let parent = path.dirname(connection.source.path);
    for (;;) {
      try {
        if ((await fs.stat(parent)).isDirectory()) {
          desired.add(parent);
          break;
        }
      } catch (error) {
        if (!folderDisconnected(error)) break;
      }
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
    if (!this.live(connection)) return;
    for (const [directory, watcher] of connection.watchers)
      if (!desired.has(directory)) {
        watcher.close();
        connection.watchers.delete(directory);
      }
    for (const directory of desired) {
      if (connection.watchers.has(directory)) continue;
      try {
        const watcher = (this.options.watch ?? watchDirectory)(
          directory,
          { recursive: false, ownerHandlesFailure: true },
          (_event, name) => {
            if (
              directory !== connection.source.path &&
              name &&
              !folderContains(path.resolve(directory, name.toString()), connection.source.path)
            )
              return;
            void this.connect(connection);
          },
        );
        connection.watchers.set(directory, watcher);
        watcher.on('error', (error) => {
          if (connection.watchers.get(directory) !== watcher) return;
          watcher.close();
          connection.watchers.delete(directory);
          this.options.diagnostic?.(error);
        });
      } catch (error) {
        this.options.diagnostic?.(error);
      }
    }
  }
  async refresh(id?: string) {
    if (id) {
      const connection = this.connections.get(id);
      if (connection) await this.connect(connection);
    } else for (const connection of this.connections.values()) void this.connect(connection);
  }
  async resolve(id: string, generation?: string, write = false) {
    const connection = this.connections.get(id);
    if (!connection) throw failure('STALE');
    if (connection.state === 'loading') await connection.pending;
    if (!this.live(connection) || (generation && connection.generation !== generation))
      throw failure('STALE');
    if (connection.state !== 'ready')
      throw failure(connection.state === 'disconnected' ? 'DISCONNECTED' : 'BOUNDARY');
    if (write && connection.source.access !== 'read-write') throw failure('READ_ONLY');
    const before = connection.generation;
    const actual = await fs.realpath(connection.source.path);
    if (!this.live(connection) || before !== connection.generation) throw failure('STALE');
    if (actual.toLowerCase() !== connection.real?.toLowerCase()) {
      void this.connect(connection);
      throw failure('BOUNDARY');
    }
    return { ...structuredClone(connection.source), generation: before, real: actual };
  }
  async add(
    name: string,
    input: string,
    access: FolderSourceAccess = 'read-only',
    showInTree = true,
  ) {
    this.options.writable();
    const pathMessage = inputValidationMessage(
      typeof input === 'string' ? input : '',
      folderSourcePathValidation(),
    );
    if (pathMessage) throw issue('sourcePath', pathMessage);
    const nameMessage =
      typeof name === 'string'
        ? inputValidationMessage(name, folderSourceNameValidation(true))
        : hostText('folderSources.invalidName');
    if (nameMessage) throw issue('sourceName', nameMessage);
    const directory = path.resolve(input.trim()),
      previous = this.store.readSpaceFolders();
    try {
      await this.checkOverlap(directory);
      const actual = await fs.realpath(directory);
      if (!(await fs.stat(actual)).isDirectory()) throw failure('ENOTDIR');
      await this.checkOverlap(directory, undefined, actual);
    } catch (error) {
      const overlap = (error as NodeJS.ErrnoException).code === 'OVERLAP';
      throw issue(
        'sourcePath',
        hostText(overlap ? 'folderSources.overlap' : 'folderSources.unavailable'),
        overlap ? 'conflict' : 'validation',
      );
    }
    const source = {
      id: randomUUID(),
      name: name.trim() || path.basename(directory) || directory,
      path: directory,
      access,
      showInTree,
    };
    this.save(
      { ...previous, folderSources: parseFolderSources([...previous.folderSources, source]) },
      previous,
      'sourcePath',
    );
    return source;
  }
  update(source: FolderSource, values: FolderSourceOptions) {
    this.options.writable();
    if (!validFolderSourceName(values.name))
      throw issue('sourceName', hostText('folderSources.invalidName'));
    const previous = this.store.readSpaceFolders();
    if (!previous.folderSources.some((candidate) => sameFolderSource(candidate, source)))
      throw issue('sourceName', hostText('folderSources.changed'), 'conflict');
    this.save(
      {
        ...previous,
        folderSources: parseFolderSources(
          previous.folderSources.map((candidate) =>
            candidate.id === source.id
              ? { ...candidate, name: values.name.trim(), access: values.access, showInTree: values.showInTree }
              : candidate,
          ),
        ),
      },
      previous,
      'sourceName',
    );
  }
  updateStandard(source: FolderSource, current: FolderSource, values: FolderSourceOptions) {
    const previous = this.store.readSpaceFolders();
    if (!sameFolderSource(source, current))
      throw issue('sourceName', hostText('folderSources.changed'), 'conflict');
    if (!validFolderSourceName(values.name))
      throw issue('sourceName', hostText('folderSources.invalidName'));
    const name = values.name.trim();
    this.save(
      {
        ...previous,
        standardFolder: {
          name: name === current.name ? previous.standardFolder?.name : name,
          access: values.access,
          showInTree: values.showInTree,
          index: previous.standardFolder?.index ?? 0,
        },
      },
      previous,
      'sourceName',
    );
  }
  reorder(order: string[], expected: string[]) {
    const previous = this.store.readSpaceFolders();
    const byId = new Map(previous.folderSources.map((source) => [source.id, source]));
    const current = [...byId.keys()];
    current.splice(previous.standardFolder?.index ?? 0, 0, standardSpaceRoot);
    if (
      !Array.isArray(expected) ||
      expected.length !== current.length ||
      current.some((id, index) => id !== expected[index])
    )
      throw issue('order', hostText('folderSources.changed'), 'conflict');
    if (
      !Array.isArray(order) ||
      order.length !== current.length ||
      new Set(order).size !== current.length ||
      !order.every((id) => id === standardSpaceRoot || byId.has(id))
    )
      throw issue('order', hostText('folderSources.invalid'));
    this.save(
      {
        folderSources: order.flatMap((id) => id === standardSpaceRoot ? [] : [byId.get(id)!]),
        standardFolder: {
          access: 'read-write',
          showInTree: true,
          ...previous.standardFolder,
          index: order.indexOf(standardSpaceRoot),
        },
      },
      previous,
      'order',
    );
  }
  remove(source: FolderSource) {
    this.options.writable();
    const previous = this.store.readSpaceFolders();
    const index = previous.folderSources.findIndex((candidate) => sameFolderSource(candidate, source));
    if (index < 0)
      throw issue('sourceName', hostText('folderSources.changed'), 'conflict');
    const standard = previous.standardFolder;
    this.save(
      {
        folderSources: previous.folderSources.filter((candidate) => candidate.id !== source.id),
        standardFolder: standard && {
          ...standard,
          index: index < standard.index ? standard.index - 1 : standard.index,
        },
      },
      previous,
      'sourceName',
    );
  }
  private save(next: SpaceFolderSettings, previous: SpaceFolderSettings, field: string) {
    this.options.writable();
    try {
      this.store.saveSpaceFolders(next, previous);
    } catch (error) {
      if (error instanceof SettingsConflictError) throw issue(field, error.message, 'conflict');
      throw error;
    }
    this.configure();
  }
  close() {
    this.stopped = true;
    for (const connection of this.connections.values()) this.closeConnection(connection);
    this.connections.clear();
    this.removeAllListeners();
  }
}
