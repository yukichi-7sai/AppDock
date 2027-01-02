import path from 'node:path';
import { ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { pageKey } from '../shared/applet-pages';
import type { AutomationAction } from '../shared/automation';
import { normalizeShortcutInput } from '../shared/commands';
import type { DockApi, ExtensionSnapshot, HostSnapshot, Settings } from '../shared/contracts';
import { hostText } from '../shared/i18n';
import { operationFeedbackChannels } from '../shared/operation-feedback';
import type { CommandPaletteRequest } from '../shared/overlays';
import { startPageState } from '../shared/start-page';
import { AutomationError } from './core/automation/appdock-api';
import { localPageSource, updatePageViewport } from './core/extensions/applet-pages';
import type { AppletManagement } from './core/extensions/applet-management';
import { auditCall } from './core/logging/audit-log';
import type { CommandPaletteSession } from './core/commands/command-palette';
import type { DeviceSettingsStore } from './core/settings/device-settings-store';
import type { ExtensionManager } from './core/extensions/extensions';
import type { GestureHtmlFiles } from './core-plugins/gestures/gesture-html-files';
import type { GestureIndicatorHost } from './core-plugins/gestures/gesture-indicator-host';
import type { GestureManager } from './platform/windows/input/gestures';
import type { HostModalLayer } from './core/workspace/host-modal-layer';
import type { HostPages } from './core/workspace/host-pages';
import type { hostStartupTiming } from './core/logging/host-startup-timing';
import type { HostLog } from './core/logging/log';
import type { OperationFeedbackReporter } from './core/notifications/operation-feedback';
import type { OverlayHost } from './core/workspace/overlay-host';
import type { PageCollectionManager } from './core/extensions/page-collections';
import type { PortableUpdates } from './platform/windows/updates/portable-updates';
import type { RibbonHost } from './core/workspace/ribbon-host';
import type { SettingImageAssets } from './core/settings/setting-image-assets';
import { SettingsConflictError } from './core/settings/settings';
import type { SettingsInputSession } from './core/settings/settings-input-session';
import { projectSettingsIndex } from './core/settings/settings-page';
import type { SettingsPageHost } from './core/settings/settings-page-host';
import type { SettingsReadScope } from './core/settings/settings-read-scope';
import type { StartupUiBarrier } from './core/runtime/startup';
import type { NavigationCoordinator } from './core/workspace/ui-presentation';
import type { WindowBarHost } from './core/workspace/window-bar-host';
import type { WindowsLaunch } from './platform/windows/launch';

export interface HostIpcContext {
  baseDirectory: string;
  manager: ExtensionManager;
  log: HostLog;
  operationFeedback: OperationFeedbackReporter;
  gestureHtmlFiles: GestureHtmlFiles;
  settingImages: SettingImageAssets;
  navigation: NavigationCoordinator;
  settings: DeviceSettingsStore;
  settingsEditing: SettingsInputSession;
  settingsReads: SettingsReadScope;
  settingsNavigation: { query: string };
  settingsInputFlushes: Map<string, () => void>;
  pageCollections: PageCollectionManager;
  updater: PortableUpdates;
  appletManagement: AppletManagement;
  launch: WindowsLaunch;
  startupUi: StartupUiBarrier;
  hostStartupTiming: typeof hostStartupTiming;
  readonly globalShortcutOwnership: ReadonlySet<string>;
  isAuthorizedHostEvent(event: IpcMainInvokeEvent): boolean;
  isUiReady(): boolean;
  isQuitting(): boolean;
  getWindow(): BrowserWindow | null;
  getGestureIndicatorHost(): GestureIndicatorHost | undefined;
  getSettingsPageHost(): SettingsPageHost | undefined;
  getRibbonHost(): RibbonHost | undefined;
  getWindowBarHost(): WindowBarHost | undefined;
  getOverlayHost(): OverlayHost | undefined;
  getHostPages(): HostPages | undefined;
  getPaletteSession(): CommandPaletteSession | undefined;
  getHostModalLayer(): HostModalLayer | undefined;
  getGestures(): GestureManager | undefined;
  sendToMainWindow(channel: string, ...args: unknown[]): void;
  snapshot(): HostSnapshot | undefined;
  flushSettingsInputs(): Promise<void>;
  notifyUpdatedWindowShown(): void;
  executeHostAutomationAction(action: AutomationAction): Promise<unknown>;
  openCommandPalette(request: CommandPaletteRequest): Promise<unknown>;
  allApplets(): ExtensionSnapshot[];
  openExistingPage(
    extensionId: string,
    pageId: string,
    presentation: { valid(): boolean; background: boolean },
  ): Promise<void>;
  executeCommand(id: string): Promise<unknown>;
  chooseSettingsDirectory(options?: unknown): Promise<string | null>;
  dispatchShortcut(keys: string[]): Promise<unknown>;
  syncHotKeys(retry?: boolean): Promise<unknown>;
  setShortcutRecording: DockApi['setShortcutRecording'];
  setShortcutCapture: DockApi['setShortcutCapture'];
  changed(): void;
  restoreSettingsBackup(): Promise<unknown>;
  assertSettingsWritable(): void;
  prepareSettings(value: Settings): Settings;
  commitSettings(next: Settings, revision: number): unknown;
  applyWindowAction(action: string): void;
}

export function registerHostIpc(context: HostIpcContext): void {
  const {
    baseDirectory,
    manager,
    log,
    operationFeedback,
    gestureHtmlFiles,
    settingImages,
    navigation,
    settings,
    settingsEditing,
    settingsReads,
    settingsNavigation,
    settingsInputFlushes,
    pageCollections,
    updater,
    appletManagement,
    launch,
    startupUi,
    hostStartupTiming: startupTimingService,
    isAuthorizedHostEvent,
    sendToMainWindow,
    snapshot,
    flushSettingsInputs,
    notifyUpdatedWindowShown,
    executeHostAutomationAction,
    openCommandPalette,
    allApplets,
    openExistingPage,
    executeCommand,
    chooseSettingsDirectory,
    dispatchShortcut,
    syncHotKeys,
    setShortcutCapture,
    changed,
    restoreSettingsBackup,
    assertSettingsWritable,
    prepareSettings,
    commitSettings,
    applyWindowAction,
  } = context;

  const validateUpdateTarget = (id?: string) => {
    if (id !== undefined && (typeof id !== 'string' || !manager.items.has(id)))
      throw new Error(hostText('services.index.appletMissing'));
  };

  const handle = <A extends unknown[]>(channel: string, callback: (...args: A) => unknown) =>
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isAuthorizedHostEvent(event))
        throw new Error(hostText('services.index.unauthorizedSurface'));
      try {
        return operationFeedbackChannels.has(channel)
          ? await operationFeedback.capture(() => callback(...(args as A)))
          : await callback(...(args as A));
      } catch (error) {
        if (
          channel === 'dock:executeCommand' &&
          error instanceof AutomationError &&
          error.code === 'CANCELLED'
        )
          throw error;
        // Record the operation and error, never its settings/authentication arguments.
        log.write(
          'error',
          'host',
          `${channel}: ${error instanceof Error ? error.message : String(error)}`,
        );
        throw error;
      }
    });

  handle('dock:snapshot', snapshot);
  handle('dock:gesturePractice:region',
    (...[token, kind, bounds]: Parameters<DockApi['gesturePractice']['region']>) => {
      const capture = context.getGestures();
      if (!capture || typeof token !== 'string' || !/^[\da-f-]{36}$/i.test(token) ||
          (kind !== 'mouse' && kind !== 'touchpad')) return false;
      const window = context.getWindow();
      if (!bounds || !window || window.isDestroyed() || !window.isVisible() ||
          !context.getSettingsPageHost()?.isOpen()) return capture.setPractice(token);
      const { left, top, right, bottom } = bounds;
      if (![left, top, right, bottom].every(Number.isSafeInteger) || left < 0 || top < 0 ||
          right <= left || bottom <= top) return capture.setPractice(token);
      return capture.setPractice(token, {
        token, kind, left, top, right, bottom,
        window: window.getNativeWindowHandle().readBigUInt64LE().toString(),
      });
    },
  );
  handle('dock:gestureIndicators:list', () => gestureHtmlFiles.list());
  handle(
    'dock:gestureIndicators:report',
    (...args: Parameters<typeof gestureHtmlFiles.report>) => gestureHtmlFiles.report(...args),
  );
  handle('dock:gestureIndicators:reload', () => {
    const catalog = gestureHtmlFiles.reload();
    context.getGestureIndicatorHost()?.refreshTemplates();
    sendToMainWindow('dock:gestureIndicators:changed');
    return catalog;
  });
  handle('dock:settingAssets:pickImage', () => {
    const source = navigation.state.request;
    return settingImages.pick(
      null,
      () => !context.isQuitting() && navigation.state.request === source,
    );
  });
  handle('dock:settingAssets:previewImage', (...args: Parameters<typeof settingImages.preview>) =>
    settingImages.preview(...args),
  );
  handle('dock:settingsEditing', () => settingsEditing.snapshot());
  handle('dock:settingsEditingMetadata', () => settingsEditing.metadata());
  handle('dock:flushSettings', () => flushSettingsInputs());
  handle('dock:editSettings', async (request: Parameters<typeof settingsEditing.act>[0]) => {
    if (['reload', 'select-page', 'mode'].includes(request?.action?.type)) {
      request = { ...request, editRevision: settingsEditing.metadata().editRevision };
    }
    if (request?.action?.type === 'select-page' && request.action.pageId === 'applets') {
      await navigation.selectSettings('applets', {}, () => request.sessionId === settingsEditing.metadata().sessionId);
      return settingsEditing.snapshot();
    }
    const result = await settingsEditing.act(request);
    if (
      request.action.type === 'select-page' &&
      !navigation.history.availability.back &&
      !navigation.history.availability.forward
    )
      navigation.recordSettings(true);
    return result;
  });
  handle('dock:settingsPage:index', () =>
    settingsReads.run(() =>
      settingsEditing.read(() =>
        projectSettingsIndex(
          settingsEditing.catalog(),
          settingsEditing.metadata().pageId,
          settingsNavigation.query,
          settings.value.host.language,
        ),
      ),
    ),
  );
  handle('dock:settingsPage:open', (...args: Parameters<SettingsPageHost['open']>) =>
    context.getSettingsPageHost()!.open(...args),
  );
  handle('dock:settingsPage:get', (...args: Parameters<SettingsPageHost['get']>) =>
    context.getSettingsPageHost()!.get(...args),
  );
  handle('dock:settingsPage:ack', (id: string, revision: number) =>
    context.getSettingsPageHost()!.acknowledge(id, revision),
  );
  handle('dock:settingsPage:act', (...args: Parameters<SettingsPageHost['act']>) =>
    context.getSettingsPageHost()!.act(...args),
  );
  handle('dock:settingsPage:input', (...args: Parameters<SettingsPageHost['input']>) =>
    context.getSettingsPageHost()!.input(...args),
  );
  handle('dock:settingsPage:palette', (...args: Parameters<SettingsPageHost['palette']>) =>
    context.getSettingsPageHost()!.palette(...args),
  );
  handle(
    'dock:settingsPage:previewImage',
    (...args: Parameters<SettingsPageHost['previewImage']>) =>
      context.getSettingsPageHost()!.previewImage(...args),
  );
  handle('dock:settingsPage:navigate', (...args: Parameters<SettingsPageHost['navigate']>) =>
    context.getSettingsPageHost()!.navigate(...args),
  );
  handle('dock:settingsPage:close', (id: unknown) => {
    if (typeof id !== 'string') throw Error('Invalid settings connection');
    context.getSettingsPageHost()?.close(id);
  });
  handle('dock:focusRibbon', (...args: Parameters<RibbonHost['focus']>) =>
    context.getRibbonHost()?.focus(...args),
  );
  handle('dock:hostUiRendered', () => {
    if (context.isUiReady() && !context.isQuitting()) {
      startupTimingService.mark('renderer');
      startupUi.rendererReady();
      notifyUpdatedWindowShown();
    }
  });
  handle('dock:barViewport', (...args: Parameters<WindowBarHost['viewport']>) =>
    context.getWindowBarHost()?.viewport(...args),
  );
  handle('dock:focusBar', (...args: Parameters<WindowBarHost['focus']>) =>
    context.getWindowBarHost()?.focus(...args),
  );
  handle('dock:navigate', (route: string | null, restore?: true) =>
    restore === true && route !== null ? navigation.restore(route) : navigation.navigate(route),
  );
  handle('dock:ribbonViewport', (...args: Parameters<RibbonHost['viewport']>) =>
    context.getRibbonHost()?.viewport(...args),
  );
  handle('dock:overlayViewport', (...args: Parameters<OverlayHost['viewport']>) =>
    context.getOverlayHost()?.viewport(...args),
  );
  handle('dock:pages:open', (...args: Parameters<HostPages['open']>) =>
    context.getHostPages()!.open(...args),
  );
  handle('dock:pages:get', (...args: Parameters<HostPages['get']>) =>
    context.getHostPages()!.get(...args),
  );
  handle('dock:pages:act', (...args: Parameters<HostPages['act']>) =>
    context.getHostPages()!.act(...args),
  );
  handle('dock:pages:close', (...args: Parameters<HostPages['close']>) =>
    context.getHostPages()?.close(...args),
  );
  handle('dock:automation', (action: AutomationAction) =>
    auditCall(
      {
        source: 'automation',
        name: 'ipc.automation',
        metadataOnly: true,
        actor: { kind: 'host-ui', name: 'AppDock', identitySource: 'host-observed' },
      },
      () => executeHostAutomationAction(action),
    ),
  );
  handle('dock:settingsInputsFlushed', (id: unknown) => {
    if (typeof id !== 'string') throw Error('Invalid input flush');
    settingsInputFlushes.get(id)?.();
  });
  handle('dock:openCommandPalette', (request: CommandPaletteRequest) =>
    openCommandPalette(request),
  );
  handle('dock:cancelCommandPalette', (requestId: string) => {
    const paletteSession = context.getPaletteSession();
    if (paletteSession?.request.requestId === requestId) paletteSession.cancel('owner-disposed');
  });
  handle(
    'dock:openAppletPage',
    async (extensionId: string, pageId: string, navigationRequest?: number) => {
      if (navigationRequest !== undefined) {
        const key = pageKey(extensionId, pageId);
        if (navigation.state.request !== navigationRequest) return;
        const current = navigation.lease(key);
        const valid = () =>
          current() &&
          !context.isQuitting() &&
          startPageState(key, settings.value, allApplets()) === 'open';
        if (!valid()) return;
        const presentation = { valid, background: true };
        try {
          await openExistingPage(extensionId, pageId, presentation);
          if (
            current() &&
            !context.isQuitting() &&
            startPageState(key, settings.value, allApplets()) !== 'open'
          )
            await navigation.navigate(null);
        } catch (error) {
          if (current() && !context.isQuitting()) {
            await navigation.navigate(null);
            throw error;
          }
        }
        return;
      }
      const collectionPage = pageId === 'main' && pageCollections.find(extensionId);
      if (collectionPage) return pageCollections.open(collectionPage);
      const extension = manager.items.get(extensionId);
      const page = [...(extension?.manifest.pages ?? []), ...(extension?.dynamicPages ?? [])].find(
        (entry) => entry.id === pageId,
      );
      if (!page) throw Error(hostText('services.index.appletPageMissing'));
      await executeCommand(page.openCommand);
    },
  );
  handle('dock:pageViewport', updatePageViewport);

  ipcMain.handle('applet-page:snapshot', (event) => localPageSource(event).snapshot());
  ipcMain.handle('applet-page:execute', (event, id: unknown) => localPageSource(event).execute(id));
  ipcMain.handle('applet-page:call', (event, operation: unknown, input: unknown) => {
    const source = localPageSource(event);
    if (!source.call) throw Error(hostText('services.index.pageApiUnsupported'));
    return source.call(operation, input);
  });
  handle('dock:chooseDirectory', (options: Parameters<typeof chooseSettingsDirectory>[0]) =>
    chooseSettingsDirectory(options),
  );
  handle('dock:checkUpdates', async (id?: string) => {
    validateUpdateTarget(id);
    await updater.check([id ?? 'host']);
    return updater.state.results.find((result) => result.id === (id ?? 'host'))!;
  });
  handle('dock:cancelUpdates', () => updater.cancel());
  handle('dock:checkAllUpdates', () => executeCommand('appdock.updates.check'));
  handle('dock:installUpdates', (target: string) => {
    if (
      typeof target !== 'string' ||
      (target !== 'all' && target !== 'host' && target !== 'applets' && !manager.items.has(target))
    )
      throw Error(hostText('services.index.invalidUpdateTarget'));
    return target === 'all' || target === 'host'
      ? executeCommand(
          target === 'all' ? 'appdock.updates.installAll' : 'appdock.updates.installHost',
        )
      : updater.install(target);
  });
  handle('dock:openReleases', (id?: string) => {
    validateUpdateTarget(id);
    const result = updater.state.results.find((entry) => entry.id === (id ?? 'host'));
    if (
      !result?.releaseUrl ||
      !/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/releases$/.test(result.releaseUrl)
    )
      throw new Error(hostText('services.index.invalidGithubSource'));
    return shell.openExternal(result.releaseUrl);
  });
  handle('dock:startExtensionNow', (id: string) => {
    if (manager.items.get(id)?.state !== 'waiting')
      throw new Error(hostText('services.index.delayedAppletMissing'));
    return manager.restart(id, true);
  });
  handle('dock:dispatchShortcut', async (key: unknown) => {
    const window = context.getWindow();
    if (!window || window.isDestroyed() || !window.isFocused()) return;
    const normalized = normalizeShortcutInput(key);
    if (normalized.some((item) => context.globalShortcutOwnership.has(item))) return;
    return dispatchShortcut(normalized);
  });
  handle('dock:retryGlobalHotKeys', () => syncHotKeys(true));
  handle('dock:hostModal', (state: unknown) => {
    if (state !== 'none' && state !== 'open' && state !== 'confirm')
      throw Error('Invalid modal state');
    context.getHostModalLayer()?.setState(state);
  });

  handle('dock:setShortcutRecording', context.setShortcutRecording);
  handle('dock:setShortcutCapture', setShortcutCapture);
  handle('dock:refreshLaunchState', async () => {
    const state = await launch.refresh();
    changed();
    return state;
  });
  handle('dock:restoreSettingsBackup', async (revision: number) => {
    if (revision !== settings.revision)
      throw new SettingsConflictError(hostText('services.index.settingsChanged'));
    return restoreSettingsBackup();
  });
  handle('dock:saveSettings', async (value: Settings, revision: number) => {
    assertSettingsWritable();
    const next = prepareSettings(value);
    return launch.save(
      next.host,
      settings.value.host,
      () => settings.assertRevision(revision),
      () => commitSettings(next, revision),
    );
  });
  handle('dock:setPinnedCommands', (ids: string[]) =>
    settings.save({ ...settings.value, pinnedCommands: ids }, settings.revision),
  );
  handle('dock:toggleExtension', async (id: string, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw Error(hostText('services.index.invalidEnabled'));
    await appletManagement.run(id, enabled ? 'enable' : 'disable');
  });
  handle('dock:restartExtension', async (id: string) => {
    await appletManagement.run(id, 'restart');
    operationFeedback.report('applets', 'Applet', hostText('services.index.appletRestarted'));
  });
  handle('dock:executeCommand', (id: string) => executeCommand(id));
  handle('dock:openPath', async (kind: string) => {
    const target = (
      {
        settings: settings.file,
        extensions: path.join(baseDirectory, 'extensions'),
        logs: log.directory,
      } as Record<string, string>
    )[kind];
    if (!target) throw new Error(hostText('services.index.directoryMissing'));
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
  });
  handle('dock:windowAction', (action: string) => {
    applyWindowAction(action);
  });
}
