import { hostText } from '../../../shared/i18n';
import {
  WebContentsView,
  ipcMain,
  type BrowserWindow,
  type WebContents,
  type IpcMainInvokeEvent,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { createLocalView } from '../../platform/electron/local-view';
import type { UiPresentation } from './ui-presentation';

type Binding = {
  session: string;
  view?: WebContentsView;
  contents: WebContents;

  url: string;
  ready: boolean;
  revision: number;
  timer?: ReturnType<typeof setTimeout>;
};
/** Owns surfaces, never imports a host renderer. Only packaged host documents are loaded. */
export class RibbonHost {
  private primary?: Binding;
  private active?: Binding;
  private pending?: Binding;
  private failed = false;
  private bounds: Electron.Rectangle | null = null;
  private disposed = false;
  constructor(
    private options: {
      window: BrowserWindow;
      hostUrl: string;
      overlayRequired(): boolean;
      blocked(): boolean;
      layer?(): void;

      preload: string;
      uiFolder: string;
      ui: UiPresentation;
      ready(): boolean;
      changed(): void;
      log(message: string): void;
      failed(message: string, retry: () => void): void;
      shortcut(input: Electron.Input): boolean;
      openGroup?(
        id: string,
        anchor: import('../../../shared/ribbon').RibbonAnchor,
        viewport: import('../../../shared/ribbon').RibbonAnchor,
      ): void;
      invalidateAnchor?(): void;
      pointer?(inside: boolean): void;
      hoverChanged?(): void;
    },
  ) {
    const binding = (event: IpcMainInvokeEvent) => {
      if (
        event.sender === options.window.webContents &&
        event.senderFrame === event.sender.mainFrame &&
        event.sender.getURL() === options.hostUrl &&
        !this.primary
      )
        this.primary = {
          session: randomUUID(),
          contents: event.sender,
          url: options.hostUrl,
          ready: false,
          revision: -1,
        };
      const result = [this.primary, this.active, this.pending].find(
        (b) => b?.contents === event.sender,
      );
      if (
        !result ||
        event.senderFrame !== event.sender.mainFrame ||
        event.sender.getURL() !== result.url
      )
        throw Error('Ribbon session is not bound');
      return result;
    };
    ipcMain.handle('ribbon:connect', (event) => {
      const b = binding(event);
      const snapshot = options.ui.get();
      b.revision = snapshot.revision;
      return {
        contextId: 'primary',
        sessionId: b.session,
        bindingId: 'primary',
        snapshot,
      };
    });
    ipcMain.handle('ribbon:focusHost', (event, edge) => {
      const b = binding(event);
      if ((b !== this.active && b !== this.primary) || !['before', 'after'].includes(edge))
        throw Error('Invalid focus request');
      options.window.webContents.focus();
      options.window.webContents.send('dock:ribbonFocusHost', edge);
    });
    ipcMain.handle('ribbon:get', (event) => {
      binding(event);
      return options.ui.get();
    });
    ipcMain.handle('ribbon:asset', (event, id) => {
      binding(event);
      return options.ui.getAsset(id);
    });
    ipcMain.handle('ribbon:invoke', (event, request) => {
      const b = binding(event);
      if ((b !== this.active && b !== this.primary) || !b.ready || options.blocked())
        throw Error('Ribbon is not active');
      return options.ui.invoke(request, b.session, undefined, {
        openGroup: (id, anchor) => {
          const [width, height] = options.window.getContentSize();
          const bounds = b.view ? this.bounds : { x: 0, y: 0, width, height };
          const zoom = b.contents.getZoomFactor();
          if (
            !this.bounds ||
            !bounds ||
            !anchor ||
            !['x', 'y', 'width', 'height'].every((key) =>
              Number.isFinite(anchor[key as keyof typeof anchor]),
            ) ||
            anchor.x < 0 ||
            anchor.y < 0 ||
            anchor.width < 1 ||
            anchor.height < 1 ||
            (anchor.x + anchor.width) * zoom > bounds.width + 1 ||
            (anchor.y + anchor.height) * zoom > bounds.height + 1 ||
            !options.openGroup
          )
            throw Error(hostText('services.ribbonHost.groupPosition'));
          const hostZoom = options.window.webContents.getZoomFactor();
          const viewport = this.bounds;
          options.openGroup(
            id,
            {
              x: (bounds.x + anchor.x * zoom) / hostZoom,
              y: (bounds.y + anchor.y * zoom) / hostZoom,
              width: (anchor.width * zoom) / hostZoom,
              height: (anchor.height * zoom) / hostZoom,
            },
            {
              x: viewport.x / hostZoom,
              y: viewport.y / hostZoom,
              width: viewport.width / hostZoom,
              height: viewport.height / hostZoom,
            },
          );
        },
      });
    });
    ipcMain.handle('ribbon:invalidateAnchor', (event) => {
      const b = binding(event);
      if ((b === this.active || b === this.primary) && b.ready) options.invalidateAnchor?.();
    });
    ipcMain.handle('ribbon:pointer', (event, inside) => {
      const b = binding(event);
      if (typeof inside !== 'boolean') throw Error('Invalid pointer state');
      if (b.ready && !options.blocked()) options.pointer?.(inside);
    });
    ipcMain.handle('ribbon:ready', (event, session) => {
      const b = binding(event);
      if (session !== b.session) throw Error('Stale Ribbon session');
      if (b === this.primary) {
        if (!b.ready) {
          b.ready = true;
          this.layout();
          options.changed();
        }
        return;
      }
      if (b === this.active) return;
      clearTimeout(b.timer);
      b.ready = true;
      const old = this.active;
      this.active = b;
      this.pending = undefined;
      if (old) this.close(old);
      this.layout();
      options.changed();
    });
    ipcMain.handle('ribbon:dispose', (event, session) => {
      const b = binding(event);
      if (session !== b.session) return;
      if (b === this.primary) {
        options.ui.disconnect(b.session);
        this.primary = undefined;
        this.closeOverlay();
        options.changed();
      } else this.fail(b, 'Ribbon session disposed');
    });
    const reset = () => {
      if (this.primary) options.ui.disconnect(this.primary.session);
      this.primary = undefined;
      this.bounds = null;
      this.closeOverlay();
    };
    options.window.webContents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) reset();
    });
    options.window.webContents.on('render-process-gone', reset);
    options.window.once('closed', () => this.dispose());
  }
  get isReady() {
    return !!this.primary?.ready;
  }
  get hoverBounds() {
    return this.primary?.ready && !this.options.blocked() ? this.bounds : null;
  }
  containsContentPoint(point: { x: number; y: number }) {
    const b = this.hoverBounds;
    return (
      !!b && point.x >= b.x && point.x < b.x + b.width && point.y >= b.y && point.y < b.y + b.height
    );
  }
  focus(edge: 'first' | 'last') {
    const target =
      this.active?.ready && this.active.view?.getVisible() ? this.active : this.primary;
    if (
      !['first', 'last'].includes(edge) ||
      !target?.ready ||
      !this.bounds ||
      this.options.blocked()
    )
      return;
    target.contents.focus();
    target.contents.send('ribbon:focus', edge);
  }
  viewport(value: Electron.Rectangle | null) {
    if (
      value !== null &&
      (!value ||
        !['x', 'y', 'width', 'height'].every((k) =>
          Number.isFinite(value[k as keyof Electron.Rectangle]),
        ) ||
        value.width < 1 ||
        value.height < 1)
    )
      throw Error('Invalid ribbon bounds');
    const zoom = this.options.window.webContents.getZoomFactor();
    const next = value && {
      x: Math.round(value.x * zoom),
      y: Math.round(value.y * zoom),
      width: Math.round(value.width * zoom),
      height: Math.round(value.height * zoom),
    };
    if (JSON.stringify(next) !== JSON.stringify(this.bounds)) this.options.invalidateAnchor?.();
    this.bounds = next;
    this.layout();
  }
  private closeOverlay() {
    const bindings = [this.active, this.pending];
    this.active = this.pending = undefined;
    for (const b of bindings) if (b) this.close(b);
  }
  private syncOverlay() {
    if (!this.options.overlayRequired() || this.options.blocked() || !this.bounds) {
      this.closeOverlay();
      this.failed = false;
      return;
    }
    if (!this.active && !this.pending && !this.failed) {
      try {
        this.open();
      } catch {
        this.recordFailure('Ribbon overlay is unavailable');
      }
    }
  }
  private layout() {
    this.syncOverlay();
    const b = this.active;
    if (b?.view && this.bounds) {
      b.view.setBounds(this.bounds);
      b.contents.setZoomFactor(this.options.window.webContents.getZoomFactor());
      b.view.setVisible(true);
      this.options.window.contentView.addChildView(b.view);
    }
    this.options.hoverChanged?.();
    this.options.layer?.();
  }
  /** Only an expanded ribbon overlapping an Applet needs an auxiliary native view. */
  raise() {
    this.layout();
  }
  refresh() {
    if (this.disposed || !this.options.ready()) return;
    this.syncOverlay();
    const snapshot = this.options.ui.get();
    for (const b of [this.primary, this.active, this.pending]) {
      if (b && b.revision !== snapshot.revision && !b.contents.isDestroyed()) {
        b.revision = snapshot.revision;
        b.contents.send('ribbon:changed', snapshot);
      }
    }
  }
  retry() {
    this.failed = false;
    this.refresh();
  }
  private recordFailure(message: string) {
    if (this.failed) return;
    this.failed = true;
    this.options.log(message);
    this.options.failed(message, () => this.retry());
  }
  private open() {
    if (this.pending) this.close(this.pending);
    const { view, url } = createLocalView(
      this.options.uiFolder,
      'index.html',
      this.options.preload,
      { workspace: true },
    );
    const b: Binding = {
      session: randomUUID(),
      view,
      contents: view.webContents,
      url,
      ready: false,
      revision: 0,
      timer: setTimeout(() => this.fail(b, 'Ribbon ready timeout'), 10000),
    };
    this.pending = b;
    view.setVisible(false);
    this.options.window.contentView.addChildView(view);
    view.webContents.on('render-process-gone', () => this.fail(b, 'host renderer exited'));
    view.webContents.on('unresponsive', () => this.fail(b, 'host renderer is unresponsive'));
    view.webContents.on('before-input-event', (event, input) => {
      if (this.options.shortcut(input)) event.preventDefault();
    });
    view.webContents.on('before-mouse-event', (_event, mouse) => {
      if (b === this.active && this.hoverBounds)
        this.options.pointer?.(mouse.type !== 'mouseLeave');
    });
    void view.webContents.loadURL(b.url).catch(() => this.fail(b, 'Ribbon UI load failed'));
  }
  private close(b: Binding) {
    this.options.invalidateAnchor?.();
    clearTimeout(b.timer);
    this.options.ui.disconnect(b.session);

    if (b.view && !this.options.window.isDestroyed())
      this.options.window.contentView.removeChildView(b.view);
    if (b.view && !b.contents.isDestroyed()) {
      if (b.contents.isFocused() && !this.options.window.isDestroyed())
        this.options.window.webContents.focus();
      b.contents.close();
    }
  }
  private fail(b: Binding, message: string) {
    if (this.disposed || (b !== this.active && b !== this.pending)) return;
    this.recordFailure(message);
    if (b === this.active) this.active = undefined;
    if (b === this.pending) this.pending = undefined;
    this.close(b);
    this.options.changed();
  }
  dispose() {
    this.disposed = true;
    for (const b of [this.primary, this.active, this.pending]) if (b) this.close(b);
    this.primary = undefined;
    this.active = this.pending = undefined;
    for (const method of [
      'pointer',
      'connect',
      'get',
      'asset',
      'invoke',
      'ready',
      'dispose',
      'focusHost',
      'invalidateAnchor',
    ])
      ipcMain.removeHandler(`ribbon:${method}`);
  }
}
