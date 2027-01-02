import { hostText } from '../../../shared/i18n';
import {
  BrowserWindow,
  ipcMain,
  webContents,
  type WebContents,
  type IpcMainInvokeEvent,
  type WebContentsView,
} from 'electron';
import { randomUUID } from 'node:crypto';
import type { OverlayController } from './overlay-controller';
import { createLocalView } from '../../platform/electron/local-view';
import { PaletteSurface } from './palette-surface';

type Surface = {
  view: WebContentsView;
  url: string;
  session: string;
  ready: boolean;
  revision: number;
  timer?: ReturnType<typeof setTimeout>;
  kind: OverlayController['kind'];
  palette?: PaletteSurface;
};

/** One lane for native overlays above the workspace and Applet views. */
export class OverlayHost {
  private current?: OverlayController;
  private surface?: Surface;
  private cached?: Surface;
  private previousFocus?: WebContents;
  private previousRoute = '';
  private bounds?: Electron.Rectangle;
  private disposed = false;
  private paletteRecoveries = 0;
  constructor(
    private options: {
      window: BrowserWindow;
      preload: string;
      uiFolder: string;
      ribbonReady(): boolean;
      titlebarAsset?(id: unknown): Promise<{ dataUrl: string }>;
      titlebarBottom?(): number | undefined;
      palette: { folder: string; entry: string; preload: string };
      route(): string;
      changed(): void;
      failed(message: string): void;
      shortcut?(input: Electron.Input): boolean;
      ribbonPointer?(point: { x: number; y: number } | null): void;
      asset?(id: unknown): { dataUrl: string } | Promise<{ dataUrl: string }>;
    },
  ) {
    for (const [prefix, kind] of [
      ['palette', 'command-palette'],
      ['overlay', 'workspace'],
    ] as const) {
      ipcMain.handle(`${prefix}:connect`, (event) => {
        const s = this.bound(event, kind);
        return {
          sessionId: s.session,
          snapshot: this.current!.snapshot(),
        };
      });
      ipcMain.handle(`${prefix}:ready`, (event, session, readiness?: { modelId?: string }) => {
        const s = this.bound(event, kind);
        if (
          session !== s.session ||
          (s.kind === 'command-palette' && readiness?.modelId !== this.current!.id)
        )
          throw Error('Stale overlay session');
        if (readiness?.modelId !== undefined && readiness.modelId !== this.current!.id)
          throw Error('Stale overlay model');
        clearTimeout(s.timer);
        if (s.ready) return;
        s.ready = true;
        this.layout();
        if (this.surface !== s) return;
        if (options.window.isFocused()) s.view.webContents.focus();
        this.refresh();
      });
      ipcMain.handle(`${prefix}:act`, (event, action) => {
        const s = this.bound(event, kind);
        if (!s.ready) throw Error('Overlay is not ready');
        return this.current!.act(action);
      });
    }
    ipcMain.handle('palette:measure', (event, session, card: Electron.Rectangle) => {
      const s = this.bound(event, 'command-palette');
      if (session !== s.session) return;
      if (
        !card ||
        ![card.x, card.y, card.width, card.height].every(Number.isFinite) ||
        card.x < 0 ||
        card.y < 0 ||
        card.width <= 0 ||
        card.height <= 0
      )
        return;
      s.palette?.measure(card);
      this.layout();
    });
    ipcMain.handle('overlay:asset', (event, id) => {
      const surface = this.bound(event, 'workspace');
      if (surface.kind === 'titlebar-group') {
        const model = this.current!.snapshot();
        if (
          model.kind !== 'titlebar-group' ||
          !model.content.items.some((item) => 'assetId' in item && item.assetId === id)
        )
          throw Error('Unknown menu image');
        return options.titlebarAsset?.(id);
      }
      return options.asset?.(id);
    });
    options.window.on('resize', () => {
      this.cancelAnchored('window-resized');
      this.layout();
    });
    options.window.on('move', () => this.cancelAnchored('window-moved'));
    options.window.on('blur', () => this.cancelAnchored('window-blurred'));
    options.window.on('hide', () => this.cancel('window-hidden'));
    options.window.on('minimize', () => this.cancel('window-minimized'));
    options.window.webContents.on('did-start-loading', () => this.cancelOwner('owner-reloaded'));
    options.window.webContents.on('render-process-gone', () => this.cancelOwner('owner-exited'));
    options.window.once('closed', () => this.dispose());
  }
  private usable(s: Surface) {
    if (s.kind === 'ribbon-group') return this.options.ribbonReady();
    if (s.kind === 'titlebar-group') return this.options.titlebarBottom?.() !== undefined;
    return true;
  }
  private bound(event: IpcMainInvokeEvent, kind: Surface['kind'] | 'workspace') {
    const s = this.surface;
    if (
      !s ||
      (kind === 'workspace' ? s.kind === 'command-palette' : s.kind !== kind) ||
      !this.usable(s) ||
      !this.current ||
      this.current.kind !== s.kind ||
      this.previousRoute !== this.options.route() ||
      event.sender !== s.view.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      event.sender.getURL() !== s.url
    )
      throw Error('Overlay session is not bound');
    return s;
  }
  get active() {
    return !!this.current;
  }
  get kind() {
    return this.current?.kind ?? null;
  }
  get sourceId() {
    return this.current?.sourceId;
  }
  viewport(bounds: Electron.Rectangle | null) {
    if (
      bounds !== null &&
      (!bounds ||
        ['x', 'y', 'width', 'height'].some((key) => {
          const value = bounds[key as keyof Electron.Rectangle];
          return !Number.isFinite(value) || value < (key === 'height' ? 1 : 0) || value > 100000;
        }))
    )
      throw Error('Invalid overlay viewport');
    this.bounds = bounds ?? undefined;
    this.layout();
  }
  open(controller: OverlayController) {
    if (this.disposed) {
      controller.cancel('shutdown');
      return;
    }
    this.cancel('replaced');
    this.paletteRecoveries = 0;
    this.previousFocus = this.options.window.isFocused()
      ? (webContents.getFocusedWebContents() ?? this.options.window.webContents)
      : undefined;
    this.previousRoute = this.options.route();
    this.current = controller;
    controller.onClosed(() => {
      if (this.current !== controller) return;
      this.current = undefined;
      const restore =
        !this.options.window.isDestroyed() &&
        this.options.window.isFocused() &&
        this.previousRoute === this.options.route();
      this.closeSurface(true);
      if (restore && this.previousFocus && !this.previousFocus.isDestroyed())
        this.previousFocus.focus();
      this.previousFocus = undefined;
      this.options.changed();
    });
    this.options.changed();
    this.present();
  }
  cancel(reason = 'dismissed') {
    this.current?.cancel(reason);
  }
  private cancelOwner(reason: string) {
    this.cancel(reason);
    if (this.cached) this.destroySurface(this.cached);
    this.cached = undefined;
  }
  cancelRibbon(reason = 'source-changed') {
    if (this.kind === 'ribbon-group') this.cancel(reason);
  }
  private cancelAnchored(reason: string) {
    if (this.kind !== 'command-palette') this.cancel(reason);
  }
  private present() {
    const controller = this.current;
    if (!controller) return;
    if (
      controller.kind === 'command-palette' &&
      this.cached &&
      !this.cached.view.webContents.isDestroyed()
    ) {
      const s = this.cached;
      this.cached = undefined;
      s.session = randomUUID();
      s.ready = false;
      s.revision = 0;
      s.timer = setTimeout(() => this.fail(s, 'ready timeout'), 10000);
      this.surface = s;
      s.view.webContents.send('palette:changed', controller.snapshot());
      return;
    }
    try {
      let s: Surface;
      if (controller.kind === 'command-palette') {
        const p = this.options.palette;
        const { view, url } = createLocalView(p.folder, p.entry, p.preload);
        s = {
          kind: 'command-palette',
          view,
          url,
          session: randomUUID(),
          ready: false,
          revision: 0,
        };
        s.palette = new PaletteSurface(
          view,
          this.options.window.contentView,
          p,
          () => {
            if (this.surface === s && s.ready) this.cancel();
          },
          () => this.fail(s, 'palette backdrop unavailable'),
        );
      } else {
        if (controller.kind === 'ribbon-group' && !this.options.ribbonReady()) {
          this.cancel('ribbon-unavailable');
          return;
        }
        const { view, url } = createLocalView(
          this.options.uiFolder,
          'index.html',
          this.options.preload,
          { workspace: true },
        );
        s = {
          kind: controller.kind,
          view,
          url,
          session: randomUUID(),
          ready: false,
          revision: 0,
        };
      }
      this.surface = s;
      if (s.kind !== 'titlebar-group')
        s.timer = setTimeout(() => this.fail(s, 'ready timeout'), 10000);
      s.view.setBackgroundColor('#00000000');
      s.view.setVisible(false);
      if (!s.palette) this.options.window.contentView.addChildView(s.view);
      s.view.webContents.on('render-process-gone', () => this.fail(s, 'renderer exited'));
      s.view.webContents.on('unresponsive', () => this.fail(s, 'renderer unresponsive'));
      s.view.webContents.on('before-input-event', (event, input) => {
        if (this.surface === s && this.current && s.ready && this.options.shortcut?.(input))
          event.preventDefault();
      });
      s.view.webContents.on('before-mouse-event', (_event, mouse) => {
        if (s.kind !== 'ribbon-group' || this.surface !== s || !s.ready) return;
        const zoom = s.view.webContents.getZoomFactor();
        this.options.ribbonPointer?.(
          mouse.type === 'mouseLeave'
            ? null
            : {
                x: mouse.x * zoom,
                y: mouse.y * zoom,
              },
        );
      });
      void s.view.webContents.loadURL(s.url).catch(() => this.fail(s, 'load failed'));
    } catch {
      this.fail(this.surface, 'load failed');
    }
  }
  private fail(s: Surface | undefined, reason: string) {
    if (s && s === this.cached) {
      this.cached = undefined;
      this.destroySurface(s);
      return;
    }
    if ((s && s !== this.surface) || !this.current) return;
    const palette = this.current.kind === 'command-palette';
    this.closeSurface();
    if (palette && this.paletteRecoveries++ === 0) {
      this.present();
      return;
    }
    this.cancel(
      palette
        ? 'palette-unavailable'
        : this.current.kind === 'ribbon-group'
          ? 'ribbon-unavailable'
          : 'titlebar-unavailable',
    );
    this.options.failed(hostText('services.overlayHost.startFailed') + ': ' + reason);
  }
  private closeSurface(reuse = false) {
    const s = this.surface;
    this.surface = undefined;
    if (!s) return;
    clearTimeout(s.timer);
    if (
      reuse &&
      s.kind === 'command-palette' &&
      !this.disposed &&
      !s.view.webContents.isDestroyed() &&
      !this.options.window.isDestroyed()
    ) {
      if (this.cached) this.destroySurface(this.cached);
      s.ready = false;
      s.session = randomUUID();
      s.view.setVisible(false);
      s.palette?.suspend();
      s.view.webContents.send('palette:suspended');
      this.cached = s;
      return;
    }
    this.destroySurface(s);
  }
  private destroySurface(s: Surface) {
    clearTimeout(s.timer);
    const detach = !this.options.window.isDestroyed();
    if (s.palette) s.palette.destroy(detach);
    else if (detach) this.options.window.contentView.removeChildView(s.view);
    if (!s.view.webContents.isDestroyed()) s.view.webContents.close();
  }
  layout() {
    const s = this.surface;
    if (!s?.ready || this.options.window.isDestroyed()) return;
    const [width, height] = this.options.window.getContentSize(),
      zoom = this.options.window.webContents.getZoomFactor();
    if (s.palette) {
      if (!this.bounds) {
        s.palette.hide();
        s.view.setVisible(false);
        return;
      }
      const x = Math.min(width, Math.round(this.bounds.x * zoom)),
        y = Math.min(height - 1, Math.round(this.bounds.y * zoom));
      s.palette.layout(
        {
          x,
          y,
          width: Math.min(width - x, Math.round(this.bounds.width * zoom)),
          height: Math.max(1, Math.min(height - y, Math.round(this.bounds.height * zoom))),
        },
        width,
        zoom,
      );
    } else if (s.kind === 'titlebar-group') {
      const bottom = this.options.titlebarBottom?.();
      if (bottom === undefined || Math.round(bottom * zoom) >= height) {
        this.cancel('titlebar-unavailable');
        return;
      }
      const y = Math.max(0, Math.round(bottom * zoom));
      s.view.setBounds({ x: 0, y, width: Math.max(1, width), height: height - y });
    } else {
      s.view.setBounds({ x: 0, y: 0, width: Math.max(1, width), height: Math.max(1, height) });
    }
    s.view.webContents.setZoomFactor(zoom);
    s.view.setVisible(true);
    if (!s.palette) this.options.window.contentView.addChildView(s.view);
  }
  refresh() {
    const s = this.surface;
    if (!this.current || !s) return;
    if (this.previousRoute !== this.options.route()) {
      this.cancel('owner-navigation');
      return;
    }
    if (!this.usable(s)) {
      this.cancel(s.kind === 'ribbon-group' ? 'ribbon-unavailable' : 'titlebar-unavailable');
      return;
    }
    // Palette connect supplies the initial model. Ribbon snapshots also check for a lost source.
    if (s.kind === 'command-palette' && !s.ready) return;
    const model = this.current.snapshot();
    if (!this.current || this.surface !== s) return;
    if (s.ready && s.revision !== model.revision) {
      s.revision = model.revision;
      s.view.webContents.send(
        s.kind === 'command-palette' ? 'palette:changed' : 'overlay:changed',
        model,
      );
    }
    this.layout();
  }
  dispose() {
    this.disposed = true;
    this.cancel('shutdown');
    this.closeSurface();
    if (this.cached) this.destroySurface(this.cached);
    this.cached = undefined;
    for (const prefix of ['palette', 'overlay'])
      for (const name of ['connect', 'ready', 'act']) ipcMain.removeHandler(`${prefix}:${name}`);
    ipcMain.removeHandler('palette:measure');
    for (const name of ['asset']) ipcMain.removeHandler(`overlay:${name}`);
  }
}
