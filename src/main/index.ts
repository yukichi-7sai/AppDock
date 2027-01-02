import { validSpaceManagementLayout, type SpaceManagementLayout } from '../shared/space-management';
import { createCredentialCipher } from './platform/electron/safe-storage';
import { buildSettingsPageAuxiliaryContent } from './settings-page-auxiliary';
import { appletWorkspaceActions, buildSettingsPageActions } from './settings-page-actions';
import { registerHostIpc } from './ipc-handlers';
import { SettingAssetPicker } from './core/settings/setting-asset-picker';
import { SettingImageAssets } from './core/settings/setting-image-assets';
import { SettingSoundAssets } from './core/settings/setting-sound-assets';
import type { McpIntegration } from './core-plugins/mcp-integration/index';
import { CorePlugins } from './core-plugins/core-plugins';
import { CorePluginManagementPage } from './core-plugins/management-page';
import { SpaceViewStateStore } from './core-plugins/space/space-view-state';
import { fileClipboard } from './core/storage/file-clipboard';
import { isSpaceDisplayRequest } from '../shared/space-page';
import type { SpaceGenerationKind } from '../shared/space-generation';
import { gestureAssignmentActions } from './core-plugins/gestures/gesture-assignment-actions';
import type { ProviderActor } from './core/extensions/service-providers';
import { AppletProviders } from './core/extensions/applet-providers';
import { captureOperationIssue } from '../shared/operation-issue';
import { CommandSetService } from './core/commands/command-sets';
import { CommandSetCatalog } from './core/commands/command-set-catalog';
import { commandTriggerBindings, isCommandTriggerKind } from '../shared/command-triggers';
import { generationPresetProblems } from './core-plugins/generation-ai/generation-preset-source';
import { FolderSourceRegistry } from './core/storage/folder-source-registry';
import { setHttpErrorLog, logHttpErrorBody } from './core/runtime/http-client';
import {
  failureDetails,
  logFailureDiagnostic,
  setFailureDiagnosticLog,
} from './core/logging/failure-diagnostics';
import { setAuditOutput, auditCall, auditEntity, captureAuditLink } from './core/logging/audit-log';
import { appletAuditSecretKeys, setAuditSecretKeys } from './core/logging/audit-redaction';
import { setLogPrivacySettings, speakAppletId } from './core/logging/log-privacy';
import { replaceNotificationPreference } from '../shared/notification-preference-edit';
import { hostStartupTiming } from './core/logging/host-startup-timing';
import {
  configureGraphics,
  GraphicsDiagnosticsService,
  graphicsRestartRequired,
} from './platform/electron/graphics';
import { SettingsReadScope } from './core/settings/settings-read-scope';
import { HostSnapshotCache } from './core/workspace/host-snapshot';
import { startupAssetReferences } from './core/runtime/startup-assets';
import { SettingsServiceTargets } from './core/settings/settings-service-targets';
import { hostText } from '../shared/i18n';
import {
  hostActionCommands,
  inputPauseCommand,
  inputPauseKinds,
  inputPausePrefixes,
} from '../shared/host-action-commands';
import { hostToggleCommand } from '../shared/host-toggle-settings';
import { applyHostToggle } from '../shared/host-toggle-apply';
import { displayZoomChoices } from '../shared/display-zoom';
import { quoteFontFamily } from '../shared/display-fonts';
import { HostCommandSession } from './core/commands/host-command-session';
import { validRepository } from '../shared/versions';
import { isDialogNavigationShortcut } from '../shared/commands';
import { StartupUiBarrier } from './core/runtime/startup';
import { takeUpdateStartupSignal } from './platform/windows/updates/update-startup-signal';
import { physicalFs } from './platform/electron/physical-fs';
import type { GestureIndicatorHost } from './core-plugins/gestures/gesture-indicator-host';
import { GestureHtmlFiles, gestureHtmlDirectory } from './core-plugins/gestures/gesture-html-files';
import { spaceHtmlSources } from './core-plugins/space/space-html-source';
import { spaceHtmlPreviewUrl } from '../shared/space-extensions';
import type { TouchpadBridgeManager } from './platform/windows/input/touchpad-bridge';
import { touchpadTriggerContext } from '../shared/touchpad-indicator';
import {
  defaultTouchpadGestures,
  touchpadTriggerEnablement,
  planTouchpadCommands,
  touchpadId,
  touchpadInputId,
} from '../shared/touchpad-gestures';
import { customCommandInputOperation } from './core/commands/custom-command-input';
import {
  configureDisplayZoom,
  registerDisplayZoom,
  refreshDisplayZoom,
} from './platform/electron/display-zoom-host';
import {
  appearanceArguments,
  configureAppearance,
  registerAppearance,
  refreshAppearance,
} from './core/workspace/appearance-host';
import { resolveAppearance, type WorkspaceThemes } from '../shared/appearance';
import { customThemeOptions, nativeThemePreference, themeColors, themeStyles } from './core/resources/theme-source';
import { workspaceThemeRegions } from '../shared/theme';
import { desktopActionIds } from '../shared/core-plugins/windows-desktop';
import { corePluginDefinition } from '../shared/core-plugins/catalog';
import { isPlatformCommand } from '../shared/platform-commands';
import { WindowsDesktopOperations } from './core-plugins/windows-desktop/operations';
import { registerWindowsDesktopTypes } from './core-plugins/windows-desktop/custom-types';
import { registerSpaceWorkViewCommand } from './core-plugins/space/custom-command';
import { mouseClickButton } from '../shared/mouse-click-commands';
import { executionAuthorized, type ExecutionPermission } from './core/security/execution-permissions';
import { ProcessLaunchService, ProcessLaunchError } from './platform/windows/process-launch';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionSnapshot } from '../shared/contracts';
import type { SettingsPageDefinition, SettingsResetScope } from '../shared/settings-catalog';
import type { SettingsPageAuxiliary } from '../shared/settings-page';
import { GenerationPreviewRequests } from './core-plugins/generation-ai/generation-preview-requests';
import type { AppletPackagePreviewResult } from '../shared/applet-packages';
import { RibbonHost } from './core/workspace/ribbon-host';
import { WindowBarHost } from './core/workspace/window-bar-host';
import { WindowBars } from './core/workspace/window-bars';
import { OverlayHost } from './core/workspace/overlay-host';
import { HostModalLayer } from './core/workspace/host-modal-layer';
import { HostPages } from './core/workspace/host-pages';
import type { NavigationPlace } from './core/workspace/navigation-history';
import { defaultNavigation, navigationCommands } from '../shared/navigation';
import { isManagementSettingsRequest, isTriggerWorkspace } from '../shared/settings-page';
import { startPageState } from '../shared/start-page';
import { CommandCenterState } from './core/commands/command-center-state';
import {
  defaultGestureAssignmentLayout,
  validGestureAssignmentLayout,
} from '../shared/gesture-assignment-layout';
import { originalImageSources } from './core/media/image-file-source';
import {
  NotificationCenterController,
  type NotificationCenterPosition,
} from './core/notifications/notification-center';
import { ManagementVisits } from '../shared/management-visits';
import { JobCenterController } from './core/jobs/job-center';
import { CenterLayoutState } from './core/workspace/center-layout-state';
import {
  defaultManagementLayout,
  isAppletListTarget,
  isManagementGestureMethodTarget,
  isManagementView,
  managementRoute,
  managementViews,
  validManagementLayout,
} from '../shared/system-management';
import { defaultCenterLayout } from '../shared/center-layout';
import { validJobCenterLayout, type JobCenterLayout } from '../shared/job-center';
import { NotificationCenterState } from './core/notifications/notification-center-state';
import { publishUpdateResult } from './platform/windows/updates/update-result-notification';
import { LogPagePosition, LogPageSession, LogPageState } from './core/logging/log-page';
import { LogFiles } from './core/logging/log-files';
import { CommandPaletteSession } from './core/commands/command-palette';
import type { CommandPaletteRequest } from '../shared/overlays';
import { validSettingsPaletteRequest } from '../shared/overlays';
import {
  commandReferences,
  commandTextIds,
  commandTextPlain,
  definitionCommandTexts,
} from '../shared/command-text';
import { NavigationCoordinator, UiPresentation } from './core/workspace/ui-presentation';
import {
  pageLinkIds,
  pageLinkKey,
  providerSettingsLinkTarget,
  validPageLinkTarget,
} from '../shared/description-text';
import { pageReferences } from '../shared/page-links';
import { hostDescriptionTexts } from '../shared/settings-descriptions';
import { RibbonCatalogCache } from './core/workspace/ribbon-catalog-cache';
import { NativeInput } from './platform/windows/input/native-input';
import {
  app,
  BrowserWindow,
  WebContentsView,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  dialog,
  nativeTheme,
  session,
  shell,
  protocol,
  net,
  screen,
  safeStorage,
  clipboard,
  powerMonitor,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  SettingsConflictError,
  isObject,
  settingsCredentialFiles,
  type SettingsScope,
} from './core/settings/settings';
import { DeviceSettingsStore } from './core/settings/device-settings-store';
import { readDeviceCollections, readDeviceManifests } from './core/settings/device-settings';
import { isHostPageSettingsId, canSwitchHostPageSettings } from '../shared/host-page-settings';
import { restoreSettingsCollections } from '../shared/settings-storage';
import {
  gestureAssignmentKind,
  settingsItemId,
  settingsResetPaths,
  appletSettingsPageId,
} from '../shared/settings-catalog';
import { recoverSettingsAtStartup, type SettingsRecoveryUi } from './core/settings/settings-recovery';
import {
  SettingsHealthNotifications,
  settingsRestartReason,
} from './core/settings/settings-health-notifications';
import { SettingsCommands } from './core/settings/settings-commands';
import { SettingsInputSession } from './core/settings/settings-input-session';
import { CustomCommandError, CustomCommandService } from './core/commands/custom-commands';
import type { InputInvocation } from './core/commands/command-contexts';
import { customItems } from '../shared/custom-commands';
import { triggerStacks, inheritedTriggerExecutionMode } from '../shared/trigger-stacks';
import { lazyCommandCatalog } from '../shared/command-execution';
import { projectSettingsIndex, SettingsPageSession } from './core/settings/settings-page';
import { SettingsPageHost } from './core/settings/settings-page-host';
import { SettingsJsonTransferSession } from './core/settings/settings-json-transfer';
import { logDirectories } from './core/storage/data-paths';
import {
  baseDirectory,
  configRoot,
  catalogSeedRoot,
  nativePaths,
  dataFolder,
  paths,
  smoke,
  smokeDirectory,
  testDirectory,
  validationWithoutGlobalInput,
} from './platform/startup-context';
import { loadStartupSettingsDefaults, startupCorePluginDefaults } from './core/settings/settings-defaults-source';
import { localStateInstanceId } from './core/storage/local-state-migration';
import { decodeRegisteredImage } from './core/media/registered-image-decoder';
import { stopRegisteredImageDecoder } from './core/media/registered-image-decoder';
import { decodeRegisteredImageFile } from './core/media/image-file-decoder';
import { spaceImageOptions } from './core/media/image-file';
import { platformServices } from './platform/services';
import { WindowsLaunch } from './platform/windows/launch';
import { ElevatedProcesses } from './platform/windows/elevated-processes';
import { WindowStateStore, windowMinimum, restoreWindowBounds } from './core/workspace/window-state';
import { ExtensionManager } from './core/extensions/extensions';
import { PortableUpdates, type UpdateTarget } from './platform/windows/updates/portable-updates';
import { recoverNativeUpdate } from './platform/windows/native-messages';
import { HostLog } from './core/logging/log';
import { createHostApi } from './core/extensions/host-api';
import { speechArchiveOptions } from '../shared/tts-sequences';
import { RibbonState } from './core/workspace/ribbon-state';
import { RibbonHover } from './core/workspace/ribbon-hover';
import { RibbonBadges } from './core/workspace/ribbon-badges';
import { RibbonGroupSession } from './core/workspace/ribbon-group-session';
import { RibbonCommands } from './core/commands/ribbon-commands';
import { validateAppletSettings } from '../shared/setting-definitions';
import { parseSettings } from '../shared/settings-schema';
import {
  getKeybindings,
  getKeybindingOptions,
  initializeExtensionDefaults,
  initializeCollectionDefaults,
  planKeybindings,
  safePageShortcut,
  type ShortcutContext,
} from '../shared/keybindings';
import { inputRows } from '../shared/settings-indexes';
import { CommandDispatcher } from './core/commands/command-dispatcher';
import { shortcutCommandCatalog } from './core/commands/shortcut-command-catalog';
import type { CommandBatchPlan } from '../shared/command-execution';
import { GestureManager, type ShortcutPress } from './platform/windows/input/gestures';
import { initializeGestureDefaults } from '../shared/gestures';
import { getCommandTriggerOptions } from '../shared/command-trigger-options';
import {
  hostCommands,
  hostCommandsForApplets,
  shortcutKeysFromEvent,
  normalizeShortcutInput,
} from '../shared/commands';
import { InputPaletteHost } from './core/workspace/input-palette-host';
import { activeCommandTriggers, commandTriggerEnablement } from '../shared/command-triggers';
import { corePluginForSettingsPage, pluginSettingsPages } from '../shared/core-plugins/catalog';
import { aiToolForCommand, settingsPageForCommand } from '../shared/settings-navigation';
import { updateCommands } from '../shared/update-commands';
import { AppletManagement } from './core/extensions/applet-management';
import { AppletCatalog, readAppletRoster } from './core/extensions/applet-catalog';
import {
  appletManagementCommands,
  managedApplets,
  reorderManagedApplets,
} from '../shared/applet-management';
import type { GlobalHotKeyManager } from './platform/windows/input/global-hotkeys';
import { withoutMissingSamples } from './core/commands/tray-commands';
import {
  getTrayMenu,
  resolveTrayMenu,
  trayCommandCatalog,
  type ResolvedTrayItem,
} from '../shared/tray-menu';
import type { DockApi, HostSnapshot, Settings } from '../shared/contracts';
import {
  configureDesktopMenu,
  createDesktopTray,
  registerDockActivation,
  setDesktopTrayMenu,
} from './platform/electron/desktop';
import { configureNotifications, activateNotification } from './platform/electron/notifications';
import {
  activeShortcutPage,
  setAppletPageBlur,
  configurePageHost,
  updatePageViewport,
  refreshPageDisplays,
  localPageSource,
} from './core/extensions/applet-pages';
import { pageDisplay, pageKey } from '../shared/applet-pages';
import { hostShortcutPage, shortcutPageChoices, shortcutSubpage } from '../shared/shortcut-pages';
import { PageCollectionManager } from './core/extensions/page-collections';
import { contained } from './core/extensions/extensions';
import { openLocalPage, pageHostShortcut } from './core/extensions/applet-pages';
import { orderApplets } from '../shared/applet-order';
import { TypedNotifications } from './core/notifications/typed-notifications';
import {
  notificationCatalog,
  validateNotificationPreferenceChanges,
} from '../shared/notification-types';
import { NotificationService } from './core/notifications/notification-service';
import { NotificationSurfaceHost } from './core/notifications/notification-surface-host';
import { NotificationDesktopHost } from './core/notifications/notification-desktop-host';
import { NotificationWindowsAdapter } from './platform/windows/notification-windows-adapter';
import { NotificationSurfaceController } from './core/notifications/notification-surface-controller';
import { OperationFeedbackReporter } from './core/notifications/operation-feedback';
import { operationFeedbackChannels } from '../shared/operation-feedback';
import { AppDockApi, AutomationError } from './core/automation/appdock-api';
import type { GenerationAi } from './core-plugins/generation-ai/index';
import { GenerationStore } from './core-plugins/generation-ai/generation-store';
import { GenerationJobs } from './core-plugins/generation-ai/generation-jobs';
import { BackgroundJobs } from './core/jobs/background-jobs';
import { rescueGeneration } from './core-plugins/generation-ai/generation-rescue';
import { ImageAiSettingsController } from './core-plugins/generation-ai/image-ai-settings';
import { defaultImageAiSettings } from '../shared/image-ai';
import { AppletSecrets } from './core/security/applet-secrets';
import { AiSecrets } from './core/security/ai-secrets';
import { AiSettingsController } from './core-plugins/generation-ai/ai-settings';
import { ErrorReporter } from './core/notifications/error-reporter';
import { WarningReporter } from './core/notifications/warning-reporter';
import { FileWatchAssistance } from './core/storage/file-watch-assistance';
import { KvCache } from './core/storage/kv-cache';
import { platformDirectoryWatch, useDirectoryWatchService } from './platform/directory-watch';
import { shouldNotifyFileWatchFailure } from './core/storage/file-watch-errors';
import { configureHostLanguage } from './core/resources/host-translation-source';
import { effectiveHostLanguage } from '../shared/host-language';
import { refreshTranslationMetadata } from '../shared/translation-metadata';
import { appletTranslations } from './core/extensions/applet-localization';
import { defaultAiSettings } from '../shared/ai';
import { TtsSecrets } from './core/security/tts-secrets';
import { audioPlayback } from './core/media/audio-service';
import { notificationSounds } from './core/media/sounds';
import { resolveHostRendererFile } from './platform/electron/host-protocol';
import { appletIconResponse } from './core/extensions/applet-icon-image';
import { HostSession } from './core/runtime/host-session';
import { NotificationAvailability } from './core/notifications/notification-availability';
import { NotificationSpeechService } from './core/notifications/notification-speech';
import { NotificationToneService } from './core/notifications/notification-tone';
import { resolveNotificationSpeech } from '../shared/notification-types';
import { ttsServerId, speechGenerationReady } from '../shared/tts';
import { TtsSettingsController } from './core-plugins/generation-ai/tts-settings';
import { AppletApiAccess, callAppletApi } from './core/security/applet-api-access';
import { automationApplets, automationCommands } from './core/automation/automation-commands';
import type { AutomationAction } from '../shared/automation';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'appdock',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);
const restoreView = process.argv.includes('--restore-view');
const hostDocumentUrl = `appdock://host/index.html${restoreView ? '?restoreView=1' : ''}`;
let startupReady = false;
let uiReady = false;
let startupAppletsReleased = false;
let completeInitialWindowPreparation: () => void;
let initialWindowPreparation: Promise<void> | undefined = new Promise<void>((resolve) => {
  completeInitialWindowPreparation = () => {
    initialWindowPreparation = undefined;
    resolve();
  };
});
let completeStartup: () => void;
const startupCompleted = new Promise<void>((resolve) => {
  completeStartup = resolve;
});
let pendingNotificationArgs: string[] | undefined;
const dataDirectory = paths.local;
const sharedDirectory = paths.shared;
const settingsRecoveryRoot = dataFolder.recoveryRoot();
const services = platformServices(process.platform);
if (process.platform === 'win32') app.setAppUserModelId('at365.appdock');
configureNotifications(
  app.isPackaged ? process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe') : app.getPath('exe'),
  baseDirectory,
  [
    ...(app.isPackaged ? [] : [app.getAppPath()]),
    ...(testDirectory ? [`--test-profile=${baseDirectory}`] : []),
    ...(validationWithoutGlobalInput ? ['--test-no-global-input'] : []),
    ...(smoke && smokeDirectory ? ['--smoke-test', `--smoke-dir=${baseDirectory}`] : []),
  ],
);
const deviceManifestRoots = () => [path.join(baseDirectory, 'extensions')];
const deviceCollections = () => readDeviceCollections(deviceManifestRoots());
const settingsDefaultsProblem = loadStartupSettingsDefaults(
  path.join(
    configRoot,
    'configs',
    'settings.defaults.json',
  ),
);
const settings = new DeviceSettingsStore(
  path.join(sharedDirectory, 'settings.json'),
  dataDirectory,
  os.hostname(),
  deviceCollections,
  () => readDeviceManifests(deviceManifestRoots()),
  settingsRecoveryRoot,
);
setLogPrivacySettings(
  () => settings.value.host,
  () => settings.value.extensions[speakAppletId]?.settings,
);
const launch = new WindowsLaunch(
  app.isPackaged ? process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe') : '',
  baseDirectory,
  testDirectory ? [`--test-profile=${baseDirectory}`] : [],
  !services.windowsLaunch || smoke || process.argv.includes('--test-no-windows-launch') ? false : undefined,
  undefined,
  {
    failed: () => settings.health.set('launch', 'launch-save-failed'),
    succeeded: () => settings.health.clear('launch'),
    changed: () => {
      settings.writesBlocked = settingsRecoveryBusy;
      settingsHealthNotifications?.refresh();
      changed();
    },
  },
  {
    file: path.join(settingsRecoveryRoot, 'settings-transactions', 'launch.json'),
    desiredSaved: (next) =>
      settings.value.host.startAtLogon === next.startAtLogon &&
      settings.value.host.runAsAdministrator === next.runAsAdministrator,
    saveDesired: (next, expected) => {
      const current = settings.value;
      if (
        current.host.startAtLogon !== expected.startAtLogon ||
        current.host.runAsAdministrator !== expected.runAsAdministrator
      )
        throw new SettingsConflictError(hostText('services.index.settingsChanged'));
      settings.save({ ...current, host: { ...current.host, ...next } }, settings.revision);
    },
  },
);
let settingsLoadError: Error | undefined;
let elevatedProcesses: ElevatedProcesses | undefined;
try {
  hostStartupTiming.phase('settings', () => settings.load());
} catch (error) {
  settingsLoadError = error instanceof Error ? error : new Error(String(error));
}
const corePlugins = new CorePlugins(
  settings.readCorePlugins().value,
  startupCorePluginDefaults(),
  process.platform,
);
const gestureEnablement = () => commandTriggerEnablement((id) => corePlugins.active(id));
let pluginSettingsPagesCache: { revision: number; hidden: string[] } | undefined;
function hiddenPluginSettingsPages() {
  if (pluginSettingsPagesCache?.revision !== settings.revision) {
    const { revision, value } = settings.readCorePlugins();
    const hidden = Object.keys(pluginSettingsPages).filter((page) => !corePlugins.settingsPageAvailable(page, value));
    pluginSettingsPagesCache = { revision, hidden };
  }
  return pluginSettingsPagesCache.hidden;
}
function settingsPageVisible(id: string) {
  return !corePluginForSettingsPage(id) || !hiddenPluginSettingsPages().includes(id);
}
// Apply synchronously before ready and before renderer/GPU initialization.
const startupGraphics = configureGraphics(
  app,
  settingsLoadError
    ? { hardwareAcceleration: false, graphicsBackend: 'auto' }
    : settings.value.host,
);
const graphicsDiagnostics = new GraphicsDiagnosticsService(app, startupGraphics, () =>
  settingsPageHost?.refresh(),
);
app.on('gpu-info-update', () => graphicsDiagnostics.gpuInfoUpdated());
configureHostLanguage(() => settings.value.host.language);
const refreshLanguage = () => refreshTranslationMetadata(effectiveHostLanguage());
refreshLanguage();
settings.on('changed', refreshLanguage);
configureDisplayZoom(() => settings.value.host.zoomFactor);
configureAppearance(
  () => {
    const host = settings.value.host;
    const dark = nativeTheme.shouldUseDarkColors;
    const resolve = (mode: boolean, selection = host.theme) =>
      resolveAppearance(
        host.accentColor,
        mode,
        0,
        { dark: host.customAccentDark, light: host.customAccentLight },
        themeColors(mode, selection),
      );
    const { theme, colors } = resolve(!dark);
    const workspaceThemes: WorkspaceThemes = {};
    for (const region of workspaceThemeRegions) {
      const selection = host[`${region}Theme`];
      if (!selection) continue;
      const mode = nativeThemePreference(selection);
      if (mode === 'system') continue;
      const { dark, theme, colors } = resolve(mode === 'dark', selection);
      workspaceThemes[region] = { dark, theme, colors };
    }
    return {
      ...resolve(dark),
      customCss: themeStyles(host.theme),
      alternate: { theme, colors },
      overlayBackground: host.overlayBackground,
      language: effectiveHostLanguage(),
      overlayShadow: host.overlayShadow,
      notificationBannerShadow: host.notificationBannerShadow,
      notificationDesktopShadow: host.notificationDesktopShadow,
      workspaceThemes: Object.keys(workspaceThemes).length ? workspaceThemes : undefined,
      fontOverrides: {
        ui: host.uiFontFamily ? `${quoteFontFamily(host.uiFontFamily)},` : '',
        monospace: host.monospaceFontFamily ? `${quoteFontFamily(host.monospaceFontFamily)},` : '',
      },
    };
  },
  ipcMain,
  ['appdock://host/', pathToFileURL(path.join(app.getAppPath(), 'out/renderer') + path.sep).href],
  (id) => {
    const entry = manager?.items.get(id);
    return entry?.state === 'running' ? appletTranslations(entry.manifest)?.snapshot() : undefined;
  },
);
function applyAudioPlaybackSettings() {
  const host = settings.value.host;
  notificationSounds.setEnabled(host.notificationSoundEnabled);
  audioPlayback.configure(host);
  notificationSounds.playbackChanged();
}
applyAudioPlaybackSettings();
let window: BrowserWindow | null = null;
function sendToMainWindow(channel: string, ...args: unknown[]): boolean {
  if (!window || window.isDestroyed()) return false;
  const contents = window.webContents;
  if (!contents || contents.isDestroyed()) return false;
  contents.send(channel, ...args);
  return true;
}
function isAuthorizedHostEvent(
  event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): boolean {
  if (!window || window.isDestroyed()) return false;
  const contents = window.webContents;
  return (
    !!contents &&
    !contents.isDestroyed() &&
    event.sender === contents &&
    event.senderFrame === contents.mainFrame &&
    event.senderFrame?.url === hostDocumentUrl
  );
}
let primaryWindowCreated = false;
const startupUi = new StartupUiBarrier(() => !!ribbonHost?.isReady && !!windowBarHost?.isReady);
const updateStartupSignal = takeUpdateStartupSignal();
function notifyUpdatedWindowShown() {
  if (!services.portableUpdates || !updateStartupSignal.pending) return;
  updateStartupSignal.notify(
    !quitting && !!window && !window.isDestroyed() && window.isVisible() && startupUi.ready,
  );
}
let lastHistoryAvailability = '';
let notificationBanner: NotificationSurfaceHost | undefined;
let notificationDesktop: NotificationDesktopHost | undefined;
let notificationWindows: NotificationWindowsAdapter | undefined;
let notificationService: NotificationService | undefined;
let typedNotifications: TypedNotifications | undefined;
let settingsHealthNotifications: SettingsHealthNotifications | undefined;
let settingsRecoveryBusy = false;
const settingsOperationBusy = () => settingsRecoveryBusy || launch.isBusy;
let notificationSpeech: NotificationSpeechService | undefined;
let notificationTone: NotificationToneService | undefined;
let notificationAvailability: NotificationAvailability | undefined;
let hostSession: HostSession | undefined;
let sessionLocked = false;
const commandSession = new HostCommandSession(() => {
  syncNotificationPause();
  trayMenu();
  changed();
});
function syncNotificationPause() {
  const paused = sessionLocked || commandSession.notificationsPaused;
  notificationAvailability?.setPaused(paused);
  notificationSounds.setPaused(paused);
  notificationService?.setPaused(paused);
}
async function syncInputPause() {
  await gestures?.setInputPaused(
    commandSession.inputPaused('mouse'),
    commandSession.inputPaused('keyboard'),
    commandSession.inputPaused('touchpad'),
  );
  await syncHotKeys();
  await touchpad?.reconcile();
}
const settingsInputFlushes = new Map<string, () => void>();
async function flushSettingsInputs() {
  if (
    !window ||
    window.isDestroyed() ||
    window.webContents.isDestroyed() ||
    window.webContents.isLoadingMainFrame()
  )
    throw Error(hostText('services.index.settingsNotReady'));
  const id = randomUUID();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      settingsInputFlushes.delete(id);
      reject(Error(hostText('services.index.inputApplyFailed')));
    }, 3000);
    settingsInputFlushes.set(id, () => {
      clearTimeout(timer);
      settingsInputFlushes.delete(id);
      resolve();
    });
    if (!sendToMainWindow('dock:flushSettingsInputs', id)) {
      clearTimeout(timer);
      settingsInputFlushes.delete(id);
      reject(Error(hostText('services.index.settingsNotReady')));
    }
  });
}
let ribbonHost: RibbonHost | undefined;
let windowBarHost: WindowBarHost | undefined;
let overlayHost: OverlayHost | undefined;
let hostModalLayer: HostModalLayer | undefined;
let hostPages: HostPages | undefined;
let spacePlugin: Awaited<ReturnType<typeof import('./core-plugins/space').startSpace>> | undefined;


