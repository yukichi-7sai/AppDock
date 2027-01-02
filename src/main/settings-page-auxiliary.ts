import { app } from 'electron';
import type { ExtensionSnapshot, Settings } from '../shared/contracts';
import type { UiCommand } from '../shared/commands';
import type { SettingsPageDefinition } from '../shared/settings-catalog';
import type { SettingsPageAuxiliary } from '../shared/settings-page';
import { managedApplets } from '../shared/applet-management';
import { orderApplets } from '../shared/applet-order';
import type { commandTriggerEnablement } from '../shared/command-triggers';
import { inheritedTriggerExecutionMode } from '../shared/trigger-stacks';
import { hostText } from '../shared/i18n';
import { notificationCatalog } from '../shared/notification-types';
import { startPageOptions } from '../shared/start-page';
import { defaultTouchpadGestures, touchpadTriggerEnablement } from '../shared/touchpad-gestures';
import { speechGenerationReady } from '../shared/tts';
import type { AiSecrets } from './core/security/ai-secrets';
import type { AiService } from './core-plugins/generation-ai/ai-service';
import type { AppletCatalog } from './core/extensions/applet-catalog';
import type { AutomationService } from './core-plugins/mcp-integration/automation';
import type { CommandSetService } from './core/commands/command-sets';
import type { CustomCommandService } from './core/commands/custom-commands';
import type { DeviceSettingsStore } from './core/settings/device-settings-store';
import type { ExtensionManager } from './core/extensions/extensions';
import type { GraphicsDiagnosticsService } from './platform/electron/graphics';
import type { hostStartupTiming } from './core/logging/host-startup-timing';
import type { McpToolModuleRegistry } from './core-plugins/mcp-integration/mcp-tool-modules';
import type { PortableUpdates } from './platform/windows/updates/portable-updates';
import type { SettingSoundAssets } from './core/settings/setting-sound-assets';
import type { SettingsCommands } from './core/settings/settings-commands';
import type { TouchpadBridgeManager } from './platform/windows/input/touchpad-bridge';
import type { TtsSecrets } from './core/security/tts-secrets';
import type { TtsService } from './core-plugins/generation-ai/tts-service';
import type { WindowsLaunch } from './platform/windows/launch';

export interface SettingsPageAuxiliaryContext {
  settings: DeviceSettingsStore;
  manager: ExtensionManager;
  updater: PortableUpdates;
  appletCatalog: AppletCatalog;
  mcpToolModules?: McpToolModuleRegistry;
  generationAiNotice(): SettingsPageAuxiliary['generationAiNotice'];
  mcpIntegrationNotice(): SettingsPageAuxiliary['mcpIntegrationNotice'];
  commandSets: CommandSetService;
  customCommands: CustomCommandService;
  settingsCommands: SettingsCommands;
  settingSounds: SettingSoundAssets;
  tts?: TtsService;
  ttsSecrets: TtsSecrets;
  ai?: AiService;
  aiSecrets: AiSecrets;
  imageAiSecrets: AiSecrets;
  graphicsDiagnostics: GraphicsDiagnosticsService;
  launch: WindowsLaunch;
  hostStartupTiming: typeof hostStartupTiming;
  notificationPreviewJobs: Set<string>;
  previewJobs: Set<string>;
  aiPreviewJobs: Set<string>;
  getAutomation(): AutomationService | undefined;
  gestureEnablement(): ReturnType<typeof commandTriggerEnablement>;
  getTouchpad(): TouchpadBridgeManager | undefined;
  allApplets(): ExtensionSnapshot[];
  pageAvailable?(route: string): boolean;
  settingsUiCommands(): UiCommand[];
  ribbonUiCommands(): UiCommand[];
  settingsCommandAssignments(): SettingsPageAuxiliary['commandAssignments'];
  settingsAppletAssignments(): NonNullable<
    SettingsPageAuxiliary['appletManagement']
  >['assignments'];
  visibleHotKeyStatuses(): SettingsPageAuxiliary['statuses'];
  settingsRestartRequired(): boolean;
  settingsRestartReason(): string;
  settingsOperationBusy(): boolean;
}

