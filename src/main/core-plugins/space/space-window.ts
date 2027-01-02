import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { BrowserWindow, screen, type IpcMainInvokeEvent } from 'electron';
import { hostText } from '../../../shared/i18n';
import { spaceWorkViewName } from '../../../shared/space';
import { isSpaceDisplayRequest, type SpacePageRequest } from '../../../shared/space-page';
import type { HostPageAction } from '../../../shared/host-pages';
import type { SpaceManagementLayout, SpaceManagementTarget } from '../../../shared/space-management';
import { appearanceArguments, registerAppearance } from '../../core/workspace/appearance-host';
import { HostPages } from '../../core/workspace/host-pages';
import { NavigationHistory, type NavigationPlace } from '../../core/workspace/navigation-history';
import type { SpaceHost } from './space-host';
import type { SpaceManagementHost } from './space-management-session';
import type { SpaceViewStateStore } from './space-view-state';
import { fitWindowState, restoreWindowBounds } from '../../core/workspace/window-state';

const documentUrl = 'appdock://host/space-window.html';

function trackPlacement(window: BrowserWindow, view: SpaceViewStateStore, diagnostic: (error: unknown) => void) {
  const read = () => ({ bounds: window.getNormalBounds(), maximized: window.isMaximized() });
  let last = read();
  let dragging = false;
  const changed = () => {
    if (dragging || window.isDestroyed() || !window.isVisible() || window.isMinimized() || window.isFullScreen()) return;
    const current = read();
    if (isDeepStrictEqual(last, current)) return;
    try {
      view.saveWindowPlacement(current);
      last = current;
    } catch (error) { diagnostic(error); }
  };
  // Windows emits intermediate move/resize events during a drag. Persist on release.
  const begin = () => { dragging = true; };
  const finish = () => { dragging = false; changed(); };
  window.on('will-move', begin).on('will-resize', begin);
  window.on('move', changed).on('resize', changed);
  window.on('moved', finish).on('resized', finish);
  window.on('maximize', finish).on('unmaximize', finish);
}

