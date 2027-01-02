import { randomUUID } from 'node:crypto';
import { themesDirectory } from './core/resources/theme-source';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { clipboard, dialog, shell, type BrowserWindow } from 'electron';
import { managedApplets, reorderManagedApplets } from '../shared/applet-management';
import type { AppletPackagePreviewResult } from '../shared/applet-packages';
import { aiToolForItem } from '../shared/settings-navigation';
import type { AutomationAction } from '../shared/automation';
import { commandTextIds } from '../shared/command-text';
import { isCommandTriggerKind } from '../shared/command-triggers';
import type { UiCommand } from '../shared/commands';
import type { DockApi, ExtensionSnapshot, Settings, SettingsSnapshot } from '../shared/contracts';
import type { InstalledFontFamily } from '../shared/display-fonts';
import { pageLinkIds, pageLinkKey, validPageLinkTarget } from '../shared/description-text';
import { canSwitchHostPageSettings, isHostPageSettingsId } from '../shared/host-page-settings';
import { hostText } from '../shared/i18n';
import { replaceNotificationPreference } from '../shared/notification-preference-edit';
import {
  notificationCatalog,
  resolveNotificationSpeech,
  validateNotificationPreferenceChanges,
} from '../shared/notification-types';
import { captureOperationIssue } from '../shared/operation-issue';
import { validSettingsPaletteRequest, type CommandPaletteRequest } from '../shared/overlays';
import { pageReferences } from '../shared/page-links';
import { validateAppletSettings } from '../shared/setting-definitions';
import {
  appletSettingsPageId,
  settingsItemId,
  type SettingsPageDefinition,
} from '../shared/settings-catalog';
import type { SettingsPageAuxiliary } from '../shared/settings-page';
import { defaultTouchpadGestures, touchpadId, touchpadInputId } from '../shared/touchpad-gestures';
import { ttsServerId } from '../shared/tts';
import { updateCommands } from '../shared/update-commands';
import { validAppletRepository } from '../shared/versions';
import { repositoryPage } from '../shared/update-sources';
import type { GenerationAi } from './core-plugins/generation-ai/index';
import type { AiSettingsController } from './core-plugins/generation-ai/ai-settings';
import type { AppletCatalog } from './core/extensions/applet-catalog';
import type { AppletManagement } from './core/extensions/applet-management';
import type { AppletMcpTools } from './core-plugins/mcp-integration/applet-mcp-tools';
import type { AppletProviders } from './core/extensions/applet-providers';
import { auditCall } from './core/logging/audit-log';
import type { CommandPaletteSession } from './core/commands/command-palette';
import type { CommandSetService } from './core/commands/command-sets';
import { customCommandInputOperation } from './core/commands/custom-command-input';
import type { CustomCommandService } from './core/commands/custom-commands';
import type { DeviceSettingsStore } from './core/settings/device-settings-store';
import type { ErrorReporter } from './core/notifications/error-reporter';
import type { ExtensionManager } from './core/extensions/extensions';
import { generationJsonTransfer } from './core-plugins/generation-ai/generation-json-transfer';
import type { GenerationPreviewRequests } from './core-plugins/generation-ai/generation-preview-requests';
import type { HostModalLayer } from './core/workspace/host-modal-layer';
import type { ImageAiSettingsController } from './core-plugins/generation-ai/image-ai-settings';
import type { NotificationSpeechService } from './core/notifications/notification-speech';
import type { OperationFeedbackReporter } from './core/notifications/operation-feedback';
import type { OverlayHost } from './core/workspace/overlay-host';
import type { PageCollectionManager } from './core/extensions/page-collections';
import type { PortableUpdates } from './platform/windows/updates/portable-updates';
import { RibbonCommands } from './core/commands/ribbon-commands';
import type { SettingSoundAssets } from './core/settings/setting-sound-assets';
import { isObject } from './core/settings/settings';
import type { SettingsCommands } from './core/settings/settings-commands';
import type { SettingsInputSession } from './core/settings/settings-input-session';
import type { SettingsJsonTransferSession } from './core/settings/settings-json-transfer';
import type { SettingsPageHost } from './core/settings/settings-page-host';
import type { SettingsRecoveryUi } from './core/settings/settings-recovery';
import type { dataFolder } from './platform/startup-context';
import type { TouchpadBridgeManager } from './platform/windows/input/touchpad-bridge';
import type { TtsSettingsController } from './core-plugins/generation-ai/tts-settings';
import type { NavigationCoordinator } from './core/workspace/ui-presentation';
import type { WindowsLaunch } from './platform/windows/launch';