let commandCenterState: CommandCenterState;

const releaseRendererImages = () => settingAssetPicker.cancel();
let settingsPageHost: SettingsPageHost | undefined;
settings.on('gestureFileIssuesChanged', () => settingsPageHost?.refresh());
settings.on('customCommandFileIssuesChanged', () => settingsPageHost?.refresh());
let paletteSession: CommandPaletteSession | undefined;
let ribbonState: RibbonState | undefined;
let ribbonHover: RibbonHover | undefined;
function ribbonDisplayMode() {
  return ribbonHover?.displayMode ?? settings.value.host.ribbonDisplayMode;
}
const navigation = new NavigationCoordinator(
  () => {
    changed();
    if (navigation.state.route === 'space') hostPages?.refresh(['space'], true);
  },
  async () => {
    if (await hostPages?.allowNavigation() === false) return false;
    await flushSettingsInputs();
  },
  (error) => log.write('error', 'navigation', String(error)),
  !restoreView &&
  settings.value.host.startPage !== 'about' &&
  corePlugins.startupPageAvailable(settings.value.host.startPage)
    ? settings.value.host.startPage
    : undefined,
  {
    settingsPlace: () => {
      const pageId = settingsEditing.metadata().pageId;
      const move = settingsNavigation.move;
      return {
        route: 'settings',
        pageId,
        ...(move?.pageId === pageId ? { itemId: move.itemId } : {}),
      };
    },
    valid: validHistoryPlace,
    open: openHistoryPlace,
  },
  (): boolean =>
    !!hostModalLayer?.isNativeActive ||
    (!!hostModalLayer?.isActive &&
      navigation.state.route === 'system-management' &&
      (navigation.state.managementView === 'commands' ||
        navigation.state.managementView === 'gesture-assignments')),
  corePlugins.pageAvailable,
);
function validHistoryPlace(place: NavigationPlace) {
  if (!corePlugins.pageAvailable(place.route)) return false;
  if (place.route.startsWith('page:'))
    return !!manager && startPageState(place.route, settings.value, allApplets()) === 'open';
  if (place.pageId && !settingsPageVisible(place.pageId)) return false;
  if (!place.pageId || (!place.itemId && !place.pageId.startsWith('applet:'))) return true;
  const page = settingsEditing.catalog().find((p) => p.id === place.pageId);
  return !!page && (!place.itemId || page.items.some((item) => item.id === place.itemId));
}
async function openExistingPage(
  extensionId: string,
  pageId: string,
  presentation: import('./core/extensions/applet-pages').PageOpenOptions,
) {
  const collectionPage = pageId === 'main' && pageCollections.find(extensionId);
  if (collectionPage) await pageCollections.open(collectionPage, presentation);
  else {
    const extension = manager.items.get(extensionId)!;
    await manager.api(
      extension,
      'host.pages.open',
      { id: pageId },
      false,
      presentation,
    );
  }
}
async function openHistoryPlace(place: NavigationPlace, current: () => boolean) {
  if (place.route.startsWith('page:')) {
    const [, extensionId, pageId] = place.route.split(':');
    await openExistingPage(extensionId, pageId, {
      valid: () => current() && !quitting && validHistoryPlace(place),
      background: true,
      historyTraversal: true,
    });
  } else if (place.pageId) {
    const select = (action: import('../shared/settings-editing').SettingsEdit) => {
      const state = settingsEditing.metadata();
      return settingsEditing.act({
        sessionId: state.sessionId,
        editRevision: state.editRevision,
        operationId: randomUUID(),
        action,
      });
    };
    await select({ type: 'select-page', pageId: place.pageId });
    if (!current()) return;
    if (
      (place.itemId || place.settingsMode === 'form') &&
      settingsEditing.metadata().mode !== 'form'
    )
      await select({ type: 'mode', value: 'form' });
    if (!current()) return;
    releaseSettingsView();
    settingsNavigation.move = place.itemId
      ? { id: randomUUID(), itemId: place.itemId, pageId: place.pageId }
      : undefined;
  }
}
const ribbonCatalog = new RibbonCatalogCache(
  () => (manager ? allApplets() : []),
  (applets) => (manager ? ribbonUiCommands(applets) : hostCommands),
);
let ribbonImageRevision = 0;
function ribbonInputs() {
  return ribbonCatalog.get(settings.value, JSON.stringify(navigation.history.availability));
}
const presentation = new UiPresentation({
  settings: () => settings.value,
  applets: () => ribbonInputs().applets,
  pageAvailable: corePlugins.pageAvailable,
  commands: () => ribbonInputs().commands,
  version: () => `${ribbonInputs().revision}:${ribbonImageRevision}`,
  dark: () => nativeTheme.shouldUseDarkColors,
  image: (ref, shape) => settingImages.asset(ref, shape),
  navigation,
  execute: executeCommand,
  theme: toggleTheme,
  expanded: (id) => ribbonState?.isExpanded(id) ?? false,
  temporaryExpanded: (id) => overlayHost?.kind === 'ribbon-group' && overlayHost.sourceId === id,
  toggleGroup: (id) => {
    if (!ribbonState) throw Error(hostText('services.index.ribbonNotReady'));
    ribbonState.set(id, !ribbonState.isExpanded(id));
  },
  displayMode: ribbonDisplayMode,
  toggleDisplayMode: () =>
    setRibbonDisplayMode(ribbonDisplayMode() === 'compact' ? 'expanded' : 'compact'),
  badge: (id) => ribbonBadges.get(id),
});
function setRibbonDisplayMode(mode: import('../shared/ribbon').RibbonDisplayMode) {
  return commitSettings(
    prepareSettings({
      ...settings.value,
      host: { ...settings.value.host, ribbonExpandOnHover: false, ribbonDisplayMode: mode },
    }),
    settings.revision,
  );
}
async function toggleTheme() {
  commitSettings(
    prepareSettings({
      ...settings.value,
      host: { ...settings.value.host, theme: nativeTheme.shouldUseDarkColors ? 'light' : 'dark' },
    }),
    settings.revision,
  );
  return { accepted: true, settingsSaved: true };
}
let tray: Tray | null = null;
let manager: ExtensionManager;
const ribbonBadges = new RibbonBadges(
  (owner) => {
    const e = manager?.items.get(owner);
    if (
      !e ||
      !e.runtimeSession ||
      !['starting', 'running'].includes(e.state) ||
      settings.value.extensions[owner]?.enabled === false
    )
      return;
    return {
      generation: e.runtimeSession,
      ids: new Set([
        ...(e.manifest.pages ?? []).map((page) => `page:${owner}:${page.id}`),
        ...(e.dynamicPages ?? []).map((page) => `page:${owner}:${page.id}`),
        ...(pageCollections?.entries() ?? [])
          .filter((page) => page.binding.owner === owner && page.item.enabled)
          .map((page) => `page:${page.id}:main`),
      ]),
    };
  },
  () => changed(),
);
const settingsNavigation: import('../shared/settings-page').SettingsNavigationState = { query: '' };
const settingsEditing = createSettingsEditor(defaultNavigation.section);
function createSettingsEditor(initialPageId: string, assignmentWorkspace = false) {
  return new SettingsInputSession({
    initialPageId,
    assignmentWorkspace,
    hiddenPages: hiddenPluginSettingsPages,
    resetAssignments: async (scope, revision) => {
      assertSettingsWritable();
      const before = settings.value;
      settings.resetGestureAssignments(scope, revision);
      await touchpad?.afterLocalEdit(before);
    },
    current: () => ({ value: settings.value, revision: settings.revision }),
    scope: (page) => settingsPageStorage(page).signature,
    applets: () => (manager ? allApplets() : []),
    commands: () => commandReferenceCatalog(),
    save: async (value, revision, resetPage, source, resetScope) => {
      const before = settings.value;
      assertSettingsWritable();
      const prepared = await appletProviders.prepareSettings(
        prepareSettings(value),
        revision,
        () => !quitting,
      );
      const next = prepared.value;
      const saved = await launch.save(
        next.host,
        settings.value.host,
        () => settings.assertRevision(revision),
        () => commitSettings(next, revision, resetPage, [], resetScope, prepared.asset),
      );
      if (resetPage || source === 'form') await touchpad?.afterLocalEdit(before);
      return saved;
    },
    changed: () => {
      sendToMainWindow('dock:settingsEditingChanged');
      changed();
    },
  });
}
let pageCollections: PageCollectionManager;
const settingsReads = new SettingsReadScope();
const parentApplets = () => settingsReads.once('parents', () => manager.snapshot());
const allApplets = () =>
  settingsReads.once('applets', () => [...parentApplets(), ...(pageCollections?.snapshot() ?? [])]);
// Isolated GUI tests use local catalog fixtures instead of public network requests.
const appletCatalog = new AppletCatalog(app.getVersion(), {
  platform: process.platform,
  repositories: () =>
    readAppletRoster(
      path.join(configRoot, 'configs/applets.json'),
      path.join(catalogSeedRoot, 'configs/applets.json'),
    ),
  file: path.join(dataDirectory, 'applet-catalog-cache.json'),
  fetcher: testDirectory || smoke ? async () => Response.error() : undefined,
  warn: () => log.write('warn', 'applets', hostText('settings.appletCatalog.cacheError')),
});
const appletManagement = new AppletManagement({
  settings,
  applets: allApplets,
  ready: () => startupReady && !quitting,
  reconcile: async () => {
    pageCollections.reconcile();
    await manager.reconcile();
  },
  restart: (id, immediate) => {
    const page = pageCollections.find(id);
    return page ? pageCollections.restart(page) : manager.restart(id, immediate);
  },
});
const settingsCommands = new SettingsCommands({
  settings,
  applets: allApplets,
  pageAvailable: corePlugins.pageAvailable,
  settingOptions: (_owner, field) =>
    field.type === 'registered-image'
      ? settingImages.images.availableReferences().map(({ file }) => ({ value: file, label: file }))
      : [],
  save: (value, revision, reset) => {
    const rewrite = new Set<SettingsScope>();
    if (reset) {
      const owner = reset.collection?.owner ?? reset.ownerId;
      if (owner === 'appdock')
        for (const key of reset.keys) rewrite.add(settings.settingScope(['host', key]));
      else if (!reset.collection || reset.keys.some((key) => key !== 'enabled'))
        rewrite.add(settings.localSettings(owner) ? 'device' : 'shared');
      if (reset.collection && reset.keys.includes('enabled')) rewrite.add('device');
    }
    return commitSettings(prepareSettings(value), revision, undefined, [...rewrite]);
  },
  validate: prepareSettings,
});
let log: HostLog;
let hotKeys: GlobalHotKeyManager | undefined;
let gestures: GestureManager | undefined;
let touchpad: TouchpadBridgeManager | undefined;
let shortcutCaptured: { token: string; key: string; sequence: number } | undefined;
let globalShortcutOwnership = new Set<string>();
let ownershipGeneration = 0;
const ownershipAcks = new Map<number, { sender: number; resolve(): void }>();
ipcMain.on('dock:shortcutOwnership:get', (event) => {
  event.returnValue = isAuthorizedHostEvent(event) ? [...globalShortcutOwnership] : [];
});
ipcMain.on('dock:shortcutOwnership:ack', (event, generation: number) => {
  if (!isAuthorizedHostEvent(event) || typeof generation !== 'number') return;
  const pending = ownershipAcks.get(generation);
  if (pending?.sender === event.sender.id) pending.resolve();
});
async function setShortcutOwnership(keys: string[]) {
  const next = new Set(keys);
  if (
    next.size === globalShortcutOwnership.size &&
    [...next].every((key) => globalShortcutOwnership.has(key))
  )
    return;
  globalShortcutOwnership = next;
  const contents = window?.webContents;
  if (!contents || contents.isDestroyed() || contents.isLoadingMainFrame()) return;
  const generation = ++ownershipGeneration;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      ownershipAcks.delete(generation);
      reject(Error(hostText('services.index.inputOwnershipFailed')));
    }, 2000);
    ownershipAcks.set(generation, {
      sender: contents.id,
      resolve: () => {
        clearTimeout(timer);
        ownershipAcks.delete(generation);
        resolve();
      },
    });
    contents.send('dock:shortcutOwnership', { generation, keys: [...next] });
  });
}
async function setShortcutCapture(request: Parameters<DockApi['setShortcutCapture']>[0]) {
  if (
    !request ||
    typeof request.token !== 'string' ||
    !/^[a-zA-Z0-9-]{1,80}$/.test(request.token) ||
    typeof request.active !== 'boolean' ||
    typeof request.allowWin !== 'boolean'
  )
    throw Error(hostText('services.index.invalidRecording'));
  if (request.active && !windowsDesktop) throw Error(hostText('corePlugins.unavailable'));
  await windowsDesktop?.keyRecording.capture(request, window);
}
async function setShortcutRecording(recording: boolean) {
  if (typeof recording !== 'boolean') throw Error(hostText('services.index.invalidKeyState'));
  if (recording && !windowsDesktop) throw Error(hostText('corePlugins.unavailable'));
  if (!recording) shortcutCaptured = undefined;
  await windowsDesktop?.keyRecording.setDomRecording(
    recording && !!window && !window.isDestroyed() && window.isFocused(),
  );
}
function keyboardRecording() {
  return windowsDesktop?.keyRecording.active ?? false;
}
function visibleHotKeyStatuses() {
  return keyboardRecording() ? [] : (hotKeys?.statuses ?? []);
}
function dialogInputWindow() {
  return window && !window.isDestroyed() && (hostModalLayer?.isActive || overlayHost?.active)
    ? window.getNativeWindowHandle().readBigUInt64LE().toString()
    : '';
}
function dialogOwnsShortcut(key: string, sourceWindow?: string) {
  const target = dialogInputWindow();
  return (
    !!target &&
    isDialogNavigationShortcut(key, dialogHasConfirm()) &&
    (sourceWindow
      ? sourceWindow === target
      : !!window && !window.isDestroyed() && window.isFocused())
  );
}
function dialogHasConfirm() {
  return !!hostModalLayer?.hasConfirm && !overlayHost?.active;
}
// A press can cross WebContents when a command changes the focused page.
const localShortcutPresses = new Map<string, boolean>();
let modalShortcutForDom: string | undefined;
app.on('web-contents-created', (_event, contents) => {
  contents.on('before-input-event', (event, input) => {
    const code = input.code || input.key;
    if ((input.type === 'keyUp' || input.isAutoRepeat) && localShortcutPresses.get(code))
      event.preventDefault();
    if (input.type === 'keyUp' || (input.type === 'keyDown' && !input.isAutoRepeat))
      localShortcutPresses.delete(code);
  });
});
function acceptLocalShortcut(keys: string[], code: string, context?: ShortcutContext): boolean | undefined {
  if (
    !keys.length ||
    quitting ||
    keyboardRecording() ||
    keys.some((key) => dialogOwnsShortcut(key) || globalShortcutOwnership.has(key))
  )
    return;
  const candidates = inputRows(getKeybindings(settings.value), keys);
  if (!candidates.length) return;
  const plan = prepareShortcut(keys, false, undefined, context);
  if (!plan.commands.length) return;
  const matchedKey =
    keys.length === 1
      ? keys[0]
      : candidates.find((row) => row.id === plan.rowIds[0])!.key;
  const block = settings.value.keybindingOptions?.inputBlockOriginalInput?.[matchedKey] !== false;
  localShortcutPresses.set(code, block);
  void dispatchShortcutPlan(keys, plan).then((result) => {
    if (result?.failed) sendToMainWindow('dock:localShortcutFailed');
  });
  return block;
}
// Only a trusted host document can decide whether an actual DOM target is editable.
ipcMain.on('dock:acceptLocalShortcut', (event, keys: unknown, code: unknown) => {
  let block = false;
  if (isAuthorizedHostEvent(event) && window?.isFocused() && typeof code === 'string') {
    try {
      if (modalShortcutForDom === code) modalShortcutForDom = undefined;
      else block = acceptLocalShortcut(normalizeShortcutInput(keys), code) ?? false;
    } catch {
      // Invalid input must not consume the original event.
    }
  }
  event.returnValue = block;
});
function localPageShortcut(input: Electron.Input, context?: ShortcutContext) {
  if (input.type !== 'keyDown' || input.isAutoRepeat || input.isComposing) return;
  const keys = shortcutKeysFromEvent({
    key: input.key,
    code: input.code,
    ctrlKey: input.control,
    altKey: input.alt,
    shiftKey: input.shift,
    metaKey: input.meta,
  });
  return acceptLocalShortcut(keys, input.code || input.key, context);
}
function dispatchDialogShortcut(input: Electron.Input) {
  return !!window?.isFocused() && !!localPageShortcut(input);
}
let windowState: WindowStateStore | undefined;
let restoreMaximized = false;
let quitting = false;
let quitQueued = false;
let shutdownFinished = false;
let shutdownStarted = false;
let notifyTimer: ReturnType<typeof setTimeout> | undefined;
const directoryWatching = platformDirectoryWatch(
  process.platform,
  nativePaths.fileWatch,
  (error, context) => {
    const diagnostic = error as NodeJS.ErrnoException & { nativeCode?: number };
    log.write(
      'warn',
      'storage',
      JSON.stringify({
        event: 'FILE_WATCH_FAILED',
        code: diagnostic.code,
        nativeCode: diagnostic.nativeCode,
        diagnostic: failureDetails(error),
      }),
    );
    if (
      !shouldNotifyFileWatchFailure(
        diagnostic,
        context.ownerHandlesFailure,
        settings.value.host.fileWatchAssistanceEnabled,
      )
    )
      return;
    void errors.report({
      eventId: randomUUID(),
      source: 'storage',
      code: 'FILE_WATCH_FAILED',
      title: hostText('general.fileWatch.section'),
      message: hostText('services.fileWatch.nativeFailed'),
    });
  },
);
useDirectoryWatchService(directoryWatching);
const fileWatchAssistance = new FileWatchAssistance({
  failed: () =>
    errors.report({
      eventId: randomUUID(),
      source: 'storage',
      code: 'FILE_WATCH_ASSISTANCE_FAILED',
      title: hostText('general.fileWatch.section'),
      message: hostText('services.fileWatch.failed'),
    }),
});
const kvCache = new KvCache(paths.local, (stage, code) =>
  log.write('warn', 'storage', JSON.stringify({ event: 'KV_CACHE_FAILED', stage, code })),
);
function applyStorageSettings() {
  kvCache.configure(settings.value.host.cacheEnabled, settings.value.host.cacheRetentionDays);
  fileWatchAssistance.configure({
    enabled: settings.value.host.fileWatchAssistanceEnabled,
    intervalSeconds: settings.value.host.fileWatchAssistanceIntervalSeconds,
  });
}
const settingAssetPicker = new SettingAssetPicker({
  window: () => window,
  writable: assertSettingsWritable,
  show: () => showWindow(),
});
const settingImages = new SettingImageAssets(paths.assets, settingAssetPicker);
const settingSounds = new SettingSoundAssets(
  paths.assets,
  settingAssetPicker,
  () => changed(),
  () =>
    errors.report({
      eventId: randomUUID(),
      source: 'assets',
      title: hostText('audio.files'),
      code: 'ASSET_SOUND',
      message: hostText('audio.operationFailed'),
    }),
);
const folderSourceRegistry = new FolderSourceRegistry(settings, {
  protectedPaths: () => [
    paths.space,
    settingImages.images.directory,
    settingSounds.files.directory,
  ],
  writable: assertSettingsWritable,
  assistance: fileWatchAssistance,
  diagnostic: (error) =>
    log.write('debug', 'folder-sources', error instanceof Error ? error.message : String(error)),
});
let updater: PortableUpdates;
let macPackages: import('./platform/macos/applet-packages').MacAppletPackages | undefined;
let gestureIndicatorHost: GestureIndicatorHost | undefined;
const gestureHtmlFiles = new GestureHtmlFiles(gestureHtmlDirectory(), () => {
  errors.report({
    eventId: 'gesture-html-unavailable',
    source: 'gestures',
    title: hostText('services.gestures.indicatorTitle'),
    code: 'GESTURE_HTML_UNAVAILABLE',
    message: hostText('gestureHtml.fallback'),
  });
  gestureIndicatorHost?.refreshTemplates();
  sendToMainWindow('dock:gestureIndicators:changed');
});
let inputPalette: InputPaletteHost | undefined;

let startupUpdateTimer: ReturnType<typeof setTimeout> | undefined;
let mcpIntegration: McpIntegration | undefined;
const appletApiAccess = new AppletApiAccess();
const mcpAuthorized = (lease?: string) => !quitting && (mcpIntegration?.automation.authorized(lease) ?? false);
let mcpAuthorizationGeneration = 0;
const mcpJobOwner = (lease = '') => 'mcp:' + mcpAuthorizationGeneration + ':' + lease;
const mcpJobAuthorized = (owner: string) => {
  const prefix = mcpJobOwner();
  return owner.startsWith(prefix) && mcpAuthorized(owner.slice(prefix.length) || undefined);
};
const appletJobOwner = (id: string) =>
  'applet:' + id + ':' + manager?.items.get(id)?.runtimeSession;
const apiJobOwner = (id?: string, context: InputInvocation = {}) => {
  const origin = context.origin;
  const owner = mcpJobOwner(origin?.kind === 'mcp' ? origin.lease : undefined);
  if (!id) return origin?.kind === 'mcp' ? owner : 'host';
  return appletJobOwner(id) + (origin?.kind === 'mcp' ? '|' + owner : '');
};
const ttsOwner = (id?: string, context: InputInvocation = {}) =>
  id
    ? apiJobOwner(id, context)
    : context.origin?.kind === 'mcp'
      ? 'mcp:' + (context.origin.lease ?? '')
      : 'host';
const sequenceOwner = (id?: string, context: InputInvocation = {}) =>
  'sequence:' +
  (id ? 'applet:' + id : 'host') +
  (context.origin?.kind === 'mcp' ? '|' + mcpJobOwner(context.origin.lease) : '');
const externalUiPermissions = (id?: string) =>
  id
    ? ['starting', 'running'].includes(manager?.items.get(id)?.state ?? '')
      ? appletApiAccess.get()
      : {}
    : { execute: false, write: false };
let nativeInput: NativeInput | undefined;
const credentials = createCredentialCipher(safeStorage);
const ttsSecrets = new TtsSecrets(
  dataDirectory,
  'tts-keys',
  createCredentialCipher(safeStorage, 'key'),
  () => changed(),
);
const ttsSettings = new TtsSettingsController(settings, ttsSecrets, (keyChanged = false) => {
  notificationSpeech?.reconcile(keyChanged);
  generationAi?.tts.reconcile(keyChanged);
  changed();
});
const aiSecrets = new AiSecrets(
  dataDirectory,
  'ai-keys',
  credentials,
  () => changed(),
);
const aiSettings = new AiSettingsController(settings, aiSecrets, (id) => {
  generationAi?.ai.reconcile(id ?? false);
  changed();
});
const imageAiSecrets = new AiSecrets(
  dataDirectory,
  'image-ai-keys',
  credentials,
  () => changed(),
);
const imageAiSettings = new ImageAiSettingsController(settings, imageAiSecrets, (id) => {
  generationJobs.reconcile(id);
  changed();
});
const serviceSettings = new SettingsServiceTargets({
  settings,
  revision: () => settingsCommands.revision(),
  checkRevision: (revision) => settingsCommands.checkRevision(revision),
  validate: prepareSettings,
  save: (value, revision, rewrite) =>
    commitSettings(prepareSettings(value), revision, undefined, rewrite),
  ai: aiSettings,
  imageAi: imageAiSettings,
  tts: ttsSecrets,
  notifications: () => notificationCatalog(allApplets()),
  applets: allApplets,
  appletManagement,
  launch,
  assertWritable: assertSettingsWritable,
});
const errors = new ErrorReporter({
  notifications: () => (quitting ? undefined : typedNotifications),
  log: (source, message) => log.write('error', source, message),
});
const warnings = new WarningReporter({
  notifications: () => (quitting ? undefined : typedNotifications),
  log: (source, message) => log.write('warn', source, message),
});
const operationFeedback = new OperationFeedbackReporter((source, message) =>
  log.write('info', source, message),
);
const generationHostSession = randomUUID();
function generationSession(principal: string) {
  const ids = JSON.parse(principal) as string[];
  const sessions: string[] = [generationHostSession];
  for (const id of ids) {
    const item = manager?.items.get(id);
    if (!item?.runtimeSession || !['starting', 'running'].includes(item.state)) return undefined;
    sessions.push(item.runtimeSession);
  }
  return JSON.stringify(sessions);
}
function generationOwner(id?: string, context: InputInvocation = {}) {
  const ids = id ? [id] : [];
  if (context.origin?.kind === 'applet' && context.origin.appletId !== id)
    ids.push(context.origin.appletId);
  const principal = JSON.stringify(ids);
  const session = generationSession(principal);
  if (!session) throw new AutomationError('NOT_READY', hostText('services.appdockApi.unavailable'));
  return { principal, session };
}
const backgroundJobs = new BackgroundJobs();
const imageFetch: typeof fetch = (url, init) =>
  net.fetch(url instanceof URL ? url.href : url, init);