export async function openSpaceWindow(options: {
  opener: BrowserWindow;
  view: SpaceViewStateStore;
  layout: Pick<SpaceManagementHost, 'layout' | 'save'>;
  create(window: BrowserWindow, management: SpaceManagementHost, refresh: () => void, block: () => () => void): SpaceHost;
  chooseDirectory(window: BrowserWindow, options: unknown): Promise<string | null>;
  register(window: BrowserWindow, host: SpaceHost, refresh: () => void, allowClose: () => Promise<boolean>): void;
  remove(window: BrowserWindow): void;
  show(window: BrowserWindow): void | Promise<void>;
  diagnostic(error: unknown): void;
}) {
  const area = screen.getDisplayMatching(options.opener.getBounds()).workArea;
  const origin = options.opener.getBounds();
  const width = Math.min(area.width, Math.max(720, origin.width));
  const height = Math.min(area.height, Math.max(480, origin.height));
  const placement = options.view.windowPlacement();
  const saved = placement && fitWindowState(placement,
    [area, ...screen.getAllDisplays().map((display) => display.workArea)], { width: 1, height: 1 });
  const bounds = saved?.bounds ?? {
    width, height,
    x: Math.max(area.x, Math.min(origin.x + 28, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(origin.y + 28, area.y + area.height - height)),
  };
  const window = new BrowserWindow({
    ...bounds,
    show: false, autoHideMenuBar: true, title: hostText('space.title'),
    webPreferences: {
      preload: path.join(__dirname, '../../space-window-preload.js'),
      additionalArguments: appearanceArguments(), sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  });
  const contents = window.webContents;
  let place: NavigationPlace = { route: 'space' };
  const history = new NavigationHistory(place);
  let request = 0;
  let nativeBlocks = 0;
  let nativeIdle: Promise<void> | undefined;
  let releaseIdle: (() => void) | undefined;
  let modal = false;
  let closing = false;
  let page: HostPages | undefined;
  const refresh = () => {
    if (window.isDestroyed()) return;
    const definition = options.view.selectedWorkView();
    const name = spaceWorkViewName(definition, hostText);
    const title = name + ' — ' + hostText('space.title');
    if (window.getTitle() !== title) window.setTitle(title);
    page?.refresh();
  };
  const allowLeave = async () => {
    const answer = page?.allowNavigation();
    if (!answer) return true;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return answer;
  };
  const visit = async (target?: SpaceManagementTarget) => {
    if (target && target.section === place.spaceManagement?.section) return;
    if (place.spaceManagement && !(await allowLeave())) return;
    const replace = !!place.spaceManagement;
    const previous = history.target('back');
    if (!target && previous && !previous.spaceManagement && history.arrive('back', previous)) place = previous;
    else {
      place = { route: 'space', spaceManagement: target };
      history.visit(place, replace);
    }
    request++;
    refresh();
  };
  const move = async (direction: 'back' | 'forward') => {
    const target = history.target(direction);
    if (!target || !(await allowLeave()) || !history.arrive(direction, target)) return;
    place = target;
    request++;
    refresh();
  };
  const localLayout: SpaceManagementLayout = {};
  const management: SpaceManagementHost = {
    place: () => {
      if (!place.spaceManagement) return;
      const { current, retained } = history.entryKeys();
      return { visit: current, retained, target: place.spaceManagement, navigationRequest: request };
    },
    open: visit,
    close: () => visit(),
    layout: () => {
      const { section, selectedId, selectedFolderId, selectedExtensionId, ...shared } = options.layout.layout();
      return { ...shared, ...localLayout };
    },
    save: (patch) => {
      const shared = { ...patch };
      for (const field of ['section', 'selectedId', 'selectedFolderId', 'selectedExtensionId'] as const) {
        if (Object.hasOwn(shared, field)) Object.assign(localLayout, { [field]: shared[field] });
        delete shared[field];
      }
      if (Object.keys(shared).length) options.layout.save(shared);
    },
  };
  const block = () => {
    if (!nativeBlocks++) nativeIdle = new Promise<void>((resolve) => { releaseIdle = resolve; });
    return () => {
      if (!--nativeBlocks) { releaseIdle?.(); nativeIdle = undefined; releaseIdle = undefined; }
    };
  };
  let host: SpaceHost | undefined;
  let registered = false;
  try {
    if (saved) restoreWindowBounds(window, saved.bounds);
    host = options.create(window, management, refresh, block);
    const owner = host;
    page = new HostPages({
      route: () => 'space', ready: () => true, visible: () => window.isVisible() && !window.isMinimized(),
      blocked: () => modal || nativeBlocks > 0,
      available: (kind) => kind === 'space', displayRequest: isSpaceDisplayRequest,
      create: (request) => {
        if (request.kind !== 'space' || request.route !== 'space') throw Error('Invalid Space page');
        return owner.session(request);
      },
      changed: (model) => contents.send('dock:pages:changed', model),
    });
    const pages = page;
    function handle<T, R>(channel: string, run: (arg: T) => R) {
      contents.ipc.handle(channel, (event: IpcMainInvokeEvent, value: T) => {
        if (event.sender !== contents || !event.senderFrame || event.senderFrame !== contents.mainFrame ||
            event.senderFrame.url !== documentUrl) throw Error('Invalid Space window');
        return run(value);
      });
    }
    handle('dock:pages:open', (value: SpacePageRequest) => pages.open(value));
    handle('dock:pages:get', (id: string) => pages.get(id));
    handle('dock:pages:act', (value: HostPageAction) => pages.act(value));
    handle('dock:pages:close', (id: string) => pages.close(id));
    handle('dock:hostModal', (state: string) => { modal = state === 'open' || state === 'confirm'; });
    handle('space-window:choose-directory', async (value: unknown) => {
      if (place.spaceManagement?.section !== 'folder-sources') throw Error('Invalid Space management visit');
      const release = block();
      try { return await options.chooseDirectory(window, value); } finally { release(); }
    });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    const reset = () => { pages.close(); modal = false; };
    contents.on('did-start-navigation', (event) => { if (event.isMainFrame && !event.isSameDocument) reset(); });
    contents.on('render-process-gone', reset);
    const travel = async (direction: 'back' | 'forward') => {
      if (modal || nativeBlocks || (direction !== 'back' && direction !== 'forward')) return;
      if (place.spaceManagement || history.target(direction)?.spaceManagement) return move(direction);
      const current = pages.get();
      if (current?.kind === 'space')
        await pages.act({ type: 'space', id: current.id, revision: current.revision, command: direction });
    };
    handle('space-window:history', travel);
    window.on('app-command', (event, command) => {
      if (command === 'browser-backward' || command === 'browser-forward') {
        event.preventDefault();
        void travel(command === 'browser-backward' ? 'back' : 'forward').catch(options.diagnostic);
      }
    });
    window.on('close', (event) => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      void (async () => {
        if (!await allowLeave()) return;
        await nativeIdle;
        if (await owner.operations.prepareStop(async () => 'wait') && !window.isDestroyed()) window.destroy();
      })().catch(options.diagnostic).finally(() => { closing = false; });
    });
    window.once('closed', () => { pages.dispose(); options.remove(window); });
    window.on('show', refresh);
    window.on('restore', refresh);
    window.on('minimize', refresh);
    window.on('hide', refresh);
    window.on('page-title-updated', (event) => event.preventDefault());
    registerAppearance(contents, documentUrl);
    options.register(window, owner, refresh, allowLeave);
    registered = true;
    window.setMenu(null);
    await window.loadURL(documentUrl);
    if (window.isDestroyed()) throw Error('Space window closed during startup');
    refresh();
    await options.show(window);
    if (saved?.maximized) window.maximize();
    trackPlacement(window, options.view, options.diagnostic);
  } catch (error) {
    if (!window.isDestroyed()) window.destroy();
    if (!registered) await host?.close().catch(options.diagnostic);
    throw error;
  }
}
