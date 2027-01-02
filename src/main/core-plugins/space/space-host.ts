import type { FolderSourceRegistry } from '../../core/storage/folder-source-registry';
import { spaceLocationId, validSpaceLocation, type SpaceLocation, type SpacePathChange } from '../../../shared/space';
import { app, type BrowserWindow, screen, dialog, shell, clipboard, ClipboardItem } from 'electron';
import { nativeServicePaths } from '../../platform/paths';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import type { SpaceDropLayout, SpacePageRequest } from '../../../shared/space-page';
import type { FileWatchAssistance } from '../../core/storage/file-watch-assistance';
import { decodeRegisteredImageFile } from '../../core/media/image-file-decoder';
import { spaceImageOptions } from '../../core/media/image-file';
import { SpaceFiles } from './space-files';
import type { SpaceViewStateStore } from './space-view-state';
import { SpaceFileOperations } from './space-file-operations';
import { SpaceNativeBridge } from './space-native';
import { SpacePageSession, SpacePageState } from './space-page';
import { showSpaceImages } from './space-image-window';
import { SpaceMedia } from './space-media';
import type { SpaceGenerationPanel } from '../generation-ai/generation-jobs';
import type { ExtensionDefinition } from '../space-extensions/registry';

/** Window-independent file operations with one private helper and one data root. */
export class SpaceHost {
  readonly files: SpaceFiles;
  readonly operations: SpaceFileOperations;
  private native: SpaceNativeBridge;
  private state = new SpacePageState();
  private page?: SpacePageSession;
  private peerDrag?: string;
  private media: SpaceMedia;
  private detach: (() => void)[] = [];
  private releaseInteraction?: () => void;
  constructor(
    private options: {
      directory: string;
      kvCache: import('../../core/storage/kv-cache').KvCache;
      registry: FolderSourceRegistry;
      management?: import('./space-management-session').SpaceManagementHost;
      view: SpaceViewStateStore;
      sharedView?: SpaceViewStateStore;
      files?: SpaceFiles;
      openWindow?(id: string, folder: SpaceLocation): Promise<void>;
      window: BrowserWindow;
      assistance: FileWatchAssistance;
      dark(): boolean;
      changed(): void;
      diagnostic(error: unknown): void;
      blockInteraction(): () => void;
      generation?: SpaceGenerationPanel;
      extensions: readonly ExtensionDefinition[];
    },
  ) {
    this.files = options.files ?? new SpaceFiles(options.directory, {
      registry: options.registry,
      assistance: options.assistance,
      diagnostic: options.diagnostic,
      attributes: async (folder, names) => {
        const generation = this.files.root(folder).generation;
        const result = await this.native.request<number[]>('file-attributes', {
          folder: { ...folder, rootGeneration: generation },
          names,
        });
        if (this.files.root(folder).generation !== generation)
          throw Object.assign(Error('STALE'), { code: 'STALE' });
        return result;
      },
    });
    this.native = new SpaceNativeBridge(
      nativeServicePaths(
        app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), '.artifacts'),
      ).space,
      options.directory,
      () => {
        const catalog = options.registry.nativeState();
        const standard = this.files.standardRoot();
        return {
          protectedPaths: catalog.protectedPaths,
          roots: [
            { ...standard, enabled: standard.showInTree },
            ...catalog.sources.map((source) => ({
              ...source,
              enabled: source.showInTree,
            })),
          ],
        };
      },
    );
    this.operations = new SpaceFileOperations({
      files: this.files,
      view: options.sharedView ?? this.view,
      native: this.native,
      owner: () => this.owner(),
      diagnostic: options.diagnostic,
    });
    const completed = ({ changes }: { changes: SpacePathChange[] }) =>
      this.files.emit('operation-completed', this, changes);
    const reconcile = (source: SpaceHost, changes: SpacePathChange[]) => {
      if (options.files) {
        try { this.view.apply(changes); } catch (error) { options.diagnostic(error); }
      }
      if (source !== this) this.page?.filesMoved(changes);
    };
    const busy = () => this.files.setOperationBusy(this, this.operations.busy);
    this.operations.on('changed', busy);
    this.detach.push(() => {
      this.operations.off('changed', busy);
      this.files.setOperationBusy(this, false);
    });
    // While OLE owns the pointer, a fast move can cross directly into another window.
    // Ask each visible recipient for its own current hit regions before the pointer arrives.
    const drag = (active: boolean) => this.files.emit('window-drag', this, active);
    const receiveDrag = (source: SpaceHost, active: boolean) => {
      if (source === this) return;
      if (!active) {
        if (this.peerDrag) void this.drop().catch(options.diagnostic);
        return;
      }
      if (options.window.isDestroyed() || !options.window.isVisible() || options.window.isMinimized() ||
          !this.page?.canReceiveDrop() || this.releaseInteraction) return;
      this.peerDrag = 'peer-' + randomUUID();
      this.state.dropLayoutRequest = this.peerDrag;
      options.changed();
    };
    this.operations.on('dragging', drag);
    this.files.on('window-drag', receiveDrag);
    this.detach.push(() => this.files.off('window-drag', receiveDrag));
    this.operations.on('completed', completed);
    this.files.on('operation-completed', reconcile);
    this.detach.push(() => this.files.off('operation-completed', reconcile));
    this.media = new SpaceMedia(this.files);
    this.native.on('event', (message) => {
      if (message.type === 'interaction') {
        if (message.blocked === true) this.releaseInteraction ??= options.blockInteraction();
        else this.unblock();
      }
      this.operations.nativeEvent(message);
      if (
        message.type === 'extension-drop' &&
        typeof message.token === 'string' &&
        Array.isArray(message.files) &&
        message.files.every((file: unknown) => typeof file === 'string')
      )
        void this.page?.extensions.drop(message.token, message.files).catch(options.diagnostic);
      if (message.type === 'drop-active') {
        this.state.dropActive = message.active === true;
        // Capture can end before OLE asks for the final layout. Remember this drag's
        // reveal through that request, resetting it when the next surface opens.
        if (this.state.dropActive) this.state.dropRevealExtensions = message.revealExtensions === true;
      }
      if (message.type === 'drop-layout-request' && typeof message.request === 'string')
        this.state.dropLayoutRequest = message.request;
      if (message.type === 'clipboard') this.state.clipboard = message.state;
      if (message.type === 'drop-hover') {
        const key = validSpaceLocation(message.location)
          ? spaceLocationId(message.location)
          : undefined;
        if (key === this.state.dropHover) return;
        this.state.dropHover = key;
      }
      options.changed();
    });
    this.native.on('closed', () => {
      this.state.dropActive = false;
      this.state.dropLayoutRequest = undefined;
      this.unblock();
      this.operations.nativeClosed();
      this.state.clipboard = { files: [], preferred: 0, available: false };
      options.changed();
    });
    this.native.on('diagnostic', options.diagnostic);
    const rootsChanged = () => {
      if (this.native.active) void this.native.request('roots').catch(options.diagnostic);
    };
    this.files.on('roots', rootsChanged);
    this.detach.push(() => this.files.off('roots', rootsChanged));
    const hide = () => {
      void this.drop().catch(options.diagnostic);
    };
    options.window.on('move', hide);
    options.window.on('resize', hide);
    options.window.on('hide', hide);
    options.window.on('minimize', hide);
    options.window.webContents.on('render-process-gone', hide);
    const stopSound = () => {
      this.stopPlayback();
    };
    options.window.on('hide', stopSound);
    options.window.on('minimize', stopSound);
    this.detach.push(() => {
      if (!options.window.isDestroyed()) {
        options.window.off('move', hide);
        options.window.off('resize', hide);
        options.window.off('hide', hide);
        options.window.off('minimize', hide);
        options.window.off('hide', stopSound);
        options.window.off('minimize', stopSound);
        if (!options.window.webContents.isDestroyed())
          options.window.webContents.off('render-process-gone', hide);
      }
    });
  }
  get view() {
    return this.options.view;
  }
  private unblock() {
    this.releaseInteraction?.();
    this.releaseInteraction = undefined;
  }
  private owner() {
    return this.options.window.getNativeWindowHandle().readBigUInt64LE().toString();
  }
  private async drop(layout?: SpaceDropLayout) {
    if (!layout) {
      this.peerDrag = undefined;
      this.state.dropActive = false;
      this.state.dropLayoutRequest = undefined;
      if (this.native.active && !this.options.window.isDestroyed())
        await this.native.request('drop-hide', { owner: this.owner() });
      return;
    }
    if (layout.request?.startsWith('peer-') && layout.request !== this.peerDrag) return { active: false };
    const window = this.options.window;
    if (
      !this.operations.accepting ||
      window.isDestroyed() ||
      !window.isVisible() ||
      window.isMinimized()
    )
      return { active: false };
    const content = window.getContentBounds(),
      zoom = window.webContents.getZoomFactor();
    const rectangle = (value: SpaceDropLayout['bounds']) => {
      if (
        ![value.x, value.y, value.width, value.height].every(Number.isFinite) ||
        value.width < 0 ||
        value.height < 0
      )
        throw Error('INVALID_LAYOUT');
      return screen.dipToScreenRect(window, {
        x: Math.round(content.x + value.x * zoom),
        y: Math.round(content.y + value.y * zoom),
        width: Math.round(value.width * zoom),
        height: Math.round(value.height * zoom),
      });
    };
    const result = await this.native.request('drop-layout', {
      owner: this.owner(),
      request: layout.request,
      bounds: rectangle(layout.bounds),
      extensionToolbar: layout.extensionToolbar && rectangle(layout.extensionToolbar),
      targets: (layout.targets ?? []).flatMap((zone) => {
        const accepted = this.page?.extensions.target(zone.token);
        return accepted
          ? [{ token: zone.token, kinds: accepted.target.kinds, bounds: rectangle(zone.bounds) }]
          : [];
      }),
      regions: layout.regions.map((region) => ({
        location: {
          ...region.location,
          rootGeneration: this.files.root(region.location).generation,
        },
        bounds: rectangle(region.bounds),
      })),
      labels: {
        copy: hostText('space.drop.copy'),
        move: hostText('space.drop.move'),
        cancel: hostText('common.cancel'),
      },
    });
    if (layout.request && this.state.dropLayoutRequest === layout.request) {
      this.state.dropLayoutRequest = undefined;
      if (this.state.dropRevealExtensions && !this.state.dropActive) this.options.changed();
    }
    return result;
  }
  session(request: SpacePageRequest) {
    return (this.page = new SpacePageSession(request, {
      copyText: (value) => clipboard.writeText(value),
      sortNames: (names, sorted) => this.native.request<string[]>('sort-names', { names, sorted }),
      copyImage: async (entry, active) => {
        const file = await this.files.verify(entry);
        await this.files.resolve(entry);
        const decoded = await decodeRegisteredImageFile(
          file,
          0,
          entry.name,
          active,
          undefined,
          spaceImageOptions,
        );
        await this.files.verify(entry);
        if (!active()) throw Object.assign(Error('PAGE_CLOSED'), { code: 'PAGE_CLOSED' });
        const png = Buffer.from(decoded.thumbnail.split(',')[1], 'base64');
        await clipboard.write([
          new ClipboardItem({
            'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
          }),
        ]);
      },
      sources: this.options.registry,
      management: this.options.management,
      openWindow: this.options.openWindow,
      files: this.files,
      view: this.view,
      operations: this.operations,
      state: this.state,
      dark: this.options.dark,
      changed: this.options.changed,
      diagnostic: this.options.diagnostic,
      drop: (layout) => this.drop(layout),
      open: (entry) =>
        this.operations.open(entry, async (file) => {
          // The Shell owns association/picker UI. Electron keeps this on a separate
          // COM worker which does not hold up file operations or application exit.
          // Windows already reports launch failures; do not repeat a cancelled
          // picker or Shell error as a Space error notification.
          const error = await shell.openPath(file);
          if (error) this.options.diagnostic(Error('Space Shell open did not complete'));
        }),
      reveal: (file) => shell.showItemInFolder(file),
      openFolder: async (folder) => {
        const error = await shell.openPath(await this.files.resolve(folder));
        if (error) this.options.diagnostic(Error('Space folder open did not complete'));
      },
      media: this.media,
      showImages: (options) => {
        const release = this.options.blockInteraction();
        try {
          const viewer = showSpaceImages(this.options.window, options);
          return { close: viewer.close, closed: viewer.closed.finally(release) };
        } catch (error) {
          release();
          throw error;
        }
      },
      kvCache: this.options.kvCache,
      generation: this.options.generation,
      extensions: this.options.extensions,
      fileIcon: async (entry) => {
        await this.files.verify(entry);
        const file = await this.files.resolve(entry);
        const source = (await app.getFileIcon(file, { size: 'large' })).toDataURL();
        await this.files.verify(entry);
        return source;
      },
    }));
  }
  reloadView() {
    this.view.reload();
    this.options.generation?.refreshSpaceSettings();
    this.page?.refreshView();
    this.options.changed();
  }
  async selectWorkView(id: string) {
    if (this.page?.isOpen) return (await this.page.selectWorkView(id)).ok;
    this.view.selectWorkView(id);
    return true;
  }
  sharedSettingsChanged() {
    void this.drop().catch(this.options.diagnostic);
    this.refreshExtensions();
    this.page?.refreshView();
    this.options.changed();
  }
  refreshExtensions() {
    this.options.generation?.refreshSpaceSettings();
    this.page?.extensions.sync();
  }
  async prepareQuit() {
    const pending = this.operations.prepareStop(async () => {
      const response = await dialog.showMessageBox(this.options.window, {
        type: 'question',
        title: hostText('space.title'),
        message: hostText('space.quit.message'),
        detail: hostText('space.quit.detail'),
        buttons: [
          hostText('space.quit.stay'),
          hostText('space.quit.wait'),
          hostText('space.quit.cancel'),
        ],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return response.response === 1 ? 'wait' : response.response === 2 ? 'cancel' : 'stay';
    });
    await this.drop().catch(this.options.diagnostic);
    return pending;
  }
  resume() {
    this.operations.resume();
  }
  stopPlayback() {
    this.page?.stopSound();
  }
  async close() {
    const detach = this.detach.splice(0);
    for (const run of detach) {
      try {
        run();
      } catch {
        /* Window or WebContents may already be destroyed during shutdown. */
      }
    }
    try {
      this.page?.dispose();
      await this.operations.close();
    } finally {
      this.unblock();
      if (!this.options.files) this.files.close();
    }
  }
}
