import path from 'node:path';
import fs from 'node:fs/promises';
import { EventEmitter } from 'node:events';
import {
  spaceLocationContains,
  spaceLocationIdentity,
  validSpaceLocation,
  type SpacePathChange,
  type SpaceLocation,
} from '../../../shared/space';
import type { SpaceFiles } from './space-files';
import type { SpaceViewStateStore } from './space-view-state';
import type {
  SpaceClipboardState,
  SpaceNativeResult,
  SpaceNativeTransport,
  SpaceUndoState,
} from './space-native';

import type { SpaceSelection, SpaceOperation } from '../../../shared/space-page';
export type { SpaceSelection, SpaceOperation } from '../../../shared/space-page';
const failure = (code: string) => Object.assign(Error(code), { code });

export function validSpaceName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim().length !== 0 &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) &&
    !/[. ]$/.test(name) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
  );
}

/** Main owns accepted operations and their captured destinations across page changes. */
export class SpaceFileOperations extends EventEmitter {
  private running?: Promise<unknown>;
  private undoQuery?: Promise<SpaceUndoState>;
  private nativeBusy = false;
  private stopping = false;
  private preparing?: Promise<boolean>;
  private cancelRequested = false;
  constructor(
    private dependencies: {
      files: SpaceFiles;
      view: SpaceViewStateStore;
      native: SpaceNativeTransport;
      owner(): string;
      diagnostic(error: unknown): void;
    },
  ) {
    super();
  }
  get busy() {
    return !!this.running || this.nativeBusy;
  }
  get accepting() {
    return !this.stopping;
  }
  /** Includes inbound OLE drops which start inside the helper, not through execute(). */
  nativeEvent(message: { type?: string; [key: string]: unknown }) {
    if (message.type === 'busy') {
      this.nativeBusy = message.active === true;
      this.emit('changed');
    } else if (message.type === 'completed') {
      const transfer = message.transfer as { result?: SpaceNativeResult } | undefined;
      if (transfer?.result) this.completed(transfer.result);
      void this.dependencies.files.refresh().catch(this.dependencies.diagnostic);
    }
  }
  nativeClosed() {
    this.nativeBusy = false;
    this.emit('changed');
  }
  async clipboard(): Promise<SpaceClipboardState> {
    if (this.busy) throw failure('BUSY');
    await this.undoQuery?.catch(() => {});
    return this.dependencies.native.request('clipboard');
  }
  private async destination(key: unknown, write = true) {
    if (!validSpaceLocation(key)) throw failure('INVALID_PATH');
    const root = this.dependencies.files.root(key);
    const directory = await this.dependencies.files.resolve(key, true, write);
    if (!(await fs.stat(directory)).isDirectory()) throw failure('INVALID_PATH');
    if (this.dependencies.files.root(key).generation !== root.generation) throw failure('STALE');
    return { rootId: key.rootId, key: key.key, rootGeneration: root.generation };
  }
  private async selection(entries: SpaceSelection, empty = false, write = false) {
    if (
      (!empty && !entries.length) ||
      new Set(entries.map((entry) => spaceLocationIdentity(entry))).size !== entries.length
    )
      throw failure('INVALID_SELECTION');
    const generations = new Map(
      entries.map((entry) => [entry.rootId, this.dependencies.files.root(entry).generation]),
    );
    await Promise.all(entries.map((entry) => this.dependencies.files.verify(entry, write)));
    for (const entry of entries)
      if (this.dependencies.files.root(entry).generation !== generations.get(entry.rootId))
        throw failure('STALE');
    // A selected parent already owns its descendants, including hidden files.
    return entries
      .filter(
        (entry) => !entries.some((other) => other !== entry && spaceLocationContains(other, entry)),
      )
      .map((entry) => ({
        rootId: entry.rootId,
        key: entry.key,
        rootGeneration: generations.get(entry.rootId)!,
      }));
  }
  private run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.stopping) return Promise.reject(failure('STOPPING'));
    if (this.busy) return Promise.reject(failure('BUSY'));
    this.cancelRequested = false;
    // Defer work until running is set, including callbacks invoked by listeners.
    const pending = Promise.resolve(this.undoQuery)
      .catch(() => {})
      .then(operation);
    this.running = pending;
    this.emit('changed');
    return pending.finally(() => {
      if (this.running === pending) this.running = undefined;
      this.emit('changed');
    });
  }
  execute(input: SpaceOperation): Promise<unknown> {
    const request = structuredClone(input);
    const owner = this.dependencies.owner();
    return this.run(async () => {
      let args: Record<string, unknown> = { owner };
      if (request.command === 'paste')
        args.destination = await this.destination(request.destination);
      else {
        const files = await this.selection(
          request.selection,
          request.command === 'operation' && request.kind === 'new-folder',
          request.command === 'cut' ||
            (request.command === 'operation' &&
              ['move', 'rename', 'delete'].includes(request.kind)),
        );
        args.files = files;
        if (request.command === 'drag') {
          args.button = request.button;
          if (request.dragImage) args.dragImage = request.dragImage;
        }
        if (request.command === 'operation') {
          args.kind = request.kind;
          args.permanent = !!request.permanent;
          if (['copy', 'move', 'new-folder'].includes(request.kind)) {
            const destination = await this.destination(request.destination);
            if (files.some((key) => spaceLocationContains(key, destination)))
              throw failure('SELF_DESTINATION');
            args.destination = destination;
          }
          if (['rename', 'new-folder'].includes(request.kind)) {
            if (!validSpaceName(request.name)) throw failure('INVALID_NAME');
            args.name = request.name;
          }
        }
      }
      try {
        if (this.cancelRequested) return { hresult: 0, aborted: true, items: [] };
        if (request.command === 'drag') this.emit('dragging', true);
        const result = await this.dependencies.native.request<
          SpaceNativeResult | { result?: SpaceNativeResult }
        >(request.command, args);
        const operations = result && ('items' in result ? result : result.result);
        if (operations) this.completed(operations);
        return result;
      } finally {
        if (request.command === 'drag') this.emit('dragging', false);
        await this.dependencies.files.refresh();
      }
    });
  }
  undo(execute: boolean): Promise<SpaceUndoState> {
    const owner = this.dependencies.owner();
    const read = async () => {
      if (execute && this.cancelRequested) return { available: false, title: '' };
      const state = await this.dependencies.native.request<SpaceUndoState>(
        execute ? 'undo' : 'undo-state',
        { owner },
      );
      if (execute) await this.dependencies.files.refresh();
      return state;
    };
    if (execute) return this.run(read);
    if (this.stopping) return Promise.reject(failure('STOPPING'));
    if (this.busy) return Promise.reject(failure('BUSY'));
    if (this.undoQuery) return this.undoQuery;
    // Share the Shell read without disabling the page. Accepted mutations wait
    // for it, so the helper still receives one operation at a time.
    const query = Promise.resolve()
      .then(read)
      .finally(() => {
        if (this.undoQuery === query) this.undoQuery = undefined;
      });
    this.undoQuery = query;
    return query;
  }
  async open(entry: SpaceSelection[number], launch: (file: string) => Promise<void>) {
    if (this.stopping) throw failure('STOPPING');
    if (this.busy) throw failure('BUSY');
    await this.dependencies.files.verify(entry);
    const file = await this.dependencies.files.resolve(entry);
    if (this.stopping) throw failure('STOPPING');
    if (this.busy) throw failure('BUSY');
    // Opening an associated application is not a file mutation. Its chooser
    // may remain open indefinitely without blocking copy/paste or shutdown.
    await launch(file);
  }
  completed(result: SpaceNativeResult) {
    const changes: SpacePathChange[] = [];
    const key = (absolute: string | null): SpaceLocation | undefined => {
      const location = absolute ? this.dependencies.files.locate(absolute) : undefined;
      return location?.key ? location : undefined;
    };
    for (const item of result.items) {
      if (!item.completed || item.hresult < 0) continue;
      const before = key(item.source),
        after = key(item.destination);
      if (before === undefined && after === undefined) continue;
      changes.push({
        before,
        after,
        directory: item.directory,
        operation: item.kind === 'new-folder' ? 'create' : item.kind,
      });
    }
    try {
      this.dependencies.view.apply(changes);
    } catch (error) {
      this.dependencies.diagnostic(error);
    }
    this.emit('completed', { changes, result });
  }
  async cancel() {
    if (this.busy) {
      this.cancelRequested = true;
      await this.dependencies.native.request('cancel');
    }
  }
  private async idle() {
    await this.undoQuery?.catch(() => {});
    await this.running?.catch(() => {});
    if (this.nativeBusy)
      await new Promise<void>((resolve) => {
        const changed = () => {
          if (!this.nativeBusy) {
            this.off('changed', changed);
            resolve();
          }
        };
        this.on('changed', changed);
        changed();
      });
  }
  prepareStop(choose: () => Promise<'wait' | 'cancel' | 'stay'>): Promise<boolean> {
    if (this.preparing) return this.preparing;
    if (this.stopping) return Promise.resolve(true);
    this.stopping = true;
    this.preparing = Promise.resolve().then(async () => {
      try {
        if (this.busy) {
          const choice = await choose();
          if (choice === 'stay') {
            this.stopping = false;
            return false;
          }
          if (choice === 'cancel') await this.cancel();
        }
        await this.idle();
        return true;
      } catch (error) {
        this.stopping = false;
        throw error;
      } finally {
        this.preparing = undefined;
      }
    });
    return this.preparing;
  }
  resume() {
    this.stopping = false;
  }
  async close() {
    this.stopping = true;
    await this.idle();
    await this.dependencies.native.close();
  }
}
