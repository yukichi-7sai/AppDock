import { discardRetiredConditions } from '../../shared/retired-command-conditions';
import { parseProviders } from '../../shared/providers';
import { parseAppletMcpModules } from '../../shared/mcp-tool-modules';
import { providerCommands, type ProviderCommandRegistration } from './provider-commands';
import { hostText } from '../../shared/i18n';
import { effectiveHostLanguage } from '../../shared/host-language';
import { translationDirectory } from './host-translation-source';
import {
  loadAppletTranslations,
  appletTranslations,
  isLocalizedField,
} from './applet-localization';
import { validateAppletCommonValues } from '../../shared/applet-common-settings';
import { parseNotificationTypes } from '../../shared/notification-types';
import { CommandContexts, enterCommand } from './command-contexts';
import type { InputInvocation } from './command-contexts';
import { parseCustomTypes } from '../../shared/custom-commands';
import { compileCustomType, type CustomCommandProvider } from './custom-commands';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { JsonLinePeer } from './rpc';
import { isObject, type SettingsStore } from './settings';
import { parseSettingDefinitions } from '../../shared/setting-definitions';
import {
  generatedSettingCommands,
  validateSettingCommandIds,
} from '../../shared/settings-commands';
import { parseSettingActions } from '../../shared/setting-actions';
import { parseSettingSections } from '../../shared/setting-sections';
import { parseSettingsTabs } from '../../shared/setting-tabs';
import { validSpeechArchiveSettings } from '../../shared/tts-sequences';
import {
  parseExtensionCommands,
  parseDeclaredCommands,
  maxExtensionCommands,
} from '../../shared/extension-commands';
import { parseKeybindingDefaults } from '../../shared/keybindings';
import { parseGestures, defaultGestures } from '../../shared/gestures';
import { parseVersion, compareVersions, validAppletRepository } from '../../shared/versions';
import { appletDisplayName } from '../../shared/applet-display-name';
import { closeWebAccounts, validateWebAccounts } from './web-accounts';
import { closeAppletPages } from './applet-pages';
import { parseAppletPages } from '../../shared/applet-pages';
import { parseRibbonItems } from '../../shared/ribbon-items';
import { ribbonGroupIcons } from '../../shared/ribbon';
import { appletIconImageUrl, validAppletIconImage } from './applet-icon-image';
import { appletEnabled } from '../../shared/applet-state';
import { corePluginCatalog, type CorePluginId, type CorePluginState } from '../../shared/core-plugins/catalog';
import { platformRestriction, validPlatforms } from '../../shared/platform-support';
import { parsePageCollections } from '../../shared/page-collections';
import type {
  ExtensionManifest,
  ExtensionSnapshot,
  Command,
  TrayItem,
  SettingOption,
  AppletCommand,
} from '../../shared/contracts';
function contained(root: string, entry: string) {
  const resolved = fs.realpathSync(path.resolve(root, entry));
  const relative = path.relative(fs.realpathSync(root), resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative))
    throw new Error(hostText('services.extensions.entryPath'));
  return resolved;
}
function readManifest(
  folder: string,
  sourceKind: 'builtin' | 'external' = 'external',
): LoadedManifest {
  const m: unknown = JSON.parse(fs.readFileSync(path.join(folder, 'extension.json'), 'utf8'));
  if (
    !isObject(m) ||
    m.apiVersion !== 1 ||
    typeof m.id !== 'string' ||
    !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(m.id) ||
    m.id === 'appdock' ||
    typeof m.name !== 'string' ||
    !m.name ||
    m.name.length > 100 ||
    typeof m.version !== 'string' ||
    typeof m.runtime !== 'string' ||
    !['node', 'dotnet', 'native'].includes(m.runtime) ||
    typeof m.entry !== 'string'
  )
    throw new Error(hostText('services.extensions.manifestFormat'));
  if (m.runtime === 'dotnet' && (typeof m.type !== 'string' || !m.type))
    throw new Error(hostText('services.extensions.dotnetType'));
  if (
    m.displayName !== undefined &&
    (typeof m.displayName !== 'string' || !m.displayName.trim() || m.displayName.length > 100)
  )
    throw new Error(hostText('services.extensions.displayName'));
  if (m.description !== undefined && typeof m.description !== 'string')
    throw new Error(hostText('services.extensions.manifestFormat'));
  if (m.platforms !== undefined && !validPlatforms(m.platforms))
    throw new Error(hostText('services.extensions.invalidPlatforms'));
  if (
    (m.iconImage !== undefined && !validAppletIconImage(m.iconImage)) ||
    (m.icon !== undefined &&
      (typeof m.icon !== 'string' || !(ribbonGroupIcons as readonly string[]).includes(m.icon))) ||
    (m.tagline !== undefined &&
      (typeof m.tagline !== 'string' || /[\r\n\u2028\u2029]/.test(m.tagline)))
  )
    throw new Error(hostText('services.extensions.manifestFormat'));
  let minimumHostVersion: string | undefined;
  if (m.minimumHostVersion !== undefined) {
    if (typeof m.minimumHostVersion !== 'string')
      throw new Error(hostText('services.extensions.manifestFormat'));
    parseVersion(m.minimumHostVersion);
    minimumHostVersion = m.minimumHostVersion;
  }
  if (m.requiredCorePlugins !== undefined && (
    !Array.isArray(m.requiredCorePlugins) ||
    new Set(m.requiredCorePlugins).size !== m.requiredCorePlugins.length ||
    !m.requiredCorePlugins.every((id) => corePluginCatalog.some((plugin) => plugin.id === id)) ||
    !minimumHostVersion || compareVersions(minimumHostVersion, '0.412.0') < 0
  )) throw Error(hostText('services.extensions.invalidRequiredCorePlugins'));
  if (m.requestAdministrator !== undefined && typeof m.requestAdministrator !== 'boolean')
    throw new Error(hostText('services.extensions.manifestFormat'));
  if (
    m.requestAdministrator &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.195.0') < 0)
  )
    throw new Error(hostText('services.extensions.administratorVersion'));
  if (
    m.updateRepository !== undefined &&
    !validAppletRepository(m.updateRepository)
  )
    throw new Error(hostText('services.extensions.updateRepository'));
  validateAppletCommonValues(m, true);
  let capabilities: string[] | undefined;
  if (m.capabilities !== undefined) {
    if (
      !Array.isArray(m.capabilities) ||
      !m.capabilities.every((c): c is string => typeof c === 'string')
    )
      throw new Error(hostText('services.extensions.capabilities'));
    capabilities = m.capabilities;
  }
  const customCommandTypes = parseCustomTypes(m.id, m.customCommandTypes);
  if (
    customCommandTypes.length &&
    (!capabilities?.includes('custom-commands') ||
      !minimumHostVersion ||
      compareVersions(minimumHostVersion, '0.60.0') < 0)
  )
    throw Error(hostText('services.extensions.customCommandCapability'));
  for (const type of customCommandTypes) compileCustomType(type);
  if (m.webAccounts) {
    if (!capabilities?.includes('web-accounts'))
      throw Error(hostText('services.extensions.webAccountCapability'));
    validateWebAccounts(
      folder,
      m.webAccounts as unknown as Parameters<typeof validateWebAccounts>[1],
    );
    const webAccounts = isObject(m.webAccounts) ? m.webAccounts : undefined;
    if (
      webAccounts?.externalLinkSetting !== undefined &&
      (!capabilities?.includes('settings') ||
        !(parseSettingDefinitions(m.settings) ?? []).some(
          (setting) =>
            setting.key === webAccounts.externalLinkSetting && setting.type === 'boolean',
        ))
    )
      throw Error(hostText('services.extensions.externalLinkSetting'));
    if (
      webAccounts?.returnToStartOnHideSetting !== undefined &&
      (!capabilities?.includes('settings') ||
        !(parseSettingDefinitions(m.settings) ?? []).some(
          (setting) =>
            setting.key === webAccounts.returnToStartOnHideSetting && setting.type === 'boolean',
        ))
    )
      throw Error(hostText('services.extensions.returnToStartSetting'));
  }
  delete m.sourceKind;
  if (m.id === 'appdock.default-shell' && sourceKind !== 'builtin')
    throw Error('Reserved Shell ID');
  // Retired Shell declarations must never load a provider document.
  delete m.shell;
  if (capabilities) {
    capabilities = capabilities.filter((c) => c !== 'shell');
    m.capabilities = capabilities;
  }
  const notificationTypes = parseNotificationTypes(m.notificationTypes);
  m.notificationTypes = notificationTypes;
  if (
    notificationTypes.length &&
    (!capabilities?.includes('notifications') ||
      !minimumHostVersion ||
      compareVersions(minimumHostVersion, '0.30.0') < 0)
  )
    throw Error(hostText('services.extensions.notificationCapability'));
  if (
    sourceKind !== 'builtin' &&
    notificationTypes.some((t) => !t.defaultTargets.length) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.31.0') < 0)
  )
    throw Error(hostText('services.extensions.notificationCenterVersion'));
  const pages = parseAppletPages(m as unknown as ExtensionManifest);
  m.pages = pages;
  for (const page of pages) if (page.source === 'local') contained(folder, page.ui!);
  const pageCollections = parsePageCollections(m as unknown as ExtensionManifest);
  m.pageCollections = pageCollections;
  if (
    (capabilities?.includes('dynamic-pages') || m.pageActions) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.44.0') < 0)
  )
    throw Error(hostText('services.extensions.dynamicPageVersion'));
  let pageActions: { id: string; parameters?: Record<string, string> }[] | undefined;
  if (m.pageActions !== undefined) {
    if (
      !Array.isArray(m.pageActions) ||
      m.pageActions.length > 32 ||
      m.pageActions.some(
        (action: unknown) =>
          !isObject(action) ||
          typeof action.id !== 'string' ||
          !/^[a-z][a-z0-9.-]{0,79}$/.test(action.id) ||
          (action.parameters !== undefined &&
            (!isObject(action.parameters) ||
              Object.entries(action.parameters).some(
                ([key, type]) =>
                  !/^[a-z][a-zA-Z0-9]{0,79}$/.test(key) ||
                  !['string', 'number', 'boolean'].includes(String(type)),
              ))),
      )
    )
      throw Error(hostText('services.extensions.pageActions'));
    pageActions = m.pageActions as { id: string; parameters?: Record<string, string> }[];
    if (new Set(pageActions.map((action) => action.id)).size !== pageActions.length)
      throw Error(hostText('services.extensions.pageActions'));
  }
  for (const collection of pageCollections)
    if (collection.source === 'local') contained(folder, collection.ui!);
  const commands = parseDeclaredCommands(m.id, m.commands);
  const settingDefinitions = parseSettingDefinitions(m.settings);
  const providers = parseProviders(m);
  if (
    providers.serviceProviders.length ||
    providers.settingsProviders.length ||
    providers.commandCollections.length
  ) {
    if (
      m.runtime !== 'node' ||
      !capabilities?.includes('providers') ||
      !minimumHostVersion ||
      compareVersions(minimumHostVersion, '0.236.0') < 0 ||
      providers.settingsProviders.some((p) => settingDefinitions?.some((s) => s.key === p.key))
    )
      throw Error(hostText('services.providers.invalidDeclaration'));
  }
  Object.assign(m, providers);
  const manifestId = m.id;
  const reserved = (id: string) =>
    providers.commandCollections.some((c) => id.startsWith(`${manifestId}.${c.prefix}.`));
  if (
    commands?.some((c) => reserved(c.id) || c.aliases?.some(reserved)) ||
    generatedSettingCommands(manifestId, settingDefinitions ?? [], true).some((c) => reserved(c.id))
  )
    throw Error(hostText('services.providers.invalidDeclaration'));
  const ribbonItems = parseRibbonItems({
    ...m,
    settings: settingDefinitions,
  } as unknown as ExtensionManifest);
  m.ribbonItems = ribbonItems;
  if (
    (ribbonItems?.length ||
      capabilities?.includes('registered-images') ||
      settingDefinitions?.some(
        (s) =>
          s.type === 'registered-image' || s.fields?.some((f) => f.type === 'registered-image'),
      )) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.69.0') < 0)
  )
    throw Error(hostText('services.extensions.sharedImageVersion'));
  if (
    settingDefinitions?.some((s) => s.list) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.45.0') < 0)
  )
    throw Error(hostText('services.extensions.listDialogVersion'));
  validateSettingCommandIds(manifestId, settingDefinitions ?? [], commands ?? []);
  if (
    settingDefinitions?.some((s) => s.automation || s.generateCommands) &&
    !capabilities?.includes('settings')
  )
    throw Error(hostText('services.extensions.settingsCapability'));
  const bindingCommands = [
    ...(commands ?? []),
    ...generatedSettingCommands(manifestId, settingDefinitions ?? [], false),
  ];
  const defaultKeybindings = parseKeybindingDefaults(
    m.defaultKeybindings,
    bindingCommands.map((command) => command.id),
  );
  const defaultGestureBindings = parseGestures({
    ...defaultGestures(),
    bindings: discardRetiredConditions(m.defaultGestureBindings ?? []),
  }).bindings;
  if (
    defaultGestureBindings.length > 100 ||
    defaultGestureBindings.some((r) => !bindingCommands.some((c) => c.id === r.command))
  )
    throw Error(hostText('services.extensions.gestureOwnership'));
  const settingActions = parseSettingActions(
    m.settingActions,
    bindingCommands,
    settingDefinitions ?? [],
  );
  if (
    settingActions?.some((action) => action.settingKey !== undefined) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.105.2') < 0)
  )
    throw Error(hostText('services.extensions.settingActionFieldVersion'));
  if (
    settingActions?.some((action) =>
      [action.placement, action.appearance, action.icon, action.iconOnly].some(
        (value) => value !== undefined,
      ),
    ) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.105.8') < 0)
  )
    throw Error(hostText('services.extensions.settingActionPresentationVersion'));
  const settingSections = parseSettingSections(
    m.settingSections,
    settingDefinitions ?? [],
    settingActions ?? [],
    pages,
    parseAppletMcpModules(m.mcpToolModules).map((module) => module.id),
  );
  const mcpToolModules = parseAppletMcpModules(m.mcpToolModules);
  if (
    m.speechArchive !== undefined &&
    (!capabilities?.includes('appdock-api') ||
      !validSpeechArchiveSettings(m.speechArchive, settingDefinitions ?? []))
  )
    throw Error(hostText('services.providers.invalidDeclaration'));
  const settingsTabs = parseSettingsTabs(
    m.settingsTabs,
    settingSections,
    providers.settingsProviders,
  );
  if (
    settingsTabs &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.247.0') < 0)
  )
    throw Error(hostText('services.providers.invalidDeclaration'));
  if (
    mcpToolModules.length &&
    (!capabilities?.includes('mcp-tool-modules') ||
      !capabilities?.includes('appdock-api') ||
      !minimumHostVersion ||
      compareVersions(minimumHostVersion, '0.246.0') < 0 ||
      mcpToolModules.some((module) =>
        module.settingsKeys.some(
          (key) =>
            !settingDefinitions?.some((definition) => definition.key === key && !definition.secret),
        ),
      ))
  )
    throw Error(hostText('services.providers.invalidDeclaration'));
  if (
    settingSections &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.36.8') < 0)
  )
    throw Error(hostText('services.extensions.settingsSectionVersion'));
  if (
    settingSections?.some((section) => section.pages?.length) &&
    (!minimumHostVersion || compareVersions(minimumHostVersion, '0.183.0') < 0)
  )
    throw Error(hostText('services.extensions.settingsSectionPageVersion'));
  const loaded = {
    ...m,
    mcpToolModules,
    customCommandTypes,
    settings: settingDefinitions,
    commands,
    defaultKeybindings,
    defaultGestureBindings,
    settingActions,
    settingSections,
    settingsTabs,
    folder,
    sourceKind,
    entryPath: contained(folder, m.entry),
  } as LoadedManifest;
  loadAppletTranslations(loaded, folder)?.bind(loaded);
  return loaded;
}
type LoadedManifest = ExtensionManifest & {
  folder: string;
  entryPath: string;
  sourceKind: 'builtin' | 'external';
};
export interface ExtensionInstance {
  providerCommands?: Map<string, ProviderCommandRegistration>;
  executionPrivilege?: 'normal' | 'administrator';
  soundLifetime?: AbortController;
  memoryStorage?: import('./memory-storage').MemoryStorage;
  fileStorageScope?: 'shared' | 'device';
  dynamicPages?: import('../../shared/dynamic-pages').DynamicPageDefinition[];
  pageRevision?: number;
  runtimeSession?: string;
  cacheRows?: Map<string, import('./kv-batch-row').BatchRow>;
  attention?: boolean;
  manifest: LoadedManifest;
  state: Exclude<ExtensionSnapshot['state'], 'blocked'>;
  commands: Command[];
  tray: TrayItem[];
  settingOptions: Record<string, SettingOption[]>;
  error: string | null;
  startupMeasurement?: {
    startedAt: number;
    phaseStartedAt: number;
    phase: import('../../shared/contracts').AppletStartupPhase;
    phases: import('../../shared/contracts').AppletStartupPhaseTiming[];
  };
  startupTiming?: ExtensionSnapshot['startupTiming'];
  scheduledStartAt?: number;
  scheduledDelay?: number;
  startTimer?: ReturnType<typeof setTimeout>;
  startingForCommand?: boolean;
  child?: ChildProcessWithoutNullStreams | null;
  peer?: JsonLinePeer | null;
  settingsDelivery?: { json?: string; language?: string; localizationLanguage?: string };
}
interface ManagerOptions {
  hostElevated?: boolean;
  elevatedSpawn?: (folder: string, language: string) => ChildProcessWithoutNullStreams;
  startAllowed?(id: string): boolean;
  corePluginState?(id: CorePluginId): CorePluginState;
  reservedCustomTypeIds?(): string[];
  builtinRoots?: string[];
  hostVersion?: string;
  platform?: NodeJS.Platform;
  roots: string[];
  settings: SettingsStore;
  nodeExecutable: string;
  nodeWorker: string;
  dotnetHost: string;
  api: (
    e: ExtensionInstance,
    method: string,
    params: unknown,
    localPage?: boolean,
    presentation?: import('./applet-pages').PageOpenOptions,
  ) => Promise<unknown>;
  log: (level: string, source: string, message: string) => void;
}
class ExtensionManager extends EventEmitter {
  private readonly commandAliases = new Map<string, string>();
  private hostElevated: boolean;
  private elevatedSpawn?: ManagerOptions['elevatedSpawn'];
  builtinRoots: string[];
  readonly executions = new CommandContexts();
  roots: string[];
  settings: SettingsStore;
  nodeExecutable: string;
  nodeWorker: string;
  dotnetHost: string;
  api: ManagerOptions['api'];
  log: ManagerOptions['log'];
  items: Map<string, ExtensionInstance>;
  queue: Promise<void>;
  shuttingDown: boolean;
  hostVersion: string;
  private readonly platform: NodeJS.Platform;
  reservedCustomTypeIds: () => string[];
  discoveryIssueCount = 0;
  startAllowed: (id: string) => boolean;
  private readonly corePluginState?: ManagerOptions['corePluginState'];
  constructor({
    roots,
    builtinRoots = [],
    settings,
    nodeExecutable,
    nodeWorker,
    dotnetHost,
    api,
    log,
    hostVersion = '0.0.0',
    platform = process.platform,
    reservedCustomTypeIds = () => [],
    startAllowed = () => true,
    corePluginState,
    elevatedSpawn,
    hostElevated = false,
  }: ManagerOptions) {
    super();
    this.builtinRoots = builtinRoots;
    this.roots = [...builtinRoots, ...roots];
    this.settings = settings;
    this.nodeExecutable = nodeExecutable;
    this.nodeWorker = nodeWorker;
    this.dotnetHost = dotnetHost;
    this.api = api;
    this.log = log;
    this.items = new Map();
    this.queue = Promise.resolve();
    this.shuttingDown = false;
    this.hostVersion = hostVersion;
    this.platform = platform;
    this.reservedCustomTypeIds = reservedCustomTypeIds;
    this.startAllowed = startAllowed;
    this.corePluginState = corePluginState;
    this.elevatedSpawn = elevatedSpawn;
    this.hostElevated = hostElevated;
  }
  validateInstall(folder: string) {
    const manifest = readManifest(folder);
    if (this.items.has(manifest.id)) throw Error(hostText('services.extensions.duplicateApplet'));
    const existingTypes = new Set([
      ...this.reservedCustomTypeIds(),
      ...[...this.items.values()].flatMap((e) =>
        (e.manifest.customCommandTypes ?? []).map((t) => t.id),
      ),
    ]);
    if (manifest.customCommandTypes?.some((t) => existingTypes.has(t.id)))
      throw Error(hostText('services.extensions.customTypeLimit'));
  }
  discover() {
    try {
      this.discoverManifests();
    } finally {
      this.commandAliases.clear();
      for (const { manifest } of this.items.values()) {
        for (const command of manifest.commands ?? []) {
          for (const alias of command.aliases ?? []) {
            // Overlapping Applet namespaces resolve in discovery order.
            if (!this.commandAliases.has(alias)) this.commandAliases.set(alias, command.id);
          }
        }
      }
    }
    this.emit('changed');
  }
  private discoverManifests() {
    this.discoveryIssueCount = 0;
    const rejected = new Set<string>();
    for (const root of this.roots) {
      if (!fs.existsSync(root)) continue;
      for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
        if (dir.name === '.transactions') continue;
        if (!dir.isDirectory()) continue;
        const folder = path.join(root, dir.name);
        if (!fs.existsSync(path.join(folder, 'extension.json'))) continue;
        try {
          const manifest = readManifest(
            folder,
            this.builtinRoots.includes(root) ? 'builtin' : 'external',
          );
          if (rejected.has(manifest.id)) {
            this.discoveryIssueCount++;
            continue;
          }
          if (this.items.has(manifest.id)) {
            this.discoveryIssueCount++;
            if (this.items.get(manifest.id)!.manifest.sourceKind !== 'builtin') {
              this.items.delete(manifest.id);
              rejected.add(manifest.id);
            }
            this.log('warn', manifest.id, hostText('services.extensions.duplicateExtension'));
            continue;
          }
          const existingTypes = new Set([
            ...this.reservedCustomTypeIds(),
            ...[...this.items.values()].flatMap((e) =>
              (e.manifest.customCommandTypes ?? []).map((t) => t.id),
            ),
          ]);
          if (manifest.customCommandTypes?.some((t) => existingTypes.has(t.id)))
            throw Error(hostText('services.extensions.globalTypeLimit'));
          this.items.set(manifest.id, {
            manifest,
            state: !manifest.platforms || manifest.platforms.some((os) => os === this.platform)
              ? 'stopped'
              : 'unsupported',
            commands: [],
            tray: [],
            settingOptions: {},
            error: null,
          });
        } catch (e) {
          this.discoveryIssueCount++;
          this.log('error', dir.name, e instanceof Error ? e.message : String(e));
        }
      }
    }
  }
  requiredCorePluginStates(e: ExtensionInstance) {
    return e.manifest.requiredCorePlugins?.map((id): CorePluginState =>
      this.corePluginState?.(id) ?? {
        id, status: 'unsupported', startupEnabled: false, savedEnabled: false, restartPending: false,
      });
  }
  private dependenciesBlocked(e: ExtensionInstance) {
    return this.requiredCorePluginStates(e)?.some((plugin) => plugin.status !== 'active') ?? false;
  }
  snapshot(): ExtensionSnapshot[] {
    return [...this.items.values()].map((e) => {
      const required = this.requiredCorePluginStates(e);
      return {
        ...e.manifest,
        ...(required?.length ? { requiredCorePluginStates: required } : {}),
        iconImageUrl: appletIconImageUrl(e.manifest),
        pages: [...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])],
        displayName: appletDisplayName(e.manifest),
        state: e.state === 'stopped' && required?.some((plugin) => plugin.status !== 'active')
          ? 'blocked'
          : e.state,
        executionPrivilege: e.state === 'running' ? e.executionPrivilege : undefined,
        scheduledStartAt: e.scheduledStartAt,
        startupTiming: e.startupTiming && {
          ...e.startupTiming,
          phases: e.startupTiming.phases?.map((phase) => ({ ...phase })),
        },
        error: e.error,
        enabled:
          e.manifest.sourceKind === 'builtin' || appletEnabled(this.settings.value, e.manifest.id),
        commands: this.commandCatalog(e),
        tray: e.tray,
        settingOptions: e.settingOptions,
      };
    });
  }
  canActivateForCommand(e: ExtensionInstance, id: string) {
    if (
      this.shuttingDown ||
      !this.startAllowed(e.manifest.id) ||
      (!['stopped', 'waiting'].includes(e.state) && !e.startingForCommand) ||
      !e.manifest.commands?.some(
        (command) => command.id === id && command.activateOnExecute && !command.retiredShellCommand,
      ) ||
      this.dependenciesBlocked(e)
    )
      return false;
    try {
      this.checkCompatibility(e);
      return true;
    } catch {
      return false;
    }
  }
  commandCatalog(e: ExtensionInstance): AppletCommand[] {
    // Compare only command inputs; also observe in-place metadata edits by internal callers.
    // Activation availability is still checked live, including the startup/shutdown gate.
    const activation = (e.manifest.commands ?? []).map(
      (c) => !!c.activateOnExecute && !c.retiredShellCommand && this.canActivateForCommand(e, c.id),
    );
    const inputs = [
      e.manifest,
      JSON.stringify([
        e.manifest.commands,
        e.manifest.settings,
        e.commands,
        e.dynamicPages,
        e.manifest.commandCollections?.map(
          (c) => this.settings.value.extensions[e.manifest.id]?.settings[c.settingKey],
        ),
        [...(e.providerCommands ?? [])].map(([id, r]) => [id, r.revision, [...r.commands]]),
      ]),
      e.state,
      appletEnabled(this.settings.value, e.manifest.id),
      effectiveHostLanguage(),
      ...activation,
    ];
    const cache = (this.commandCatalogs ??= new WeakMap());
    let current = cache.get(e);
    if (
      !current ||
      current.inputs.length !== inputs.length ||
      inputs.some((v, i) => v !== current!.inputs[i])
    ) {
      current = { inputs, commands: this.buildCommandCatalog(e, activation) };
      cache.set(e, current);
    }
    // Snapshot consumers may edit their own command objects without poisoning the cached projection.
    return current.commands.map((command) => ({ ...command }));
  }
  private commandCatalogs?: WeakMap<
    ExtensionInstance,
    { inputs: unknown[]; commands: AppletCommand[] }
  >;
  private buildCommandCatalog(e: ExtensionInstance, activation: boolean[]): AppletCommand[] {
    const catalog = new Map<string, AppletCommand>();
    for (const page of e.dynamicPages ?? [])
      catalog.set(page.openCommand, {
        id: page.openCommand,
        title: hostText('services.extensions.openPage', { name: String(page.title) }),
        automation: false,
        available: e.state === 'running',
      });
    for (const [index, command] of (e.manifest.commands ?? []).entries())
      catalog.set(command.id, {
        ...command,
        available: activation[index],
      });
    for (const command of e.commands) {
      const existing = catalog.get(command.id);
      catalog.set(command.id, {
        ...(existing?.category !== undefined ? { category: existing.category } : {}),
        ...(existing?.description !== undefined ? { description: existing.description } : {}),
        ...(existing?.defaults !== undefined ? { defaults: existing.defaults } : {}),
        ...command,
        // Only manifest entries can supply these flags. Page commands start private.
        automation: existing?.automation === true,
        retiredShellCommand: existing?.retiredShellCommand,
        available: e.state === 'running',
      });
    }
    // Collection prefixes belong to persisted commands, including while stopped.
    for (const id of catalog.keys())
      if (
        e.manifest.commandCollections?.some((c) => id.startsWith(`${e.manifest.id}.${c.prefix}.`))
      )
        catalog.delete(id);
    for (const command of providerCommands(
      e.manifest,
      this.settings.value,
      e.state === 'running',
      e.providerCommands,
    ))
      catalog.set(command.id, command);
    for (const declared of e.manifest.commands ?? []) {
      const command = catalog.get(declared.id)!;
      for (const field of ['title', 'description', 'category'] as const)
        if (isLocalizedField(declared, field)) command[field] = declared[field]!;
    }
    for (const command of catalog.values()) {
      const reason = command.retiredShellCommand ? hostText('shell.retired') : undefined;
      if (reason) {
        command.available = false;
        command.disabledReason = reason;
      }
    }
    for (const command of e.manifest.commands ?? [])
      for (const alias of command.aliases ?? []) {
        const target = catalog.get(command.id)!;
        catalog.set(alias, {
          id: alias,
          title: target.title,
          ...(target.category !== undefined ? { category: target.category } : {}),
          ...(target.description !== undefined ? { description: target.description } : {}),
          ...(target.defaults !== undefined ? { defaults: target.defaults } : {}),
          available: target.available,
          disabledReason: target.disabledReason,
          retiredShellCommand: target.retiredShellCommand,
          hidden: true,
        });
      }
    return [
      ...catalog.values(),
      ...generatedSettingCommands(
        e.manifest.id,
        e.manifest.settings ?? [],
        e.state === 'running' && appletEnabled(this.settings.value, e.manifest.id),
      ),
    ];
  }
  reconcile({ parallelStarts = false }: { parallelStarts?: boolean } = {}) {
    this.queue = this.queue
      .catch((e) => this.log('error', 'host', e.message))
      .then(async () => {
        if (this.shuttingDown) return;
        if (parallelStarts) {
          const starts: Promise<void>[] = [];
          for (const e of this.items.values()) {
            if (this.shuttingDown) break;
            const enabled =
              e.manifest.sourceKind === 'builtin' ||
              appletEnabled(this.settings.value, e.manifest.id);
            if (
              enabled &&
              (e.state === 'stopped' ||
                (e.state === 'waiting' && e.scheduledDelay !== this.delay(e)))
            )
              starts.push(this.schedule(e));
          }
          // Keep the lifecycle queue occupied until every launched worker settles,
          // including an unexpected preparation failure in another worker.
          const results = await Promise.allSettled(starts);
          const failed = results.find((result) => result.status === 'rejected');
          if (failed?.status === 'rejected') throw failed.reason;
        }
        for (const e of this.items.values()) {
          if (this.shuttingDown) return;
          const enabled =
            e.manifest.sourceKind === 'builtin' ||
            appletEnabled(this.settings.value, e.manifest.id);
          if (this.dependenciesBlocked(e)) {
            if (e.state !== 'stopped' && e.state !== 'unsupported') await this.stop(e);
            continue;
          }
          if (enabled && e.state === 'stopped') await this.schedule(e);
          if (enabled && e.state === 'waiting' && e.scheduledDelay !== this.delay(e))
            await this.schedule(e);
          if (!enabled && ['running', 'error', 'starting', 'waiting'].includes(e.state))
            await this.stop(e);
          if (enabled && e.state === 'running') {
            const values = this.settings.value.extensions[e.manifest.id]?.settings ?? {};
            const json = JSON.stringify(values);
            const delivery = (e.settingsDelivery ??= {});
            const language = effectiveHostLanguage(this.settings.value.host.language);
            if (e.manifest.runtime === 'node' && (delivery.language ?? 'ja') !== language) {
              try {
                await e.peer!.request('host.language.changed', { language });
                delivery.language = language;
              } catch (error) {
                this.log(
                  'warn',
                  e.manifest.id,
                  error instanceof Error ? error.message : String(error),
                );
              }
            }
            if (appletTranslations(e.manifest) && delivery.localizationLanguage !== language) {
              try {
                await e.peer!.request(
                  'localization.changed',
                  appletTranslations(e.manifest)!.snapshot(language),
                );
                delivery.localizationLanguage = language;
              } catch (error) {
                this.log(
                  'warn',
                  e.manifest.id,
                  error instanceof Error ? error.message : String(error),
                );
              }
            }
            if (e.fileStorageScope !== undefined) {
              const scope = this.settings.appletConfigurationScope(e.manifest.id);
              if (scope !== e.fileStorageScope) {
                try {
                  await e.peer!.requestCancellable(
                    'storage.scopeChanged',
                    { scope },
                    e.soundLifetime?.signal ?? new AbortController().signal,
                  );
                  e.fileStorageScope = scope;
                } catch (error) {
                  this.log(
                    'warn',
                    e.manifest.id,
                    error instanceof Error ? error.message : String(error),
                  );
                }
              }
            }
            if (delivery.json === json) continue;
            // A lost reply may have applied the new settings. Reconfirm even on a revert.
            delivery.json = undefined;
            try {
              await e.peer!.request('settings.changed', values);
              delivery.json = json;
            } catch (err) {
              this.log('warn', e.manifest.id, err instanceof Error ? err.message : String(err));
            }
          }
        }
        this.emit('changed');
      });
    return this.queue;
  }
  delay(e: ExtensionInstance) {
    if (e.manifest.sourceKind === 'builtin') return 0;
    return (
      this.settings.value.extensions[e.manifest.id]?.startupDelaySeconds ??
      e.manifest.startupDelaySeconds ??
      0
    );
  }
  cancelStart(e: ExtensionInstance) {
    clearTimeout(e.startTimer);
    e.startTimer = undefined;
    e.scheduledStartAt = undefined;
    e.scheduledDelay = undefined;
  }
  checkCompatibility(e: ExtensionInstance) {
    if (e.manifest.id === 'at365.mcp-client')
      throw Error(hostText('services.extensions.mcpClientRetired'));
    const minimum = e.manifest.minimumHostVersion;
    if (minimum && compareVersions(this.hostVersion, minimum) < 0)
      throw new Error(
        hostText('services.extensions.hostVersion', {
          minimum: String(minimum),
          current: String(this.hostVersion),
        }),
      );
  }
  async schedule(e: ExtensionInstance) {
    if (this.shuttingDown || e.state === 'unsupported' ||
        !this.startAllowed(e.manifest.id) || this.dependenciesBlocked(e)) return;
    this.cancelStart(e);
    e.startupTiming = undefined;
    try {
      this.checkCompatibility(e);
    } catch (err) {
      this.crashed(e, err instanceof Error ? err.message : String(err));
      return;
    }
    const delay = this.delay(e);
    if (!delay) {
      await this.start(e);
      return;
    }
    e.state = 'waiting';
    e.error = null;
    e.scheduledDelay = delay;
    const due = (e.scheduledStartAt = Date.now() + delay * 1000);
    e.startTimer = setTimeout(() => {
      this.queue = this.queue
        .catch((err) => this.log('error', 'host', err.message))
        .then(async () => {
          if (this.shuttingDown || e.state !== 'waiting' || e.scheduledStartAt !== due) return;
          if (!appletEnabled(this.settings.value, e.manifest.id)) {
            await this.stop(e);
            return;
          }
          if (e.scheduledDelay !== this.delay(e)) {
            await this.schedule(e);
            return;
          }
          this.cancelStart(e);
          await this.start(e);
        });
    }, delay * 1000);
    this.log(
      'info',
      e.manifest.id,
      hostText('services.extensions.delayedStart', {
        seconds: String(delay),
        name: String(appletDisplayName(e.manifest)),
      }),
    );
    this.emit('changed');
  }
  async start(e: ExtensionInstance) {
    if (this.shuttingDown || e.state === 'unsupported' ||
        !this.startAllowed(e.manifest.id) || this.dependenciesBlocked(e)) return;
    e.soundLifetime?.abort();
    e.soundLifetime = new AbortController();
    e.startupTiming = undefined;
    const startedAt = performance.now();
    e.startupMeasurement = { startedAt, phaseStartedAt: startedAt, phase: 'prepare', phases: [] };
    e.runtimeSession = randomUUID();
    e.providerCommands = new Map();
    e.cacheRows = undefined;
    e.memoryStorage?.clear();
    e.dynamicPages = [];
    e.pageRevision = (e.pageRevision ?? 0) + 1;
    e.state = 'starting';
    e.error = null;
    this.emit('changed');
    try {
      const m = e.manifest;
      this.checkCompatibility(e);
      // Revalidate paths on each activation, including after an external extension update.
      m.entryPath = contained(m.folder, m.entry);
      this.advanceStartup(e, 'process');
      const language = effectiveHostLanguage(this.settings.value.host.language);
      let child: ChildProcessWithoutNullStreams;
      e.executionPrivilege =
        this.hostElevated || (m.requestAdministrator && this.elevatedSpawn)
          ? 'administrator'
          : 'normal';
      if (m.requestAdministrator && this.elevatedSpawn)
        child = this.elevatedSpawn(m.folder, language);
      else if (m.runtime === 'node' && m.capabilities?.includes('providers')) {
        const wrapper = path.join(this.dotnetHost, 'elevation', 'AppDock.ElevationHost.exe');
        if (!fs.existsSync(wrapper)) throw Error(hostText('services.extensions.dotnetHostMissing'));
        child = spawn(
          wrapper,
          [
            '--contained-node',
            this.nodeExecutable,
            this.nodeWorker,
            m.entryPath,
            translationDirectory,
            language,
          ],
          {
            cwd: m.folder,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe'],
          },
        );
      } else if (m.runtime === 'node')
        child = spawn(
          this.nodeExecutable,
          [
            this.nodeWorker,
            m.entryPath,
            '--appdock-translations=' + translationDirectory,
            '--appdock-language=' + language,
          ],
          {
            cwd: m.folder,
            windowsHide: true,
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            stdio: ['pipe', 'pipe', 'pipe'],
          },
        );
      else if (m.runtime === 'native') {
        child = spawn(m.entryPath, [], {
          cwd: m.folder,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } else {
        const exe = path.join(this.dotnetHost, 'AppDock.ExtensionHost.exe');
        if (!fs.existsSync(exe)) throw new Error(hostText('services.extensions.dotnetHostMissing'));
        child = spawn(exe, [m.entryPath, m.type!], {
          cwd: m.folder,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      }
      e.child = child;
      const generation = e.runtimeSession;
      const current = () => e.child === child && e.runtimeSession === generation;
      const peer = (e.peer = new JsonLinePeer(child.stdout, child.stdin, (method, rawParams) => {
        if (!current()) throw Error(hostText('services.extensions.generationChanged'));
        const paramsObj = isObject(rawParams) ? rawParams : undefined;
        const execId =
          paramsObj?.$executionId ??
          (method === 'host.appdock.call' ? paramsObj?.executionId : undefined);
        const context = this.executions.get(
          e.manifest.id,
          typeof execId === 'string' ? execId : undefined,
        );
        if (context.origin?.kind === 'mcp' && method !== 'host.appdock.call')
          throw Error(hostText('services.appdockApi.permission'));
        if (
          context.origin?.kind === 'mcp' &&
          paramsObj?.$executionId !== undefined &&
          paramsObj.executionId !== paramsObj.$executionId
        )
          throw Error(hostText('services.commandContexts.invocationRequired'));
        let forwarded: unknown = rawParams;
        if (paramsObj && Object.hasOwn(paramsObj, '$executionId')) {
          const copy = { ...paramsObj };
          delete copy.$executionId;
          forwarded = copy;
        }
        return this.api(e, method, forwarded);
      }));
      peer.on('closed', () => {
        if (current() && e.state === 'running') {
          this.crashed(e, hostText('services.extensions.disconnected'));
          child.kill();
        }
      });
      child.on('error', (err) => {
        if (current()) this.crashed(e, err.message);
      });
      child.on('exit', (code, signal) => {
        peer.close();
        if (current() && e.state !== 'stopping' && e.state !== 'error')
          this.crashed(
            e,
            hostText('services.extensions.exited', { reason: String(code ?? signal) }),
          );
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (data) => {
        if (current()) this.log('warn', m.id, data.trim());
      });
      peer.on('protocolError', (err) => {
        if (!current()) return;
        this.log('error', m.id, err.message);
        if (peer.closed) {
          this.crashed(e, err.message);
          child.kill();
        }
      });
      this.advanceStartup(e, 'activate');
      const values = this.settings.value.extensions[m.id]?.settings ?? {};
      const initial = JSON.stringify(values);
      const delivery: NonNullable<ExtensionInstance['settingsDelivery']> = {
        language,
        localizationLanguage: language,
      };
      e.settingsDelivery = delivery;
      const result = await peer.request('activate', {
        id: m.id,
        settings: values,
        ...(appletTranslations(m)
          ? { localization: appletTranslations(m)!.snapshot(language) }
          : {}),
      });
      if (e.error) throw new Error(e.error);
      this.advanceStartup(e, 'validate');
      if (
        !isObject(result) ||
        !Array.isArray(result.commands) ||
        result.commands.length > maxExtensionCommands ||
        result.commands.some(
          (c: unknown) =>
            !isObject(c) ||
            typeof c.id !== 'string' ||
            !c.id.startsWith(m.id + '.') ||
            typeof c.title !== 'string',
        )
      )
        throw new Error(hostText('services.extensions.commandRegistration'));
      e.commands = parseExtensionCommands(m.id, result.commands);
      validateSettingCommandIds(m.id, m.settings ?? [], e.commands);
      e.tray = Array.isArray(result.tray)
        ? result.tray.filter(
            (t: unknown): t is TrayItem =>
              isObject(t) &&
              typeof t.title === 'string' &&
              typeof t.command === 'string' &&
              [...e.commands, ...generatedSettingCommands(m.id, m.settings ?? [], true)].some(
                (c) => c.id === t.command,
              ),
          )
        : [];
      this.finishStartup(e, 'success');
      delivery.json = initial;
      e.state = 'running';
      this.log(
        'info',
        m.id,
        hostText('services.extensions.started', {
          name: appletDisplayName(m),
          version: m.version,
          duration: `${e.startupTiming!.durationMs.toFixed(2)} ms`,
        }),
      );
    } catch (err) {
      this.crashed(e, err instanceof Error ? err.message : String(err));
      e.peer?.close();
      e.child?.kill();
    }
    this.emit('changed');
  }
  advanceStartup(e: ExtensionInstance, phase: import('../../shared/contracts').AppletStartupPhase) {
    const measurement = e.startupMeasurement;
    if (!measurement) return;
    const now = performance.now();
    measurement.phases.push({
      phase: measurement.phase,
      durationMs: Math.max(0, now - measurement.phaseStartedAt),
    });
    measurement.phase = phase;
    measurement.phaseStartedAt = now;
  }
  finishStartup(e: ExtensionInstance, outcome: 'success' | 'error') {
    const measurement = e.startupMeasurement;
    if (!measurement) return;
    const now = performance.now();
    e.startupTiming = {
      durationMs: Math.max(0, now - measurement.startedAt),
      outcome,
      phases: [
        ...measurement.phases,
        { phase: measurement.phase, durationMs: Math.max(0, now - measurement.phaseStartedAt) },
      ],
    };
    e.startupMeasurement = undefined;
    this.log(
      'debug',
      e.manifest.id,
      `[Startup] ${JSON.stringify({ version: e.manifest.version, ...e.startupTiming })}`,
    );
    return e.startupTiming;
  }
  crashed(e: ExtensionInstance, message: string) {
    e.fileStorageScope = undefined;
    e.settingsDelivery = undefined;
    this.executions.stop(e.manifest.id);
    if (e.state === 'stopping' || e.state === 'error') return;
    e.soundLifetime?.abort();
    const startupTiming = this.finishStartup(e, 'error');
    void closeWebAccounts(e.manifest.id);
    closeAppletPages(e.manifest.id);
    e.cacheRows = undefined;
    e.memoryStorage?.clear();
    e.dynamicPages = [];
    e.pageRevision = (e.pageRevision ?? 0) + 1;
    e.state = 'error';
    e.attention = false;
    e.error = message;
    e.commands = [];
    e.tray = [];
    this.log(
      'error',
      e.manifest.id,
      startupTiming
        ? hostText('services.extensions.startFailed', {
            name: appletDisplayName(e.manifest),
            version: e.manifest.version,
            duration: `${startupTiming.durationMs.toFixed(2)} ms`,
            message,
          })
        : message,
    );
    this.emit('changed');
  }
  async stop(e: ExtensionInstance) {
    if (e.state === 'unsupported') return;
    e.fileStorageScope = undefined;
    e.settingsDelivery = undefined;
    this.executions.stop(e.manifest.id);
    this.cancelStart(e);
    e.startupMeasurement = undefined;
    e.state = 'stopping';
    e.soundLifetime?.abort();
    await closeWebAccounts(e.manifest.id);
    closeAppletPages(e.manifest.id);
    e.cacheRows = undefined;
    e.memoryStorage?.clear();
    e.dynamicPages = [];
    e.pageRevision = (e.pageRevision ?? 0) + 1;
    e.attention = false;
    this.emit('changed');
    const child = e.child;
    try {
      if (e.peer && !e.peer.closed)
        await Promise.race([e.peer.request('deactivate'), new Promise((r) => setTimeout(r, 2000))]);
    } catch (err) {
      this.log('warn', e.manifest.id, err instanceof Error ? err.message : String(err));
    }
    e.peer?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    }
    e.child = null;
    e.peer = null;
    e.state = 'stopped';
    e.commands = [];
    e.tray = [];
    e.error = null;
    this.emit('changed');
  }
  execute(id: string, invocation?: InputInvocation) {
    for (const item of this.items.values()) {
      const page = item.dynamicPages?.find((candidate) => candidate.openCommand === id);
      if (page) {
        if (item.state !== 'running')
          throw Error(hostText('services.extensions.pageProviderStopped'));
        return this.api(item, 'host.pages.open', { id: page.id });
      }
    }
    id = this.commandAliases.get(id) ?? id;
    const running = [...this.items.values()].find(
      (x) => x.state === 'running' && x.commands.some((c) => c.id === id),
    );
    const dispatch = (item: ExtensionInstance, peer: JsonLinePeer) =>
      this.executions.run(item.manifest.id, invocation, (executionId) =>
        peer.request('command.execute', {
          id,
          executionId,
          ...(invocation?.session
            ? {
                invocation: {
                  session: invocation.session,
                  window: invocation.window,
                  process: invocation.process,
                  source: invocation.source,
                },
              }
            : {}),
        }),
      );
    if (running) {
      if (this.dependenciesBlocked(running)) throw Error(hostText('settings.appletInformation.dependenciesBlocked'));
      invocation = enterCommand(id, invocation, running.manifest.id);
      const reason = running.manifest.commands?.find((c) => c.id === id)?.retiredShellCommand
        ? hostText('shell.retired')
        : undefined;
      if (reason) throw Error(reason);
      if (!running.peer || running.peer.closed)
        throw new Error(hostText('services.extensions.disconnected'));
      return dispatch(running, running.peer);
    }
    const e = [...this.items.values()].find((item) => this.canActivateForCommand(item, id));
    if (!e) throw new Error(hostText('services.extensions.commandUnavailable'));
    invocation = enterCommand(id, invocation, e.manifest.id);
    const activation = this.queue
      .catch((err) => this.log('error', 'host', err.message))
      .then(async () => {
        if (this.shuttingDown) throw new Error(hostText('services.extensions.quitting'));
        if (e.state !== 'running') {
          if (!this.canActivateForCommand(e, id))
            throw new Error(hostText('services.extensions.commandUnavailable'));
          e.startingForCommand = true;
          try {
            await this.stop(e);
            if (this.shuttingDown) throw new Error(hostText('services.extensions.quitting'));
            this.settings.updateExtension(e.manifest.id, { enabled: true });
            await this.start(e);
          } finally {
            e.startingForCommand = false;
          }
        }
        if (
          e.state !== 'running' ||
          !e.commands.some((command) => command.id === id) ||
          !e.peer ||
          e.peer.closed
        )
          throw new Error(e.error ?? hostText('services.extensions.commandNotRegistered'));
        return e.peer;
      });
    this.queue = activation.then(
      () => {},
      () => {},
    );
    return activation.then((peer) => {
      if (this.shuttingDown) throw new Error(hostText('services.extensions.quitting'));
      if (e.state !== 'running' || e.peer !== peer || peer.closed)
        throw new Error(hostText('services.extensions.disconnected'));
      return dispatch(e, peer);
    });
  }
  customCommandProviders(): CustomCommandProvider[] {
    return [...this.items.values()]
      .filter((e) => e.manifest.customCommandTypes?.length)
      .map((e) => ({
        owner: { kind: 'applet' as const, id: e.manifest.id },
        title: appletDisplayName(e.manifest),
        types: e.manifest.customCommandTypes!,
        typeVersion: effectiveHostLanguage(),
        generation: e.runtimeSession ?? '',
        available: e.state === 'running' && appletEnabled(this.settings.value, e.manifest.id),
        invoke: async (definition, invocation) => {
          const peer = e.peer,
            generation = e.runtimeSession;
          if (!peer || peer.closed || e.state !== 'running')
            throw Error(hostText('services.extensions.providerStopped'));
          return this.executions.run(e.manifest.id, invocation, async (executionId) => {
            const cancel = () => {
              try {
                peer.send({
                  jsonrpc: '2.0',
                  method: 'customCommand.cancel',
                  params: { executionId },
                });
              } catch {
                /* Closing provider. */
              }
            };
            invocation.signal?.addEventListener('abort', cancel, { once: true });
            try {
              if (invocation.signal?.aborted)
                throw Error(hostText('services.extensions.cancelled'));
              const result = await peer.request(
                'customCommand.execute',
                {
                  definitionId: definition.id,
                  typeId: definition.typeId,
                  configVersion: definition.configVersion,
                  config: definition.config,
                  executionId,
                  invocation: {
                    session: invocation.session ?? executionId,
                    window: invocation.window ?? '',
                    process: invocation.process ?? '',
                    source: invocation.source ?? invocation.origin?.kind ?? 'local',
                  },
                },
                30000,
              );
              if (generation !== e.runtimeSession || e.state !== 'running')
                throw Error(hostText('services.extensions.providerChanged'));
              return result;
            } finally {
              invocation.signal?.removeEventListener('abort', cancel);
            }
          });
        },
      }));
  }
  restart(id: string, immediate = false) {
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        const e = this.items.get(id);
        if (!e) throw new Error(hostText('services.extensions.missing'));
        if (e.state === 'unsupported') throw Error(platformRestriction(e.manifest.platforms));
        if (this.dependenciesBlocked(e)) throw Error(hostText('settings.appletInformation.dependenciesBlocked'));
        await this.stop(e);
        if (
          (e.manifest.sourceKind === 'builtin' || appletEnabled(this.settings.value, id)) &&
          !this.shuttingDown
        ) {
          if (immediate) await this.start(e);
          else await this.schedule(e);
        }
      });
    return this.queue;
  }
  async shutdown() {
    this.shuttingDown = true;
    await this.queue.catch(() => {});
    await Promise.all([...this.items.values()].map((e) => this.stop(e)));
  }
}
export { ExtensionManager, readManifest, contained };