export function buildSettingsPageAuxiliaryContent(
  context: SettingsPageAuxiliaryContext,
  page: SettingsPageDefinition,
): SettingsPageAuxiliary {
  const {
    settings,
    manager,
    updater,
    appletCatalog,
    mcpToolModules,
    commandSets,
    customCommands,
    settingsCommands,
    settingSounds,
    tts,
    ttsSecrets,
    ai,
    aiSecrets,
    imageAiSecrets,
    graphicsDiagnostics,
    launch,
    hostStartupTiming: startupTimingService,
    notificationPreviewJobs,
    previewJobs,
    aiPreviewJobs,
  } = context;
  const automation = context.getAutomation();
  const touchpad = context.getTouchpad();
  const id = page.id;
  if (id === 'extension-enablement')
    return { extensionEnablement: settings.extensionEnablementSettings() };
  if (id === 'ai-tools' || id === 'mcp-server')
    return { automation: automation?.state(), mcpIntegrationNotice: context.mcpIntegrationNotice() };
  const summary = (a: ExtensionSnapshot): ExtensionSnapshot => ({
    apiVersion: 1,
    id: a.id,
    name: a.name,
    displayName: a.displayName,
    description: id === 'applets' || page.kind === 'applet' ? a.description : undefined,
    icon: id === 'command-triggers' || id === 'applets' || page.kind === 'applet' ? a.icon : undefined,
    iconImageUrl: id === 'applets' || page.kind === 'applet' ? a.iconImageUrl : undefined,
    tagline: id === 'applets' || page.kind === 'applet' ? a.tagline : undefined,
    requiredCorePluginStates: page.kind === 'applet' ? a.requiredCorePluginStates : undefined,
    minimumHostVersion: page.kind === 'applet' ? a.minimumHostVersion : undefined,
    platforms: id === 'applets' || page.kind === 'applet' ? a.platforms : undefined,
    version: id === 'about' || id === 'applets' || page.kind === 'applet' ? a.version : '',
    runtime: a.runtime,
    requestAdministrator: a.requestAdministrator,
    executionPrivilege: a.executionPrivilege,
    collection: a.collection,
    sourceKind: a.sourceKind,
    entry: '',
    folder: '',
    state: a.state,
    error: id === 'applets' && a.error ? hostText('settings.index.appletLifecycle') : null,
    scheduledStartAt: a.scheduledStartAt,
    startupTiming: id === 'applets' || page.kind === 'applet' ? a.startupTiming : undefined,
    enabled: a.enabled,
    commands: page.kind === 'applet' || id === 'tray' ? a.commands : [],
    tray: id === 'tray' ? a.tray : [],
    settingOptions: {},
    settingsProviders: page.kind === 'applet' ? a.settingsProviders : undefined,
    settingsTabs: page.kind === 'applet' ? a.settingsTabs : undefined,
    mcpToolModules: page.kind === 'applet' ? a.mcpToolModules : undefined,
    commandCollections: page.kind === 'applet' ? a.commandCollections : undefined,
    pages:
      page.kind === 'applet' ||
      [
        'ribbon',
        'command-triggers',
        'custom-commands',
        'shortcuts',
        'gestures',
        'touchpad-gestures',
      ].includes(id)
        ? a.pages
        : undefined,
    ribbonItems: id === 'ribbon' ? a.ribbonItems : undefined,
    settings:
      id === 'ribbon'
        ? a.settings
            ?.filter(
              (setting) =>
                setting.type === 'registered-image' &&
                a.ribbonItems?.some((item) => item.imageSetting === setting.key),
            )
            .map((setting) => ({
              key: setting.key,
              title: setting.title,
              type: 'registered-image' as const,
              default: setting.default,
            }))
        : undefined,
    updateRepository: id === 'about' || page.kind === 'applet' ? a.updateRepository : undefined,
  });
  const applets = context.allApplets();
  if (id === 'custom-commands')
    return {
      commands: context.settingsUiCommands(),
      applets: applets.map(summary),
      commandAssignments: context.settingsCommandAssignments(),
      commandSets: commandSets.snapshot(),
      customCommands: {
        files: settings.customCommandFilesById,
        fileIssues: settings.customCommandFileIssues,
        types: customCommands.descriptors(true),
        summaries: customCommands.summaries(),
        revision: settingsCommands.revision(),
      },
    };
  if (id === 'applets')
    return {
      applets: managedApplets(applets, settings.value.appletOrder).map(summary),
      updates: updater.appletState ?? updater.state,
      appletManagement: {
        assignments: context.settingsAppletAssignments(),
        packagesAvailable: updater.packagesAvailable,
        busy: updater.state.busy,
        discoveryIssueCount: manager.discoveryIssueCount,
        catalogRevision: appletCatalog.revision,
        mutableIds: managedApplets(applets)
          .filter((a) => updater.canManageApplet(a.id))
          .map((a) => a.id),
      },
    };
  if (page.kind === 'applet') {
    const a = applets.find((item) => item.id === page.owner)!;
    const commands = !page.collection
      ? context.settingsUiCommands().filter((command) => command.extensionId === a.id)
      : [];
    return {
      generationAiNotice: a.mcpToolModules?.some((module) => module.apiProfile === 'speech') ? context.generationAiNotice() : undefined,
      mcpIntegrationNotice: a.mcpToolModules?.length ? context.mcpIntegrationNotice() : undefined,
      appletMcpModules: {
        modules: mcpToolModules
          ?.states(automation?.listening ?? false)
          .filter((module) => module.provider?.kind === 'applet' && module.provider.id === a.id)
          ?? (a.mcpToolModules ?? []).map(({ id, title, description }) => ({
            id, title, description, enabled: a.state !== 'blocked' && settings.mcpToolModules()[id]?.enabled === true,
            available: false, publishedTools: [], provider: { kind: 'applet', id: a.id },
          })),
        error: settings.mcpToolModulesError,
      },
      appletStats: !page.collection
        ? {
            commandCount: new Set(commands.map((command) => command.id)).size,
            availableCommandCount: new Set(
              commands.filter((command) => command.available).map((command) => command.id),
            ).size,
          }
        : undefined,
      appletManagement: !page.collection
        ? {
            assignments: { shortcuts: [], gestures: [] },
            packagesAvailable: updater.packagesAvailable,
            busy: updater.state.busy,
            discoveryIssueCount: 0,
            mutableIds: updater.canManageApplet(a.id) ? [a.id] : [],
          }
        : undefined,
      updates: !page.collection
        ? { ...(updater.appletState ?? updater.state), results: updater.state.results.filter((row) => row.id === a.id) }
        : undefined,
      applets: [
        {
          ...summary(a),
          collection: a.collection,
          pageCollections: a.pageCollections,
          settings: a.settings,
          settingActions: a.settingActions,
          settingSections: a.settingSections,
          settingOptions: a.settingOptions,
          startupDelaySeconds: a.startupDelaySeconds,
        },
      ],
    };
  }

  if (id === 'appearance') return {};
  if (id === 'general')
    return { startPages: startPageOptions(settings.value, applets, context.pageAvailable) };
  if (id === 'notifications')
    return {
      generationAiNotice: context.generationAiNotice(),
      notificationTypes: notificationCatalog(orderApplets(applets, settings.value.appletOrder)),
      notificationSound: {
        playback: settingSounds.preview.snapshot('notification-settings'),
        enabled: settings.value.host.notificationSoundEnabled,
        error: settingSounds.preview.errorFor('notification-settings'),
      },
      notificationSpeech: {
        connections: (settings.value.tts?.connections ?? []).map((server) => ({
          id: server.id,
          name: server.name,
          configured: speechGenerationReady(server),
        })),
        defaultConnectionId: settings.value.tts?.defaultConnectionId,
        jobs: [...notificationPreviewJobs].flatMap((jobId) => {
          try {
            return tts ? [tts.get('notification-preview', jobId)] : [];
          } catch {
            notificationPreviewJobs.delete(jobId);
            return [];
          }
        }),
      },
    };
  if (id === 'titlebar') return { commands: context.ribbonUiCommands() };
  if (id === 'ribbon')
    return { applets: applets.map(summary), commands: context.ribbonUiCommands() };
  if (id === 'touchpad-gestures') return { touchpad: touchpad?.snapshot() };
  if (id === 'tray' || page.assignmentWorkspace)
    return {
      ...(page.assignmentWorkspace
        ? {
            commandAssignments: context.settingsCommandAssignments(),
            triggerEnablement: context.gestureEnablement(),
            touchpadReleaseSwipes:
              settings.value.touchpadGestures?.recognition.swipeTiming === 'release',
            touchpadInputEnablement: touchpadTriggerEnablement(
              settings.value.touchpadGestures ?? defaultTouchpadGestures(),
            ),
            triggerExecutionModes: {
              shortcuts: inheritedTriggerExecutionMode(settings.value, 'shortcuts'),
              gestures: inheritedTriggerExecutionMode(settings.value, 'gestures'),
              'touchpad-gestures': inheritedTriggerExecutionMode(
                settings.value,
                'touchpad-gestures',
              ),
            },
          }
        : {}),
      commandSets: id === 'command-triggers' ? commandSets.snapshot() : undefined,
      applets: applets.map(summary),
      commands: context.settingsUiCommands(),
      statuses: id === 'command-triggers' ? context.visibleHotKeyStatuses() : undefined,
    };
  if (id === 'about') {
    const commands = context.settingsUiCommands();
    return {
      version: app.getVersion(),
      graphics: graphicsDiagnostics.snapshot(),
      runtime: {
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
      },
      updates: updater.state,
      applets: applets.filter((a) => a.sourceKind !== 'builtin').map(summary),
      aboutStats: {
        commandCount: new Set(commands.map((command) => command.id)).size,
        availableCommandCount: new Set(
          commands.filter((command) => command.available).map((command) => command.id),
        ).size,
      },
      launch: launch.state,
      settingsHealth: {
        restartRequired: context.settingsRestartRequired(),
        reasons: context.settingsRestartRequired() ? [context.settingsRestartReason()] : [],
        errors: settings.health.all().map((i) => i.message),
        recovered: settings.recovered,
        canRestore: settings.recovered && !!settings.backupCandidate(),
        busy: context.settingsOperationBusy(),
        launchRecovery: launch.needsRepair(settings.value.host),
      },
      hostStartupTiming: startupTimingService.snapshot(),
    };
  }
  if (id === 'tts')
    return {
      generationAiNotice: context.generationAiNotice(),
      tts: {
        connections: (settings.value.tts?.connections ?? []).map((c) => ttsSecrets.status(c)),
        jobs: [...previewJobs].flatMap((jobId) => {
          try {
            return tts ? [tts.get('host', jobId)] : [];
          } catch {
            previewJobs.delete(jobId);
            return [];
          }
        }),
      },
    };
  if (id === 'ai')
    return {
      generationAiNotice: context.generationAiNotice(),
      ai: {
        connections: (settings.value.ai?.connections ?? []).map((c) => aiSecrets.status(c)),
        jobs: [...aiPreviewJobs].flatMap((jobId) => {
          try {
            return ai ? [ai.get('host', jobId)] : [];
          } catch {
            aiPreviewJobs.delete(jobId);
            return [];
          }
        }),
      },
    };
  if (id === 'image-ai')
    return {
      generationAiNotice: context.generationAiNotice(),
      imageAi: {
        connections: (settings.value.imageAi?.connections ?? []).map((c) =>
          imageAiSecrets.status(c),
        ),
      },
    };
  if (id === 'mcp-tools')
    return {
      mcpIntegrationNotice: context.mcpIntegrationNotice(),
      mcpToolModules: { error: settings.mcpToolModulesError },
      automation: automation?.state(),
    };
  return {};
}