export interface SettingsPageActionsContext {
  dataDirectory: string;
  sharedDirectory: string;
  dataFolder: typeof dataFolder;
  kvCache: import('./core/storage/kv-cache').KvCache;
  settings: DeviceSettingsStore;
  settingsEditing: SettingsInputSession;
  settingsCommands: SettingsCommands;
  settingsRecoveryUi: SettingsRecoveryUi;
  manager: ExtensionManager;
  updater: PortableUpdates;
  appletManagement: AppletManagement;
  appletCatalog: AppletCatalog;
  appletProviders: AppletProviders;
  appletMcpTools?: AppletMcpTools;
  currentSettingsItem(): string | undefined;
  settingsPageVisible(id: string): boolean;
  pageCollections: PageCollectionManager;
  commandSets: CommandSetService;
  customCommands: CustomCommandService;
  operationFeedback: OperationFeedbackReporter;
  errors: ErrorReporter;
  navigation: NavigationCoordinator;
  launch: WindowsLaunch;
  settingSounds: SettingSoundAssets;
  imageAiSettings: ImageAiSettingsController;
  aiSettings: AiSettingsController;
  requireGenerationAi(): GenerationAi;
  ttsSettings: TtsSettingsController;
  providerSettingsRequests: Map<string, AbortController>;
  aiPreviewJobs: Set<string>;
  previewJobs: Set<string>;
  notificationPreviewJobs: Set<string>;
  startupCompleted: Promise<void>;
  isUiReady(): boolean;
  isStartupReady(): boolean;
  isQuitting(): boolean;
  getWindow(): BrowserWindow | null;
  getHostModalLayer(): HostModalLayer | undefined;
  getOverlayHost(): OverlayHost | undefined;
  getSettingsPageHost(): SettingsPageHost | undefined;
  getNotificationSpeech(): NotificationSpeechService | undefined;
  getTouchpad(): TouchpadBridgeManager | undefined;
  listFonts(): Promise<InstalledFontFamily[]>;
  getPaletteSession(): CommandPaletteSession | undefined;
  setSettingsRecording(recording: boolean): void;
  setShortcutRecording: DockApi['setShortcutRecording'];
  setSettingsPalette(requestId: string | undefined): void;
  allApplets(): ExtensionSnapshot[];
  pageAvailable?(route: string): boolean;
  settingsUiCommands(): UiCommand[];
  settingsPageAuxiliaryContent(page: SettingsPageDefinition): SettingsPageAuxiliary;
  settingsDescriptionTexts(
    page: SettingsPageDefinition,
    auxiliary: SettingsPageAuxiliary,
  ): string[];
  settingsPageStorage(page: SettingsPageDefinition): {
    signature: string;
    files: { scope: string; name: string }[];
  };
  assertSettingsWritable(): void;
  prepareSettings(value: Settings): Settings;
  commitSettings(next: Settings, revision: number): SettingsSnapshot<Settings>;
  changed(): void;
  flushSettingsInputs(): Promise<void>;
  openCommandCenter(scope: string, commandId?: string): Promise<void>;
  chooseSettingsDirectory(options?: unknown): Promise<string | null>;
  executeCommand(id: string): Promise<unknown>;
  executeHostAutomationAction(action: AutomationAction): Promise<unknown>;
  restoreSettingsBackup(scope?: 'shared' | 'device', initialize?: boolean): Promise<unknown>;
  quitHost(restart?: boolean, beforeQuit?: () => void): unknown;
  repairLaunchSettings(): Promise<unknown>;
  syncHotKeys(retry?: boolean): Promise<unknown>;
  setShortcutCapture: DockApi['setShortcutCapture'];
  openCommandPalette(request: CommandPaletteRequest): Promise<unknown>;
}

/** The management workspace exposes only installed-package actions and catalog reads. */
export function appletWorkspaceActions(
  actions: Record<string, (args: unknown[]) => Promise<unknown>>,
) {
  const allowed = [
    'manageApplet',
    'startAppletNow',
    'openAppletDestination',
    'readAppletCatalog',
    'reorderApplets',
    'prepareAppletInstall',
    'cancelAppletPackagePreview',
    'chooseAppletInstallDirectory',
    'prepareAppletUninstall',
    'discardAppletPackage',
    'applyAppletPackage',
    'appletPackageStatus',
    'checkAppletUpdates',
    'installUpdates',
  ];
  return Object.fromEntries(
    allowed.filter((name) => actions[name]).map((name) => [name, actions[name]]),
  );
}