let generationAi: GenerationAi | undefined;
function generationAiNotice() {
  if (generationAi) return;
  const plugin = corePlugins.snapshot(settings.readCorePlugins().value).find(({ id }) => id === 'generation-ai')!;
  if (plugin.status === 'failed') return 'settings.generationAi.failed' as const;
  if (plugin.restartPending && plugin.savedEnabled) return 'settings.generationAi.restart' as const;
  return plugin.startupEnabled ? 'settings.generationAi.starting' as const : 'settings.generationAi.disabled' as const;
}
function requireGenerationAi() {
  if (!generationAi) throw new AutomationError('API_DISABLED', hostText(generationAiNotice()!));
  return generationAi;
}
async function startGeneration() {
  const { startGenerationAi } = await import('./core-plugins/generation-ai/index.js');
  return startGenerationAi({
    fetcher: imageFetch,
    imageConfiguration: (id) => imageAiSettings.previewConfiguration(id),
    decode: decodeRegisteredImage,
    text: {
      settings: () => settings.value.ai ?? defaultAiSettings(),
      key: (c) => aiSecrets.key(c),
      canUse: (owner, kind) => {
        if (quitting) return false;
        if (owner === 'host') return startupReady;
        if (owner.startsWith('mcp:')) return false;
        const [appletOwner, mcpOwner] = owner.split('|', 2);
        if (mcpOwner) return false;
        const item = [...(manager?.items.values() ?? [])].find(
          (e) => appletOwner === appletJobOwner(e.manifest.id),
        );
        const grants =
          item && ['starting', 'running'].includes(item.state)
            ? appletApiAccess.get(item.manifest)
            : {};
        return (
          !!grants.read &&
          (kind === 'read' ||
            (kind === 'cancel'
              ? !!grants.execute
              : !!grants.useAi && (kind !== 'generate' || !!grants.execute)))
        );
      },
      changed: () => changed(),
      failed: (owner, id, error) =>
        errors.report({
          eventId: id,
          source: owner.startsWith('applet:') ? owner.split(':')[1] : 'host',
          title: hostText('services.index.aiFailed'),
          code: error.code,
          message: hostText('services.index.aiErrorSource', {
            message: error.message,
            source:
              owner === 'host'
                ? hostText('services.index.aiTestSource')
                : owner.startsWith('applet:')
                  ? 'Applet (' + owner.split(':')[1] + ')'
                  : 'MCP',
          }),
        }),
    },
    speech: {
      settings: () => settings.value.tts ?? { connections: [] },
      key: (server) => ttsSecrets.key(server),
      canUse: (owner, speak) => {
        if (quitting) return false;
        if (owner.startsWith('sequence:')) {
          const mcpOwner = owner.split('|', 2)[1];
          return mcpOwner ? mcpJobAuthorized(mcpOwner) : startupReady;
        }
        if (owner === 'host' || owner === 'notification-preview') return startupReady;
        if (owner.startsWith('notification:')) return notificationSpeech?.allows(owner) ?? false;
        if (owner.startsWith('mcp:'))
          return mcpIntegration?.automation.acceptedSpeechAuthorized(owner.slice(4)) ?? false;
        const [appletOwner, mcpOwner] = owner.split('|', 2);
        if (mcpOwner && !mcpJobAuthorized(mcpOwner)) return false;
        const item = [...(manager?.items.values() ?? [])].find(
          (e) => appletOwner === appletJobOwner(e.manifest.id),
        );
        const grants =
          item && ['starting', 'running'].includes(item.state)
            ? appletApiAccess.get(item.manifest)
            : {};
        return !!grants.read && !!grants.useTts && (!speak || !!grants.execute);
      },
      sequenceDirectory: path.join(dataDirectory, 'tts-sequences'),
      spaceDirectory: paths.space,
      archiveFailed: (id, error) => {
        const cause = (error as NodeJS.ErrnoException)?.code;
        errors.report({
          eventId: id + '-archive',
          source: 'tts',
          title: hostText('tts.archive.failed'),
          code:
            typeof cause === 'string' && /^[A-Z0-9_]+$/.test(cause)
              ? 'TTS_ARCHIVE_' + cause
              : 'TTS_ARCHIVE_SAVE_FAILED',
          message: hostText('tts.archive.recovery'),
        });
      },
      soundEnabled: () => settings.value.host.speechPlaybackEnabled,
      sequenceFailed: (_owner, jobId, error) =>
        errors.report({
          eventId: jobId,
          source: 'tts',
          title: hostText('services.index.speechSequenceFailed'),
          code: error.code,
          message: error.message + '\n' + hostText('services.index.speechSequenceRecovery'),
        }),
      changed: () => changed(),
    },
  });
}
const generationJobs = new GenerationJobs({
  export: (results, saved, directory) => rescueGeneration(results, saved, directory, window ?? undefined),
  executionAvailable: () => !!generationAi,
  adapter: (connection) => requireGenerationAi().imageAdapter(connection),
  loadSpace: corePlugins.startupPageAvailable('space'),
  store: new GenerationStore(path.join(paths.local, 'space-generation-jobs')),
  background: backgroundJobs,
  get ai() { return requireGenerationAi().ai; },
  texts: () => settings.value.ai ?? defaultAiSettings(),
  currentSession: generationSession,
  images: () => settings.value.imageAi ?? defaultImageAiSettings(),
  sounds: () => settings.value.tts ?? { connections: [] },
  key: (connection) => imageAiSecrets.key(connection),
  get tts() { return requireGenerationAi().tts; },
  decode: (bytes, edge) => decodeRegisteredImage(bytes, edge),
  decodeFile: (file, edge, name) =>
    decodeRegisteredImageFile(file, edge, name, undefined, undefined, spaceImageOptions),
  play: (request) => audioPlayback.play(request),
  reveal: (file) => shell.showItemInFolder(file),
  copyText: (value) => clipboard.writeText(value),
  openFile: async (file) => {
    if (await shell.openPath(file)) throw Error(hostText('spaceGeneration.openFailed'));
  },
  openFolder: (file) => {
    void shell.openPath(file);
  },
  changed: () => changed(),
  diagnostic: (error) => logFailureDiagnostic('space', 'generation', error, { level: 'debug' }),
  failed: (media, message, code, principal) =>
    errors.reportWithNotificationId({
      eventId: randomUUID(),
      source: principal ? (JSON.parse(principal)[0] ?? 'host') : 'host',
      title: hostText(`spaceGeneration.${media}`),
      code: code ?? 'SPACE_GENERATION_FAILED',
      message,
    }),
});
const aiPreviewJobs = new Set<string>();
const previewJobs = new Set<string>();
const notificationPreviewJobs = new Set<string>();
const providerHostActor: HostProviderActor = { owner: 'host', kind: 'host', external: false };
type HostProviderActor = ProviderActor & {
  appletId?: string;
  origin?: Exclude<InputInvocation['origin'], { kind: 'local' }>;
};
function providerActor(id?: string, context: InputInvocation = {}): HostProviderActor {
  const root = context.origin?.kind === 'local' ? undefined : context.origin;
  const origin = root?.kind === 'applet' && root.appletId === id ? undefined : root;
  const actor: HostProviderActor = {
    owner:
      apiJobOwner(id, context) +
      (origin?.kind === 'applet' ? '|' + appletJobOwner(origin.appletId) : ''),
    kind: id ? 'applet' : 'mcp',
    appletId: id,
    external: !id || origin?.kind === 'mcp',
    origin,
  };
  return actor;
}
function providerAllowed(actor: HostProviderActor, execute: boolean, write = false) {
  if (quitting) return false;
  if (actor.kind === 'host') return startupReady;
  if (actor.origin?.kind === 'mcp' && !mcpAuthorized(actor.origin.lease)) return false;
  if (actor.owner !== providerActor(actor.appletId, { origin: actor.origin }).owner) return false;
  const allowed = (id?: string) => {
    if (!id) return false;
    const e = manager?.items.get(id);
    const p = e && ['starting', 'running'].includes(e.state) ? appletApiAccess.get(e.manifest) : {};
    return p.read === true && (!execute || p.execute === true) && (!write || p.write === true);
  };
  return (
    allowed(actor.appletId) &&
    (!actor.origin || allowed(actor.origin.kind === 'applet' ? actor.origin.appletId : undefined))
  );
}

const appletProviders = new AppletProviders({
  generationAiAvailable: () => !!generationAi,
  manager: () => manager,
  settings,
  root: dataDirectory,
  fetcher: (input, init) => net.fetch(input instanceof Request ? input.url : String(input), init),
  encryption: credentials,
  changed: () => {
    if (manager) manager.emit('changed');
    else changed();
  },
  failed: (id) =>
    errors.report({
      eventId: randomUUID(),
      source: id,
      code: 'PROVIDER_RECOVERY_FAILED',
      title: hostText('services.providers.operationFailed'),
      message: hostText('services.providers.invalidJob'),
    }),
  report: (id, event) => {
    if (
      event.kind === 'http-error' &&
      Number.isInteger(event.status) &&
      typeof event.body === 'string'
    )
      logHttpErrorBody(id, event.status as number, event.body);
    else if (event.kind === 'failure')
      errors.report({
        eventId: typeof event.jobId === 'string' ? event.jobId : randomUUID(),
        source: id,
        code: 'PROVIDER_OPERATION_FAILED',
        title: hostText('services.providers.operationFailed'),
        message:
          isObject(event.error) && typeof event.error.message === 'string'
            ? event.error.message
            : hostText('services.providers.invalidResponse'),
      });
    else
      log.write(
        'debug',
        id,
        JSON.stringify({
          event: 'provider.operation',
          kind: event.kind,
          name: event.name,
          phase: event.phase,
          status: event.status,
          jobId: event.jobId,
        }),
      );
  },
});
function executeProviderCommand(id: string, context: InputInvocation = {}) {
  const caller = context.apiCaller ?? context.origin;
  const actor =
    caller?.kind === 'applet'
      ? { ...providerActor(caller.appletId, context), external: true }
      : caller?.kind === 'mcp'
        ? providerActor(undefined, context)
        : providerHostActor;
  return appletProviders.executeCommand(
    id,
    actor,
    () => providerAllowed(actor, true),
    context.signal,
  );
}
let customCommandWarning: ReturnType<WarningReporter['episode']> | undefined;
function customExecutionAllowed(
  permission: ExecutionPermission,
  context: import('./core/commands/command-contexts').InputInvocation,
) {
  return (
    !quitting &&
    startupReady &&
    (context.origin?.kind !== 'mcp' || mcpAuthorized(context.origin.lease)) &&
    executionAuthorized(permission, context, (actor) => {
      if (actor.kind === 'mcp')
        return {
          read: true,
          execute: false,
          sendInput: false,
          runProcesses: false,
        };
      if (actor.kind === 'local') return appletApiAccess.get();
      const item = manager?.items.get(actor.appletId);
      return item && ['starting', 'running'].includes(item.state)
        ? appletApiAccess.get(item.manifest)
        : {};
    })
  );
}
const processAppDirectory = path.dirname(
  process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe'),
);
let commandSetWarning: ReturnType<WarningReporter['episode']> | undefined;
function reportCommandSetFailure() {
  const message = hostText('commandSets.executeFailed');
  errors.report({
    eventId: randomUUID(),
    source: 'command-sets',
    title: hostText('commandSets.title'),
    code: 'COMMAND_SET_EXECUTE_FAILED',
    message,
  });
  return Error(message);
}
const commandSetDirectory = path.join(sharedDirectory, 'command-sets');
const commandSets = new CommandSetService({
  directory: commandSetDirectory,
  available: () => corePlugins.active('windows-desktop'),
  authorized: (context) => customExecutionAllowed('sendInput', context),
  failed: reportCommandSetFailure,
  send: (keys, owner, context) => {
    if (!nativeInput) throw Error(hostText('services.index.notReady'));
    return nativeInput.send('input.sendKeys', { keys }, owner, context);
  },
  changed: () => {
    if (!startupReady || quitting) return;
    void syncHotKeys();
    trayMenu();
    changed();
  },
  problem: (error) => {
    if (!startupReady || quitting) return;
    if (!error) {
      commandSetWarning?.resolve();
      commandSetWarning = undefined;
      return;
    }
    (commandSetWarning ??= warnings.episode()).update({
      eventId: 'command-sets-unavailable',
      source: 'command-sets',
      title: hostText('commandSets.title'),
      code: 'COMMAND_SETS_UNAVAILABLE',
      message: error,
    });
  },
});
async function openCommandCenter(provider: string, commandId?: string) {
  await navigation.openManagementAssignment({
    view: 'commands',
    provider,
    ...(commandId && { commandId }),
  });
}
async function openManagementDirectory(directory: string) {
  const error = await shell.openPath(directory);
  if (error) throw Error(error);
}
const setCatalog = new CommandSetCatalog({
  runtime: commandSets,
  directory: commandSetDirectory,
  cache: path.join(dataDirectory, 'command-set-catalog-cache.json'),
  fetch: (url, init) => net.fetch(url, init),
  assignments: () => commandTriggerBindings(settings.value).map((row) => row.command),
  settingsRevision: () => settings.revision,
  openCenter: (id, commandId) => openCommandCenter('set:' + id, commandId),
  openDirectory: openManagementDirectory,
});
const processLauncher = new ProcessLaunchService(processAppDirectory, nativePaths.processHost);
const customCommands = new CustomCommandService({
  settings,
  settingsCommands,
  save: (value, revision) => commitSettings(prepareSettings(value), revision),
  providers: () => manager?.customCommandProviders() ?? [],
  reservedIds: () => [
    ...hostCommandsForApplets(manager ? allApplets() : []).map((c) => c.id),
    ...(manager?.snapshot() ?? []).flatMap((a) => a.commands.map((c) => c.id)),
  ],
  authorized: (context) => {
    if (quitting) return false;
    if (context.origin?.kind === 'mcp') return false;
    if (context.origin?.kind === 'applet') {
      const owner = manager?.items.get(context.origin.appletId);
      const permissions =
        owner && ['starting', 'running'].includes(owner.state)
          ? appletApiAccess.get(owner.manifest)
          : {};
      return permissions.read === true && permissions.execute === true;
    }
    return true;
  },
  changed: () => {
    ribbonCatalog.invalidate();
    if (startupReady) changed();
  },
  unavailable: (ids) => {
    if (!startupReady || quitting) return;
    if (!ids.length) {
      customCommandWarning?.resolve();
      customCommandWarning = undefined;
      return;
    }
    (customCommandWarning ??= warnings.episode()).update({
      eventId: 'custom-commands-unavailable',
      source: 'custom-commands',
      title: hostText('services.index.customCommandWarningTitle'),
      code: 'CUSTOM_COMMAND_UNAVAILABLE',
      message: hostText('services.index.customCommandWarningBody'),
      logDetails: ids,
    });
  },
  failed: (code, id) => {
    log.write('warn', 'custom-commands', `${code} command=${id}`);
    errors.report({
      eventId: randomUUID(),
      source: 'commands',
      title: hostText('services.index.commandFailed'),
      code,
      message: hostText('services.index.commandFailedHint'),
    });
  },
});
let windowsDesktop: WindowsDesktopOperations | undefined;
function createWindowsDesktop() {
  return new WindowsDesktopOperations({
    inputCapture: () => gestures,
    syncHotKeys,
    nativeHostDirectory: nativePaths.dotnetHost,
    settings: () => settings.value.host,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    send: async (method, params, context) => {
      if (!nativeInput) throw new AutomationError('NOT_READY', hostText('services.index.inputNotReady'));
      return nativeInput.send(method, params, 'host:windows-desktop', context);
    },
    launch: (config, context, authorized) => processLauncher.start(config, context, authorized),
    allowed: customExecutionAllowed,
    toggleAutoLock: () => {
      assertSettingsWritable();
      const before = settings.value;
      commitSettings(prepareSettings({
        ...before, host: { ...before.host, desktopAutoLockEnabled: !before.host.desktopAutoLockEnabled },
      }), settings.revision);
    },
    failed: (operation, error) => logFailureDiagnostic('windows-desktop', operation, error),
  });
}
registerWindowsDesktopTypes({
  plugins: corePlugins, commands: customCommands, appDirectory: processAppDirectory,
  launcher: processLauncher, input: () => nativeInput, allowed: customExecutionAllowed,
});
const operationApi = new AppDockApi({
  settingsAccessRevision: (page) =>
    JSON.stringify([
      settings.revision,
      settingsEditing.definitionsKey(),
      page.id === 'custom-commands'
        ? customCommands.descriptors().map((type) => [type.id, type.typeRevision])
        : undefined,
    ]),
  serviceSettingsTargets: () => serviceSettings.targets(),
  mcpAuthorized,
  handlers: {
    'generation.jobs.create': async (params, id, context) => ({
      ...(await generationJobs.createFor(
        generationOwner(id, context),
        params as unknown as import('../shared/generation-api').GenerationCreate,
      )),
    }),
    'generation.jobs.list': async (_params, id, context) => ({
      jobs: generationJobs.listFor(generationOwner(id, context)),
    }),
    'generation.jobs.get': async (params, id, context) => ({
      ...generationJobs.getFor(generationOwner(id, context), params.jobId as string),
    }),
    'generation.jobs.cancel': async (params, id, context) => ({
      ...(await generationJobs.cancelFor(generationOwner(id, context), params.jobId as string)),
    }),
    'generation.jobs.release': async (params, id, context) =>
      generationJobs.releaseFor(generationOwner(id, context), params.jobId as string),
    'generation.results.read': async (params, id, context) => ({
      ...generationJobs.readFor(
        generationOwner(id, context),
        params.jobId as string,
        params.resultId as string,
      ),
    }),
    'ai.models.list': async (params, id, context) => ({
      ...(await requireGenerationAi().ai.models(apiJobOwner(id, context), params.connectionId)),
    }),
    'tts.speak': async (params, id, context) => requireGenerationAi().tts.speak(ttsOwner(id, context), params),
    'tts.sequences.speak': async (params, id, context) => {
      if (context.mcpPreparation?.accepted) return context.mcpPreparation.accepted;
      context.mcpPreparation?.validate();
      const recording = context.mcpPreparation
        ? context.mcpPreparation.speechArchive
        : id
          ? speechArchiveOptions(
              manager.items.get(id)?.manifest,
              settings.value.extensions[id]?.settings,
            )
          : undefined;
      const receipt = await requireGenerationAi().tts.speakSequence(
        sequenceOwner(id, context),
        params,
        context.inputRequestId,
        recording,
        () => context.mcpPreparation?.validate(),
      );
      if (context.mcpPreparation) context.mcpPreparation.accepted = receipt;
      return receipt;
    },
    'tts.sequences.get': async (params, id, context) =>
      requireGenerationAi().tts.getSequence(sequenceOwner(id, context), params.sequenceId),
    'tts.sequences.stop': async (params, id, context) =>
      requireGenerationAi().tts.stopSequence(sequenceOwner(id, context), params.sequenceId),
    'tts.connections.list': async (_params, id, context) => requireGenerationAi().tts.connections(ttsOwner(id, context)),
    'tts.voices.list': async (_params, id, context) => ({
      ...(await requireGenerationAi().tts.voices(ttsOwner(id, context))),
    }),
    'tts.jobs.get': async (params, id, context) => ({
      ...requireGenerationAi().tts.get(ttsOwner(id, context), params.jobId),
    }),
    'tts.stop': async (params, id, context) => ({
      ...(await requireGenerationAi().tts.stop(ttsOwner(id, context), params.jobId)),
    }),
    'ui.ribbon.get': async (params, id, context) => {
      const permissions = externalUiPermissions(id);
      const published = (await operationApi.call('commands.list', {}, id, context))
        .commands as import('./core/automation/automation-commands').AutomationCommand[];
      return {
        ...presentation.get(
          (action) =>
            !!permissions.execute &&
            (!action.theme || !!permissions.write) &&
            (!action.command || published.some((c) => c.id === action.command && c.available)),
          params.schemaVersion === 2 ? 2 : 1,
          false,
        ),
      };
    },
    'ui.assets.get': async (params) => presentation.getAsset(params.id),
    'ui.actions.invoke': async (params, id, context) => ({
      result: await presentation.invoke(
        params as unknown as import('../shared/workspace-ui').UiActionRequest,
        id ? 'applet:' + id + ':' + manager.items.get(id)?.runtimeSession : 'mcp',
        async (action) => {
          if (!externalUiPermissions(id).execute)
            throw new AutomationError(
              'API_DISABLED',
              hostText('services.index.operationForbidden'),
            );
          if (action.group) {
            presentation.toggleGroup(action.group);
            return { accepted: true };
          }
          if (action.command)
            return operationApi.call('commands.execute', { id: action.command }, id, context);
          if (action.theme) {
            if (!externalUiPermissions(id).write)
              throw Error(hostText('services.index.settingsForbidden'));
            return toggleTheme();
          }
          await navigation.navigate(action.route!, action.section);
          showWindow();
          return { accepted: true };
        },
      ),
    }),
    'processes.start': async (params, id, context) => {
      if (!corePlugins.active('windows-desktop')) throw new AutomationError('UNAVAILABLE', hostText('corePlugins.unavailable'));
      const invocation = {
        ...context,
        apiCaller: id
          ? { kind: 'applet' as const, appletId: id }
          : (context.apiCaller ?? { kind: 'local' as const }),
      };
      try {
        return await processLauncher.start(params, invocation, () =>
          customExecutionAllowed('runProcesses', invocation),
        );
      } catch (error) {
        if (error instanceof ProcessLaunchError)
          throw new AutomationError(error.code, error.message);
        throw error;
      }
    },
  },
  settings,
  settingsCommands,
  appletManagement,
  customCommands,
  providerCommands: { has: (id) => !!appletProviders.command(id), execute: executeProviderCommand },
  inputAllowed: () => corePlugins.active('windows-desktop'),
  processesAllowed: () => corePlugins.active('windows-desktop'),
  appletPermissions: (id) => {
    const e = manager?.items.get(id);
    return e && ['starting', 'running'].includes(e.state) ? appletApiAccess.get(e.manifest) : {};
  },
  ttsAllowed: () => true,
  aiAllowed: () => true,
  writable: () => true,
  executable: () => true,
  gestureEnablement,
  touchpadBridge: {
    available: () => corePlugins.active('touchpad-gestures'),
    snapshot: () => touchpad?.snapshot(),
    restore: async (ids) => {
      if (!touchpad) throw Error(hostText('services.index.preparingInput'));
      return touchpad.restore(ids);
    },
    connect: (ids) => {
      if (!touchpad) throw Error(hostText('services.index.preparingInput'));
      return touchpad.connect(ids);
    },
    afterLocalEdit: (before) => {
      if (!touchpad) throw Error(hostText('services.index.preparingInput'));
      return touchpad.afterLocalEdit(before);
    },
  },
  ribbonApplets: allApplets,
  trayApplets: allApplets,
  shortcutStatus: visibleHotKeyStatuses,
  inputPages: () => shortcutPageChoices(allApplets()),
  save: (value, revision) => commitSettings(prepareSettings(value), revision),
  applets: () => automationApplets(allApplets()),
  commands: (context) =>
    automationCommands(allApplets(), hostCommandAvailable, customExecutionAllowed('sendInput', context)),
  execute: executeCommand,
  version: app.getVersion(),
  instanceId: localStateInstanceId(paths.local, baseDirectory),
  ready: () => startupReady && !quitting,
});
let fullRefreshPending = false;
const changed = () => {
  ribbonHover?.refresh();
  gestures?.requestRefresh();
  refreshAppearance();
  setAppletPageBlur(
    overlayHost?.kind === 'command-palette' && settings.value.host.overlayBackground === 'blur',
  );
  touchpad?.setSettingsVisible(
    !quitting &&
      !!window &&
      !window.isDestroyed() &&
      window.isVisible() &&
      !window.isMinimized() &&
      !!settingsPageHost?.isOpen(),
  );
  scheduleRefresh(true);
};
const notificationsChanged = () => scheduleRefresh(false);
function scheduleRefresh(full: boolean) {
  fullRefreshPending ||= full;
  if (quitting || notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = undefined;
    if (quitting) return;
    const full = fullRefreshPending;
    fullRefreshPending = false;
    backgroundJobs.withSnapshot(() => {
      if (full) {
        backgroundJobs.changed();
        if (manager) settingsReads.run(() => navigation.history.prune(validHistoryPlace));
      }
      notificationBanner?.refresh();
      notificationDesktop?.refresh();
      notificationWindows?.refresh();
      ribbonHost?.refresh();
      windowBarHost?.refresh();
      hostPages?.refresh(full ? undefined : ['notifications']);
      if (full) {
        settingsPageHost?.refresh();
      }
      if (full || (overlayHost?.active && overlayHost.kind !== 'command-palette'))
        overlayHost?.refresh();
      const historyAvailability = JSON.stringify(navigation.history.availability);
      if (historyAvailability !== lastHistoryAvailability) {
        lastHistoryAvailability = historyAvailability;
        void syncHotKeys();
        trayMenu();
      }
      if (full) sendToMainWindow('dock:changed');
      startupUi.check();
      notifyUpdatedWindowShown();
    });
  }, 60);
}
function refreshAfterResume() {
  gestures?.requestRefresh();
}
const shortcutInvocation = new AsyncLocalStorage<ShortcutPress>();
function applySavedMaximization(target: BrowserWindow) {
  if (!restoreMaximized) return;
  restoreMaximized = false;
  target.maximize();
}
async function showWindow(invocation?: InputInvocation, additionalWindow?: BrowserWindow) {
  if (!additionalWindow && window && initialWindowPreparation) await initialWindowPreparation;
  const target = additionalWindow ?? window;
  if (quitting || target?.isDestroyed()) return;
  if (target) {
    if (invocation?.source === 'gesture' && invocation.session && invocation.window && gestures) {
      await gestures
        .activateGesture(
          { session: invocation.session, window: invocation.window },
          target.getNativeWindowHandle().readBigUInt64LE().toString(),
          () => {
            if (!additionalWindow) applySavedMaximization(target);
            if (target.isMinimized()) target.restore();
            target.showInactive();
          },
        )
        .catch((error) => log.write('error', 'gestures', String(error)));
      return;
    }
    if (!additionalWindow) applySavedMaximization(target);
    if (target.isMinimized()) target.restore();
    target.show();
    if (!additionalWindow) notifyUpdatedWindowShown();
    target.focus();
    const press = shortcutInvocation.getStore();
    if (press)
      void gestures
        ?.activate(press.pressId, target.getNativeWindowHandle().readBigUInt64LE().toString())
        .catch((error) => log.write('error', 'hotkeys', String(error)));
  }
}
function trayMenu() {
  if (quitting || !tray || tray.isDestroyed() || !manager) return;
  const attention = [...manager.items.values()].some((e) => e.state === 'running' && e.attention);
  const icon = nativeImage
    .createFromPath(path.join(app.getAppPath(), 'assets', 'icon.png'))
    .resize({ width: 20, height: 20 });
  if (attention) {
    const pixels = icon.toBitmap();
    for (let y = 0; y < 8; y++)
      for (let x = 12; x < 20; x++) {
        const offset = (y * 20 + x) * 4;
        pixels[offset] = 70;
        pixels[offset + 1] = 170;
        pixels[offset + 2] = 255;
        pixels[offset + 3] = 255;
      }
    tray.setImage(nativeImage.createFromBitmap(pixels, { width: 20, height: 20 }));
  } else tray.setImage(icon);
  tray.setToolTip(attention ? hostText('services.index.trayAttention') : 'AppDock.at365');
  const applets = allApplets();
  const entries = resolveTrayMenu(
    getTrayMenu(settings.value, applets),
    trayCommandCatalog(
      applets,
      [...customCommands.uiCommands(), ...commandSets.uiCommands()],
      navigation.history.availability,
    ).map(corePluginCommandAvailability),
  );
  const template = (items: ResolvedTrayItem[]): Electron.MenuItemConstructorOptions[] =>
    items.map((item) =>
      item.type === 'separator'
        ? { type: 'separator' }
        : item.type === 'group'
          ? { label: item.title!.replace(/&/g, '&&'), submenu: template(item.children!) }
          : {
              label: (
                item.title! + (item.disabledReason ? '（' + item.disabledReason + '）' : '')
              ).replace(/&/g, '&&'),
              enabled: item.enabled,
              ...(item.command && inputPauseCommand(item.command)?.action === 'toggle'
                ? {
                    type: 'checkbox' as const,
                    checked: commandSession.inputSelected(inputPauseCommand(item.command)!.kind),
                  }
                : item.command === 'appdock.notifications.togglePause'
                  ? { type: 'checkbox' as const, checked: commandSession.notificationsPaused }
                  : {}),
              click: () => runTrayCommand(item.command!),
            },
    );
  const menu = Menu.buildFromTemplate([
    ...template(entries),
    ...temporaryResumeMenu(),
    ...(entries.length ? [{ type: 'separator' as const }] : []),
    {
      label: hostText('services.index.traySettings'),
      click: () => runTrayCommand('appdock.settings.open'),
    },
    { label: hostText('services.index.quit'), click: () => runTrayCommand('appdock.quit') },
  ]);
  setDesktopTrayMenu(tray, menu);
}
function temporaryResumeMenu(): Electron.MenuItemConstructorOptions[] {
  const submenu: Electron.MenuItemConstructorOptions[] = inputPauseKinds
    .filter((kind) => commandSession.inputSelected(kind))
    .map((kind) => {
      const id = `${inputPausePrefixes[kind]}.resume`;
      return {
        label: hostActionCommands.find((command) => command.id === id)!.title,
        click: () => runTrayCommand(id),
      };
    });
  if (commandSession.notificationsPaused)
    submenu.push({
      label: hostText('commands.actions.notificationsResume.title'),
      click: () => runTrayCommand('appdock.notifications.resume'),
    });
  return submenu.length ? [{ label: hostText('commands.session.resumeMenu'), submenu }] : [];
}
let generationQuitApproved = false;
let spaceQuitApproved = false;
let preparingHostQuit: Promise<boolean> | undefined;
function prepareHostQuit(): Promise<boolean> {
  if (preparingHostQuit) return preparingHostQuit;
  return (preparingHostQuit = (async () => {
    try {
      if (!spaceQuitApproved) spaceQuitApproved = (await spacePlugin?.prepareQuit()) ?? true;
      if (!spaceQuitApproved) {
        spacePlugin?.resume();
        return false;
      }
      if (await prepareGenerationQuit()) return true;
      spaceQuitApproved = false;
      spacePlugin?.resume();
      return false;
    } catch (error) {
      spaceQuitApproved = false;
      spacePlugin?.resume();
      log.write('error', 'space:quit', String(error));
      return false;
    } finally {
      preparingHostQuit = undefined;
    }
  })());
}
async function showGenerationQuitMessage(options: Electron.MessageBoxOptions) {
  await showWindow();
  const owner = window && !window.isDestroyed() ? window : BrowserWindow.getFocusedWindow();
  return owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options);
}
async function providerResultsSaved(): Promise<boolean> {
  for (const item of appletProviders.jobs.pending()) {
    try {
      await appletProviders.jobs.retry(item.provider, item.jobId);
    } catch {
      /* Keep the received result in host memory. */
    }
  }
  if (appletProviders.jobs.pending().length) {
    await showGenerationQuitMessage({
      type: 'warning',
      title: 'AppDock',
      message: hostText('services.providers.pendingResults'),
      buttons: [hostText('common.ok')],
    });
    return false;
  }
  return true;
}
async function prepareGenerationQuit(): Promise<boolean> {
  if (!(await providerResultsSaved())) return false;
  const approved =
    generationQuitApproved ||
    (await backgroundJobs.prepareStop(async (jobs, loss) => {
      const active = jobs.filter((job) => job.shutdownImpact.active).length;
      const pending = jobs.reduce((sum, job) => sum + job.resultSummary.pending, 0);
      const count = jobs.reduce((sum, job) => sum + job.shutdownImpact.volatile, 0);
      const response = await showGenerationQuitMessage({
        type: 'warning',
        title: 'AppDock',
        message: loss
          ? hostText('generationJobs.volatile', { count })
          : hostText('generationJobs.shutdown'),
        detail: loss ? undefined : hostText('generationJobs.shutdownDetail', { active, pending }),
        buttons: [
          hostText('common.cancel'),
          hostText(loss ? 'generationJobs.discardExit' : 'generationJobs.exit'),
        ],
        defaultId: 0,
        cancelId: 0,
      });
      return response.response === 1;
    }));
  if (!approved) return false;
  // Settle provider delivery while the recovery UI is still available. No late
  // received response may appear after the final unsaved-result check.
  for (const entry of manager?.items.values() ?? [])
    if (
      entry.manifest.capabilities?.includes('providers') &&
      ['running', 'starting'].includes(entry.state)
    )
      await manager.stop(entry);
  appletProviders.reconcile();
  generationQuitApproved = await providerResultsSaved();
  return generationQuitApproved;
}
async function quitHost(restart = false, beforeRelaunch?: () => void | Promise<void>) {
  if (quitting || quitQueued) return false;
  if ((restart || beforeRelaunch) && settingsOperationBusy()) throw Error(hostText('services.index.restartDuringSave'));
  await launch.whenIdle();
  if (!(await prepareHostQuit())) return false;
  await launch.whenIdle();
  if (quitting || quitQueued) return false;
  if (beforeRelaunch) {
    try {
      const started = beforeRelaunch();
      if (started) await started;
    } catch (error) {
      generationQuitApproved = spaceQuitApproved = false;
      backgroundJobs.resume();
      spacePlugin?.resume();
      throw error;
    }
  }
  if (restart) {
    const portableExecutable = services.portableUpdates && app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE;
    if (portableExecutable) {
      // Relaunch the original EXE; its gate protects extraction and final cleanup.
      process.chdir(path.dirname(portableExecutable));
      app.relaunch({
        execPath: portableExecutable,
        args: [
          ...process.argv.slice(1).filter((arg) => arg !== '--restore-view'),
          '--restore-view',
        ],
      });
    } else {
      app.relaunch({
        args: [
          ...process.argv.slice(1).filter((arg) => arg !== '--restore-view'),
          '--restore-view',
        ],
      });
    }
  }
  const finish = () => {
    quitting = true;
    app.quit();
  };
  if (beforeRelaunch) {
    // Return the folder-switch receipt while the initiating settings page is still valid.
    quitQueued = true;
    setImmediate(finish);
  } else finish();
  return true;
}
const knownSettingsCommands = new Map<string, ReturnType<typeof uiCommands>[number]>();
let commandReferenceCache:
  | {
      key: string;
      custom: readonly import('../shared/commands').UiCommand[];
      references: import('../shared/command-text').CommandReference[];
    }
  | undefined;
