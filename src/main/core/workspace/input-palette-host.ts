import { BrowserWindow, ipcMain, screen, type IpcMainEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { appearanceArguments, registerAppearance } from './appearance-host';
import type { InputPalettePlatform } from './input-palette-platform';
import {
  inputPaletteBounds,
  inputPaletteChromeHeight,
  inputPaletteRowHeight,
  inputPaletteSelection,
  inputPaletteResizedBounds,
  type InputPaletteRectangle,
  type InputPaletteSize,
  type InputPaletteModel,
  type InputPaletteRequest,
  type InputPopupDirection,
  type InputPopupRequest,
  type InputPopupView,
} from '../../../shared/input-palette';
import { hostText } from '../../../shared/i18n';

export interface InputPaletteOwner {
  id: string;
  generation: string;
  valid(): boolean;
  manage(): Promise<unknown>;
  execute(command: string): Promise<unknown>;
}
type PaletteEntry = InputPaletteModel['rows'][number] &
  ({ text: string } | { item: string } | { command: string });

interface SurfaceRequest {
  url: string;
  initialView: string;
  views: Map<string, InputPopupView>;
  includeHistory: boolean;
  labels?: Record<string, string>;
  legacyGuide?: boolean;
}
interface PaletteList {
  entries: PaletteEntry[];
  empty: string;
  selected: number;
  scrollTop: number;
  size?: InputPaletteSize;
}
interface Session extends PaletteList {
  owner: InputPaletteOwner;
  request: SurfaceRequest;
  id: string;
  view: number;
  pasteEpoch: number;
  current: InputPopupView;
  expected: string | undefined;
  anchor?: { x: number; y: number };
  lists: Map<string, PaletteList>;
  switching: boolean;
  awaitingNavigation?: boolean;
  captureView?: (top: number) => void;
  ready?: () => void;
  resizing?: {
    x: number;
    y: number;
    bounds: InputPaletteRectangle;
    area: InputPaletteRectangle;
    zoom: number;
  };
  bounds?: InputPaletteRectangle;
}
export type PaletteFailure =
  'open' | 'read' | 'send' | 'command' | 'modifiers' | 'unconfirmed' | 'denied';
export class InputPaletteHost {
  private active?: Session;
  private presented?: string;
  private window?: BrowserWindow;
  private surfaceUrl?: string;
  private surfaceOwner?: InputPaletteOwner;
  private connected = false;
  private confirmations = new Map<string, Session>();
  private writes: Promise<void> = Promise.resolve();
  private pasteEpoch = 0;
  private readonly unsubscribe: () => void;
  constructor(
    private url: string,
    private preload: string,
    private input: InputPalettePlatform,
    private report: (
      stage: PaletteFailure,
      session: Pick<Session, 'id' | 'owner' | 'current'>,
    ) => void,
  ) {
    this.unsubscribe = input.subscribe(this);
    ipcMain.on('input-palette:connect', this.connect);
    ipcMain.on('input-palette:choose', this.click);
    ipcMain.on('input-palette:ready', this.ready);
    ipcMain.on('input-palette:manage', this.manage);
    ipcMain.on('input-palette:scroll', this.scroll);
    ipcMain.on('input-palette:view-state', this.viewState);
    ipcMain.on('input-palette:resize', this.resize);
    ipcMain.on('input-palette:navigate-to', this.navigateTo);
    ipcMain.on('input-palette:close', this.close);
  }
  private connect = (e: IpcMainEvent) => {
    if (!this.trusted(e)) return;
    this.connected = true;
    if (this.active?.ready) this.publish(this.active);
  };
  private publish(s: Session) {
    this.window?.webContents.send('input-palette:model', {
      session: s.id,
      view: s.view,
      kind: s.current.id,
      selected: s.selected,
      scrollTop: s.scrollTop,
      restoreScroll: s.lists.has(s.current.id),
      rows: s.entries.map(({ name, preview, thumbnail, title }) => ({
        name,
        preview,
        thumbnail,
        title,
      })),
      title: s.current.title,
      keys: hostText('inputPalette.keys'),
      keyHelp: hostText('inputPalette.keyHelp'),
      manage: s.current.manageLabel ?? '',
      guide: s.request.legacyGuide ?? false,
      resize: hostText('inputPalette.resize'),
      empty: s.empty,
      views: [...s.request.views.keys()],
      labels: s.request.labels,
    } satisfies InputPaletteModel);
  }
  private ready = (e: IpcMainEvent, session: string, view: number) => {
    const s = this.active;
    if (s && s.id === session && s.view === view && this.trusted(e)) {
      s.ready?.();
    }
  };
  private resize = (
    e: IpcMainEvent,
    session: string,
    view: number,
    phase: string,
    x: number,
    y: number,
  ) => {
    const s = this.active,
      win = this.window;
    if (
      !s ||
      !win ||
      s.id !== session ||
      s.view !== view ||
      s.switching ||
      this.presented !== session ||
      !this.trusted(e) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    )
      return;
    if (phase === 'start') {
      const actual = win.getBounds();
      // Use requested dimensions for deltas; Windows can round getBounds up at fractional DPI.
      const bounds = {
        ...actual,
        width: s.bounds?.width ?? actual.width,
        height: s.bounds?.height ?? actual.height,
      };
      s.resizing = {
        x,
        y,
        bounds,
        area: screen.getDisplayMatching(bounds).workArea,
        zoom: win.webContents.getZoomFactor(),
      };
      return;
    }
    if (!s.resizing || (phase !== 'move' && phase !== 'end')) return;
    const drag = s.resizing;
    const bounds = inputPaletteResizedBounds(
      drag.bounds,
      drag.area,
      {
        width: drag.bounds.width + (x - drag.x) * drag.zoom,
        height: drag.bounds.height + (y - drag.y) * drag.zoom,
      },
      false,
      s.current,
    );
    if (bounds.width !== s.bounds?.width || bounds.height !== s.bounds?.height) {
      win.setBounds(bounds);
      s.bounds = bounds;
      s.size = { width: bounds.width, height: bounds.height };
    }
    if (phase === 'end') s.resizing = undefined;
  };
  private trusted(e: IpcMainEvent) {
    return (
      this.window?.webContents === e.sender &&
      e.senderFrame === e.sender.mainFrame &&
      e.senderFrame?.url === this.surfaceUrl &&
      (this.surfaceOwner?.valid() ?? true)
    );
  }
  private click = (e: IpcMainEvent, session: string, view: number, index: number) => {
    const s = this.active;
    if (
      s &&
      s.id === session &&
      s.view === view &&
      !s.switching &&
      this.trusted(e) &&
      Number.isInteger(index) &&
      s.entries[index]
    )
      void this.choose(s, index);
  };
  private scroll = (e: IpcMainEvent, session: string, view: number, top: number) => {
    const s = this.active;
    if (
      s &&
      s.id === session &&
      s.view === view &&
      this.trusted(e) &&
      Number.isFinite(top) &&
      top >= 0
    )
      s.scrollTop = top;
  };
  private manage = (e: IpcMainEvent, session: string, view: number) => {
    const s = this.active;
    if (
      !s ||
      s.id !== session ||
      s.view !== view ||
      !s.current.manageLabel ||
      s.switching ||
      !this.trusted(e)
    )
      return;
    this.end(s);
    if (s.owner.valid()) void s.owner.manage().catch(() => this.report('open', s));
  };
  private close = (e: IpcMainEvent, session: string, view: number) => {
    const s = this.active;
    if (s && s.id === session && s.view === view && this.trusted(e)) this.end(s);
  };
  private navigateTo = (e: IpcMainEvent, session: string, view: number, id: unknown) => {
    const s = this.active;
    if (!s || s.id !== session || s.view !== view || !s.awaitingNavigation || !this.trusted(e))
      return;
    s.awaitingNavigation = false;
    const target = typeof id === 'string' ? s.request.views.get(id) : undefined;
    if (target && target !== s.current) void this.switchView(s, target);
    else if (this.window) {
      // Re-arm native selection when the Applet stays on the current view.
      void this.show(s, this.window).catch(() => {
        if (this.active === s) {
          this.end(s);
          this.report('open', s);
        }
      });
    }
  };
  private viewState = (e: IpcMainEvent, session: string, view: number, top: number) => {
    const s = this.active;
    if (
      s &&
      s.id === session &&
      s.view === view &&
      this.trusted(e) &&
      Number.isFinite(top) &&
      top >= 0
    )
      s.captureView?.(top);
  };
  private async captureView(s: Session) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const captured = new Promise<void>((resolve, reject) => {
      s.captureView = (top) => {
        s.scrollTop = top;
        resolve();
      };
      timeout = setTimeout(() => reject(Error('Palette view state timeout')), 10000);
    });
    try {
      this.window?.webContents.send('input-palette:capture-view', s.id, s.view);
      await captured;
    } finally {
      clearTimeout(timeout);
      s.captureView = undefined;
    }
  }
  private destroySurface() {
    const win = this.window;
    this.window = undefined;
    this.surfaceUrl = undefined;
    this.surfaceOwner = undefined;
    this.connected = false;
    if (win && !win.isDestroyed()) win.destroy();
  }
  private surface(s: Session) {
    const { url, legacyGuide } = s.request;
    const owner = legacyGuide === undefined ? s.owner : undefined;
    if (
      this.window &&
      !this.window.isDestroyed() &&
      this.surfaceUrl === url &&
      this.surfaceOwner?.id === owner?.id &&
      this.surfaceOwner?.generation === owner?.generation
    )
      return this.window;
    this.destroySurface();
    const win = new BrowserWindow({
      width: 1,
      height: 1,
      show: false,
      focusable: false,
      frame: false,
      type: 'toolbar',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      fullscreenable: false,
      webPreferences: {
        preload: this.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        partition: owner ? `input-palette:${owner.id}` : 'input-palette',
        additionalArguments: appearanceArguments(),
      },
    });
    this.window = win;
    this.surfaceOwner = owner;
    this.surfaceUrl = url;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('will-frame-navigate', (e) => e.preventDefault());
    win.webContents.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    win.webContents.session.setPermissionCheckHandler(() => false);
    win.webContents.once('render-process-gone', () => this.failedWindow(win));
    win.once('closed', () => {
      if (this.window !== win) return;
      this.destroySurface();
      if (this.active) this.end(this.active);
    });
    registerAppearance(win.webContents, url, { appletId: owner?.id });
    void win.loadURL(url).catch(() => this.failedWindow(win));
    return win;
  }
  private failedWindow(win: BrowserWindow) {
    if (this.window !== win) return;
    this.destroySurface();
    if (this.active) {
      const s = this.active;
      this.end(s);
      this.report('open', s);
    }
  }
  private hide() {
    this.presented = undefined;
    if (this.window && !this.window.isDestroyed()) {
      this.window.hide();
      if (this.connected) this.window.webContents.send('input-palette:model', null);
    }
  }
  open(
    expected: string | undefined,
    request: InputPaletteRequest | InputPopupRequest,
    owner: InputPaletteOwner,
    signal?: AbortSignal,
  ) {
    if ('ui' in request)
      return this.openSurface(
        expected,
        {
          url: request.ui,
          initialView: request.initialView,
          views: new Map(request.views.map((view) => [view.id, view])),
          includeHistory: request.includeHistory ?? false,
          labels: request.labels,
        },
        owner,
        signal,
      );
    const layout = {
      rowHeight: inputPaletteRowHeight,
      chromeHeight: inputPaletteChromeHeight(request.guide),
    };
    const views: InputPopupView[] = [
      {
        ...layout,
        id: 'snippets',
        title: request.titles.snippets,
        rows: request.rows.snippets,
        width: request.widths.snippets,
        manageLabel: request.manageLabel,
        emptyText: request.emptyText ?? hostText('inputPalette.empty'),
        source: 'items',
        entries: request.entries.map((entry) => ({
          ...entry,
          preview: entry.text.slice(0, 160).replace(/\r\n|\r|\n/g, ' '),
        })),
      },
      {
        ...layout,
        id: 'history',
        title: request.titles.history,
        rows: request.rows.history,
        width: request.widths.history,
        source: 'clipboard-history',
      },
    ];
    return this.openSurface(
      expected,
      {
        url: this.url,
        initialView: request.kind,
        views: new Map(views.map((view) => [view.id, view])),
        includeHistory: request.includeHistory,
        legacyGuide: request.guide,
      },
      owner,
      signal,
    );
  }
  private async openSurface(
    expected: string | undefined,
    request: SurfaceRequest,
    owner: InputPaletteOwner,
    signal?: AbortSignal,
  ) {
    if (!owner.valid()) return;
    const current = request.views.get(request.initialView);
    if (!current) return;
    if (this.active) {
      const same =
        this.active.current.id === current.id &&
        this.active.request.url === request.url &&
        this.active.owner.id === owner.id &&
        this.active.owner.generation === owner.generation;
      this.end(this.active);
      if (same) return;
    }
    if (this.presented) this.hide();
    const s: Session = {
      owner,
      request,
      id: randomUUID(),
      view: 0,
      current,
      expected,
      empty: current.emptyText ?? '',
      entries: [],
      selected: 0,
      scrollTop: 0,
      lists: new Map(),
      switching: false,
      pasteEpoch: this.pasteEpoch,
    };
    this.active = s;
    const cancel = () => this.end(s);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      if (signal?.aborted) {
        this.end(s);
        return;
      }
      // Keyboard selection is valid once native captures the target, including during first paint.
      if (current.source === 'items') Object.assign(s, this.items(current));
      const target = await this.input.capture(s.id, expected);
      if (!target || this.active !== s) {
        this.end(s);
        return;
      }
      s.expected = target.window;
      s.anchor = target.anchor;
      if (current.source === 'clipboard-history') {
        const list = await this.history(s);
        if (!list || this.active !== s) {
          this.end(s);
          return;
        }
        Object.assign(s, list);
      }
      await this.present(s);
    } catch {
      if (this.active === s) {
        this.end(s);
        this.report('open', s);
      }
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }
  private items(view: Extract<InputPopupView, { source: 'items' }>): PaletteList {
    return {
      entries: view.entries.map((entry) => ({
        ...entry,
        title: entry.name,
        preview: entry.preview ?? '',
      })),
      empty: view.emptyText ?? '',
      selected: 0,
      scrollTop: 0,
      size: undefined,
    };
  }
  private async history(s: Session): Promise<PaletteList | null> {
    const list = await this.input.history(s.id);
    if (!list) return null;
    return {
      empty: hostText(
        list.status === 'disabled'
          ? 'inputPalette.disabled'
          : list.status === 'denied'
            ? 'inputPalette.error.denied'
            : 'inputPalette.historyEmpty',
      ),
      selected: 0,
      scrollTop: 0,
      size: undefined,
      entries: list.rows.map((row) => ({
        item: row.id,
        name:
          row.kind === 'image'
            ? hostText('inputPalette.image')
            : row.preview.split(/\r\n|\r|\n/, 1)[0] || hostText('inputPalette.text'),
        preview:
          row.kind === 'image'
            ? ''
            : row.preview
                .split(/\r\n|\r|\n/)
                .slice(1)
                .join(' '),
        thumbnail: row.thumbnail,
      })),
    };
  }
  private async switchView(s: Session, target: InputPopupView) {
    try {
      // Scroll events can arrive after a native key notice. Capture the rendered view before switching.
      await this.captureView(s);
      if (this.active !== s) return;
      s.lists.set(s.current.id, {
        entries: s.entries,
        empty: s.empty,
        selected: s.selected,
        scrollTop: s.scrollTop,
        size: s.size,
      });
      // Invalidate clicks/scrolls queued by the previous view, while retaining the captured editor.
      s.view++;
      const list =
        s.lists.get(target.id) ??
        (target.source === 'items' ? this.items(target) : await this.history(s));
      if (this.active !== s) return;
      if (!list) {
        this.end(s);
        return;
      }
      s.current = target;
      Object.assign(s, list);
      await this.present(s);
    } catch {
      if (this.active === s) {
        this.end(s);
        this.report('open', s);
      }
    }
  }
  private async present(s: Session) {
    const point = s.anchor!,
      area = screen.getDisplayNearestPoint(point).workArea;
    const win = this.surface(s);
    s.bounds = inputPaletteBounds(
      point,
      area,
      s.entries.length,
      s.current.rows,
      false,
      s.size,
      s.current.width,
      s.current,
    );
    win.setBounds(s.bounds);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const rendered = new Promise<void>((resolve, reject) => {
      s.ready = resolve;
      timeout = setTimeout(() => reject(Error('Palette readiness timeout')), 10000);
    });
    try {
      if (this.connected) this.publish(s);
      await rendered;
    } finally {
      clearTimeout(timeout);
      s.ready = undefined;
    }
    if (this.active === s) await this.show(s, win);
  }
  private async show(s: Session, win: BrowserWindow) {
    s.switching = false;
    const ok = await this.input.setPopup(s.id, win, s.entries.length, s.request.views.size > 1);
    if (!ok || this.active !== s) {
      this.end(s);
      return;
    }
    this.presented = s.id;
    win.showInactive();
    // Reopening a hidden toolbar can leave it under the foreground editor on Windows.
    win.setAlwaysOnTop(true, 'pop-up-menu');
  }
  key(id: string, key: string) {
    const pending = this.confirmations.get(id);
    if (pending && key === 'cancel') {
      this.confirmations.delete(id);
      if (this.presented === id) this.hide();
      return;
    }
    const s = this.active;
    if (!s || s.id !== id) return;
    if (key === 'cancel') {
      this.end(s, false);
      return;
    }
    if (s.switching) return;
    if (key === 'left' || key === 'right') {
      this.navigate(s, key);
      return;
    }
    if (/^choose:[0-9]$/.test(key)) {
      const index = Number(key.slice(7));
      if (s.entries[index]) void this.choose(s, index);
      return;
    }
    if (key === 'choose') {
      if (s.entries.length) void this.choose(s, s.selected);
      else this.end(s);
      return;
    }
    if (!['up', 'down', 'page-up', 'page-down', 'home', 'end'].includes(key)) return;
    s.selected = inputPaletteSelection(key, s.selected, s.entries.length, s.current.rows);
    if (this.connected)
      this.window?.webContents.send('input-palette:selected', s.id, s.view, s.selected);
  }
  private navigate(s: Session, direction: InputPopupDirection) {
    if (s.request.views.size < 2) return;
    s.switching = true;
    s.resizing = undefined;
    if (s.request.legacyGuide !== undefined) {
      const target = s.request.views.get(s.current.id === 'snippets' ? 'history' : 'snippets')!;
      void this.switchView(s, target);
    } else {
      s.awaitingNavigation = true;
      this.window?.webContents.send('input-palette:navigate', s.id, s.view, direction);
    }
  }
  private choose(s: Session, index: number) {
    if (this.active !== s) return;
    s.resizing = undefined;
    this.confirmations.set(s.id, s);
    const claim = this.input.confirm(s.id).then(
      (ok) => ({ ok }),
      () => ({ ok: false, failed: true }),
    );
    // A new command can take the surface immediately; otherwise dismiss after the accepted input.
    this.active = undefined;
    s.ready?.();
    this.writes = this.writes.then(async () => {
      const entry = s.entries[index];
      let command: string | undefined;
      try {
        const accepted = await claim;
        if (!this.confirmations.has(s.id)) return;
        if (accepted.ok) {
          if ('command' in entry) command = entry.command;
          else await this.insert(s, entry);
        } else if ('failed' in accepted) this.report('send', s);
      } catch {
        if (this.confirmations.has(s.id)) this.report('send', s);
      } finally {
        if (this.presented === s.id) this.hide();
        if (this.confirmations.delete(s.id))
          await this.input.close(s.id).catch(() => {});
      }
      if (command && s.owner.valid())
        void s.owner.execute(command).catch(() => this.report('command', s));
    });
  }
  private async insert(s: Session, entry: Exclude<PaletteEntry, { command: string }>) {
    let stage: PaletteFailure = 'read';
    try {
      if (!s.owner.valid()) return;
      if (s.pasteEpoch !== this.pasteEpoch) {
        this.report('unconfirmed', s);
        return;
      }
      stage = 'send';
      const content = 'item' in entry
        ? { item: entry.item }
        : { text: entry.text, includeHistory: s.request.includeHistory };
      const result = await this.input.paste(s.id, content, () =>
        this.confirmations.has(s.id) && s.owner.valid(),
      );
      if (result === 'deleted' && this.presented === s.id && this.confirmations.has(s.id))
        void this.openSurface(s.expected, { ...s.request, initialView: s.current.id }, s.owner);
      if (result === 'submitted' || result === 'unconfirmed') this.pasteEpoch++;
      if (
        (result === 'modifiers' || result === 'unconfirmed' || result === 'denied') &&
        this.confirmations.has(s.id)
      )
        this.report(result, s);
    } catch {
      if (stage === 'send') this.pasteEpoch++;
      if (this.confirmations.has(s.id)) this.report(stage, s);
    }
  }
  private end(s: Session, notify = true) {
    if (this.active !== s) return;
    s.resizing = undefined;
    this.active = undefined;
    s.ready?.();
    s.captureView?.(s.scrollTop);
    if (notify) void this.input.close(s.id).catch(() => {});
    this.hide();
  }
  disconnected() {
    this.confirmations.clear();
    if (this.active) this.end(this.active, false);
  }
  reconcile() {
    if (this.active && !this.active.owner.valid()) this.end(this.active);
    for (const [id, s] of this.confirmations) {
      if (s.owner.valid()) continue;
      this.confirmations.delete(id);
      if (this.presented === id) this.hide();
      void this.input.close(id).catch(() => {});
    }
    if (this.surfaceOwner && !this.surfaceOwner.valid()) this.destroySurface();
  }
  dispose() {
    this.unsubscribe();
    for (const s of this.confirmations.values())
      void this.input.close(s.id).catch(() => {});
    this.confirmations.clear();
    if (this.active) this.end(this.active);
    this.destroySurface();
    ipcMain.removeListener('input-palette:connect', this.connect);
    ipcMain.removeListener('input-palette:choose', this.click);
    ipcMain.removeListener('input-palette:ready', this.ready);
    ipcMain.removeListener('input-palette:manage', this.manage);
    ipcMain.removeListener('input-palette:scroll', this.scroll);
    ipcMain.removeListener('input-palette:view-state', this.viewState);
    ipcMain.removeListener('input-palette:resize', this.resize);
    ipcMain.removeListener('input-palette:navigate-to', this.navigateTo);
    ipcMain.removeListener('input-palette:close', this.close);
  }
}