export function buildSettingsPageActions(
  context: SettingsPageActionsContext,
  page: SettingsPageDefinition,
  editor: SettingsInputSession,
  previewRequests: GenerationPreviewRequests,
  jsonTransfer: SettingsJsonTransferSession,
  packageOwner?: symbol,
  appletWorkspace = false,
): Record<string, (args: unknown[]) => Promise<unknown>> {
  const {
    dataDirectory,
    sharedDirectory,
    dataFolder: dataFolderService,
    settings,
    settingsEditing,
    settingsCommands,
    settingsRecoveryUi,
    manager,
    updater,
    appletManagement,
    appletCatalog,
    appletProviders,
    appletMcpTools,
    pageCollections,
    commandSets,
    customCommands,
    operationFeedback,
    errors,
    navigation,
    launch,
    settingSounds,
    imageAiSettings,
    aiSettings,
    requireGenerationAi,
    ttsSettings,
    providerSettingsRequests,
    aiPreviewJobs,
    previewJobs,
    notificationPreviewJobs,
    startupCompleted,
    allApplets,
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
  } = context;
  const actions: Record<string, (args: unknown[]) => Promise<unknown>> = {};
  const openGenerationAi = async () =>
    navigation.openManagementCenter({ view: 'core-plugins', pluginId: 'generation-ai' });
  if (page.kind === 'applet' && page.owner) {
    const pageOwner = page.owner;
    actions.providerRecovery = async ([action, inputId]) => {
      if (
        editor.metadata().pageId !== page.id ||
        !manager.items.get(pageOwner)?.manifest.capabilities?.includes('providers')
      )
        throw Error(hostText('settings.index.invalidAction'));
      if (action === 'list') return appletProviders.jobs.list(pageOwner);
      if (typeof inputId !== 'string') throw Error(hostText('settings.index.invalidAction'));
      const owner = pageOwner;
      const jobId = inputId;
      if (action === 'get') return (await appletProviders.jobs.result(owner, jobId)) ?? null;
      if (action === 'retry') {
        await appletProviders.jobs.retry(owner, jobId);
        return null;
      }
      if (action === 'delete') {
        appletProviders.jobs.retire(owner, jobId);
        return null;
      }
      if (action === 'export') {
        const result = await appletProviders.jobs.result(owner, jobId);
        if (result === undefined) throw Error(hostText('services.providers.resultNotSaved'));
        const selection = await dialog.showSaveDialog({
          title: hostText('services.providers.export'),
          defaultPath: jobId + '.json',
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (selection.canceled || !selection.filePath) return { saved: false };
        const text = JSON.stringify(result, null, 2);
        fs.writeFileSync(selection.filePath, text, 'utf8');
        if (fs.readFileSync(selection.filePath, 'utf8') !== text)
          throw Error(hostText('services.providers.resultNotSaved'));
        appletProviders.jobs.confirmExport(owner, jobId);
        operationFeedback.report(
          owner,
          hostText('services.providers.recovery'),
          hostText('services.providers.exported'),
        );
        return { saved: true };
      }
      throw Error(hostText('settings.index.invalidAction'));
    };
  }
  if (page.kind === 'applet' && page.owner) {
    const owner = page.owner;
    actions.providerCancel = async ([providerId]) => {
      const key = owner + '/' + String(providerId);
      providerSettingsRequests.get(key)?.abort();
      providerSettingsRequests.delete(key);
      return null;
    };
    actions.providerAction = async ([providerId, action, params]) => {
      if (typeof providerId !== 'string' || typeof action !== 'string' || !isObject(params))
        throw Error(hostText('settings.index.invalidAction'));
      const e = manager.items.get(owner);
      const source = editor.metadata();
      if (
        !e?.manifest.settingsProviders?.some((p) => p.id === providerId) ||
        source.pageId !== page.id
      )
        throw Error(hostText('settings.index.noApplet'));
      const generation = e.runtimeSession;
      const key = owner + '/' + providerId;
      const controller = new AbortController();
      providerSettingsRequests.get(key)?.abort();
      providerSettingsRequests.set(key, controller);
      const current = () =>
        !context.isQuitting() &&
        editor.metadata().sessionId === source.sessionId &&
        editor.metadata().pageId === page.id &&
        e.runtimeSession === generation;
      try {
        if (action === 'command.triggers') {
          const command = manager
            .commandCatalog(e)
            .find(
              (c) => c.collection?.providerId === providerId && c.collection.rowId === params.rowId,
            );
          if (!command) throw Error(hostText('settings.index.invalidAction'));
          await openCommandCenter('all', command.id);
          return { value: null };
        }
        const result = await appletProviders.settingsAction(
          owner,
          providerId,
          action,
          params,
          current,
          controller.signal,
        );
        if (isObject(result) && typeof result.feedback === 'string')
          operationFeedback.report(
            owner,
            e.manifest.displayName ?? e.manifest.name,
            result.feedback,
          );
        return result;
      } finally {
        if (providerSettingsRequests.get(key) === controller) providerSettingsRequests.delete(key);
      }
    };
  }
  if (page.id === 'appearance') {
    actions.listFonts = () => context.listFonts();
    actions.openThemeDirectory = async () => {
      await fs.promises.mkdir(themesDirectory, { recursive: true }).catch(() => {
        throw Error(hostText('appearance.theme.openFailed'));
      });
      if (await shell.openPath(themesDirectory))
        throw Error(hostText('appearance.theme.openFailed'));
    };
  }
  if (page.id === 'about') actions.openCommandCenter = () => openCommandCenter('all');
  actions.openPageLink = async ([target, currentSource]) => {
    if (!validPageLinkTarget(target)) throw Error(hostText('settings.index.invalidAction'));
    if (context.getHostModalLayer()?.isActive || context.getOverlayHost()?.active)
      throw Error(hostText('pages.link.dialogActive'));
    const source = editor.metadata();
    const sourceNavigation = navigation.state.request;
    await flushSettingsInputs();
    if (context.getHostModalLayer()?.isActive || context.getOverlayHost()?.active)
      throw Error(hostText('pages.link.dialogActive'));
    const current = editor.metadata();
    if (
      typeof currentSource !== 'function' ||
      !currentSource() ||
      navigation.state.request !== sourceNavigation ||
      current.sessionId !== source.sessionId ||
      current.pageId !== page.id ||
      current.pending
    )
      throw Error(hostText('settings.runtime.invalidInput'));
    const key = pageLinkKey(target);
    const latest = editor.page(page.id);
    const links = pageLinkIds(
      settingsDescriptionTexts(latest, settingsPageAuxiliaryContent(latest)),
    );
    const reference = () =>
      pageReferences(allApplets(), settings.value, context.pageAvailable, context.settingsPageVisible).get(key);
    const destination = reference();
    if (!links.has(key) || !destination?.available) throw Error(hostText('pages.link.changed'));
    const available = () => {
      const current = reference();
      return (
        current?.available === true &&
        current.settingItem?.itemKey === destination.settingItem?.itemKey
      );
    };
    if (target.kind === 'setting') {
      const item = destination.settingItem;
      await navigation.selectSettings(
        item?.pageId ?? target.id,
        item ? { itemId: settingsItemId(item.pageId, item.itemKey) } : undefined,
        available,
      );
    } else if (target.id === 'settings') await navigation.selectSettings(current.pageId);
    else await navigation.openPage(target.id, available);
  };
  const appletPage = page.kind === 'applet' && !page.collection;
  if (appletWorkspace || appletPage) {
    const owner = appletPage ? page.owner : undefined;
    const target = (id: unknown) => {
      const found = managedApplets(allApplets()).find((a) => a.id === id);
      if (!found || (appletPage && id !== owner))
        throw Error(hostText('settings.index.missingApplet'));
      return found;
    };
    actions.manageApplet = async ([id, operation]) => {
      target(id);
      assertSettingsWritable();
      if (updater.state.busy) throw Error(hostText('settings.index.packageBusy'));
      if (!['enable', 'disable', 'restart'].includes(operation as string))
        throw Error(hostText('settings.index.invalidAction'));
      return appletManagement.run(id as string, operation as 'enable' | 'disable' | 'restart');
    };
    actions.startAppletNow = async ([id]) => {
      target(id);
      assertSettingsWritable();
      if (updater.state.busy) throw Error(hostText('settings.index.packageBusy'));
      return appletManagement.start(id as string);
    };
    actions.openAppletDestination = async ([id, destination]) => {
      const a = target(id);
      const destinations = appletPage
        ? ['command-triggers', 'command-center']
        : ['settings', 'command-triggers', 'command-center', 'shortcuts', 'gestures', 'logs'];
      if (!destinations.includes(destination as string))
        throw Error(hostText('settings.index.invalidDestination'));
      await flushSettingsInputs();
      target(id);
      if (destination === 'logs') {
        await navigation.openManagementCenter({ view: 'logs', source: a.id });
      } else if (destination === 'settings') {
        await navigation.selectSettings(appletSettingsPageId(a.id));
      } else {
        await openCommandCenter(`applet:${a.id}`);
      }
    };
    actions.prepareAppletUninstall = async ([id]) => {
      const a = target(id);
      const plan = await updater.prepareAppletUninstall(a.id, packageOwner);
      return {
        ...plan,
        collectionPageCount: allApplets().filter((p) => p.collection?.owner === a.id).length,
      };
    };
    actions.discardAppletPackage = async ([id]) =>
      updater.discardPackagePlan(id, owner, packageOwner);
    actions.applyAppletPackage = async ([id]) => {
      try {
        await flushSettingsInputs();
        return await updater.applyAppletPackage(id, owner, packageOwner);
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    };
    actions.appletPackageStatus = async ([id]) => updater.packageStatus(id);
  }
  if (appletWorkspace) {
    actions.readAppletCatalog = async () => appletCatalog.snapshot(managedApplets(allApplets()));
    actions.reorderApplets = async ([ordered, original]) => {
      assertSettingsWritable();
      const value = settings.value;
      const appletOrder = reorderManagedApplets(allApplets(), value.appletOrder, ordered, original);
      return settings.save({ ...value, appletOrder }, settings.revision);
    };
    actions.prepareAppletInstall = async ([url]): Promise<AppletPackagePreviewResult> => {
      try {
        const plan = await updater.prepareAppletInstall(url, packageOwner);
        if (!plan) return { cancelled: true };
        return {
          ...plan,
          updateSource: settings.value.extensions[plan.id]?.updateSource ?? plan.updateSource,
        };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    };
    actions.cancelAppletPackagePreview = async () => updater.cancelPackagePreview(packageOwner);
    actions.chooseAppletInstallDirectory = async () => {
      try {
        const result = await dialog.showOpenDialog(context.getWindow()!, {
          title: hostText('settings.index.selectAppletFolder'),
          properties: ['openDirectory'],
        });
        return { path: result.canceled ? null : (result.filePaths[0] ?? null) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    };
  }
  actions.openCommandAssignments = async ([id]) => {
    if (typeof id !== 'string' || !settingsUiCommands().some((row) => row.id === id && !row.hidden))
      throw Error(hostText('commands.link.missing'));
    await openCommandCenter('all', id);
  };
  actions.openAssignments = async ([id]) => {
    if (id === 'custom-commands') {
      await navigation.selectSettings(id);
      return;
    }
    if (id !== 'command-triggers' && !isCommandTriggerKind(id))
      throw Error(hostText('settings.index.invalidDestination'));
    await navigation.selectSettings(id, { itemId: settingsItemId(id, 'bindings') });
  };
  if (page.id === 'custom-commands')
    actions.updateCustomCommands = async ([args]) => {
      assertSettingsWritable();
      return customCommandInputOperation(args, () => customCommands.update(args));
    };
  if (page.assignmentWorkspace) {
    actions.previewAssignmentReset = async ([scope, revision]) => {
      if ((scope !== 'page' && !isCommandTriggerKind(scope)) || typeof revision !== 'number')
        throw Error(hostText('settings.inputError.confirmationChanged'));
      return settings.previewGestureReset(scope, revision);
    };
    actions.reloadCommandSets = async () => commandSets.reload();
    actions.openCommandSetSource = async ([id]) => {
      try {
        await commandSets.openSource(id, (file) => shell.openPath(file));
      } catch {
        const message = hostText('commandSets.openFailed');
        errors.report({
          eventId: randomUUID(),
          source: 'command-sets',
          title: hostText('commandSets.title'),
          code: 'COMMAND_SET_OPEN_FAILED',
          message,
        });
        throw Error(message);
      }
    };
  }
  if ((page.kind === 'applet' && !page.collection) || canSwitchHostPageSettings(page.id))
    actions['set-local-settings'] = async ([
      enabled,
      revision,
      disposition = 'keep',
      expectedScope,
    ]) => {
      assertSettingsWritable();
      if (
        typeof enabled !== 'boolean' ||
        typeof revision !== 'number' ||
        !['keep', 'share', 'clear'].includes(String(disposition))
      )
        throw Error(hostText('settings.index.invalidSettingsAction'));
      if (expectedScope !== undefined && expectedScope !== settingsPageStorage(page).signature)
        throw Error(hostText('settings.index.storageChanged'));
      const validate = (value: Settings) => {
        validateNotificationPreferenceChanges(
          value,
          settings.value,
          notificationCatalog(allApplets()),
        );
        pageCollections.validate(value);
        validateAppletSettings(value, manager.snapshot());
      };
      if (isHostPageSettingsId(page.id))
        settings.setHostPageLocalSettings(
          page.id,
          enabled,
          revision,
          validate,
          disposition as 'keep' | 'share' | 'clear',
          allApplets(),
        );
      else
        settings.setLocalSettings(
          page.owner!,
          enabled,
          revision,
          validate,
          disposition as 'keep' | 'share' | 'clear',
        );
      return { storage: enabled ? 'device' : 'shared', revision: settings.revision };
    };
  if (page.id === 'extension-enablement')
    actions.setExtensionEnablementScope = async ([kind, scope, revision, initialize]) => {
      assertSettingsWritable();
      settings.setExtensionEnablementScope(kind, scope, revision, initialize);
    };
  if (page.id === 'ribbon')
    actions.editRibbon = async ([operation, before]) => {
      const commands = new RibbonCommands({
        settings,
        settingsCommands,
        ribbonApplets: allApplets,
        save: (value, revision) => commitSettings(prepareSettings(value), revision),
      });
      if (!isDeepStrictEqual(commands.get().layout, before))
        throw Error(hostText('settings.index.ribbonChanged'));
      return commands.execute({
        operations: [operation],
        expectedRevision: settingsCommands.revision(),
      });
    };
  if (page.kind === 'applet')
    actions.replaceAppletList = async ([key, value, before]) =>
      captureOperationIssue(async () => {
        const owner = manager.items.get(page.owner!);
        if (!owner) throw Error(hostText('settings.index.noApplet'));
        return settingsCommands.replaceOwnList(owner.manifest, key, value, before, true);
      });
  if (page.kind === 'applet')
    actions.openAppletListItem = async ([key, id]) => {
      const item = pageCollections
        .entries()
        .find(
          (entry) =>
            entry.binding.owner === page.owner && entry.binding.key === key && entry.item.id === id,
        );
      if (!item) throw Error(hostText('settings.index.noPage'));
      return pageCollections.open(item);
    };
  const string = (v: unknown) => {
    if (typeof v !== 'string') throw Error(hostText('settings.index.invalidInput'));
    return v;
  };
  if (page.json)
    actions['open-settings'] = async ([scope, revision]) => {
      if (typeof revision !== 'number') throw Error(hostText('settings.index.refreshStorage'));
      settings.assertRevision(revision);
      const target = settingsPageStorage(page).files.find((file) => file.scope === scope);
      if (!target) throw Error(hostText('settings.index.wrongStorage'));
      const file =
        target.scope === 'local'
          ? path.join(dataDirectory, target.name)
          : settings.targetFile(target.scope as 'shared' | 'device');
      if (!fs.existsSync(file)) throw Error(hostText('settings.index.missingFile'));
      const error = await shell.openPath(file);
      if (error) throw Error(error);
    };
  const generationTransfer =
    page.kind === 'host' &&
    page.json &&
    generationJsonTransfer(page.id, (server) => ttsSettings.hasSavedKey(server));
  if (generationTransfer) {
    Object.assign(actions, jsonTransfer.actions(page, generationTransfer));
    actions.generationCopyServerId = async ([id]) => {
      if (!ttsServerId(id)) throw Error(hostText('settings.index.invalidAction'));
      try {
        clipboard.writeText(id);
      } catch {
        throw Error(hostText('settings.generation.serverIdCopyFailed'));
      }
    };
  }
  if (page.id === 'image-ai') {
    actions.imageAiPreview = async ([id, server, prompt]) =>
      requireGenerationAi().imagePreview.generate(
        string(id),
        string(server),
        string(prompt),
        previewRequests.begin('image-ai'),
      );
    actions.imageAiCancelPreview = async ([id]) => requireGenerationAi().imagePreview.cancel(string(id));
    actions.imageAiSaveConnection = async ([draft, original, key, keyRevision, copySource]) => {
      assertSettingsWritable();
      await imageAiSettings.save(draft, original, key, keyRevision, copySource);
    };
    actions.imageAiDeleteConnection = async ([original, keyRevision]) => {
      assertSettingsWritable();
      await imageAiSettings.remove(original, keyRevision);
    };
    actions.imageAiOrderConnections = async ([original, ordered]) => {
      assertSettingsWritable();
      imageAiSettings.reorder(original, ordered);
    };
  }
  if (page.id === 'ai') {
    actions.aiSaveConnection = async ([draft, original, key, keyRevision, copySource]) => {
      assertSettingsWritable();
      return aiSettings.save(draft, original, key, keyRevision, copySource);
    };
    actions.aiDeleteConnection = async ([original, keyRevision]) => {
      assertSettingsWritable();
      return aiSettings.remove(original, keyRevision);
    };
    actions.aiOrderConnections = async ([original, ordered]) => {
      assertSettingsWritable();
      return aiSettings.reorder(original, ordered);
    };
    actions.aiDraftModels = async ([draft, key, requestId, copySource]) => {
      requireGenerationAi();
      return aiSettings.models(draft, key, requestId, copySource);
    };
    actions.aiCancelModels = async ([requestId]) => aiSettings.cancelModels(requestId);
    actions.aiPreview = async ([input]) => {
      const job = await requireGenerationAi().ai.generate('host', input, previewRequests.begin('ai'));
      aiPreviewJobs.add(job.jobId);
      changed();
      return job;
    };
    actions.aiCancel = async ([id]) => {
      const job = requireGenerationAi().ai.cancel('host', id);
      changed();
      return job;
    };
  }
  if (page.id === 'tts') {
    actions.ttsSaveConnection = async ([draft, original, key, keyRevision, copySource]) => {
      assertSettingsWritable();
      await ttsSettings.save(draft, original, key, keyRevision, copySource);
      if (key != null)
        operationFeedback.report(
          'tts',
          hostText('settings.index.ttsSettings'),
          key ? hostText('settings.index.keySaved') : hostText('settings.index.keyDeleted'),
        );
    };
    actions.ttsDeleteConnection = async ([original, keyRevision, replacement, originalDefault]) => {
      assertSettingsWritable();
      await ttsSettings.remove(original, keyRevision, replacement, originalDefault);
    };
    actions.ttsOrderConnections = async ([original, ordered]) => {
      assertSettingsWritable();
      ttsSettings.reorder(original, ordered);
    };
    actions.ttsDraftModels = async ([draft, key, copySource]) =>
      requireGenerationAi().tts.models('host', await ttsSettings.draftConfiguration(draft, key, copySource));
    actions.ttsDraftVoices = async ([draft, key, copySource]) =>
      requireGenerationAi().tts.voices('host', await ttsSettings.draftConfiguration(draft, key, copySource));
    actions.ttsVoices = async ([id]) =>
      requireGenerationAi().tts.voices('host', await ttsSettings.configuration(id as string | undefined));
    actions.ttsModels = async ([id]) =>
      requireGenerationAi().tts.models('host', await ttsSettings.configuration(id as string | undefined));
    actions.ttsPreview = async ([text, requestId, id, instructions]) => {
      const job = await requireGenerationAi().tts.speak(
        'host',
        { text, requestId, ...(instructions === undefined ? {} : { instructions }) },
        {
          configuration: await ttsSettings.configuration(id as string | undefined),
          observeRequest: previewRequests.begin('tts'),
        },
      );
      previewJobs.add(job.jobId as string);
      while (previewJobs.size > 512) previewJobs.delete(previewJobs.values().next().value!);
      operationFeedback.report(
        'tts',
        hostText('settings.index.tts'),
        hostText('settings.index.speechAccepted'),
      );
      return job;
    };
    actions.ttsStop = async () => {
      context.getNotificationSpeech()?.stopAll();
      await requireGenerationAi().tts.stopAll();
      operationFeedback.report(
        'tts',
        hostText('settings.index.tts'),
        hostText('settings.index.speechStopped'),
      );
    };
  }
  if (page.id === 'notifications') {
    actions.openGenerationAi = openGenerationAi;
    actions.notificationSoundSelect = async () => {
      assertSettingsWritable();
      settingSounds.preview.stop('notification-settings');
      const original = settings.value.notificationPreferences?.sound;
      const scope = settings.settingScope(['notificationPreferences']);
      const source = navigation.state.request;
      const live = () =>
        !context.isQuitting() &&
        context.getSettingsPageHost()?.isOpen() === true &&
        settingsEditing.metadata().pageId === 'notifications' &&
        navigation.state.request === source;
      const selection = await settingSounds.pick(original?.file, live);
      if (!live() || !selection) return;
      if (
        scope !== settings.settingScope(['notificationPreferences']) ||
        JSON.stringify(original) !== JSON.stringify(settings.value.notificationPreferences?.sound)
      )
        throw Error(hostText('settings.notificationSettings.soundConflict'));
      assertSettingsWritable();
      commitSettings(
        prepareSettings({
          ...settings.value,
          notificationPreferences: {
            ...settings.value.notificationPreferences,
            overrides: settings.value.notificationPreferences?.overrides ?? [],
            sound: selection,
          },
        }),
        settings.revision,
      );
    };
    actions.notificationSoundPreview = async () => {
      const sound = settings.value.notificationPreferences?.sound;
      if (sound)
        await settingSounds.preview.play(
          { file: sound.file.slice('@library/'.length) },
          'notification-settings',
          undefined,
          'notification',
        );
    };
    actions.notificationSoundStop = async () => settingSounds.preview.stop('notification-settings');
    actions.notificationOpenWindows = async () => shell.openExternal('ms-settings:notifications');
    actions.notificationSavePreference = async ([type, original, draft]) => {
      assertSettingsWritable();
      const next = replaceNotificationPreference(
        settings.value,
        notificationCatalog(allApplets()),
        type,
        original,
        draft,
      );
      if (next !== settings.value) commitSettings(prepareSettings(next), settings.revision);
    };
    actions.notificationPreview = async ([requestId]) => {
      if (
        [...notificationPreviewJobs].some((id) => {
          try {
            return ['queued', 'generating', 'waitingPlayback', 'playing'].includes(
              requireGenerationAi().tts.get('notification-preview', id).state,
            );
          } catch {
            return false;
          }
        })
      )
        throw Error(hostText('settings.index.previewRunning'));
      const job = await requireGenerationAi().tts.speak('notification-preview', {
        text: hostText('settings.index.notificationPreview'),
        ...resolveNotificationSpeech(settings.value),
        requestId,
      });
      notificationPreviewJobs.add(job.jobId as string);
      while (notificationPreviewJobs.size > 512)
        notificationPreviewJobs.delete(notificationPreviewJobs.values().next().value!);
      return job;
    };
    actions.notificationPreviewStop = async () => {
      for (const id of notificationPreviewJobs) {
        try {
          await requireGenerationAi().tts.stop('notification-preview', id);
        } catch {}
      }
    };
  }
  if (page.id === 'general') {
    actions.cacheSize = async () => {
      try {
        return await context.kvCache.size();
      } catch (error) {
        context.kvCache.failure('size', error);
        return null;
      }
    };
    actions.clearCache = async () => {
      try {
        await context.kvCache.clear();
      } catch (error) {
        context.kvCache.failure('clear', error);
        throw Error(hostText('cache.clearFailed'));
      }
      operationFeedback.report('storage', hostText('cache.section'), hostText('cache.cleared'));
    };
  }
  if (page.id === 'about') {
    actions.prepareDataFolder = async ([mode]) => {
      if (mode === 'portable' || (mode === 'roaming' && process.platform === 'win32')) return dataFolderService.prepare({ mode });
      if (mode !== 'custom') throw Error(hostText('dataFolder.changed'));
      const picked = await dialog.showOpenDialog({
        title: hostText('dataFolder.choose'),
        defaultPath: sharedDirectory,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      return dataFolderService.prepare({ mode, path: picked.filePaths[0] });
    };
    actions.switchDataFolder = async ([id, handling]) => {
      if (handling !== undefined && handling !== 'use' && handling !== 'overwrite')
        throw Error(hostText('dataFolder.changed'));
      const originals =
        handling === 'overwrite' ? await dataFolderService.prepareOverwrite(id) : undefined;
      return quitHost(true, () => dataFolderService.schedule(id, originals));
    };
    actions.initializeScopedSettings = async ([scope]) => {
      if (scope !== 'shared' && scope !== 'device')
        throw Error(hostText('settings.index.invalidRecovery'));
      await restoreSettingsBackup(scope, true);
      return null;
    };
    actions.restoreScopedSettings = async ([scope]) => {
      if (scope !== 'shared' && scope !== 'device')
        throw Error(hostText('settings.index.invalidRecovery'));
      await restoreSettingsBackup(scope);
      return null;
    };
    actions.restart = async () => {
      quitHost(true);
    };
    actions.recoverLaunchSettings = repairLaunchSettings;
    actions.restoreSettingsBackup = async () => {
      await restoreSettingsBackup();
      return null;
    };
    actions.openSettingsDirectory = settingsRecoveryUi.openDirectory;
    actions.refreshLaunchState = async () => {
      const result = await launch.refresh();
      if (
        !launch.needsRepair(settings.value.host) &&
        (!settings.value.host.runAsAdministrator || result.operationsRunning)
      )
        settings.health.clear('launch');
      changed();
      return result;
    };
    actions.configureAdministratorOperations = repairLaunchSettings;
  }
  if (
    [
      'shortcuts',
      'gestures',
      'touchpad-gestures',
      'ai',
      'ribbon',
      'custom-commands',
      'applets',
    ].includes(page.id) ||
    page.json ||
    page.kind === 'applet'
  ) {
    actions.setShortcutRecording = async ([value]) => {
      if (typeof value !== 'boolean') throw Error(hostText('settings.index.invalidInputState'));
      context.setSettingsRecording(value);
      await context.setShortcutRecording(value);
    };
    actions.setShortcutCapture = async ([value]) => {
      context.setSettingsRecording(true);
      return setShortcutCapture(value as Parameters<typeof setShortcutCapture>[0]);
    };
    if (['shortcuts', 'gestures', 'touchpad-gestures', 'command-triggers'].includes(page.id))
      actions.retryGlobalHotKeys = async () => syncHotKeys(true);
  }
  if (
    [
      'shortcuts',
      'gestures',
      'tray',
      'ribbon',
      'touchpad-gestures',
      'command-triggers',
      'custom-commands',
    ].includes(page.id) ||
    commandTextIds(settingsDescriptionTexts(page, settingsPageAuxiliaryContent(page))).size > 0 ||
    page.kind === 'applet' ||
    page.items.some(
      (item) =>
        item.description.includes('[command:') ||
        item.definition?.description?.includes('[command:'),
    )
  ) {
    actions.openCommandPalette = async ([request]) => {
      const value = request as CommandPaletteRequest;
      if (!validSettingsPaletteRequest(value))
        throw Error(hostText('settings.index.commandLinkOnly'));
      context.setSettingsPalette(value.requestId);
      return openCommandPalette(value);
    };
    actions.cancelCommandPalette = async ([id]) => {
      const paletteSession = context.getPaletteSession();
      if (paletteSession && paletteSession.request.requestId === id)
        paletteSession.cancel('owner-disposed');
    };
  }
  if (page.id === 'touchpad-gestures') {
    actions['touchpad.openWindows'] = async () =>
      shell.openExternal('ms-settings:devices-touchpad');
    actions['touchpad.reconnect'] = async ([id]) =>
      context.getTouchpad()?.connect([touchpadInputId(id)]);
    actions['touchpad.restore'] = async ([id]) =>
      context.getTouchpad()?.restore([touchpadInputId(id)]);
    actions['touchpad.ignore'] = async ([id]) => {
      touchpadInputId(id);
      await context.getTouchpad()?.reconcile();
    };
    actions['touchpad.clear'] = async ([id]) => {
      const gesture = touchpadId(id);
      const value = settings.value.touchpadGestures ?? defaultTouchpadGestures();
      commitSettings(
        {
          ...settings.value,
          touchpadGestures: {
            ...value,
            bindings: value.bindings.filter((row) => row.gesture !== gesture),
          },
        },
        settings.revision,
      );
    };
  }
  if (
    page.id === 'about' ||
    appletWorkspace ||
    (page.kind === 'applet' && !page.collection)
  ) {
    const target = (value: unknown, groups = false) => {
      if (page.kind === 'applet') {
        if (value !== page.owner) throw Error(hostText('settings.index.invalidUpdateTarget'));
        return page.owner;
      }
      if (value === undefined) return undefined;
      const id = string(value);
      if (
        !allApplets().some((a) => a.id === id) &&
        !(groups && ['all', 'host', 'applets'].includes(id))
      )
        throw Error(hostText('settings.index.invalidUpdateTarget'));
      return id;
    };
    actions.checkUpdates = async ([id]) => {
      const selected = target(id);
      await updater.check([selected ?? 'host']);
      return updater.state.results.find((r) => r.id === (selected ?? 'host'));
    };
    if (page.kind !== 'applet')
      actions.checkAllUpdates = async () => executeCommand('appdock.updates.check');
    if (page.id === 'about')
      actions.checkHostOnAboutOpen = async () => updater.checkHostOnAboutOpen();
    if (page.id === 'about') {
      for (const command of updateCommands)
        actions[`settingAction:${command.id}`] = async () => executeCommand(command.id);
      for (const id of ['appdock.restart', 'appdock.quit'])
        actions[`settingAction:${id}`] = async () => executeCommand(id);
    }
    if (appletWorkspace)
      actions.checkAppletUpdates = async () =>
        updater.check(managedApplets(allApplets()).map((a) => a.id));
    if (page.kind !== 'applet') actions.cancelUpdates = async () => updater.cancel();
    actions.installUpdates = async ([id]) => {
      const scope = target(id, true)!;
      if (
        appletWorkspace &&
        (!managedApplets(allApplets()).some((a) => a.id === scope) ||
          !updater.canManageApplet(scope))
      )
        throw Error(hostText('settings.index.invalidUpdateTarget'));
      return scope === 'all' || scope === 'host'
        ? executeCommand(
            scope === 'all' ? 'appdock.updates.installAll' : 'appdock.updates.installHost',
          )
        : updater.install(scope);
    };
    actions.openReleases = async ([id]) => {
      const selected = target(id);
      const url = updater.state.results.find((r) => r.id === (selected ?? 'host'))?.releaseUrl;
      if (!url || !/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+\/releases$/.test(url))
        throw Error(hostText('settings.index.invalidUpdateSource'));
      await shell.openExternal(url);
    };
    if (page.kind === 'applet')
      actions.openAppletRepository = async ([id]) => {
        const selected = target(id);
        const repository = allApplets().find((applet) => applet.id === selected)?.updateRepository;
        if (!validAppletRepository(repository))
          throw Error(hostText('settings.index.invalidUpdateSource'));
        await shell.openExternal(repositoryPage(repository));
      };
  }
  if (['mcp-tools', 'ai-tools', 'mcp-server'].includes(page.id)) {
    actions.automation = async ([action]) => {
      const value = action as AutomationAction;
      const clientIntegration = page.id === 'ai-tools';
      const receiver = clientIntegration ? aiToolForItem(context.currentSettingsItem()) : 'mcp';
      const permitted =
        page.id === 'mcp-tools'
          ? ['status', 'setModule']
          : [
              'status',
              'configure',
              'test',
              'rotateToken',
              'retryStart',
              ...(clientIntegration
                ? ['register', 'unregister', 'selectConfig', 'selectName']
                : [
                    'setAuthentication',
                    'setConnectionScope',
                    'setNetworkHostnames',
                    'copyToken',
                    'copyEndpoint',
                  ]),
            ];
      if (!value || !permitted.includes(value.kind) ||
          (clientIntegration && value.kind !== 'status' && (!('receiver' in value) || value.receiver !== receiver)))
        throw Error(hostText('settings.index.actionUnavailable'));
      return executeHostAutomationAction({
        ...value,
        receiver,
      } as AutomationAction);
    };
  }
  if (page.kind === 'applet') {
    const a = allApplets().find((item) => item.id === page.owner);
    if (a?.requiredCorePluginStates?.length)
      actions.openRequiredCorePlugin = async ([id]) => {
        const required = a.requiredCorePluginStates?.find((plugin) => plugin.id === id);
        if (!required) throw Error(hostText('settings.index.actionUnavailable'));
        await navigation.openManagementCenter({ view: 'core-plugins', pluginId: required.id });
      };
    if (a?.mcpToolModules?.some((module) => module.apiProfile === 'speech'))
      actions.openGenerationAi = openGenerationAi;
    if (a?.mcpToolModules?.length) {
      actions.openMcpIntegration = async () =>
        navigation.openManagementCenter({ view: 'core-plugins', pluginId: 'mcp-integration' });
      actions.automation = async ([input]) => {
        const action = input as AutomationAction;
        if (!appletMcpTools || !action || action.kind !== 'setModule' || typeof action.enabled !== 'boolean')
          throw Error(hostText('settings.index.actionUnavailable'));
        appletMcpTools.assertSettingOwner(page.owner!, action.moduleId);
        await executeHostAutomationAction(action);
        return { accepted: true };
      };
    }
    for (const item of a?.settingActions ?? [])
      if (
        a?.enabled &&
        a.state === 'running' &&
        a.commands.some((c) => c.id === item.command && c.available)
      )
        actions[`settingAction:${item.command}`] = async () => {
          const current = allApplets().find((entry) => entry.id === page.owner);
          if (
            !current?.settingActions?.some((s) => s.command === item.command) ||
            !current.commands.some((c) => c.id === item.command && c.available)
          )
            throw Error(hostText('settings.index.operationUnavailable'));
          return executeCommand(item.command);
        };
    if (
      a?.settings?.some(
        (s) =>
          (s.type === 'string' && s.format === 'directory') ||
          (s.type === 'object-list' && s.fields?.some((f) => f.format === 'directory')),
      )
    )
      actions.chooseDirectory = ([options]) => chooseSettingsDirectory(options);
  }
  const informationActions = [
    'openRequiredCorePlugin',
    'openPageLink',
    'openAppletDestination',
    'openAppletRepository',
    'prepareAppletUninstall',
    'discardAppletPackage',
    'applyAppletPackage',
    'appletPackageStatus',
    'checkUpdates',
    'installUpdates',
    'openReleases',
  ];
  return Object.fromEntries(
    Object.entries(actions).filter(([key]) => !page.informationOnly || informationActions.includes(key)).map(([key, run]) => [
      key,
      async (args: unknown[]) => {
        if (context.isUiReady() && !context.isStartupReady() && !context.isQuitting())
          await startupCompleted;
        if (!context.isStartupReady() || context.isQuitting())
          throw Error(hostText('settings.index.preparing'));
        return auditCall(
          {
            source: 'settings',
            name: `settings.action.${key}`,
            metadataOnly: true,
            actor: { kind: 'host-ui', name: 'AppDock', identitySource: 'host-observed' },
          },
          () => run(args),
        );
      },
    ]),
  );
}
