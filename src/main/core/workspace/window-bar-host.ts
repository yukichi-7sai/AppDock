import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import type {
  TitlebarMenuRequest,
  TitlebarMenuState,
  WindowBarRegion,
} from '../../../shared/window-bars';
import type { OverlayHost } from './overlay-host';
import { TitlebarMenuSession } from './titlebar-menu-session';
import type { WindowBars } from './window-bars';
type Bar = {
  region: WindowBarRegion;
  session: string;
  ready: boolean;
  revision: number;
  bounds: Electron.Rectangle | null;
};
/** Private connections for bars rendered in the primary host document. */
export class WindowBarHost {
  private bars: Bar[] = (['titlebar', 'statusbar'] as const).map((region) => ({
    region,
    session: randomUUID(),
    ready: false,
    revision: -1,
    bounds: null,
  }));
  private disposed = false;
  private titlebarMenu?: TitlebarMenuSession;
  constructor(
    private options: {
      window: BrowserWindow;
      hostUrl: string;
      changed(): void;
      content: WindowBars;
      ready(): boolean;
      enabled(region: WindowBarRegion): boolean;
      blocked(): boolean;
      overlay(): OverlayHost | undefined;
      menuFailed(error: unknown): void;
    },
  ) {
    const bound = (event: IpcMainInvokeEvent, region: WindowBarRegion, active = false) => {
      const bar = this.bars.find((bar) => bar.region === region);
      if (
        !bar ||
        event.sender !== options.window.webContents ||
        event.senderFrame !== event.sender.mainFrame ||
        event.sender.getURL() !== options.hostUrl ||
        (active && (!bar.ready || !bar.bounds || !options.enabled(region) || options.blocked()))
      )
        throw Error('Window bar session is not bound');
      return bar;
    };
    ipcMain.handle('window-bar:connect', (event, region) => {
      const bar = bound(event, region),
        snapshot = options.content.snapshot(region);
      bar.revision = snapshot.revision;
      return { sessionId: bar.session, snapshot };
    });
    ipcMain.handle('window-bar:ready', (event, region, session) => {
      const bar = bound(event, region);
      if (bar.session !== session) throw Error('Stale window bar session');
      if (!bar.ready) {
        bar.ready = true;
        options.changed();
      }
    });
    ipcMain.handle('window-bar:invoke', (event, region, request) => {
      const bar = bound(event, region, true);
      return options.content.invoke(region, bar.session, request);
    });
    ipcMain.handle('window-bar:asset', (event, id) => {
      bound(event, 'titlebar');
      return this.asset(id);
    });
    ipcMain.handle('window-bar:menu', (event, request: TitlebarMenuRequest) => {
      const bar = bound(event, 'titlebar', request?.type !== 'dismiss');
      if (request?.sessionId !== bar.session) throw Error('Stale window bar session');
      this.menu(bar, request);
    });
    const reset = () => {
      this.titlebarMenu?.cancel('owner-reloaded');
      for (const bar of this.bars) {
        options.content.disconnect(bar.session);
        Object.assign(bar, { session: randomUUID(), ready: false, revision: -1, bounds: null });
      }
    };
    options.window.webContents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) reset();
    });
    options.window.webContents.on('render-process-gone', reset);
    options.window.once('closed', () => this.dispose());
  }
  get isReady() {
    return this.bars.every((bar) => !this.options.enabled(bar.region) || bar.ready);
  }
  asset(id: unknown) {
    return this.options.content.asset(id);
  }
  get titlebarBottom() {
    const bounds = this.bars.find((bar) => bar.region === 'titlebar')?.bounds;
    return bounds ? bounds.y + bounds.height : undefined;
  }
  private sendMenuState(state: TitlebarMenuState) {
    const contents = this.options.window.webContents;
    if (!contents.isDestroyed()) contents.send('window-bar:titlebar:menu-changed', state);
  }
  private menu(bar: Bar, request: TitlebarMenuRequest) {
    const current = this.titlebarMenu;
    if (request.type === 'dismiss') {
      current?.cancel('dismissed');
      return;
    }
    if (request.type === 'hover' && (!current || current.sourceId === request.id)) return;
    if (request.type === 'toggle' && current?.sourceId === request.id) {
      current.cancel('dismissed');
      return;
    }
    const overlay = this.options.overlay();
    const bounds = bar.bounds;
    if (
      !overlay ||
      !this.options.ready() ||
      !this.options.window.isFocused() ||
      !bounds ||
      !['toggle', 'hover', 'open'].includes(request.type) ||
      !['pointer', 'first', 'last'].includes(request.entry) ||
      !Array.isArray(request.anchors) ||
      !request.anchors.every(
        (anchor) =>
          anchor &&
          typeof anchor.id === 'string' &&
          Number.isFinite(anchor.x) &&
          Number.isFinite(anchor.width) &&
          anchor.x >= bounds.x &&
          anchor.width > 0 &&
          anchor.x + anchor.width <= bounds.x + bounds.width + 1,
      )
    )
      throw Error('Invalid titlebar menu request');
    const selected = (id: string) => {
      this.sendMenuState({ id });
      overlay.refresh();
    };
    if (current) {
      if (current.show(request.id, request.entry, request.anchors)) selected(request.id);
      return;
    }
    const session = bar.session;
    const menu = new TitlebarMenuSession(
      {
        model: () => this.options.content.snapshot('titlebar'),
        invoke: (action) => {
          if (bar.session !== session || this.options.blocked())
            throw Error('Titlebar menu session is not bound');
          return this.options.content.invoke('titlebar', session, {
            ...action,
            sessionId: session,
          });
        },
        selected,
        finished: (restore) => {
          if (this.titlebarMenu !== menu) return;
          this.titlebarMenu = undefined;
          this.sendMenuState({ id: null, restore });
        },
        failed: this.options.menuFailed,
      },
      request.anchors,
    );
    if (!menu.show(request.id, request.entry)) return;
    this.titlebarMenu = menu;
    overlay.open(menu);
    if (this.titlebarMenu === menu) selected(request.id);
  }
  viewport(region: WindowBarRegion, bounds: Electron.Rectangle | null) {
    const bar = this.bars.find((bar) => bar.region === region);
    if (
      !bar ||
      (bounds !== null &&
        (!bounds ||
          ['x', 'y', 'width', 'height'].some((key) => {
            const value = bounds[key as keyof Electron.Rectangle];
            return (
              !Number.isFinite(value) ||
              Math.abs(value) > 100000 ||
              ((key === 'width' || key === 'height') && value < 1)
            );
          })))
    )
      throw Error('Invalid window bar viewport');
    if (region === 'titlebar' && JSON.stringify(bar.bounds) !== JSON.stringify(bounds))
      this.titlebarMenu?.cancel('anchor-changed');
    bar.bounds = bounds;
  }
  focus(region: WindowBarRegion, edge: 'first' | 'last') {
    const bar = this.bars.find((bar) => bar.region === region);
    if (
      !bar?.ready ||
      !bar.bounds ||
      !this.options.enabled(region) ||
      !['first', 'last'].includes(edge) ||
      !this.options.window.isFocused() ||
      this.options.blocked()
    )
      return;
    this.options.window.webContents.focus();
    this.options.window.webContents.send('window-bar:' + region + ':focus', edge);
  }
  refresh() {
    if (this.disposed || !this.options.ready()) return;
    if (this.options.blocked()) this.titlebarMenu?.cancel('blocked');
    for (const bar of this.bars) {
      const snapshot = this.options.content.snapshot(bar.region);
      if (bar.revision === snapshot.revision) continue;
      bar.revision = snapshot.revision;
      this.options.window.webContents.send('window-bar:' + bar.region + ':changed', snapshot);
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.titlebarMenu?.cancel('shutdown');
    for (const bar of this.bars) this.options.content.disconnect(bar.session);
    for (const method of ['connect', 'ready', 'invoke', 'menu', 'asset'])
      ipcMain.removeHandler('window-bar:' + method);
  }
}