function commandReferenceCatalog() {
  const applets = allApplets(),
    custom = customCommands.uiCommands();
  const key = JSON.stringify([
    settings.value.host.language,
    navigation.history.availability,
    hiddenPluginSettingsPages(),
    commandSets.stateKey,
    applets.map((applet) => [
      applet.id,
      applet.displayName,
      applet.commands.map((command) => [command.id, command.title, command.hidden]),
    ]),
  ]);
  if (commandReferenceCache?.key === key && commandReferenceCache.custom === custom)
    return commandReferenceCache.references;
  const commands = uiCommands(applets);
  const references = commands
    .filter((command) => !command.hidden)
    .map(({ id, title, available }) => ({ id, title, available }));
  commandReferenceCache = { key, custom, references };
  return references;
}
function hostCommandAvailable(id: string) {
  if (!services.supportsCommand(id)) return false;
  const pageId = id.startsWith('appdock.settings.') && id.endsWith('.open')
    ? id.slice('appdock.settings.'.length, -'.open'.length) : undefined;
  return (!pageId || settingsPageVisible(aiToolForCommand(id) ? 'ai-tools' : pageId)) && corePlugins.commandAvailable(id);
}
function corePluginCommandAvailability<T extends { id: string; available: boolean }>(command: T) {
  return hostCommandAvailable(command.id)
    ? command
    : { ...command, available: false, disabledReason: hostText('corePlugins.unavailable') };
}
function uiCommands(applets = allApplets()): import('../shared/commands').UiCommand[] {
  const commands = [
    ...hostCommandsForApplets(applets, navigation.history.availability).map((c) => {
      const plugin = corePlugins.commandPlugin(c.id)?.plugin;
      return {
        ...corePluginCommandAvailability(c),
        ...(plugin && {
          corePluginId: plugin,
          extension: hostText(corePluginDefinition(plugin).titleKey),
        }),
        extensionId: null,
      };
    }),
    ...customCommands.uiCommands(),
    ...commandSets.uiCommands(),
    ...appletManagementCommands(applets),
    ...applets.flatMap((e) =>
      e.commands.map((c) => ({
        ...c,
        extension: e.displayName,
        extensionId: e.id,
        ...(c.collection?.editAction
          ? {
              providerSettings: {
                page: `applet:${e.id}` as const,
                providerId: c.collection.providerId,
                tab: c.collection.tab,
                rowId: c.collection.rowId,
                action: c.collection.editAction,
              },
            }
          : {}),
      })),
    ),
  ];
  for (const command of commands) knownSettingsCommands.set(command.id, command);
  hostStartupTiming.count('commandCount', commands.length);
  return commands;
}
function settingsUiCommands() {
  const commands = uiCommands();
  const ids = new Set(commands.map((c) => c.id));
  return [
    ...commands,
    ...[...knownSettingsCommands.values()]
      .filter((c) => !ids.has(c.id))
      .map((c) => ({
        ...c,
        available: false,
        missing: true,
        customDefinitionId: undefined,
        providerSettings: undefined,
      })),
  ];
}
function settingsCommandAssignments() {
  return {
    'touchpad-gestures': [
      ...new Set((settings.value.touchpadGestures?.bindings ?? []).map((row) => row.command)),
    ],
    shortcuts: [...new Set(getKeybindings(settings.value).map((binding) => binding.command))],
    gestures: [
      ...new Set((settings.value.gestures?.bindings ?? []).map((binding) => binding.command)),
    ],
  };
}
function settingsAppletAssignments() {
  const commands = settingsUiCommands();
  const assignments = settingsCommandAssignments();
  const owners = (ids: string[]) => {
    const assigned = new Set(ids);
    return [
      ...new Set(
        commands.flatMap((command) =>
          command.extensionId && assigned.has(command.id) ? [command.extensionId] : [],
        ),
      ),
    ];
  };
  return {
    shortcuts: owners(assignments.shortcuts),
    gestures: owners([...assignments.gestures, ...assignments['touchpad-gestures']]),
  };
}
function ribbonUiCommands(applets = allApplets()) {
  return uiCommands(applets).map((command) => ({
    ...command,
    available:
      command.available &&
      (!command.extensionId ||
        applets.some((a) => a.id === command.extensionId && a.enabled && a.state === 'running')),
  }));
}
function openCommandPalette(
  request: CommandPaletteRequest,
  inputPaletteWindow = shortcutInvocation.getStore()?.window,
) {
  if (!startupReady || quitting || !overlayHost) throw Error(hostText('services.index.notReady'));
  const session = new CommandPaletteSession(request, {
    commands: () =>
      uiCommands().filter(
        (command) => command.id === request.initialCommandId || hostCommandAvailable(command.id),
      ),
    pins: () => settings.value.pinnedCommands,
    shortcuts: () => settings.value.shortcuts,
    triggers: () => activeCommandTriggers(settings.value, gestureEnablement()),
    openTriggerSettings: async (command) => {
      await showWindow();
      await flushSettingsInputs();
      if (!uiCommands().some((c) => c.id === command.id && !c.hidden))
        throw Error(hostText('commands.link.missing'));
      await openCommandCenter('all', command.id);
    },
    dark: () => nativeTheme.shouldUseDarkColors,
    language: () => settings.value.host.language,
    savePins: (ids) => {
      settings.save({ ...settings.value, pinnedCommands: ids }, settings.revision);
    },
    execute: (id) => executeCommand(id, { inputPaletteWindow }),
    changed,
  });
  paletteSession = session;
  overlayHost.open(session);
  return session.result
    .then((result) => {
      if (result.status === 'executed') {
        sendToMainWindow('dock:paletteExecuted');
      }
      return result;
    })
    .finally(() => {
      if (paletteSession === session) paletteSession = undefined;
    });
}
async function executeCommand(id: string, invocation?: InputInvocation) {
  return auditCall(
    {
      source: 'commands',
      name: 'commands.execute',
      parent: invocation?.audit,
      targets: [auditEntity('command', id)],
      request: { id },
      actor:
        !invocation?.audit && !captureAuditLink()
          ? {
              kind: 'host',
              name: 'AppDock',
              id: invocation?.source ?? 'local',
              identitySource: 'host-observed',
            }
          : undefined,
    },
    () => executeCommandCore(id, { ...invocation, audit: captureAuditLink() }),
  );
}
async function executeCommandCore(id: string, invocation?: InputInvocation) {
  if (quitting) return;
  if (!services.supportsCommand(id)) throw Error(hostText('corePlugins.unavailable'));
  const pluginCommand = corePlugins.commandPlugin(id);
  if (pluginCommand) {
    if (!corePlugins.active(pluginCommand.plugin)) throw Error(hostText('corePlugins.unavailable'));
    if (pluginCommand.page) {
      await showWindow(invocation);
      return navigation.navigate(pluginCommand.page);
    }
    if (pluginCommand.plugin === 'windows-desktop' && windowsDesktop) {
      const action = isPlatformCommand(id) ? id : desktopActionIds.get(id);
      if (action) return windowsDesktop.execute(action, invocation);
    }
  }
  if (id === 'appdock.noop') return { accepted: true };
  const mouseButton = mouseClickButton(id);
  if (mouseButton) {
    if (!customExecutionAllowed('sendInput', invocation ?? {}))
      throw new AutomationError('API_DISABLED', hostText('services.index.inputPermission'));
    if (!nativeInput)
      throw new AutomationError('NOT_READY', hostText('services.index.inputNotReady'));
    return nativeInput.send(
      'input.clickMouse',
      { button: mouseButton },
      'host:mouse-click',
      invocation,
    );
  }
  const pause = inputPauseCommand(id);
  if (pause) {
    commandSession.setInput(pause.kind, pause.action);
    await syncInputPause();
    return { accepted: true, paused: commandSession.inputPaused(pause.kind) };
  }
  const toggle = hostToggleCommand(id);
  if (toggle) {
    assertSettingsWritable();
    const revision = settings.revision;
    settings.assertRevision(revision);
    const before = settings.value;
    const next = prepareSettings(applyHostToggle(before, toggle.field, toggle.action));
    await launch.save(
      next.host,
      before.host,
      () => settings.assertRevision(revision),
      () => commitSettings(next, revision),
    );
    return { accepted: true, settingsSaved: true };
  }
  if (hostActionCommands.some((command) => command.id === id))
    return executeHostAction(id, invocation);
  if (id === navigationCommands.back || id === navigationCommands.forward) {
    const direction = id === navigationCommands.back ? 'back' : 'forward';
    navigation.history.prune(validHistoryPlace);
    if (!navigation.history.target(direction)) return;
    await showWindow(invocation);
    await navigation.travel(direction);
    return;
  }
  const settingsPage =
    id === 'appdock.applets.open' ? 'applets' : settingsPageForCommand(id, allApplets);
  if (settingsPage) {
    if (!settingsPageVisible(settingsPage)) throw Error(hostText('corePlugins.unavailable'));
    await showWindow(invocation);
    const client = aiToolForCommand(id);
    await navigation.selectSettings(settingsPage, client ? { itemId: settingsItemId(settingsPage, client) } : undefined);
    return { accepted: true };
  }
  const update = updateCommands.find((command) => command.id === id);
  if (update) {
    if (!startupReady || !updater) throw Error(hostText('services.index.notReady'));
    return update.scope === 'check' ? updater.check() : updater.install(update.scope);
  }
  if (appletProviders.command(id)) return executeProviderCommand(id, invocation);
  if (commandSets.owns(id)) return commandSets.execute(id, invocation);
  if (customCommands.has(id)) return customCommands.execute(id, invocation);
  if (id === 'appdock.commands.search') {
    await showWindow(invocation);
    if (overlayHost?.active) overlayHost.cancel('toggle');
    else void openCommandPalette(
      { requestId: randomUUID(), mode: 'execute' },
      invocation?.window ?? invocation?.inputPaletteWindow,
    );
    return;
  }
  if (appletManagement.has(id)) return appletManagement.execute(id);
  if (settingsCommands.hasGenerated(id)) return settingsCommands.execute(id, {}, false);
  if (id === 'appdock.restart' || id === 'appdock.quit') {
    quitHost(id === 'appdock.restart');
    return;
  }
  if (hostCommands.some((command) => command.id === id)) {
    await showWindow(invocation);
    const management = managementViews.find(
      (view) => id === `appdock.${managementRoute(view)}.open`,
    );
    if (management) {
      await navigation.navigate(managementRoute(management));
      return;
    }
    if (id !== 'appdock.open') sendToMainWindow('dock:hostCommand', id);
    return;
  }
  const split = id.lastIndexOf('.');
  const page = pageCollections.findCommandPage(id.slice(0, split));
  if (page && id.slice(split + 1) === 'open') return pageCollections.open(page);
  return manager.execute(id, invocation);
}
async function executeHostAction(id: string, invocation?: InputInvocation) {
  if (id === 'appdock.devtools.open') {
    if (!window || window.isDestroyed()) throw Error(hostText('services.index.notReady'));
    await showWindow(invocation);
    const contents = window.webContents;
    const focusTools = () => {
      if (!contents.isDestroyed()) contents.devToolsWebContents?.focus();
    };
    if (contents.isDevToolsOpened()) focusTools();
    else {
      contents.once('devtools-opened', focusTools);
      contents.openDevTools({ mode: 'detach', activate: true });
    }
  } else if (id.startsWith('appdock.ribbon.')) {
    setRibbonDisplayMode(
      id === 'appdock.ribbon.expand'
        ? 'expanded'
        : id === 'appdock.ribbon.collapse'
          ? 'compact'
          : ribbonDisplayMode() === 'compact'
            ? 'expanded'
            : 'compact',
    );
  } else if (id.startsWith('appdock.theme.')) {
    const theme =
      id === 'appdock.theme.light'
        ? 'light'
        : id === 'appdock.theme.dark'
          ? 'dark'
          : id === 'appdock.theme.system'
            ? 'system'
            : nativeTheme.shouldUseDarkColors
              ? 'light'
              : 'dark';
    commitSettings(
      prepareSettings({ ...settings.value, host: { ...settings.value.host, theme } }),
      settings.revision,
    );
  } else if (id.startsWith('appdock.zoom.')) {
    const current = settings.value.host.zoomFactor;
    const zoomFactor =
      id === 'appdock.zoom.reset'
        ? 1
        : id === 'appdock.zoom.in'
          ? (displayZoomChoices.find((value) => value > current + 0.000001) ??
            displayZoomChoices.at(-1)!)
          : ([...displayZoomChoices].reverse().find((value) => value < current - 0.000001) ??
            displayZoomChoices[0]);
    commitSettings(
      prepareSettings({ ...settings.value, host: { ...settings.value.host, zoomFactor } }),
      settings.revision,
    );
  } else if (id.startsWith('appdock.window.')) {
    if (!window || window.isDestroyed()) throw Error(hostText('services.index.notReady'));
    if (
      id === 'appdock.window.hide' ||
      (id === 'appdock.window.toggle' && window.isVisible() && !window.isMinimized())
    )
      window.hide();
    else if (id === 'appdock.window.minimize') window.minimize();
    else {
      const maximized = window.isMaximized();
      await showWindow(invocation);
      if (
        id === 'appdock.window.maximize' ||
        (id === 'appdock.window.toggleMaximize' && !maximized)
      )
        window.maximize();
      else if (id === 'appdock.window.restore' || id === 'appdock.window.toggleMaximize')
        window.unmaximize();
    }
  } else if (id === 'appdock.audio.stopAll') {
    spacePlugin?.stopPlayback();
    settingSounds.preview.stop();
    notificationSpeech?.stopAll();
    notificationTone?.stopAll();
    notificationSounds.stopAll();
    await Promise.all([generationAi?.tts.stopAll(), audioPlayback.stopAll()]);
  } else {
    commandSession.setNotifications(
      id === 'appdock.notifications.pause30Minutes'
        ? 'on'
        : id === 'appdock.notifications.resume'
          ? 'off'
          : 'toggle',
    );
    return {
      accepted: true,
      paused: commandSession.notificationsPaused,
      until: commandSession.notificationsUntil,
    };
  }
  return { accepted: true };
}
const commandDispatcher = new CommandDispatcher(
  executeCommand,
  (message) => log.write('error', 'shortcuts', message),
  () => quitting,
);
function shortcutContext(foregroundWindow?: string) {
  const { appletId, pageId } = activeShortcutPage(foregroundWindow);
  const hostFocused =
    foregroundWindow === undefined
      ? !!window?.isFocused()
      : window?.getNativeWindowHandle().readBigUInt64LE().toString() === foregroundWindow;
  return {
    appFocused: !!appletId || hostFocused,
    appletId,
    pageId: pageId ?? (hostFocused ? hostShortcutPage(navigation.state.route) : undefined),
    subpageId:
      !pageId && hostFocused
        ? shortcutSubpage(navigation.state.route, navigation.state.managementView)
        : undefined,
  };
}
function inputCommandGroups() {
  return {
    history: navigation.history.availability,
    hostCommandAvailable,
    custom: customCommands.uiCommands(),
    sets: commandSets.uiCommands(),
  };
}
function availableShortcutCommands() {
  return shortcutCommandCatalog({ labeled: true, applets: allApplets() }, inputCommandGroups());
}
function availableKeyboardCommands() {
  return settingsReads.run(() =>
    shortcutCommandCatalog(
      {
        labeled: false,
        applets: [...parentApplets(), ...(pageCollections?.commandSources() ?? [])],
      },
      inputCommandGroups(),
    ),
  );
}
function prepareShortcut(
  key: string | readonly string[],
  globalEvent = false,
  press?: ShortcutPress,
  currentContext: ShortcutContext = shortcutContext(),
) {
  const context =
    press &&
    (press.window !==
      BrowserWindow.getFocusedWindow()?.getNativeWindowHandle().readBigUInt64LE().toString() ||
      press.context !== JSON.stringify({ ...currentContext, window: press.window }))
      ? { appFocused: false }
      : currentContext;
  if (!corePlugins.active('key-gestures') || commandSession.inputPaused('keyboard'))
    return { commands: [], rowIds: [] };
  const rows = getKeybindings(settings.value);
  const options = getKeybindingOptions(settings.value);
  const keys = press?.keys ?? press?.shortcuts ?? (typeof key === 'string' ? [key] : key);
  return planKeybindings(
    rows,
    keys,
    {
      ...context,
      target:
        press?.target ??
        context.target ??
        (!globalEvent && context.appFocused
          ? { window: '0', processName: path.basename(process.execPath) }
          : undefined),
    },
    lazyCommandCatalog(availableKeyboardCommands),
    globalEvent,
    options.executionMode,
    options,
  );
}
function dispatchShortcutPlan(
  key: string | readonly string[],
  plan: CommandBatchPlan,
  press?: ShortcutPress,
) {
  const keys = typeof key === 'string' ? [key] : key;
  if (
    quitting ||
    keyboardRecording() ||
    keys.some((item) => dialogOwnsShortcut(item, press?.window))
  )
    return Promise.resolve();
  const input =
    'keyboard:' + [...new Set(press?.keys ?? press?.shortcuts ?? keys)].sort().join('|');
  const run = () =>
    commandDispatcher.dispatch(input, plan, {
      valid: async () =>
        corePlugins.active('key-gestures') &&
        !commandSession.inputPaused('keyboard') &&
        !keyboardRecording(),
      execute: executeCommand,
    });
  return press ? shortcutInvocation.run(press, run) : run();
}
function dispatchShortcut(
  key: string | readonly string[],
  globalEvent = false,
  press?: ShortcutPress,
) {
  if (
    keyboardRecording() ||
    quitting ||
    (typeof key === 'string' ? [key] : key).some((item) => dialogOwnsShortcut(item, press?.window))
  )
    return Promise.resolve();
  return dispatchShortcutPlan(key, prepareShortcut(key, globalEvent, press), press);
}
function runTrayCommand(id: string) {
  void executeCommand(id).catch((error) => {
    log.write('error', 'tray', `${id}: ${String(error)}`);
    // Keep settings reachable when the selected Applet is no longer available.
    showWindow();
  });
}
const hostSnapshots = new HostSnapshotCache({
  read: () => settingsReads.run(() => snapshotCore()),
  settings: () => settings.snapshot(),
});
function snapshot(afterRevision?: number) {
  return hostSnapshots.get(afterRevision);
}
function snapshotCore(): Omit<HostSnapshot, 'revision'> {
  return {
    ribbonDisplayMode: ribbonDisplayMode(),
    corePlugins: corePlugins.snapshot(settings.readCorePlugins().value),
    keyRecordingProvider: windowsDesktop?.keyRecording.providerId,
    overlay: { active: !!overlayHost?.active, kind: overlayHost?.kind ?? null },
    navigation: navigation.state,
    navigationHistory: navigation.history.availability,
    appletApi: {
      permissions: appletApiAccess.get(),
    },
    launch: launch.state,
    startupReady,
    uiReady,
    windowVisible: !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
    updates: updater?.state ?? { busy: false, phase: '', results: [] },
    globalHotKeys: visibleHotKeyStatuses(),
    settings: {
      value: settings.value,
      revision: settings.revision,
      path: settings.file,
      syncError: settings.syncError,
      recovered: settings.recovered,
    },
    extensions: allApplets(),
    version: app.getVersion(),
    runtime: {
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    },
    dataDirectory,
    sharedDirectory,
    dark: nativeTheme.shouldUseDarkColors,
  };
}
function refreshWindowTheme() {
  if (window && !window.isDestroyed())
    window.setBackgroundColor(
      themeColors(nativeTheme.shouldUseDarkColors, settings.value.host.theme).background,
    );
}
function applySettings() {
  windowsDesktop?.configure();
  try {
    refreshDisplayZoom();
    pageCollections?.reconcile();
    nativeTheme.themeSource = nativeThemePreference(settings.value.host.theme);
    refreshWindowTheme();
    refreshPageDisplays();
    trayMenu();
    changed();
    settings.health.clear('apply-window', settings.revision);
  } catch {
    settings.health.set('apply-window', 'apply-failed', settings.revision);
  }
}
let hotKeyApplyGeneration = 0;
let appletApplyGeneration = 0;
function syncHotKeys(retry = false) {
  if (quitting || !hotKeys || !gestures) return Promise.resolve();
  const catalog = availableKeyboardCommands();
  const available = catalog.map((command) => command.id);
  const revision = settings.revision;
  const generation = ++hotKeyApplyGeneration;
  // The native recorder owns its window. Keep the bindings ready for the first key in another window.
  const suspended =
    validationWithoutGlobalInput || !!windowsDesktop?.keyRecording.domActive || commandSession.inputPaused('keyboard');
  // A recorder click can start a new session while the previous session's restore is in flight.
  const current = () =>
    !quitting &&
    revision === settings.revision &&
    generation === hotKeyApplyGeneration &&
    !suspended &&
    !keyboardRecording();
  return hotKeys
    .sync(settings.value, available, suspended, retry)
    .then(() => {
      if (!current()) return;
      if (hotKeys?.statuses.some((s) => !s.registered))
        settings.health.set('apply-hotkeys', 'apply-failed', generation);
      else settings.health.clear('apply-hotkeys', generation);
    })
    .catch(() => {
      if (current()) settings.health.set('apply-hotkeys', 'apply-failed', generation);
    });
}
async function reconcileSettingsApplets() {
  const generation = ++appletApplyGeneration;
  try {
    await manager.reconcile();
    if (generation === appletApplyGeneration) settings.health.clear('apply-applets', generation);
  } catch {
    if (generation === appletApplyGeneration)
      settings.health.set('apply-applets', 'apply-failed', generation);
  }
}
function assertSettingsWritable() {
  if (quitting || settingsRecoveryBusy) throw Error(hostText('recovery.busy'));
}
async function repairLaunchSettings() {
  if (settingsOperationBusy() || quitting) throw Error(hostText('settings.index.restartBusy'));
  if (!services.windowsLaunch) throw Error(hostText('corePlugins.unavailable'));
  await launch.repair(settings.value.host);
  changed();
  // Recreate workers with the repaired privilege choice through the normal restart path.
  if (
    elevatedProcesses &&
    (elevatedProcesses.requested !== settings.value.host.runAsAdministrator ||
      (settings.value.host.runAsAdministrator && !launch.state.operationsRunning))
  ) {
    settings.health.set(
      'launch',
      'launch-save-failed',
      0,
      true,
      hostText('launch.errors.operationsUnavailable'),
    );
    await quitHost(true);
  }
}
const settingsRestartRequired = () => graphicsRestartRequired(startupGraphics, settings.value.host);
const settingsRecoveryUi: SettingsRecoveryUi = {
  confirmInitialization: async (plan) =>
    (
      await dialog.showMessageBox({
        type: 'warning',
        message: hostText('recovery.confirmInitialization'),
        detail: hostText(
          plan.scope === 'device' ? 'recovery.initializeDevice' : 'recovery.initializeShared',
          { path: plan.target },
        ),
        buttons: [hostText('recovery.cancel'), hostText('recovery.initialize')],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1,
  confirm: async (plan) =>
    (
      await dialog.showMessageBox({
        type: 'warning',
        message: hostText(
          plan.scope === 'device' ? 'recovery.confirmDevice' : 'recovery.confirmShared',
        ),
        detail: hostText(
          plan.scope === 'device' ? 'recovery.detailDevice' : 'recovery.detailShared',
          { modifiedAt: new Date(plan.modifiedAt).toLocaleString() },
        ),
        buttons: [hostText('recovery.cancel'), hostText('recovery.restore')],
        defaultId: 0,
        cancelId: 0,
      })
    ).response === 1,
  chooseJson: async () => {
    const result = await dialog.showOpenDialog({
      title: hostText('recovery.chooseJson'),
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    return result.canceled ? undefined : result.filePaths[0];
  },
  openDirectory: async () => {
    const error = await shell.openPath(path.dirname(settings.file));
    if (error) throw Error(hostText('recovery.openFailed'));
  },
  chooseStartupAction: async (message) => {
    const result = await dialog.showMessageBox({
      type: 'error',
      title: hostText('recovery.title'),
      message: hostText('recovery.checkRestart'),
      detail: hostText('recovery.startupDetail', {
        message,
        path: settings.recoveryPath(),
        recoveryPath: path.join(settingsRecoveryRoot, 'settings-transactions'),
      }),
      buttons: [
        hostText('recovery.restoreJson'),
        hostText('recovery.open'),
        hostText('recovery.reload'),
        hostText('recovery.quit'),
        hostText('recovery.initialize'),
      ],
      defaultId: 2,
      cancelId: 3,
    });
    return (
      (['restore', 'open', 'reload', 'quit', 'initialize'] as const)[result.response] ?? 'quit'
    );
  },
};
async function restoreSettingsBackup(scope?: SettingsScope, initialize = false) {
  if (settingsOperationBusy() || quitting) throw Error(hostText('services.index.settingsBusy'));
  settingsRecoveryBusy = true;
  settings.writesBlocked = true;
  settingsHealthNotifications?.refresh();
  changed();
  try {
    if (initialize) {
      const plan = settings.prepareInitialization(scope);
      if (!(await settingsRecoveryUi.confirmInitialization(plan))) return null;
      return settings.initializeSettings(plan);
    }
    const plan = settings.prepareRecovery(undefined, scope);
    if (!(await settingsRecoveryUi.confirm(plan))) return null;
    return settings.restoreRecovery(plan);
  } catch (error) {
    if (error instanceof SettingsConflictError) throw error;
    settings.health.set('save', 'save-failed');
    throw Error(
      hostText(initialize ? 'recovery.initializeFailed' : 'services.index.restoreFailed'),
    );
  } finally {
    settings.writesBlocked = false;
    settingsRecoveryBusy = false;
    settingsHealthNotifications?.refresh();
    changed();
  }
}
function prepareSettings(value: Settings) {
  return settingsReads.run(() => {
    const parents = parentApplets();
    const next = parseSettings(restoreSettingsCollections(value, parents));
    validateNotificationPreferenceChanges(next, settings.value, notificationCatalog(allApplets()));
    pageCollections.validate(next);
    validateAppletSettings(next, parents);
    return initializeCollectionDefaults(next, settings.value, parents.filter((a) => a.state !== 'unsupported'));
  });
}
function commitSettings(
  value: Settings,
  revision: number,
  resetPage?: SettingsPageDefinition,
  rewrite: SettingsScope[] = [],
  resetScope: SettingsResetScope = 'page',
  providerAsset?: import('./core/settings/settings').SettingsAsset,
) {
  assertSettingsWritable();
  settings.assertRevision(revision);
  if (!corePlugins.active('touchpad-gestures') &&
      JSON.stringify(value.touchpadGestures?.inputs) !== JSON.stringify(settings.value.touchpadGestures?.inputs))
    throw Error(hostText('corePlugins.unavailable'));
  return settings.save(
    value,
    revision,
    providerAsset,
    resetPage
      ? settingsPageStorage(resetPage, resetScope).files.flatMap(({ scope }) =>
          scope === 'local' ? [] : [scope],
        )
      : rewrite,
  );
}
function settingsPageStorage(
  page: SettingsPageDefinition,
  resetScope: SettingsResetScope = 'page',
): NonNullable<SettingsPageAuxiliary['storage']> {
  const owner = page.collection?.owner ?? page.owner;
  const fixedProvider =
    page.kind === 'applet' &&
    !!allApplets().find((a) => a.id === owner)?.settingsProviders?.length &&
    !allApplets().find((a) => a.id === owner)?.settings?.length;
  const local = fixedProvider
    ? true
    : page.kind === 'applet'
      ? settings.localSettings(owner!)
      : ['tts', 'ai', 'image-ai'].includes(page.id) ||
        (isHostPageSettingsId(page.id) && settings.hostPageLocalSettings(page.id));
  const canSwitch =
    !fixedProvider &&
    ((page.kind === 'applet' && !page.collection) || canSwitchHostPageSettings(page.id));
  const fixedHostPage = page.kind === 'host' && !canSwitch;
  const deviceOnly =
    fixedHostPage && (local || ['mcp-server', 'mcp-tools', 'extension-enablement'].includes(page.id));
  const scopes = new Set<SettingsScope>();
  if (page.id === 'notifications') scopes.add('device');
  for (const p of settingsResetPaths(page, allApplets(), resetScope)) {
    if (settings.fileBackedGestures && gestureAssignmentKind(p)) continue;
    scopes.add(
      p[0] === 'extensions' && p[2] !== 'updateSource'
        ? (fixedProvider && p[2] === 'settings') || settings.localSettings(p[1])
          ? 'device'
          : 'shared'
        : settings.settingScope(p),
    );
  }
  if (
    page.kind === 'applet' &&
    !local &&
    deviceCollections().some((item) => item.owner === owner) &&
    (!page.collection ||
      allApplets()
        .find((a) => a.id === page.owner)
        ?.settings?.some((field) => field.key === 'enabled'))
  )
    scopes.add('device');
  const files: NonNullable<SettingsPageAuxiliary['storage']>['files'] = [...scopes].map(
    (scope) => ({ scope, name: path.basename(settings.targetFile(scope)) }),
  );
  const sharedBadge =
    fixedHostPage &&
    resetScope === 'page' &&
    scopes.has('shared') &&
    (scopes.size === 1 || page.id === 'touchpad-gestures');
  return {
    canSwitch,
    local,
    badge:
      page.id === 'ai-tools'
        ? 'local'
        : deviceOnly
          ? 'device'
          : sharedBadge
            ? 'shared'
            : undefined,
    signature: `${page.id}:${local ? 'device' : 'shared'}${
      page.id === 'custom-commands'
        ? ':' +
          createHash('sha256')
            .update(JSON.stringify(customCommands.descriptors().map((t) => t.typeRevision)))
            .digest('hex')
        : ''
    }`,
    revision: settings.revision,
    files,
  };
}
function settingsPageAuxiliary(page: SettingsPageDefinition): SettingsPageAuxiliary {
  const auxiliary = settingsPageAuxiliaryContent(page);
  if (page.id === 'appearance') auxiliary.customThemes = customThemeOptions;
  if (
    [
      'ribbon',
      'tray',
      'custom-commands',
      'command-triggers',
      'shortcuts',
      'gestures',
      'touchpad-gestures',
    ].includes(page.id)
  ) {
    const candidates = new Set(
      auxiliary.commands?.filter((command) => !command.hidden).map((command) => command.id),
    );
    auxiliary.commandPins = settings.value.pinnedCommands.filter((id) => candidates.has(id));
  }
  const texts = settingsDescriptionTexts(page, auxiliary);
  const ids = commandTextIds(texts);
  if (ids.size) auxiliary.commandReferences = commandReferences(ids, uiCommands());
  const links = pageLinkIds(texts);
  if (links.size) {
    const references = pageReferences(allApplets(), settings.value, corePlugins.pageAvailable, settingsPageVisible);
    auxiliary.pageReferences = [...links].flatMap((id) =>
      references.has(id) ? [references.get(id)!] : [],
    );
  }
  if (page.id === 'applets') {
    const references = new Map(
      auxiliary.commandReferences?.map((command) => [command.id, command]),
    );
    const pages = new Map(auxiliary.pageReferences?.map((ref) => [pageLinkKey(ref), ref]));
    auxiliary.applets = auxiliary.applets?.map((applet) => ({
      ...applet,
      description: commandTextPlain(applet.description ?? '', references, pages),
    }));
  }
  return auxiliary;
}
function settingsDescriptionTexts(page: SettingsPageDefinition, auxiliary: SettingsPageAuxiliary) {
  const texts = [
    ...hostDescriptionTexts(page),
    ...(auxiliary.commands ?? [])
      .filter((command) => !command.hidden)
      .map((command) => command.description ?? ''),
    ...(auxiliary.notificationTypes ?? []).map((type) => type.description),
    ...(auxiliary.customCommands?.types ?? []).map((type) => type.description ?? ''),
    ...page.items.flatMap((item) => [
      ...(item.referenceTexts ?? [item.description, ...(item.keywords ?? [])]),
      ...(item.definition ? definitionCommandTexts(item.definition) : []),
    ]),
  ];
  for (const applet of auxiliary.applets ?? [])
    texts.push(
      applet.description ?? '',
      ...(applet.settings ?? []).flatMap(definitionCommandTexts),
      ...(applet.settingActions ?? []).map((action) => action.description ?? ''),
      ...(applet.settingSections ?? []).map((section) => section.description ?? ''),
    );
  return texts;
}
function settingsPageAuxiliaryContent(page: SettingsPageDefinition): SettingsPageAuxiliary {
  return buildSettingsPageAuxiliaryContent(
    {
      settings,
      manager,
      updater,
      appletCatalog,
      mcpToolModules: mcpIntegration?.modules,
      mcpIntegrationNotice: () => {
        if (mcpIntegration) return;
        const plugin = corePlugins.snapshot(settings.readCorePlugins().value).find(({ id }) => id === 'mcp-integration')!;
        if (plugin.status === 'unsupported') return 'corePlugins.unsupported';
        if (plugin.status === 'failed') return 'settings.mcpIntegration.failed';
        if (plugin.restartPending && plugin.savedEnabled) return 'settings.mcpIntegration.restart';
        return plugin.startupEnabled ? 'settings.mcpIntegration.starting' : 'settings.mcpIntegration.disabled';
      },
      commandSets,
      customCommands,
      settingsCommands,
      settingSounds,
      generationAiNotice,
      tts: generationAi?.tts,
      ttsSecrets,
      ai: generationAi?.ai,
      aiSecrets,
      imageAiSecrets,
      graphicsDiagnostics,
      launch,
      hostStartupTiming,
      notificationPreviewJobs,
      previewJobs,
      aiPreviewJobs,
      getAutomation: () => mcpIntegration?.automation,
      getTouchpad: () => touchpad,
      allApplets,
      pageAvailable: corePlugins.pageAvailable,
      settingsUiCommands,
      ribbonUiCommands,
      gestureEnablement,
      settingsCommandAssignments,
      settingsAppletAssignments,
      visibleHotKeyStatuses,
      settingsRestartRequired,
      settingsRestartReason,
      settingsOperationBusy,
    },
    page,
  );
}
let settingsRecording = false;
const providerSettingsRequests = new Map<string, AbortController>();
let settingsPalette: string | undefined;
function releaseSettingsView() {
  generationAi?.imagePreview.cancel();
  for (const controller of providerSettingsRequests.values()) controller.abort();
  providerSettingsRequests.clear();
  settingSounds.preview.stop('notification-settings');
  aiSettings.cancelModels();
  if (settingsRecording) {
    settingsRecording = false;
    shortcutCaptured = undefined;
    void windowsDesktop?.keyRecording.end().catch(() => {});
  }
  if (settingsPalette && paletteSession?.request.requestId === settingsPalette)
    paletteSession.cancel('owner-disposed');
  settingsPalette = undefined;
}
async function chooseSettingsDirectory(options?: unknown, owner = window!) {
  let initial: string | undefined;
  if (options && typeof options === 'object') {
    const { current, base } = options as { current?: unknown; base?: unknown };
    if (typeof current === 'string' && path.isAbsolute(current)) initial = current;
    else if (base === 'space') {
      await fs.promises.mkdir(paths.space, { recursive: true });
      initial = paths.space;
    }
  }
  const result = await dialog.showOpenDialog(owner, {
    title: hostText(options ? 'settings.directory.title' : 'settings.index.selectImageFolder'),
    properties: ['openDirectory'],
    defaultPath: initial,
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
}
function settingsPageActions(
  page: SettingsPageDefinition,
  editor: SettingsInputSession,
  previewRequests: GenerationPreviewRequests,
  jsonTransfer: SettingsJsonTransferSession,
  packageOwner: symbol,
  appletWorkspace: boolean,
): Record<string, (args: unknown[]) => Promise<unknown>> {
  return buildSettingsPageActions(
    {
      dataDirectory,
      sharedDirectory,
      dataFolder,
      kvCache,
      settings,
      settingsEditing,
      settingsCommands,
      settingsRecoveryUi,
      manager,
      updater,
      appletManagement,
      appletCatalog,
      appletProviders,
      appletMcpTools: mcpIntegration?.applets,
      currentSettingsItem: () => settingsNavigation.move?.itemId,
      settingsPageVisible,
      pageCollections,
      commandSets,
      customCommands,
      operationFeedback,
      errors,
      navigation,
      launch,
      settingSounds,
      requireGenerationAi,
      imageAiSettings,
      aiSettings,
      ttsSettings,
      providerSettingsRequests,
      aiPreviewJobs,
      previewJobs,
      notificationPreviewJobs,
      startupCompleted,
      isUiReady: () => uiReady,
      isStartupReady: () => startupReady,
      isQuitting: () => quitting,
      getWindow: () => window,
      getHostModalLayer: () => hostModalLayer,
      getOverlayHost: () => overlayHost,
      getSettingsPageHost: () => settingsPageHost,
      getNotificationSpeech: () => notificationSpeech,
      getTouchpad: () => touchpad,
      listFonts: () => windowsDesktop?.listFonts() ?? Promise.resolve([]),
      getPaletteSession: () => paletteSession,
      setSettingsRecording: (recording) => {
        settingsRecording = recording;
      },
      setShortcutRecording,
      setSettingsPalette: (requestId) => {
        settingsPalette = requestId;
      },
      allApplets,
      pageAvailable: corePlugins.pageAvailable,
      settingsUiCommands,
      settingsPageAuxiliaryContent,
      settingsDescriptionTexts,
      settingsPageStorage,
      assertSettingsWritable,
      prepareSettings,
      commitSettings,
      changed,
      flushSettingsInputs,
      openCommandCenter,
      chooseSettingsDirectory,
      executeCommand,
      executeHostAutomationAction,
      restoreSettingsBackup,
      quitHost,
      repairLaunchSettings,
      syncHotKeys,
      setShortcutCapture,
      openCommandPalette,
    },
    page,
    editor,
    previewRequests,
    jsonTransfer,
    packageOwner,
    appletWorkspace,
  );
}
const validAutomationActionKinds = new Set<AutomationAction['kind']>([
  'status',
  'configure',
  'test',
  'rotateToken',
  'retryStart',
  'register',
  'unregister',
  'selectConfig',
  'selectName',
  'setAuthentication',
  'setConnectionScope',
  'setNetworkHostnames',
  'copyToken',
  'copyEndpoint',
  'setModule',
]);
const mutatingAutomationActionKinds = new Set<AutomationAction['kind']>([
  'setModule',
  'configure',
  'rotateToken',
  'setAuthentication',
  'setConnectionScope',
  'setNetworkHostnames',
]);
function reconcileAutomationDependents() {
  customCommands.reconcile();
  appletProviders.reconcile();
  generationAi?.ai.reconcile();
  generationJobs.reconcile();
  generationAi?.tts.reconcile();
}
async function executeHostAutomationAction(action: AutomationAction) {
  const automation = mcpIntegration?.automation;
  if (!automation || quitting) throw Error(hostText('services.index.automationNotReady'));
  if (!action || typeof action !== 'object' || !validAutomationActionKinds.has(action.kind))
    throw Error(hostText('settings.index.actionUnavailable'));
  if (mutatingAutomationActionKinds.has(action.kind)) assertSettingsWritable();
  const reply = await automation.action(action);
  reconcileAutomationDependents();
  return reply;
}
function registerIpc() {
  registerHostIpc({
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
    hostStartupTiming,
    get globalShortcutOwnership() {
      return globalShortcutOwnership;
    },
    isAuthorizedHostEvent,
    isUiReady: () => uiReady,
    isQuitting: () => quitting,
    getWindow: () => window,
    getGestureIndicatorHost: () => gestureIndicatorHost,
    getSettingsPageHost: () => settingsPageHost,
    getRibbonHost: () => ribbonHost,
    getWindowBarHost: () => windowBarHost,
    getOverlayHost: () => overlayHost,
    getHostPages: () => hostPages,
    getPaletteSession: () => paletteSession,
    getHostModalLayer: () => hostModalLayer,
    getGestures: () => gestures,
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
    setShortcutRecording,
    setShortcutCapture,
    changed,
    restoreSettingsBackup,
    assertSettingsWritable,
    prepareSettings,
    commitSettings,
    applyWindowAction,
  });
}
function applyWindowAction(action: string) {
  switch (action) {
    case 'minimize':
      window?.minimize();
      break;
    case 'maximize':
      window?.isMaximized() ? window.unmaximize() : window?.maximize();
      break;
    case 'close':
      window?.close();
      break;
    case 'quit':
      quitHost();
      break;
    default:
      throw new Error(hostText('services.index.unsupportedWindowAction'));
  }
}
function inputPluginFailed(id: import('../shared/core-plugins/catalog').CorePluginId) {
  return (error: unknown) => {
    logFailureDiagnostic(id, 'startup', error);
    errors.report({
      eventId: randomUUID(), source: id, title: hostText('corePlugins.management'),
      code: 'INPUT_PLUGIN_START_FAILED', message: hostText('corePlugins.startFailed'),
    });
  };
}

function initializeInputServices(executable: string, operations: ElevatedProcesses) {
  nativeInput = new NativeInput(
    executable,
    (message, level = 'debug') => log.write(level, 'input', message),
    launch.state.operationsRunning ? () => operations.spawn('input-send') : undefined,
  );
  gestures = new GestureManager(
    executable,
    (foregroundWindow) => {
      const focused =
        foregroundWindow === undefined
          ? BrowserWindow.getFocusedWindow()
          : BrowserWindow.getAllWindows().find(
              (candidate) =>
                candidate.getNativeWindowHandle().readBigUInt64LE().toString() === foregroundWindow,
            );
      return {
        settings: settings.value,
        context: {
          ...shortcutContext(foregroundWindow),
          window: focused?.getNativeWindowHandle().readBigUInt64LE().toString() ?? '',
        },
        commands: availableShortcutCommands(),
        recording: windowsDesktop?.keyRecording.domActive ?? false,
        quitting,
        dialogWindow: dialogInputWindow(),
        dialogHasConfirm: dialogHasConfirm(),
      };
    },
    commandDispatcher,
    executeCommand,
    (session) => {
      manager.executions.cancel(session);
      for (const item of manager.items.values())
        if (item.peer && !item.peer.closed)
          item.peer.send({ jsonrpc: '2.0', method: 'command.cancel', params: { session } });
    },
    (message, level = 'error') => log.write(level, 'gestures', message),
    {
      pressed: (press) => {
        void hotKeys
          ?.pressed(press)
          ?.catch((error) => log.write('error', 'hotkeys', String(error)));
      },
      applied: (statuses) => hotKeys?.applied(statuses),
      failed: (error) => {
        hotKeys?.failed(error);
        if (!quitting && hotKeys?.statuses.length)
          settings.health.set('apply-hotkeys', 'apply-failed', ++hotKeyApplyGeneration);
      },
      ownership: setShortcutOwnership,
      recorded: (event) => {
        if (!keyboardRecording() || !window || window.isDestroyed() || !window.isFocused()) return;
        shortcutCaptured = event;
        sendToMainWindow('dock:shortcutCaptured', event);
        changed();
      },
      recordingEnded: () => {
        void syncHotKeys();
      },
    },
    (message) => log.write('debug', 'gestures', message),
    launch.state.operationsRunning ? () => operations.spawn('input') : undefined,
    !validationWithoutGlobalInput,
  );
  gestures.setSessionPaused(sessionLocked);
  gestures.privilegeChanged = () => hostPages?.refresh(['core-plugins']);
  gestures.practiceChanged = (notice) => sendToMainWindow('dock:gesturePractice:update', notice);
}

async function createTouchpadBridge(capture: GestureManager) {
  const { TouchpadBridgeManager } = await import('./platform/windows/input/touchpad-bridge.js');
  capture.touchpadCallbacks = {
    changed: () => touchpad?.windowsChanged(),
    failed: () => touchpad?.inputFailed(),
    pressed: (press) => {
      void touchpad?.pressed(press).catch((error) => log.write('error', 'touchpad', String(error)));
    },
    status: (status) => touchpad?.receiverChanged(status),
  };
  return new TouchpadBridgeManager({
    stateFile: path.join(dataDirectory, 'touchpad-raw-state.json'),
    settings: () => settings.value,
    input: capture,
    windowsInputEnabled: !validationWithoutGlobalInput,
    changed,
    warnings,
    suspended: () => quitting || commandSession.inputPaused('touchpad'),
    open: async (gesture) => {
      if (!settingsPageVisible('touchpad-gestures')) return;
      await showWindow();
      await navigation.selectSettings('touchpad-gestures', {
        itemId: `touchpad-gestures/input.${gesture}`,
      });
    },
    report: (error) => {
      errors.report({
        eventId: randomUUID(),
        source: 'touchpad',
        title: hostText('services.index.touchpadFailed'),
        code: 'TOUCHPAD_APPLY_FAILED',
        message: error.message,
      });
    },
    dispatch: async (gesture, press, valid) => {
      if (commandSession.inputPaused('touchpad')) return;
      const current = shortcutContext();
      const plan = planTouchpadCommands(
        settings.value.touchpadGestures ?? defaultTouchpadGestures(),
        gesture,
        touchpadTriggerContext(press, {
          ...current,
          window:
            BrowserWindow.getFocusedWindow()
              ?.getNativeWindowHandle()
              .readBigUInt64LE()
              .toString() ?? '',
        }),
        availableShortcutCommands(),
        getCommandTriggerOptions(settings.value),
      );
      return shortcutInvocation.run(press, () =>
        commandDispatcher.dispatch('touchpad:' + gesture, plan, {
          valid: async () => !commandSession.inputPaused('touchpad') && (await valid()),
          execute: executeCommand,
        }),
      );
    },
  });
}

async function initialize() {
  windowsDesktop = await corePlugins.start('windows-desktop', createWindowsDesktop, inputPluginFailed('windows-desktop'));
  const palettePlatform = windowsDesktop?.inputPalette;
  const logPaths = logDirectories(sharedDirectory, dataDirectory, os.hostname());
  log = new HostLog(
    logPaths.shared,
    changed,
    logPaths.fallback,
    settings.value.host.logFileRetentionCount,
    () => settings.value.host.debugLogging,
  );
  if (settingsDefaultsProblem)
    log.write(
      'error',
      'settings',
      `configs/settings.defaults.json could not be loaded (${settingsDefaultsProblem}). Using embedded settings.defaults.json.`,
    );
  if (settingsLoadError) {
    const recovered = await hostStartupTiming.phaseAsync('recovery', () =>
      recoverSettingsAtStartup(settings, settingsRecoveryUi),
    );
    quitHost(recovered);
    return;
  }
  generationAi = await corePlugins.start('generation-ai', startGeneration, (error) => {
    logFailureDiagnostic('generation-ai', 'startup', error);
    errors.report({
      eventId: randomUUID(), source: 'generation-ai', title: hostText('corePlugins.generationAi'),
      code: 'GENERATION_PLUGIN_START_FAILED', message: hostText('corePlugins.startFailed'),
    });
  });
  const endServices = hostStartupTiming.begin('services');
  hostStartupTiming.phase('servicesLog', () =>
    log.write('info', 'host', hostText('services.index.starting', { version: app.getVersion() })),
  );
  graphicsDiagnostics.attachLog((level, message) => log.write(level, 'host', message));
  void graphicsDiagnostics.refresh();
  setHttpErrorLog((source, message) => log.write('error', source, message));
  setFailureDiagnosticLog((level, source, message) => log.write(level, source, message));
  setAuditSecretKeys(() => appletAuditSecretKeys(manager?.items.values() ?? []));
  setAuditOutput(log.audit, (kind, id) => {
    if (kind === 'applet') {
      const item = allApplets().find((item) => item.id === id);
      if (item)
        return {
          kind,
          id,
          name: item.displayName ?? item.name,
          version: item.version,
          identitySource: 'host-registry',
        };
    }
    if (kind === 'command') {
      const item = knownSettingsCommands.get(id) ?? uiCommands().find((item) => item.id === id);
      if (item) return { kind, id, name: item.title, identitySource: 'host-registry' };
    }
    return undefined;
  });
  ribbonState = new RibbonState(
    settings.uiStateStorage('ribbon'),
    changed,
    () => {
      errors.report({
        eventId: randomUUID(),
        source: 'ribbon',
        title: hostText('services.index.ribbonStateTitle'),
        code: 'RIBBON_STATE_IO',
        message: hostText('services.index.storageHint'),
      });
    },
    () => [...settings.value.ribbon.top, ...settings.value.ribbon.bottom]
      .filter((row) => row.kind === 'group')
      .map((row) => row.id),
  );
  const helperPath = nativePaths.updater;
  let recovery: ReturnType<typeof recoverNativeUpdate>;
  const journal = path.join(dataDirectory, 'update-transaction.json');
  const external = path.join(baseDirectory, 'extensions');
  const transactions = path.join(external, '.transactions');
  const recovering = fs.existsSync(journal);
  try {
    if (services.portableUpdates &&
        (recovering || (fs.existsSync(transactions) && fs.readdirSync(transactions).length > 0)))
      recovery = recoverNativeUpdate(helperPath, baseDirectory, dataDirectory);
  } catch (error) {
    if (recovering || fs.existsSync(journal)) {
      dialog.showErrorBox(
        hostText('services.index.updateRecoveryTitle'),
        hostText('services.index.updateRecoveryBody', {
          error: String(String(error)),
          directory: String(dataDirectory),
        }),
      );
      app.quit();
      return;
    }
    log.write('debug', 'updates', String(error));
  }
  fs.mkdirSync(external, { recursive: true });
  const reportOperationsFailure = () => {
    if (quitting) return;
    settings.health.set(
      'launch',
      'launch-save-failed',
      0,
      true,
      hostText('launch.errors.operationsUnavailable'),
    );
    changed();
  };
  const operations = (elevatedProcesses = new ElevatedProcesses(
    launch,
    services.windowsLaunch && settings.value.host.runAsAdministrator && !smoke,
    reportOperationsFailure,
  ));
  const operationsReady = operations.start().catch(reportOperationsFailure);
  manager = new ExtensionManager({
    hostElevated: launch.state.elevated,
    elevatedSpawn: operations.requested
      ? (folder, language) => operations.spawn('applet', folder, language)
      : undefined,
    startAllowed: () => startupAppletsReleased,
    corePluginState: (id) => corePlugins.state(id, settings.readCorePlugins().value),
    reservedCustomTypeIds: () => customCommands.hostTypeIds(),
    hostVersion: app.getVersion(),
    roots: [external],
    settings,
    nodeExecutable: process.execPath,
    nodeWorker: path.join(__dirname, 'node-worker.js'),
    dotnetHost: nativePaths.dotnetHost,
    api: createHostApi(
      settings,
      dataDirectory,
      log.write,
      changed,
      () => manager.emit('changed'),
      executeCommand,
      path.join(paths.assets, 'applets'),
      (e, request) =>
        callAppletApi(operationApi, e, request, log.audit, (id) =>
          manager.executions.get(e.manifest.id, id),
        ),
      settingsCommands,
      () => typedNotifications,
      () => pageCollections,
      ribbonBadges,
      paths.shared,
      customCommands,
      {
        openDetails: async (id) => {
          showWindow();
          await navigation.navigate('extensions', undefined, id, 'description');
          return { accepted: true };
        },
        openSettings: async (id) => {
          await executeCommand(`appdock.settings.applet.${id}.open`);
          return { accepted: true };
        },
        failed: (id) =>
          errors.report({
            eventId: randomUUID(),
            source: id,
            code: 'APPLET_PAGE_ACTION',
            title: hostText('services.index.pageActionTitle'),
            message: hostText('services.index.pageActionBody'),
          }),
      },
      settingImages,
      os.hostname(),
      fileWatchAssistance,
      settingSounds,
      appletProviders,
      palettePlatform && {
        openClipboardSettings: () => palettePlatform.openClipboardSettings(),
        open: async (e, request, executionId) => {
          if (!inputPalette) throw Error(hostText('services.index.notReady'));
          const invocation = manager.executions.get(e.manifest.id, executionId);
          if (invocation.signal?.aborted)
            throw Error(hostText('services.commandContexts.targetExpired'));
          const generation = e.runtimeSession;
          await inputPalette.open(
            invocation.window ?? invocation.inputPaletteWindow,
            request,
            {
              id: e.manifest.id,
              generation: generation ?? '',
              valid: () =>
                !quitting &&
                manager.items.get(e.manifest.id) === e &&
                e.state === 'running' &&
                e.runtimeSession === generation,
              manage: () => executeCommand(`appdock.settings.applet.${e.manifest.id}.open`),
              execute: async (command) => {
                if (!e.commands.some((entry) => entry.id === command))
                  throw Error('Input popup command is no longer registered by its Applet');
                return executeCommand(command);
              },
            },
            invocation.signal,
          );
          return { accepted: true };
        },
      },
      kvCache,
      new AppletSecrets(dataDirectory, createCredentialCipher(safeStorage, 'applet')),
    ),
    log: log.write,
  });
  if (process.platform === 'darwin' && app.isPackaged && !smoke) {
    const { MacAppletPackages } = await import('./platform/macos/applet-packages.js');
    macPackages = new MacAppletPackages(baseDirectory, dataDirectory, path.join(process.resourcesPath, 'AppDockUpdate'));
  }
  updater = new PortableUpdates({
    appletPackages: macPackages,
    supported: services.portableUpdates,
    targets: (): UpdateTarget[] => [
      {
        id: 'host',
        name: 'AppDock',
        kind: 'host',
        version: app.getVersion(),
        source: settings.value.updates.hostSource,
        destination: app.isPackaged
          ? process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe')
          : '',
      },
      ...manager
        .snapshot()
        .filter((e) => e.sourceKind !== 'builtin')
        .map((extension) => ({
          id: extension.id,
          name: extension.displayName,
          kind: 'applet' as const,
          version: extension.version,
          destination: extension.folder,
          source:
            settings.value.extensions[extension.id]?.updateSource ??
            (extension.updateRepository ? `github:${extension.updateRepository}` : ''),
        })),
    ],
    settings: () => settings.value.updates,
    hostVersion: app.getVersion(),
    helper: helperPath,
    validateApplet: (folder) => manager.validateInstall(folder),
    executable: app.isPackaged ? process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe') : '',
    restartArgs: [
      '--restore-view',
      ...(testDirectory
        ? process.argv
            .slice(1)
            .filter(
              (argument) =>
                argument.startsWith('--test-profile=') ||
                argument.startsWith('--test-local-state=') ||
                argument === '--test-no-windows-launch' ||
                argument === '--test-no-global-input' ||
                argument.startsWith('--remote-debugging-port=') ||
                argument.startsWith('--inspect='),
            )
        : []),
    ],
    baseDirectory,
    stateDirectory: dataDirectory,
    cleanupPending: recovery?.kind === 'pending',
    fetcher: net.fetch,
    checkCatalog: async (signal) => {
      await appletCatalog.list(managedApplets(allApplets()), signal);
    },
    checkDeferred: (message) => {
      operationFeedback.report('updates', hostText('services.index.updateNotice'), message);
    },
    changed,
    notified: (notice, message, attention) => {
      if (notice.kind === 'error') {
        errors.report({
          eventId: notice.id,
          source: 'updates',
          title: hostText('services.index.updateFailed'),
          code: 'UPDATE_OPERATION_FAILED',
          message,
        });
      } else if (notice.kind === 'available' || attention) {
        if (attention) {
          try {
            log.write('info', 'updates', `[INFO] eventId=${notice.id} ${message}`);
          } catch {
            // Keep update guidance available if logging fails.
          }
        }
        typedNotifications!.publish({ ownerKind: 'host', ownerId: 'updates' }, 'available', {
          level: 'info',
          title: hostText('services.index.updateNotice'),
          body: message,
          dedupeKey: notice.id,
          historyText: {
            title: hostText(
              attention ? 'services.index.updateNotice' : 'services.index.updateAvailable',
            ),
            body: message,
          },
          windowsSilent: true,
          windowsClickAction: 'details',
          actions: [
            {
              key: 'details',
              label: hostText('services.index.openUpdates'),
              opensPage: true,
              run: async () => {
                await executeCommand(macPackages ? 'appdock.applets.open' : 'appdock.updates.open');
              },
            },
          ],
        });
      } else {
        operationFeedback.report('updates', hostText('services.index.updateNotice'), message);
      }
    },
    confirm: async (names, mode) => {
      const hostFirst = mode === 'host-first';
      const response = await dialog.showMessageBox(window!, {
        type: 'question',
        title: hostText(
          hostFirst ? 'services.index.updateHostFirstTitle' : 'services.index.updateRestartTitle',
        ),
        message: hostText(
          hostFirst
            ? 'services.index.updateHostFirstMessage'
            : 'services.index.updateRestartMessage',
        ),
        detail: names.join('\n'),
        buttons: [
          hostText(
            hostFirst
              ? 'services.index.updateHostFirstButton'
              : 'services.index.updateRestartTitle',
          ),
          hostText('services.index.cancel'),
        ],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      return response.response === 0;
    },
    processIds: () => [
      process.pid,
      ...(process.env.PORTABLE_EXECUTABLE_FILE ? [process.ppid] : []),
      ...[...manager.items.values()].flatMap((item) => (item.child?.pid ? [item.child.pid] : [])),
    ],
    prepareShutdown: prepareHostQuit,
    cancelShutdown: () => {
      generationQuitApproved = false;
      spaceQuitApproved = false;
      spacePlugin?.resume();
      backgroundJobs.resume();
    },
    shutdown: () => {
      void quitHost();
    },
    log: (message) => log.write('warn', 'updates', message),
  });
  const inputExecutable = nativePaths.input;
  pageCollections = new PageCollectionManager({
    settings: () => settings.value,
    parents: parentApplets,
    parentManifest: (id) => manager.items.get(id)?.manifest,
    failed: (error) => log.write('error', 'page-collections', error.message),
    openLocal: async (page, presentation) => {
      const parent = manager.items.get(page.binding.owner);
      if (!parent || parent.state !== 'running')
        throw Error(hostText('services.index.pageProviderStopped'));
      return openLocalPage(
        {
          appletId: page.id,
          key: pageKey(page.id, 'main'),
          title: page.item.name,
          url: pathToFileURL(contained(parent.manifest.folder, page.definition.ui)).href,
          preload: path.join(__dirname, 'applet-page-preload.js'),
          stateFile: settings.uiStateStorage('windows', `collection:${page.id}`),
          defaultDisplay: page.item.display,
          partition: 'applet-page-' + page.id,
          onCreated: (contents) =>
            contents.on('before-input-event', (event, input) => {
              if (safePageShortcut(input) && pageHostShortcut(input, page.id))
                event.preventDefault();
            }),
        },
        {
          snapshot: () => ({
            dark: nativeTheme.shouldUseDarkColors,
            page: { id: page.item.id, context: pageCollections.find(page.id)?.item ?? {} },
          }),
          execute: async (id) => {
            if (
              typeof id !== 'string' ||
              parent.state !== 'running' ||
              !parent.commands.some((command) => command.id === id)
            )
              throw Error(hostText('services.index.ownCommandOnly'));
            return executeCommand(id);
          },
          changed: (callback) => {
            settings.on('changed', callback);
            nativeTheme.on('updated', callback);
            return () => {
              settings.off('changed', callback);
              nativeTheme.off('updated', callback);
            };
          },
        },
        presentation,
      );
    },
  });
  if (services.nativeInput && !operations.requested) initializeInputServices(inputExecutable, operations);
  manager.on('changed', () => {
    inputPalette?.reconcile();
    appletProviders.reconcile();
    ribbonCatalog.invalidate();
    settingImages.reconcile(
      new Set(
        [...manager.items.values()]
          .filter((e) => ['starting', 'running'].includes(e.state))
          .map((e) => `${e.manifest.id}:${e.runtimeSession ?? ''}`),
      ),
    );
    customCommands.reconcile();
    pageCollections.reconcile();
    ribbonBadges.reconcile();
    generationAi?.ai.reconcile();
    generationJobs.reconcile();
    notificationSpeech?.reconcile();
    notificationTone?.reconcile();
    generationAi?.tts.reconcile();
    typedNotifications?.reconcile();
    trayMenu();
    void syncHotKeys();
    changed();
  });
  settings.on('changed', () => {
    touchpad?.settingsChanged();
    try {
      applyStorageSettings();
      spacePlugin?.reloadView();
      folderSourceRegistry.configure();
      customCommands.reconcile();
      appletProviders.reconcile();
      applyAudioPlaybackSettings();
      generationAi?.tts.playbackChanged();
      ribbonBadges.reconcile();
      generationAi?.ai.reconcile();
      generationJobs.reconcile();
      notificationSpeech?.reconcile();
      notificationTone?.reconcile();
      generationAi?.tts.reconcile();
      typedNotifications?.reconcile();
      settings.health.clear('apply-services', settings.revision);
    } catch {
      settings.health.set('apply-services', 'apply-failed', settings.revision);
    }
    applySettings();
    void syncHotKeys(true);
    void reconcileSettingsApplets();
    settingsHealthNotifications?.refresh();
  });
  settings.on('statusChanged', () => {
    // A read error can change authorization without changing the last-good JSON.
    queueMicrotask(() => {
      if (quitting) return;
      try {
        customCommands.reconcile();
        appletProviders.reconcile();
        generationAi?.ai.reconcile();
        generationJobs.reconcile();
        generationAi?.tts.reconcile();
      } catch {
        settings.health.set('apply-services', 'apply-failed', settings.revision);
      }
    });
    settingsHealthNotifications?.refresh();
    changed();
  });
  settings.watch(() => {
    /* The health source reports stable failures through ErrorReporter. */
  }, fileWatchAssistance);
  endServices();
  hostStartupTiming.phase('apply', () => applySettings());
  applyStorageSettings();
  folderSourceRegistry.configure();
  nativeTheme.on('updated', () => {
    refreshWindowTheme();
    changed();
  });
  const renderer = path.resolve(__dirname, '../../renderer');
  protocol.handle('appdock', (request) => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (url.host === 'gesture-indicators') return gestureHtmlFiles.response(request.url);
    if (url.host === 'applet-icons')
      return appletIconResponse(request, manager.items.get(url.pathname.slice(1))?.manifest);
    if (spaceHtmlPreviewUrl(request.url)) return spaceHtmlSources.response(request);
    if (url.host === 'host' && url.pathname.startsWith('/media-original/'))
      return originalImageSources.response(request);
    const file = resolveHostRendererFile(renderer, request.url);
    if (!file) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  configureDesktopMenu(!!testDirectory || smoke, () => {
    errors.report({
      eventId: randomUUID(),
      source: 'launch',
      title: hostText('general.startAtLogon.label'),
      code: 'LOGIN_ITEM_FAILED',
      message: hostText('general.macLoginItemFailed'),
    });
  });
  windowState = new WindowStateStore(settings.uiStateStorage('windows', 'host'), (error) =>
    log.write(
      'error',
      'window',
      hostText('services.index.windowStateFailed', { error: String(String(error)) }),
    ),
  );
  const primary = screen.getPrimaryDisplay();
  const displays = [
    primary,
    ...screen.getAllDisplays().filter((display) => display.id !== primary.id),
  ];
  const savedWindow = windowState.load(displays.map((display) => display.workArea));
  restoreMaximized = savedWindow?.maximized ?? false;
  const windowIcon = app.isPackaged
    ? path.join(process.resourcesPath, services.windowIcon)
    : path.join(app.getAppPath(), 'assets', 'icon.ico');
  const endWindow = hostStartupTiming.begin('window');
  window = new BrowserWindow({
    width: 1280,
    height: 840,
    ...savedWindow?.bounds,
    minWidth: windowMinimum.width,
    minHeight: windowMinimum.height,
    title: 'AppDock.at365',
    backgroundColor: themeColors(nativeTheme.shouldUseDarkColors, settings.value.host.theme)
      .background,
    show: false,
    frame: false,
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      additionalArguments: appearanceArguments(true),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });
  endWindow();
  window.once('show', () => hostStartupTiming.mark('shown'));
  primaryWindowCreated = true;
  registerDisplayZoom(window.webContents);
  registerAppearance(window.webContents, hostDocumentUrl, { workspace: true });
  if (process.platform === 'win32') {
    // Windows Shell needs a real file path, outside app.asar, for the taskbar icon.
    const executable = process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe');
    window.setAppDetails({
      appId: 'at365.appdock',
      // A portable app extracts resources temporarily; pinned icons must use its stable EXE.
      appIconPath: process.env.PORTABLE_EXECUTABLE_FILE || windowIcon,
      appIconIndex: 0,
      relaunchCommand: app.isPackaged ? `"${executable}"` : `"${executable}" "${app.getAppPath()}"`,
      relaunchDisplayName: 'AppDock.at365',
    });
  }
  hostModalLayer = new HostModalLayer(window, () => {
    ribbonHover?.refresh();
    void gestures?.refresh();
  });
  window.webContents.on('before-input-event', (event, input) => {
    modalShortcutForDom = undefined;
    if (!hostModalLayer?.isActive || !window?.isFocused()) return;
    const block = localPageShortcut(input);
    if (block) event.preventDefault();
    else if (block === false) modalShortcutForDom = input.code || input.key;
  });
  windowState.track(window);
  notificationService = new NotificationService();
  let notificationCount = 0;
  notificationService.subscribe(() => {
    const count = notificationService!.activeCount;
    if (count !== notificationCount) {
      notificationCount = count;
      notificationsChanged();
    }
  });
  notificationAvailability = new NotificationAvailability(windowsDesktop?.notificationState, () =>
    log.write('error', 'notifications', hostText('services.index.notificationAvailabilityFailed')),
  );
  hostSession = new HostSession({
    state: () => powerMonitor.getSystemIdleState(1),
    on: (event, callback) => {
      const monitor: NodeJS.EventEmitter = powerMonitor;
      monitor.on(event, callback);
      return () => {
        monitor.removeListener(event, callback);
      };
    },
    changed: (paused) => {
      fileWatchAssistance.setPaused(paused);
      gestures?.setSessionPaused(paused);
      windowsDesktop?.setSessionPaused(paused);
      sessionLocked = paused;
      syncNotificationPause();
    },
  });
  window.on('enter-full-screen', () => notificationAvailability?.setBlocked('fullscreen', true));
  window.on('leave-full-screen', () => notificationAvailability?.setBlocked('fullscreen', false));
  if (generationAi) {
    notificationSpeech = new NotificationSpeechService({
      settings: () => settings.value,
      applets: () => manager.snapshot(),
      ready: () => startupReady && !quitting,
      generation: (id) => {
        const e = manager.items.get(id);
        return e && ['starting', 'running'].includes(e.state) ? e.runtimeSession : undefined;
      },
      service: notificationService,
      tts: generationAi.tts,
      availability: notificationAvailability,
      failed: (id, code) =>
        log.write('error', 'notifications', '[TTS] notificationId=' + id + ' code=' + code),
    });
  }
  notificationTone = new NotificationToneService({
    settings: () => settings.value,
    applets: () => manager.snapshot(),
    ready: () => startupReady && !quitting,
    generation: (id) => {
      const item = manager.items.get(id);
      return item && ['starting', 'running'].includes(item.state) ? item.runtimeSession : undefined;
    },
    service: notificationService,
    availability: notificationAvailability,
    read: (file) => settingSounds.read(file),
    play: (request) => audioPlayback.play(request),
    failed: (id, code) =>
      log.write('error', 'notifications', '[Sound] notificationId=' + id + ' code=' + code),
  });
  typedNotifications = new TypedNotifications(notificationService, {
    settings: () => settings.value,
    applets: () => manager.snapshot(),
    generation: (id) => {
      const e = manager.items.get(id);
      return e && ['starting', 'running'].includes(e.state) ? e.runtimeSession : undefined;
    },
    changed: notificationsChanged,
    published: (event) => {
      if (notificationService?.isPaused()) void notificationTone?.publish(event);
    },
    presented: (event) => {
      const tone = notificationTone?.publish(event);
      notificationSpeech?.publish(event, tone);
    },
    publicationFailed: () =>
      log.write('error', 'notifications', hostText('services.index.notificationSpeechFailed')),
    policyChanged: (id) => {
      const peer = manager.items.get(id)?.peer;
      if (peer && !peer.closed)
        peer.send({ jsonrpc: '2.0', method: 'notifications.changed', params: {} });
    },
  });
  notificationWindows = new NotificationWindowsAdapter(notificationService, {
    ready: () => startupReady && !quitting,
    showHost: () => showWindow(),
    openCenter: async () => {
      await executeCommand('appdock.notifications.open');
    },
    failed: () =>
      log.write('error', 'notifications', hostText('services.index.windowsNotificationFailed')),
  });
  notificationBanner = new NotificationSurfaceHost({
    uiFolder: path.join(app.getAppPath(), 'out/renderer/workspace'),
    window,
    position: () => settings.value.host.notificationBannerPosition,
    preload: path.join(__dirname, 'notification-surface-preload.js'),
    controller: new NotificationSurfaceController(
      notificationService,
      () => nativeTheme.shouldUseDarkColors,
    ),
    ready: () => startupReady && !quitting,
    openCenter: async () => {
      await executeCommand('appdock.notifications.open');
    },
    layer: () => overlayHost?.layout(),
    failed: (message, unavailable) => {
      log.write('error', 'notifications', message);
      if (unavailable)
        void dialog.showMessageBox(window!, {
          type: 'error',
          message,
          buttons: [hostText('common.ok')],
        });
    },
  });
  notificationDesktop = new NotificationDesktopHost({
    uiFolder: path.join(app.getAppPath(), 'out/renderer/workspace'),
    service: notificationService,
    parent: window,
    availability: notificationAvailability,
    preload: path.join(__dirname, 'notification-surface-preload.js'),
    dark: () => nativeTheme.shouldUseDarkColors,
    tray: () => tray ?? undefined,
    ready: () => startupReady && !quitting,
    openCenter: async () => {
      await executeCommand('appdock.notifications.open');
    },
    failed: (message) => log.write('error', 'notifications', message),
  });
  windowBarHost = new WindowBarHost({
    changed,
    window,
    hostUrl: hostDocumentUrl,
    enabled: (region) => region !== 'statusbar' || settings.value.host.showStatusBar,

    ready: () => uiReady && !quitting,
    blocked: () => !!hostModalLayer?.isActive || overlayHost?.kind === 'ribbon-group',
    overlay: () => overlayHost,
    menuFailed: () => {
      errors.report({
        eventId: randomUUID(),
        source: 'titlebar',
        title: hostText('titlebar.menuOperationFailed'),
        code: 'TITLEBAR_ACTION_FAILED',
        message: hostText('workspace.bars.operationFailed'),
      });
    },
    content: new WindowBars({
      image: (ref) => settingImages.asset(ref),
      titlebar: () => ({
        layout: settings.value.titlebar,
        showName: settings.value.host.titlebarShowName,
        showMark: settings.value.host.titlebarShowMark,
        commands: ribbonInputs().commands,
      }),
      history: () => navigation.history.availability,
      state: () => {
        const update = updater.state;
        return {
          dark: nativeTheme.shouldUseDarkColors,
          version: app.getVersion(),
          paletteKey: settings.value.shortcuts['appdock.commands.search']?.[0] ?? '',
          maximized: window?.isMaximized() ?? false,
          activeNotificationCount: notificationService?.activeCount ?? 0,
          speechPlaybackEnabled: settings.value.host.speechPlaybackEnabled,
          jobs: backgroundJobs.summary(),
          runningApplets: allApplets().filter(
            (e) => e.sourceKind !== 'builtin' && e.state === 'running',
          ).length,
          update: {
            busy: update.busy,
            blocked: settingsEditing.snapshot().pending || settingsOperationBusy(),
            phase: update.phase,
            cancellable: update.cancellable === true,
            ...(update.progress
              ? {
                  progress: {
                    name: update.progress.name,
                    index: update.progress.index,
                    count: update.progress.count,
                    receivedBytes: update.progress.receivedBytes,
                    totalBytes: update.progress.totalBytes,
                  },
                }
              : {}),
          },
        };
      },
      run: async (operation) => {
        if (operation === 'ribbonToggle')
          return executeCommand('appdock.settings.ribbonExpandOnHover.toggle');
        if (operation === 'soundToggle')
          return executeCommand('appdock.settings.speechPlaybackEnabled.toggle');
        if (operation === 'palette')
          return openCommandPalette({ requestId: randomUUID(), mode: 'execute' });
        if (operation === 'back' || operation === 'forward') {
          await executeCommand(navigationCommands[operation]);
          window?.webContents.focus();
          return;
        }
        if (
          operation === 'jobsActive' ||
          operation === 'jobsEnded' ||
          operation === 'jobsAttention'
        ) {
          await navigation.openManagementCenter({
            view: 'jobs',
            group:
              operation === 'jobsActive'
                ? 'active'
                : operation === 'jobsEnded'
                  ? 'ended'
                  : 'attention',
          });
          return;
        }
        if (operation === 'notifications') {
          await executeCommand('appdock.notifications.open');
          window?.webContents.focus();
          return;
        }
        if (operation === 'update') {
          await flushSettingsInputs();
          await updater.install('host');
          return { accepted: true };
        }
        if (operation === 'cancel') return updater.cancel();
        if (operation === 'minimize' || operation === 'maximize' || operation === 'close')
          return applyWindowAction(operation);
        return executeCommand(operation.slice('command:'.length));
      },
    }),
  });
  window.on('maximize', changed);
  window.on('unmaximize', changed);
  ribbonHost = new RibbonHost({
    hostUrl: hostDocumentUrl,
    blocked: () => !!hostModalLayer?.isActive,
    overlayRequired: () =>
      navigation.state.route.startsWith('page:') &&
      settings.value.host.ribbonExpandOnHover &&
      ribbonDisplayMode() === 'expanded',
    uiFolder: path.join(app.getAppPath(), 'out/renderer/workspace'),
    window,
    pointer: (inside) => ribbonHover?.pointer(inside),
    hoverChanged: () => ribbonHover?.refresh(),
    layer: () => {
      notificationBanner?.layout();
      overlayHost?.layout();
    },

    preload: path.join(__dirname, 'ribbon-preload.js'),
    ui: presentation,
    openGroup: (id, anchor, viewport) =>
      overlayHost?.open(
        new RibbonGroupSession(
          presentation,
          id,
          anchor,
          () => {
            errors.report({
              eventId: randomUUID(),
              source: 'ribbon',
              title: hostText('services.index.ribbonOperationTitle'),
              code: 'RIBBON_ACTION_FAILED',
              message: hostText('services.index.ribbonOperationBody'),
            });
          },
          viewport,
        ),
      ),
    invalidateAnchor: () => overlayHost?.cancelRibbon(),
    ready: () => uiReady && !quitting,
    changed,
    log: (message) => log.write('error', 'ribbon', message),
    failed: (message, retry) => {
      log.write('error', 'ribbon', message);
      void dialog
        .showMessageBox(window!, {
          type: 'error',
          title: 'AppDock',
          message: hostText('services.index.ribbonStartFailed'),
          detail: message,
          buttons: [
            hostText('services.index.retry'),
            hostText('services.index.openLogs'),
            hostText('services.index.quit'),
          ],
          defaultId: 0,
        })
        .then(async (result) => {
          if (result.response === 0) {
            retry();
          } else if (result.response === 1) navigation.navigate('logs');
          else quitHost();
        });
    },
    shortcut: (input) => !!localPageShortcut(input),
  });
  overlayHost = new OverlayHost({
    ribbonReady: () => !!ribbonHost?.isReady,
    titlebarBottom: () => windowBarHost?.titlebarBottom,
    titlebarAsset: (id) => windowBarHost!.asset(id),
    uiFolder: path.join(app.getAppPath(), 'out/renderer/workspace'),
    ribbonPointer: (point) =>
      ribbonHover?.pointer(!!point && !!ribbonHost?.containsContentPoint(point)),
    asset: (id) => presentation.getAsset(id),
    window,
    preload: path.join(__dirname, 'overlay-preload.js'),
    palette: {
      folder: path.join(__dirname, '../../renderer'),
      entry: 'command-palette/index.html',
      preload: path.join(__dirname, 'command-palette-preload.js'),
    },
    route: () => navigation.state.route,
    shortcut: dispatchDialogShortcut,
    changed: () => {
      sendToMainWindow('dock:overlayState', {
        active: !!overlayHost?.active,
        kind: overlayHost?.kind ?? null,
      });
      setAppletPageBlur(
        overlayHost?.kind === 'command-palette' && settings.value.host.overlayBackground === 'blur',
      );
      void syncHotKeys();
      void gestures?.refresh();
      changed();
    },
    failed: (message) => {
      errors.report({
        eventId: randomUUID(),
        source: 'overlay',
        title: hostText('services.overlayHost.startFailed'),
        code: 'OVERLAY_UNAVAILABLE',
        message,
      });
    },
  });
  ribbonHover = new RibbonHover({
    enabled: () => settings.value.host.ribbonExpandOnHover,
    collapseDelayMs: () => settings.value.host.ribbonHoverCollapseDelayMs,
    canExpand: () => overlayHost?.kind !== 'ribbon-group',
    available: () =>
      !!window &&
      !window.isDestroyed() &&
      window.isVisible() &&
      !window.isMinimized() &&
      !!ribbonHost?.hoverBounds &&
      !quitting &&
      !hostModalLayer?.isActive &&
      overlayHost?.kind !== 'command-palette',
    containsCursor: () => {
      if (!window || window.isDestroyed()) return false;
      const point = screen.getCursorScreenPoint(),
        origin = window.getContentBounds();
      return !!ribbonHost?.containsContentPoint({ x: point.x - origin.x, y: point.y - origin.y });
    },
    manualMode: () => settings.value.host.ribbonDisplayMode,
    changed,
  });
  window.on('blur', () => ribbonHover?.reset());
  window.on('move', () => ribbonHover?.pointer(false));
  window.on('resize', () => ribbonHover?.pointer(false));
  window.once('closed', () => ribbonHover?.dispose());
  const gestureAssignmentsState = new CenterLayoutState(
    settings.uiStateStorage('gestureAssignments'),
    defaultGestureAssignmentLayout,
    validGestureAssignmentLayout,
  );
  settingsPageHost = new SettingsPageHost({
    activeChanged: changed,
    allowed: (request) =>
      uiReady &&
      !quitting &&
      request.kind === 'settings' &&
      request.route === navigation.state.route &&
      ((request.context === 'full' && request.route === 'settings' && !request.pageId) ||
        isManagementSettingsRequest(request, navigation.state.managementView ?? 'jobs') ||
        (request.context === 'applet' &&
          request.route === 'extensions' &&
          typeof request.pageId === 'string' &&
          settingsEditing.catalog().some((p) => p.kind === 'applet' && p.id === request.pageId))),
    flush: flushSettingsInputs,
    changed: (connection) => {
      sendToMainWindow('dock:settingsPage:changed', connection);
    },
    create: async (request) => {
      const managed = request.route === 'system-management';
      const assignment = managed ? navigation.state.assignmentTarget : undefined;
      const history = managed ? navigation.history.entryKeys() : undefined;
      const appletTarget = navigation.state.centerTarget;
      const appletWorkspace = request.context === 'applet-management';
      let packageOwner = Symbol();
      let packagePage: string | undefined;
      const releasePackages = () => {
        void updater.discardPackagePlans(packageOwner);
        packageOwner = Symbol();
      };
      const editor = appletWorkspace
        ? createSettingsEditor('applets')
        : isTriggerWorkspace(request.context)
          ? createSettingsEditor('command-triggers', true)
          : request.context === 'custom-commands'
            ? createSettingsEditor('custom-commands')
            : settingsEditing;
      if (request.pageId && request.pageId !== editor.snapshot().pageId) {
        const state = editor.snapshot();
        await editor.act({
          sessionId: state.sessionId,
          editRevision: state.editRevision,
          operationId: randomUUID(),
          action: { type: 'select-page', pageId: request.pageId },
        });
      }
      const assignmentActions =
        request.context === 'gesture-assignments'
          ? gestureAssignmentActions(settings, fileClipboard, assertSettingsWritable)
          : undefined;
      const previewRequests = new GenerationPreviewRequests(changed);
      const jsonTransfer = new SettingsJsonTransferSession({
        editor,
        window: () => window,
        storage: settingsPageStorage,
        assertRevision: (revision) => settings.assertRevision(revision),
        protectedFiles: () => [
          settings.targetFile('shared'),
          settings.targetFile('device'),
          ...Object.values(settingsCredentialFiles).map((name) => path.join(paths.local, name)),
        ],
        completed: (page, message) => operationFeedback.report(page.id, page.title, message),
      });
      const actionsForPage = (page: SettingsPageDefinition) => {
        if (packagePage !== page.id) {
          if (packagePage !== undefined) releasePackages();
          packagePage = page.id;
        }
        const actions = settingsPageActions(
          page,
          editor,
          previewRequests,
          jsonTransfer,
          packageOwner,
          appletWorkspace,
        );
        return appletWorkspace ? appletWorkspaceActions(actions) : actions;
      };
      return new SettingsPageSession(request, {
        read: (action) => settingsReads.run(action),
        navigation: settingsNavigation,
        selected: () => navigation.recordSettings(),
        editor,
        host: () => ({
          settings: { value: settings.value, revision: settings.revision, path: settings.file },
          dark: nativeTheme.shouldUseDarkColors,
        }),
        changed,
        auxiliary: (page) => {
          const auxiliary = settingsPageAuxiliary(page);
          return {
            ...auxiliary,
            ...(appletWorkspace &&
              auxiliary.appletManagement && {
                appletManagement: {
                  ...auxiliary.appletManagement,
                  target: appletTarget?.view === 'applet-management' ? appletTarget : undefined,
                  management: managementPresentation(),
                  history,
                },
              }),
            customCommands:
              request.context === 'custom-commands' && auxiliary.customCommands
                ? {
                    ...auxiliary.customCommands,
                    history,
                    management: managementPresentation(),
                    target: assignment?.view === 'custom-commands' ? assignment : undefined,
                  }
                : auxiliary.customCommands,
            generationPreviewJson: previewRequests.json(page.id),
            gestureAssignments:
              request.context === 'gesture-assignments'
                ? {
                    ...gestureAssignmentsState.snapshot(),
                    history,
                    target: assignment?.view === 'gesture-assignments' ? assignment : undefined,
                    fileIssues: settings.gestureFileIssues,
                    ...(managed && { management: managementPresentation() }),
                  }
                : undefined,
            touchpad:
              request.context === 'gesture-assignments' ? touchpad?.snapshot() : auxiliary.touchpad,
            commandCenter:
              request.context === 'command-center'
                ? {
                    ...commandCenterState.snapshot(),
                    history,
                    target: assignment?.view === 'commands' ? assignment : undefined,
                    ...(managed && {
                      management: managementPresentation(),
                      gestureFileIssues: settings.gestureFileIssues.filter(
                        (issue) => issue.kind !== 'shortcuts',
                      ),
                    }),
                  }
                : undefined,
            shortcutCapture: settingsRecording ? shortcutCaptured : undefined,
            storage: settingsPageStorage(page),
            dataFolder: page.id === 'about' ? dataFolder.info() : undefined,
            settingsFiles: page.id === 'about' ? settings.diagnostics() : undefined,
          };
        },
        actions: (page) => ({
          ...actionsForPage(page),
          ...(request.context === 'full' && {
            selectManagementView: async ([view, target]: unknown[]) => {
              if (view !== 'applet-management' || target !== undefined)
                throw Error(hostText('settings.pageError.operationDenied'));
              await navigation.selectSettings('applets', {}, () =>
                !hostModalLayer?.isActive && !overlayHost?.active && editor.metadata().pageId === page.id
              );
            },
          }),
          ...(managed
            ? {
                saveManagementLayout: async ([layout]: unknown[]) => managementState.save(layout),
                selectManagementView: async ([view, target]: unknown[]) => {
                  if (!isManagementView(view) || hostModalLayer?.isActive || overlayHost?.active)
                    throw Error(hostText('settings.pageError.operationDenied'));
                  if (target !== undefined) {
                    if (
                      !target ||
                      typeof target !== 'object' ||
                      !('view' in target) ||
                      target.view !== view
                    )
                      throw Error(hostText('settings.index.invalidInput'));
                    if (isManagementGestureMethodTarget(target) || isAppletListTarget(target)) {
                      await navigation.openManagementAssignment(target);
                      return;
                    }
                    if (
                      view === 'commands' &&
                      (request.context === 'gesture-assignments' ||
                        request.context === 'custom-commands') &&
                      'commandId' in target &&
                      typeof target.commandId === 'string' &&
                      settingsUiCommands().some(
                        (row) => !row.hidden && !row.missing && row.id === target.commandId,
                      )
                    ) {
                      await navigation.openManagementAssignment({
                        view,
                        provider: 'all',
                        commandId: target.commandId,
                      });
                      return;
                    }
                    if (
                      view === 'custom-commands' &&
                      request.context === 'command-center' &&
                      'definitionId' in target &&
                      typeof target.definitionId === 'string' &&
                      customItems(settings.value.customCommands).some(
                        (item) => item.id === target.definitionId,
                      )
                    ) {
                      await navigation.openManagementAssignment({
                        view,
                        definitionId: target.definitionId,
                      });
                      return;
                    }
                    if (
                      view === 'gesture-assignments' &&
                      request.context === 'command-center' &&
                      'kind' in target &&
                      isCommandTriggerKind(target.kind) &&
                      'input' in target &&
                      typeof target.input === 'string' &&
                      triggerStacks(settings.value, target.kind).some(
                        (stack) => stack.input === target.input,
                      )
                    ) {
                      await navigation.openManagementAssignment({
                        view,
                        kind: target.kind,
                        input: target.input,
                      });
                      return;
                    }
                    throw Error(hostText('settings.index.invalidInput'));
                  }
                  await navigation.navigateManagement(view);
                },
              }
            : {}),
          ...(request.context === 'gesture-assignments'
            ? {
                ...assignmentActions,
                openGestureDirectory: async ([kind]: unknown[]) => {
                  if (kind !== 'all' && !isCommandTriggerKind(kind))
                    throw Error(hostText('settings.index.invalidInput'));
                  await openManagementDirectory(settings.ensureGestureDirectory(kind));
                },
                saveGestureAssignmentLayout: async ([layout]: unknown[]) => {
                  gestureAssignmentsState.save(layout);
                },
              }
            : {}),
          ...(request.context === 'command-center'
            ? {
                saveCommandCenterLayout: async ([layout]: unknown[]) => {
                  commandCenterState.save(layout);
                  changed();
                },
              }
            : {}),
          ...(request.context === 'custom-commands' && {
            openCustomCommandDirectory: () =>
              openManagementDirectory(settings.ensureCustomCommandDirectory()),
          }),
        }),
        release: () => {
          releasePackages();
          previewRequests.clear();
          jsonTransfer.release();
          releaseSettingsView();
        },
        resize: (width) => {
          sendToMainWindow('dock:settingsSidebarWidth', width);
        },
      });
    },
  });
  // Subframe loads belong to display templates, not the lifetime of the host document.
  const onHostNavigation = (callback: () => void) =>
    window!.webContents.on('did-start-navigation', (event) => {
      if (event.isMainFrame && !event.isSameDocument) callback();
    });
  onHostNavigation(() => settingsPageHost?.dispose());
  window.webContents.on('render-process-gone', () => settingsPageHost?.dispose());
  onHostNavigation(releaseRendererImages);
  window.webContents.on('render-process-gone', releaseRendererImages);
  window.webContents.on('destroyed', releaseRendererImages);
  commandCenterState = new CommandCenterState(settings.uiStateStorage('commandCenter'));
  const logPageState = new LogPageState(settings.uiStateStorage('logs'));
  const managementLogs = new ManagementVisits<LogPagePosition>();
  const spaceView = new SpaceViewStateStore(settings.uiStateStorage('spaceView'), () =>
    settings.reloadDeviceForWrite(),
  );
  const spaceManagementLayout = new CenterLayoutState<SpaceManagementLayout>(
    settings.uiStateStorage('spaceManagement'), {}, validSpaceManagementLayout,
  );
  spacePlugin = await corePlugins.start(
    'space',
    async () => {
      const { startSpace } = await import('./core-plugins/space/index.js');
      return startSpace(
        {
          kvCache,
          registry: folderSourceRegistry,
          directory: paths.space,
          view: spaceView,
          generationAiNotice,
          showCommandWindow: (target, context) => showWindow(context, target),
          commandViewsChanged: () => {
            customCommands.reconcile();
            ribbonCatalog.invalidate();
            void syncHotKeys();
            trayMenu();
            changed();
          },
          chooseDirectory: (owner, options) => chooseSettingsDirectory(options, owner),
          management: {
            place: () => {
              const target = navigation.state.spaceManagement;
              if (navigation.state.route !== 'space' || !target) return;
              const { current: visit, retained } = navigation.history.entryKeys();
              return { visit, retained, target, navigationRequest: navigation.state.request };
            },
            open: (target) => navigation.openSpaceManagement(target),
            close: () => navigation.closeSpaceManagement(),
            layout: () => spaceManagementLayout.snapshot().layout,
            save: (patch) => {
              spaceManagementLayout.save({ ...spaceManagementLayout.snapshot().layout, ...patch });
              queueMicrotask(() => spacePlugin?.refreshManagement());
            },
          },
          window: window!,
          assistance: fileWatchAssistance,
          blockInteraction: () => hostModalLayer!.acquireNative(),
          dark: () => nativeTheme.shouldUseDarkColors,
          changed: () => hostPages?.refresh(['space']),
          diagnostic: (error) => logFailureDiagnostic('space', 'operation', error, { level: 'debug' }),
        },
        generationJobs,
      );
    },
    (error) => {
      logFailureDiagnostic('space', 'startup', error);
      errors.report({
        eventId: randomUUID(),
        source: 'space',
        title: hostText('space.title'),
        code: 'SPACE_START_FAILED',
        message: hostText('corePlugins.startFailed'),
      });
    },
  );
  registerSpaceWorkViewCommand(customCommands, corePlugins, () => spaceView.catalogue().definitions,
    async (id, destination, context) => {
      if (!spacePlugin) throw new CustomCommandError('TYPE_UNAVAILABLE', hostText('corePlugins.unavailable'));
      const allowed = () => !quitting && !hostModalLayer?.isActive && !context.signal?.aborted;
      if (!allowed()) throw new CustomCommandError('BUSY', hostText('space.workViews.openBlocked'));
      if (destination === 'main') {
        await showWindow(context);
        if (navigation.state.route !== 'space' || navigation.state.spaceManagement)
          await navigation.openPage('space', allowed);
        if (!allowed() || navigation.state.route !== 'space' || navigation.state.spaceManagement)
          throw new CustomCommandError('CANCELLED', hostText('services.customCommands.cancelled'));
      }
      await spacePlugin.openWorkView(id, destination, context);
    });
  if (!corePlugins.pageAvailable(navigation.state.route)) await navigation.restore(navigation.state.route);
  ribbonCatalog.invalidate();
  const jobCenterState = new CenterLayoutState<JobCenterLayout>(
    settings.uiStateStorage('jobCenter'),
    defaultCenterLayout,
    validJobCenterLayout,
  );
  const generationEnabled = (media?: SpaceGenerationKind) => spacePlugin?.generationEnabled(media) ?? false;
  const managementNotifications = new ManagementVisits<NotificationCenterPosition>();
  const managementState = new CenterLayoutState(
    settings.uiStateStorage('systemManagement'),
    defaultManagementLayout,
    validManagementLayout,
  );
  const notificationCenterState = new NotificationCenterState(
    settings.uiStateStorage('notificationCenter'),
  );
  const managementPresentation = () => ({
    ...managementState.snapshot(),
    appletCounts: appletCatalog.counts(managedApplets(allApplets())),
  });
  const centerPresentation = () => ({
    ...managementPresentation(),
    history: navigation.history.entryKeys(),
    target: navigation.state.centerTarget,
  });
  hostPages = new HostPages({
    managementView: () => navigation.state.managementView ?? 'jobs',
    manage: (action) =>
      action.type === 'select'
        ? action.assignment
          ? navigation.openManagementAssignment(action.assignment)
          : navigation.navigateManagement(action.view)
        : managementState.save(action.layout),
    route: () => navigation.state.route,
    blocked: () => !!hostModalLayer?.isActive || !!overlayHost?.active,
    changed: (model) => {
      sendToMainWindow('dock:pages:changed', model);
    },
    ready: () => uiReady && !quitting,
    visible: () => !!window && !window.isDestroyed() && window.isVisible() && !window.isMinimized(),
    available: corePlugins.pageAvailable,
    displayRequest: (action) => corePlugins.active('space') && isSpaceDisplayRequest(action),
    create: (request) => {
      if (request.kind === 'core-plugins')
        return new CorePluginManagementPage(request, {
          plugins: corePlugins,
          settings,
          inputHostPrivilege: () => gestures?.executionPrivilege,
          openAdministratorSetting: () =>
            navigation.selectSettings('about', { itemId: settingsItemId('about', 'runAsAdministrator') }),
          openSettings: (pageId, itemKey) => navigation.selectSettings(
            pageId, itemKey ? { itemId: settingsItemId(pageId, itemKey) } : {},
            () => settingsPageVisible(pageId),
          ),
          openSpaceExtensions: () => navigation.openSpaceManagement({ section: 'extensions' }),
          management: centerPresentation,
          restart: () => quitHost(true),
          diagnostic: (error) => logFailureDiagnostic('core-plugins', 'management', error),
        });
      return request.kind === 'space'
        ? spacePlugin!.openPage(request)
        : request.kind === 'command-sets'
          ? setCatalog.open(request, () => ({
              ...managementPresentation(),
              history: navigation.history.entryKeys(),
            }))
          : request.kind === 'jobs'
            ? new JobCenterController(request, {
                jobs: backgroundJobs,
                state: jobCenterState,
                openNotification: (id) => {
                  if (!notificationService!.centerEntries().some((item) => item.id === id))
                    throw Error(hostText('jobs.stale'));
                  return navigation.openManagementCenter({
                    view: 'notifications',
                    notificationId: id,
                  });
                },
                management: centerPresentation,
                applets: allApplets,
                spaceEnabled: generationEnabled,
                dark: () => nativeTheme.shouldUseDarkColors,
                changed: () => hostPages?.refresh(['jobs']),
                openSpace: async (id, media) => {
                  if (!generationEnabled(media)) return;
                  await navigation.navigate('space');
                  if (navigation.state.route === 'space' && generationEnabled(media))
                    spacePlugin?.showJob(id);
                },
              })
            : request.kind === 'notifications'
              ? new NotificationCenterController(request, {
                  service: notificationService!,
                  state: notificationCenterState,
                  management: centerPresentation,
                  session: managementNotifications.open(navigation.history.entryKeys(), (last) =>
                    navigation.state.centerTarget ? {} : { ...last },
                  ),
                  targetId:
                    navigation.state.centerTarget?.view === 'notifications'
                      ? navigation.state.centerTarget.notificationId
                      : undefined,
                  applets: allApplets,
                  dark: () => nativeTheme.shouldUseDarkColors,
                  changed: notificationsChanged,
                })
              : new LogPageSession(request, {
                  log,
                  device: os.hostname(),
                  state: request.scope.type === 'all' ? logPageState : undefined,
                  ...(request.route === 'system-management' && {
                    position: managementLogs.open(navigation.history.entryKeys(), (last) => {
                      const target = navigation.state.centerTarget;
                      if (last && !target) return structuredClone(last);
                      const position = new LogPagePosition();
                      if (target?.view === 'logs') position.filters.source = target.source;
                      return position;
                    }),
                    management: managementPresentation,
                  }),
                  copyText: (text) => clipboard.writeText(text),
                  sources: () => allApplets().map((e) => ({ id: e.id, title: e.displayName })),
                  dark: () => nativeTheme.shouldUseDarkColors,
                  openDirectory: async (directory) => {
                    const error = await shell.openPath(directory);
                    if (error) throw Error(error);
                  },
                  fileCommand: async (file, command) => {
                    if (command === 'copy-path' || command === 'copy-directory-path') {
                      clipboard.writeText(command === 'copy-path' ? file : path.dirname(file));
                    } else if (command === 'show-in-folder') {
                      shell.showItemInFolder(file);
                    } else {
                      const error = await shell.openPath(
                        command === 'open-directory' ? path.dirname(file) : file,
                      );
                      if (error) throw Error(error);
                    }
                  },
                  changed: () => hostPages?.refresh(),
                });
    },
  });
  const extensionSettingsWindow = window;
  const refreshSpaceExtensions = () =>
    queueMicrotask(() => {
      if (quitting || extensionSettingsWindow.isDestroyed()) return;
      try {
        spaceView.reload();
        spacePlugin?.refreshExtensions();
        hostPages?.refresh(['space', 'core-plugins', 'jobs']);
      } catch (error) {
        logFailureDiagnostic('space', 'extension-settings', error);
      }
    });
  settings.on('spaceExtensionsChanged', refreshSpaceExtensions);
  window.once('closed', () => settings.off('spaceExtensionsChanged', refreshSpaceExtensions));
  const refreshLogVisibility = () => hostPages?.refresh();
  window.on('show', refreshLogVisibility);
  window.on('hide', refreshLogVisibility);
  window.on('minimize', refreshLogVisibility);
  window.on('restore', refreshLogVisibility);
  onHostNavigation(() => hostPages?.close());
  window.webContents.on('render-process-gone', () => hostPages?.close());
  configurePageHost({
    inputContextChanged: () => gestures?.requestRefresh(),
    overlay: () => {
      ribbonHost?.raise();
      notificationBanner?.layout();
      overlayHost?.layout();
    },
    window: () => window,
    display: (key, fallback) => {
      const web = pageCollections.entries().find((entry) => pageKey(entry.id, 'main') === key);
      if (web) return settings.value.extensions[web.id]?.pages?.main?.display ?? web.item.display;
      for (const extension of manager.items.values()) {
        const page = [...(extension.manifest.pages ?? []), ...(extension.dynamicPages ?? [])].find(
          (page) => pageKey(extension.manifest.id, page.id) === key,
        );
        if (page) return pageDisplay(settings.value, extension.manifest.id, page);
      }
      return fallback;
    },
    selected: (key) => {
      // Closing Applet surfaces during shutdown must not overwrite the restart destination.
      if (!quitting && (key || navigation.state.route.startsWith('page:'))) {
        navigation.navigate(key || null);
        sendToMainWindow('dock:appletPage', key);
      }
    },
    failed: (message) => log.write('error', 'pages', message),
    shortcut: (input, appletId) => {
      const context = shortcutContext();
      return context.appFocused && (!appletId || appletId === context.appletId) &&
        !!localPageShortcut(input, context);
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-frame-navigate', (event) => {
    if (spaceHtmlPreviewUrl(event.initiator?.url ?? '')) event.preventDefault();
  });
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    const action = settings.value.host.windowCloseAction;
    if (action === 'minimize') window?.minimize();
    else if (action === 'tray' && tray) window?.hide();
    else void quitHost();
  });
  window.webContents.on('render-process-gone', (_, details) =>
    log.write('error', 'renderer', details.reason),
  );
  const resumeHotKeys = () => {
    void windowsDesktop?.keyRecording.end().catch((error) => log.write('error', 'hotkeys', String(error)));
  };
  window.on('blur', resumeHotKeys);
  window.on('show', changed);
  window.on('hide', changed);
  window.on('minimize', changed);
  window.on('restore', changed);
  window.webContents.on('render-process-gone', resumeHotKeys);
  window.webContents.on('render-process-gone', () => gestures?.clearPractice());
  onHostNavigation(() => gestures?.clearPractice());
  onHostNavigation(resumeHotKeys);
  onHostNavigation(() => startupUi.resetRenderer());
  onHostNavigation(() => updatePageViewport(null, null));
  registerIpc();
  const icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'assets', 'icon.png'));
  tray = createDesktopTray(icon.resize({ width: 20, height: 20 }), baseDirectory, () => {
    if (!quitting) runTrayCommand(settings.value.host.trayClickCommand);
  });
  tray.setToolTip('AppDock.at365');
  trayMenu();
  await hostStartupTiming.phaseAsync('document', () => window!.loadURL(hostDocumentUrl));
  if (quitting || window.isDestroyed()) return;
  // Reapply after native initialization, which can adjust frameless bounds for DPI.
  if (savedWindow) restoreWindowBounds(window, savedWindow.bounds);
  hostStartupTiming.phase('discovery', () => manager.discover());
  hostStartupTiming.count('appletCount', manager.items.size);
  hostStartupTiming.phase('defaults', () => {
    const supportedManifests = [...manager.items.values()]
      .filter((item) => item.state !== 'unsupported')
      .map((item) => item.manifest);
    const migrated = initializeGestureDefaults(
      initializeExtensionDefaults(
        withoutMissingSamples(settings.value, manager.items.keys()),
        supportedManifests,
      ),
      supportedManifests,
    );
    migrated.trayMenu = getTrayMenu(migrated, allApplets());
    if (!settings.recovered && JSON.stringify(migrated) !== JSON.stringify(settings.value))
      settings.saveStartupDefaults(migrated, settings.revision);
  });
  await hostStartupTiming.phaseAsync('usedAssets', async () => {
    const references = startupAssetReferences(settings.value);
    await Promise.all([
      settingImages.images.prepareReferences(references.image),
      settingSounds.files.prepareReferences(references.sound),
    ]);
  });
  if (quitting || window.isDestroyed()) return;
  const startupWindow = window;
  // Prepare the hidden window while the initial input configuration is pending.
  uiReady = true;
  changed();
  ribbonHost?.refresh();
  windowBarHost?.refresh();
  if (corePlugins.startupEnabled('mouse-gestures') || corePlugins.startupEnabled('touchpad-gestures')) {
    const { GestureIndicatorHost } = await import('./core-plugins/gestures/gesture-indicator-host.js');
    gestureIndicatorHost = new GestureIndicatorHost({
      templates: gestureHtmlFiles,
      url: pathToFileURL(path.join(app.getAppPath(), 'out/renderer/gesture-indicator.html')).href,
      preload: path.join(__dirname, 'gesture-indicator-preload.js'),
      failed: (message) =>
        errors.report({
          eventId: 'gesture-indicator-unavailable',
          source: 'gestures',
          title: hostText('services.gestures.indicatorTitle'),
          code: 'GESTURE_INDICATOR_UNAVAILABLE',
          message,
        }),
    });
  }
  const endUi = hostStartupTiming.begin('ui');
  const windowPresentation = startupUi.wait().then(async (rendered) => {
    endUi(rendered ? 'ended' : 'timeout');
    if (quitting || startupWindow.isDestroyed()) return;
    if (!rendered) log.write('warn', 'host', hostText('services.index.initialUiTimeout'));
    completeInitialWindowPreparation!();
    if (smoke) return;
    const display = settings.value.host.startupWindowDisplay;
    if (restoreView || display === 'show') await showWindow();
    else if (display === 'minimize') {
      // A taskbar restore can open the window without going through showWindow().
      if (restoreMaximized) startupWindow.once('restore', () => applySavedMaximization(startupWindow));
      startupWindow.minimize();
    }
  });
  const inputPreparation = Promise.all([
    (async () => {
      if (!services.nativeInput) return;
      if (operations.requested) {
        await operationsReady;
        if (quitting || startupWindow.isDestroyed()) return;
        initializeInputServices(inputExecutable, operations);
      }
      const capture = gestures!;
      capture.indicator = gestureIndicatorHost;
      if (palettePlatform) {
        inputPalette = new InputPaletteHost(
          pathToFileURL(path.join(app.getAppPath(), 'out/renderer/input-palette.html')).href,
          path.join(__dirname, 'input-palette-preload.js'),
          palettePlatform,
          (stage, session) =>
            errors.report({
              eventId: 'input-palette-' + session.id,
              source: session.owner.id,
              title: session.current.title,
              code: 'INPUT_PALETTE_' + stage.toUpperCase(),
              message: hostText(`inputPalette.error.${stage}`),
            }),
        );
      }
      await corePlugins.start(
        'key-gestures',
        async () => {
          const { GlobalHotKeyManager, InputCaptureHotKeyBackend } = await import('./platform/windows/input/global-hotkeys.js');
          hotKeys = new GlobalHotKeyManager(
            new InputCaptureHotKeyBackend(() => gestures),
            (key, press) => dispatchShortcut(key, true, press),
            changed,
            (message) => log.write('error', 'hotkeys', message),
          );
          await hostStartupTiming.phaseAsync('hotkeys', () => syncHotKeys());
        },
        inputPluginFailed('key-gestures'),
      );
    })(),
    gestureIndicatorHost && hostStartupTiming.phaseAsync('indicator', () => gestureIndicatorHost!.initialize()),
  ]).then(async () => {
    if (quitting || startupWindow.isDestroyed()) return;
    await corePlugins.start(
      'mouse-gestures',
      () => hostStartupTiming.phaseAsync('gestures', () => gestures!.start()),
      inputPluginFailed('mouse-gestures'),
    );
    if (quitting || startupWindow.isDestroyed()) return;
    powerMonitor.on('resume', refreshAfterResume);
    touchpad = await corePlugins.start(
      'touchpad-gestures',
      async () => {
        const bridge = await createTouchpadBridge(gestures!);
        touchpad = bridge;
        try {
          await hostStartupTiming.phaseAsync('touchpad', () => bridge.start());
          return bridge;
        } catch (error) {
          touchpad = undefined;
          await bridge.close();
          throw error;
        }
      },
      inputPluginFailed('touchpad-gestures'),
    );
  });
  await Promise.all([windowPresentation, inputPreparation]);
  if (quitting || startupWindow.isDestroyed()) return;
  // Hidden/tray startup reaches the same boundary without waiting for an actual show event.
  // Settings changes during discovery use the same gate, so no ordinary worker can bypass it.
  startupAppletsReleased = true;
  await hostStartupTiming.phaseAsync('applets', () => manager.reconcile({ parallelStarts: true }));
  if (quitting) return;
  // Ordinary Applets can register inputs after the early input initialization.
  // Finish their projection before reporting readiness, without focusing the window.
  await syncHotKeys();
  // Input failures already update the existing error/status callbacks; keep startup usable.
  await gestures?.refresh().catch(() => {});
  if (quitting) return;
  startupReady = true;
  if (process.platform === 'darwin' && app.isPackaged && !smoke) {
    const report = (stage: string) => errors.report({
      eventId: randomUUID(),
      source: 'updates',
      title: hostText('macUpdate.title'),
      code: 'MAC_UPDATE_' + stage.toUpperCase(),
      message: hostText(
        stage === 'rollback' ? 'macUpdate.rollback' :
        stage === 'missing' ? 'macUpdate.missing' :
        stage === 'network' ? 'macUpdate.network' : 'macUpdate.failed',
      ),
    });
    void import('./platform/macos/update-menu.js')
      .then(({ configureUpdates }) => configureUpdates({
        trial: testDirectory,
        local: paths.local,
        quit: (start) => quitHost(false, start),
        report,
      }))
      .catch(() => report('init'));
  }
  // Register after the initial activation, preserving the saved startup display mode.
  registerDockActivation(() => void showWindow());
  commandSets.reportProblem();
  if (generationPresetProblems.length)
    warnings.episode().update({
      eventId: 'generation-presets',
      source: 'generation-presets',
      code: 'GENERATION_PRESET_INVALID',
      title: hostText('generationPresets.warningTitle'),
      message: hostText('generationPresets.warningBody'),
      logDetails: generationPresetProblems,
    });
  fileWatchAssistance.start();
  hostStartupTiming.mark('ready');
  const endIntegration = hostStartupTiming.begin('integration');
  completeStartup!();
  customCommands.reconcile();
  appletProviders.reconcile();
  changed();
  settingsHealthNotifications = new SettingsHealthNotifications({
    notifications: typedNotifications!,
    errors,
    issues: () => settings.health.all(),
    restartRequired: settingsRestartRequired,
    failed: () =>
      log.write('error', 'notifications', hostText('services.index.settingsNotificationFailed')),
    actions: (error) => [
      ...(error && settings.health.has('launch')
        ? [
            {
              key: 'repair-launch',
              label: hostText('general.files.recoverLaunch'),
              primary: true,
              disabled: settingsOperationBusy() || quitting,
              run: repairLaunchSettings,
            },
          ]
        : []),
      {
        key: 'restart',
        label: hostText('services.index.restart'),
        primary: !(error && settings.health.has('launch')),
        disabled: settingsOperationBusy() || quitting,
        run: async () => {
          quitHost(true);
        },
      },
      ...(error && settings.recovered && settings.backupCandidate()
        ? [
            {
              key: 'restore',
              label: hostText('services.index.restoreBackup'),
              disabled: settingsOperationBusy() || quitting,
              run: async () => {
                await restoreSettingsBackup();
              },
            },
          ]
        : []),
      ...(error && settings.recovered
        ? [
            {
              key: 'initialize',
              label: hostText('recovery.initialize'),
              disabled: settingsOperationBusy() || quitting,
              run: async () => {
                await restoreSettingsBackup(undefined, true);
              },
            },
          ]
        : []),
      {
        key: 'open',
        label: hostText('services.index.openDirectory'),
        run: settingsRecoveryUi.openDirectory,
      },
    ],
  });
  settingsHealthNotifications.refresh();
  notificationSpeech?.reconcile();
  notificationTone?.reconcile();
  await corePlugins.start('mcp-integration', async () => {
    const { McpIntegration } = await import('./core-plugins/mcp-integration/index.js');
    mcpIntegration = new McpIntegration(manager, settings, {
      localDirectory: dataDirectory,
      baseDirectory,
      version: app.getVersion(),
      mcpServer: {
        read: () => settings.readMcpServer(),
        save: (value, previous) => {
          assertSettingsWritable();
          return settings.saveMcpServer(value, previous);
        },
      },
      ...credentials,
      changed: () => {
        generationAi?.ai.reconcile();
        generationJobs.reconcile();
        customCommands.reconcile();
        appletProviders.reconcile();
        generationAi?.tts.reconcile();
        changed();
      },
      authorizationChanged: (lease) => {
        const owners = (lease ? [lease] : (mcpIntegration?.automation.activeLeases() ?? [])).map(mcpJobOwner);
        if (!lease) mcpAuthorizationGeneration++;
        for (const owner of owners) {
          generationAi?.ai.forgetOwner(owner);
        }
        customCommands.reconcile();
        appletProviders.reconcile();
        generationAi?.tts.reconcile();
      },
      audit: log.audit,
      writeClipboard: (value) => clipboard.writeText(value),
      informed: (message) =>
        operationFeedback.report('automation', hostText('services.index.codexIntegration'), message),
      failed: (code, message) =>
        errors.report({
          eventId: randomUUID(),
          source: 'automation',
          title: hostText('services.index.automationFailed'),
          code,
          message,
        }),
    },
      (id) => log.write('error', id, hostText('services.providers.invalidDeclaration')),
      (id, eventId) =>
        errors.report({
          eventId,
          source: id,
          title: hostText('services.appletMcpTools.preparationFailedTitle'),
          code: 'MCP_PREPARATION_FAILED',
          message: hostText('services.appletMcpTools.preparationFailedMessage'),
        }),
      generationAiNotice,
    );
    try {
      await mcpIntegration.initialize();
    } catch (error) {
      mcpIntegration = undefined;
      throw error;
    }
  }, (error) => {
    logFailureDiagnostic('mcp-integration', 'startup', error);
    errors.report({
      eventId: randomUUID(), source: 'mcp-integration', title: hostText('corePlugins.mcpIntegration'),
      code: 'MCP_PLUGIN_START_FAILED', message: hostText('corePlugins.startFailed'),
    });
  });
  // MCP starts after ordinary Applets. Release its dependents only after initialization succeeds.
  if (!quitting && corePlugins.active('mcp-integration') &&
      [...manager.items.values()].some((item) => item.manifest.requiredCorePlugins?.includes('mcp-integration')))
    await manager.reconcile();
  changed();
  const updateResultFile = path.join(dataDirectory, 'update-result.json');
  if (recovery) {
    const pending = recovery.kind === 'pending';
    const message = hostText(
      pending ? 'services.index.updateCleanupPending' : 'native.package.backupRetained',
    );
    if (pending) {
      // The result file may still describe an older operation if the write failed.
      updater.recordPackageResult({ operationId: recovery.operationId, ok: true, message });
      updater.state.phase = message;
    }
    warnings.episode().update({
      eventId: randomUUID(),
      source: 'updates',
      title: hostText('services.index.updateNotice'),
      code: pending ? 'UPDATE_CLEANUP_PENDING' : 'UPDATE_BACKUP_RETAINED',
      message,
      logDetails: [
        recovery.kind === 'pending'
          ? `operationId=${recovery.operationId} hresult=${recovery.errorCode}`
          : path.join(
              baseDirectory,
              'extensions',
              '.transactions',
              recovery.operationId.replaceAll('-', ''),
            ),
      ],
    });
  }
  if (macPackages) {
    const result = await macPackages.result().catch(() => undefined);
    if (result) {
      updater.recordPackageResult(result);
      updater.state.phase = result.message;
      if (result.ok) operationFeedback.report('updates', hostText('services.index.updateNotice'), result.message);
      else errors.report({ eventId: randomUUID(), source: 'updates', code: 'MAC_APPLET_FAILED',
        title: hostText('services.index.updateApplyTitle'), message: result.message });
    }
  }
  if (services.portableUpdates && recovery?.kind !== 'pending' && fs.existsSync(updateResultFile)) {
    try {
      const resultBytes = fs.readFileSync(updateResultFile, 'utf8');
      const result = JSON.parse(resultBytes);
      updater.recordPackageResult(result);
      updater.state.phase = result.message;
      if (result.ok === true) {
        publishUpdateResult(resultBytes, {
          typed: typedNotifications!,
          receiptFile: path.join(dataDirectory, 'notifications', 'update-receipt.json'),
          openDetails: async () => {
            await executeCommand('appdock.updates.open');
          },
          warn: (message) => log.write('warn', 'updates', message),
        });
      } else {
        updater.state.completion = { ok: false, message: String(result.message) };
        errors.report({
          eventId: randomUUID(),
          source: 'updates',
          title: hostText('services.index.updateApplyTitle'),
          code: 'UPDATE_APPLY_FAILED',
          message: hostText('services.index.updateApplyBody'),
        });
      }
      log.write(result.ok ? 'info' : 'error', 'updates', String(result.message));
      const temporary =
        typeof result.temporaryDirectory === 'string'
          ? path.resolve(result.temporaryDirectory)
          : '';
      if (
        temporary &&
        path.dirname(temporary).toLowerCase() === path.resolve(os.tmpdir()).toLowerCase() &&
        /^AppDock-update-[A-Za-z0-9]{6}$/.test(path.basename(temporary))
      ) {
        setTimeout(() => {
          if (fs.existsSync(path.join(dataDirectory, 'update-transaction.json'))) return;
          if (fs.existsSync(temporary) && !fs.lstatSync(temporary).isSymbolicLink())
            void physicalFs.promises
              .rm(temporary, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
              .catch((error) =>
                log.write(
                  'warn',
                  'updates',
                  hostText('services.index.updateCleanupFailed', { error: String(String(error)) }),
                ),
              );
        }, 5000);
      }
    } catch (error) {
      log.write('warn', 'updates', String(error));
    }
  }
  startupUpdateTimer = updater.scheduleStartup(smoke, (results) => {
    if (!results.length || quitting) return;
    log.write(
      'info',
      'updates',
      hostText('services.index.availableCount', { count: String(results.length) }),
    );
    try {
      typedNotifications!.publish({ ownerKind: 'host', ownerId: 'updates' }, 'available', {
        level: 'info',
        title: hostText('services.index.updateAvailableTitle'),
        body: results
          .map((result) => `${result.name}: ${result.latestVersion}`)
          .join('\n')
          .slice(0, 2000),
        historyText: {
          title: hostText('services.index.updateAvailable'),
          body: hostText('services.index.updateAvailableBody'),
        },
        windowsSilent: true,
        windowsClickAction: 'details',
        actions: [
          {
            key: 'details',
            label: hostText('services.index.openUpdates'),
            opensPage: true,
            run: async () => {
              await executeCommand('appdock.updates.open');
            },
          },
        ],
      });
    } catch (error) {
      log.write('error', 'updates', String(error));
    }
  });
  endIntegration();
  hostStartupTiming.finish();
  const startupTiming = hostStartupTiming.snapshot();
  const startupDuration = (ms: number | undefined) =>
    ms === undefined ? '—' : `${ms.toFixed(2)} ms`;
  log.write(
    'info',
    'host',
    hostText('services.index.started', {
      version: app.getVersion(),
      shown: startupDuration(startupTiming.milestones.shown),
      ready: startupDuration(startupTiming.milestones.ready),
      elapsed: startupDuration(startupTiming.elapsedMs),
    }),
  );
  log.write(
    'debug',
    'host',
    `[Startup] ${JSON.stringify({ version: app.getVersion(), ...startupTiming })}`,
  );
  changed();
  activateNotification(process.argv, openNotificationCenter);
  if (pendingNotificationArgs)
    activateNotification(pendingNotificationArgs, openNotificationCenter);
  pendingNotificationArgs = undefined;
  // Optional startup command only for an explicit isolated test profile.
  const testCommand =
    testDirectory &&
    process.argv.find((a) => a.startsWith('--test-command='))?.slice('--test-command='.length);
  if (!smoke && testCommand) await manager.execute(testCommand);
}
function openNotificationCenter() {
  void executeCommand('appdock.notifications.open').catch(() =>
    log.write('error', 'notifications', hostText('services.index.windowsNotificationFailed')),
  );
}
app.on('second-instance', (_event, argv) => {
  if (!startupReady) {
    pendingNotificationArgs = argv;
    return;
  }
  if (!activateNotification(argv, openNotificationCenter)) showWindow();
});
app.on('before-quit', (event) => {
  if (launch.isBusy && !shutdownFinished) {
    event.preventDefault();
    void launch.whenIdle().then(async () => {
      if (quitting) app.quit();
      else await quitHost();
    });
    return;
  }
  if (
    (!generationQuitApproved || !spaceQuitApproved) &&
    !shutdownFinished &&
    manager &&
    !quitting
  ) {
    event.preventDefault();
    void quitHost();
    return;
  }
  powerMonitor.off('resume', refreshAfterResume);
  clearTimeout(startupUpdateTimer);
  quitting = true;
  gestures?.requestRefresh();
  fileWatchAssistance.dispose();
  directoryWatching?.close();
  startupUi.cancel();
  completeInitialWindowPreparation!();
  completeStartup!();
  windowState?.flush();
  if (shutdownFinished || !manager) return;
  event.preventDefault();
  if (shutdownStarted) return;
  shutdownStarted = true;
  const shutdownTrace = (stage: string, state: string, durationMs?: number) =>
    log.write('debug', 'host', '[Shutdown] ' + JSON.stringify({ stage, state, durationMs }));
  shutdownTrace('surfaces', 'started');
  customCommands.cancelAll();
  settingsHealthNotifications?.dispose();
  notificationBanner?.dispose();
  notificationDesktop?.dispose();
  notificationWindows?.dispose();
  notificationSpeech?.dispose();
  notificationTone?.dispose();
  notificationAvailability?.dispose();
  hostSession?.dispose();
  commandSession.dispose();
  notificationSounds.dispose();
  typedNotifications?.dispose();
  notificationService?.dispose();
  ribbonHost?.dispose();
  windowBarHost?.dispose();
  overlayHost?.dispose();
  hostPages?.dispose();
  releaseRendererImages();
  settingsPageHost?.dispose();
  shutdownTrace('surfaces', 'completed');
  void (async () => {
    let appletsStopped = false;
    for (const [stage, stop] of [
      ['space', () => spacePlugin?.close()],
      ['kv-cache', () => kvCache.close()],
      ['background-jobs', () => backgroundJobs.close()],
      ['tts', () => generationAi?.tts.close()],
      ['audio-playback', () => audioPlayback.close()],
      ['ai', () => generationAi?.ai.close()],
      ['applet-providers', () => appletProviders.close()],
      ['mcp-integration', () => mcpIntegration?.close()],
      ['touchpad', () => touchpad?.close()],
      ['gestures', () => gestures?.close()],
      ['gesture-indicator', () => gestureIndicatorHost?.dispose()],
      ['input-palette', () => inputPalette?.dispose()],
      ['windows-desktop', () => windowsDesktop?.close()],
      ['native-input', () => nativeInput?.close()],
      ['process-launcher', () => processLauncher.close()],
      ['hotkeys', () => hotKeys?.close()],
      ['applets', () => manager.shutdown()],
    ] as const) {
      const started = performance.now();
      shutdownTrace(stage, 'started');
      try {
        await stop();
        if (stage === 'applets') appletsStopped = true;
        shutdownTrace(stage, 'completed', Math.round(performance.now() - started));
      } catch (error) {
        shutdownTrace(stage, 'failed', Math.round(performance.now() - started));
        logFailureDiagnostic('host', 'shutdown', error, { operation: stage });
        log.write('error', 'host', hostText('services.index.shutdownFailed'));
      }
    }
    if (macPackages?.queued) {
      try {
        await macPackages.finish(appletsStopped);
      } catch (error) {
        logFailureDiagnostic('host', 'shutdown', error, { operation: 'mac-applet' });
      }
      app.relaunch({ args: ['--restore-view', ...process.argv.slice(1).filter((arg) =>
        arg.startsWith('--test-profile=') || arg.startsWith('--test-local-state=') || arg === '--test-no-global-input')] });
    }
  })().finally(() => {
    shutdownTrace('finalize', 'started');
    elevatedProcesses?.close();
    settings.close();
    folderSourceRegistry.close();
    settingImages.close();
    settingSounds.close();
    stopRegisteredImageDecoder();
    tray?.destroy();
    shutdownFinished = true;
    shutdownTrace('finalize', 'completed');
    app.quit();
  });
});
app.on('window-all-closed', () => {
  if (!primaryWindowCreated && !quitting) return;
  if (!tray || quitting) app.quit();
});
const endElectron = hostStartupTiming.begin('electron');
void Promise.all([
  app.whenReady().then(() => endElectron()),
  hostStartupTiming.phaseAsync('launch', () => launch.refresh()),
])
  .then(async ([, inspection]) => {
    if (!settingsLoadError)
      await hostStartupTiming.phaseAsync('recovery', () =>
        launch.checkRecovery(settings.value.host, inspection),
      );
    await initialize();
  })
  .catch((e) => {
    dialog.showErrorBox('AppDock', String(e));
    quitting = true;
    app.quit();
  });
