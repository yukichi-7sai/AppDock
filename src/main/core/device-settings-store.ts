import { migrateWindowSettings, migrateDeviceWindowSettings } from '../../shared/window-behavior';
import { discardRetiredMcpClient } from '../../shared/retired-mcp-client';
import { removeRetiredMcpClientFiles } from './retired-mcp-client';
import { discardInvalidStoredAssets } from './settings-optional-assets';
import { discardRetiredSettings } from '../../shared/retired-settings';
import { parseMcpToolModules, type McpToolModuleSettings } from '../../shared/mcp-tool-modules';
import { corePluginCatalog, parseCorePluginSettings } from '../../shared/core-plugins/catalog';
import {
  getExtensionEnablementScope,
  isExtensionEnablementKind,
  type ExtensionEnablementKind,
  type ExtensionEnablementScope,
  type ExtensionEnablementSettings,
} from '../../shared/extension-enablement';
import { hostText } from '../../shared/i18n';
import { appletSecretPath } from './applet-secret-assets';
import { auditChanges, beginAudit } from './audit-log';
import { parseSpaceFolderSettings, type SpaceFolderSettings } from '../../shared/folder-sources';

import type { McpServerSettings } from '../../shared/automation';
import { hostStartupTiming } from './host-startup-timing';
import fs from 'node:fs';
import { appletEnabled, defaultAppletEnabled } from '../../shared/applet-state';
import path from 'node:path';
import type { StateStorage } from './state-storage';
import { parseDeviceUiState } from './device-ui-state';
import { validUiStateKey } from '../../shared/applet-ui-state';
import {
  SettingsStore,
  SettingsConflictError,
  atomicWrite,
  writeTransactionBytes,
  settingsCredentialFiles,
  type SettingsRecoveryPlan,
  type SettingsInitializationPlan,
  type SettingsAsset,
  type SettingsAssetRecovery,
  type SettingsCredentialScope,
  type SettingsScope,
  storedSettingRecord,
  isObject,
} from './settings';
import type { Settings, ExtensionManifest, ExtensionSnapshot } from '../../shared/contracts';
import { getTrayMenu } from '../../shared/tray-menu';
import type { CollectionBinding } from '../../shared/page-collections';
import { createDefaultSettings, parseSettings } from '../../shared/settings-schema';
import { appletCommonKeys } from '../../shared/applet-common-settings';
import {
  applyHostPageConfiguration,
  hostPageConfiguration,
  hostPageForPath,
  hostPageSettingsIds,
  isDeviceOnlyHostPage,
  canSwitchHostPageSettings,
  type HostPageSettingsId,
} from '../../shared/host-page-settings';
import {
  settingsStorageValue,
  gestureFilesSettingsRecord,
  restoreSettingsCollections,
  restoreAppletConfiguration,
} from '../../shared/settings-storage';
import {
  combineSettings,
  configuration,
  deviceName,
  initialDeviceSettings,
  initializeHostPageSettings,
  parseDeviceSettings,
  splitSettings,
  deviceSettingsStorageValue,
  deviceHostKeys,
  type DeviceCollection,
  type DeviceSettings,
} from './device-settings';
import { withGenerationSettings, withoutGenerationSettings } from './generation-settings';
import { assertTtsServerNameChanges } from '../../shared/tts';
import {
  triggerStackKey,
  triggerStacks,
  withTriggerStacks,
  type TriggerStack,
  type TriggerStackKind,
} from '../../shared/trigger-stacks';
import type { GestureResetFolder } from '../../shared/settings-page';
import { GestureFiles, type GestureFileChange } from './gesture-files';
import { initialDataDirectory } from './initial-data';
import { commandTriggerKinds } from '../../shared/command-triggers';
import { CustomCommandFiles, type CustomCommandFileChange } from './custom-command-files';
import { customCommandVersion, customItems, jsonObject } from '../../shared/custom-commands';
import { watchDataFolder } from './watch-data-folder';

type DefinitionFileChange = GestureFileChange | CustomCommandFileChange;

type TransactionFile =
  | SettingsAssetRecovery
  | DefinitionFileChange
  | {
      scope: SettingsScope;
      before: string;
      after: string;
    };
interface Journal {
  version: 1;
  machineName: string;
  committed: boolean;
  files: (TransactionFile | { scope: 'local' })[];
}
const isCredentialScope = (scope: string): scope is SettingsCredentialScope =>
  Object.hasOwn(settingsCredentialFiles, scope);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const read = (file: string) => {
  return fs.readFileSync(file);
};

/** One persisted settings view shared by GUI, Applets and automation. */
export class DeviceSettingsStore extends SettingsStore {
  readonly shared: SettingsStore;
  readonly device: SettingsStore<DeviceSettings>;
  private readonly marker: string;
  private readonly journal: string;
  private readonly gestureFiles: GestureFiles;
  private usingGestureFiles = false;
  private readonly customFiles: CustomCommandFiles;
  private usingCustomFiles = false;
  private stopCustomWatch?: () => void;
  private mutating = false;
  private recoveryNeedsReload = false;
  private loaded = false;
  private healthKeys = new Set<string>();
  private deviceConfiguration = '';
  override get writesBlocked() {
    return super.writesBlocked;
  }
  override set writesBlocked(value: boolean) {
    super.writesBlocked = value;
    if (this.shared) this.shared.writesBlocked = value;
    if (this.device) this.device.writesBlocked = value;
  }
  private runChildWrite<T, R>(store: SettingsStore<T>, fn: () => R): R {
    const blocked = store.writesBlocked;
    store.writesBlocked = false;
    try {
      return fn();
    } finally {
      store.writesBlocked = blocked;
    }
  }
  private configurationSignature(value: DeviceSettings) {
    const { uiState: _uiState, mcpServer: _mcpServer, ...configuration } = value;
    return JSON.stringify(configuration);
  }
  readMcpServer() {
    if (this.device.recovered || this.writesBlocked)
      throw Error(hostText('services.deviceSettingsStore.recoveryRequired'));
    return this.device.value.mcpServer;
  }
  readSpaceFolders(): SpaceFolderSettings {
    return structuredClone(this.device.value.space ?? { folderSources: [] });
  }
  saveSpaceFolders(next: SpaceFolderSettings, previous: SpaceFolderSettings) {
    if (this.writesBlocked || this.mutating || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.busy'));
    this.device.reload();
    if (this.device.recovered || !same(previous, this.readSpaceFolders()))
      throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
    this.device.save(
      { ...this.device.value, space: parseSpaceFolderSettings({ ...next }) },
      this.device.revision,
    );
  }
  saveMcpServer(next: McpServerSettings, previous: McpServerSettings | undefined) {
    if (this.writesBlocked || this.mutating || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.busy'));
    this.device.reload();
    if (!same(previous, this.readMcpServer()))
      throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
    this.device.save({ ...this.device.value, mcpServer: next }, this.device.revision);
  }
  get mcpToolModulesError() {
    return this.device.recovered ? hostText('services.mcpToolModules.readFailed') : undefined;
  }
  mcpToolModules(): Readonly<McpToolModuleSettings> {
    return this.device.recovered ? {} : (this.device.value.mcpToolModules ?? {});
  }
  saveMcpToolModule(id: string, enabled: boolean) {
    if (!this.loaded || this.writesBlocked || this.mutating || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.busy'));
    this.device.reload();
    if (this.mcpToolModulesError) throw Error(this.mcpToolModulesError);
    const device = this.device.value;
    const mcpToolModules = parseMcpToolModules({ ...device.mcpToolModules, [id]: { enabled } });
    this.device.save({ ...device, mcpToolModules }, this.device.revision);
  }
  extensionEnablementScope(kind: ExtensionEnablementKind): ExtensionEnablementScope {
    return getExtensionEnablementScope(this.device.value.extensionEnablementScopes, kind);
  }
  extensionEnablementSettings(): ExtensionEnablementSettings {
    const group = (kind: ExtensionEnablementKind) => ({
      scope: this.extensionEnablementScope(kind),
      sharedExists: this.shared.value.extensionEnablement?.[kind] !== undefined,
    });
    return {
      revision: this.revision,
      writable: !this.writesBlocked && !this.device.recovered && !this.shared.recovered,
      groups: { corePlugins: group('corePlugins'), applets: group('applets') },
    };
  }
  setExtensionEnablementScope(
    kind: unknown,
    scope: unknown,
    revision: unknown,
    initialize: unknown,
  ) {
    if (
      !isExtensionEnablementKind(kind) ||
      (scope !== 'device' && scope !== 'shared') ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      typeof initialize !== 'boolean'
    )
      throw Error(hostText('settings.extensionEnablement.invalid'));
    this.assertRevision(revision);
    const view = this.extensionEnablementSettings();
    if (!view.writable) throw Error(hostText('services.deviceSettingsStore.targetRecoveryRequired'));
    const group = view.groups[kind];
    if (group.scope === scope) return this.snapshot();
    if (initialize !== (scope === 'shared' && !group.sharedExists))
      throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
    const device = structuredClone(this.device.value);
    device.extensionEnablementScopes = { ...device.extensionEnablementScopes, [kind]: scope };
    const shared = structuredClone(this.shared.value);
    if (initialize) {
      const flags =
        kind === 'corePlugins'
          ? structuredClone(device.corePlugins ?? {})
          : Object.fromEntries(
              Object.entries(device.extensions).map(([id, { enabled }]) => [id, { enabled }]),
            );
      (shared.extensionEnablement ??= {})[kind] = flags;
    }
    return this.commitPair(shared, device, revision);
  }
  readCorePlugins() {
    const shared = this.extensionEnablementScope('corePlugins') === 'shared';
    return {
      value: structuredClone(
        (shared ? this.shared.value.extensionEnablement?.corePlugins : this.device.value.corePlugins) ?? {},
      ),
      revision: this.revision,
      unavailable: this.writesBlocked || this.device.recovered || (shared && this.shared.recovered),
    };
  }
  saveCorePluginEnabled(id: string, enabled: boolean, expectedRevision: number) {
    if (!corePluginCatalog.some((plugin) => plugin.id === id && !('activation' in plugin)) || typeof enabled !== 'boolean')
      throw Error(hostText('services.deviceSettings.invalidJson'));
    this.assertRevision(expectedRevision);
    const saved = this.readCorePlugins();
    if (saved.unavailable) throw Error(hostText('services.deviceSettingsStore.targetRecoveryRequired'));
    if (saved.value[id]?.enabled === enabled) return saved;
    const corePlugins = parseCorePluginSettings({ ...saved.value, [id]: { enabled } });
    const device = this.device.value;
    const shared = this.shared.value;
    if (this.extensionEnablementScope('corePlugins') === 'shared')
      this.commitPair({ ...shared, extensionEnablement: { ...shared.extensionEnablement, corePlugins } }, device, expectedRevision);
    else this.commitPair(shared, { ...device, corePlugins }, expectedRevision);
    return this.readCorePlugins();
  }
  reloadDeviceForWrite() {
    if (!this.loaded || this.writesBlocked || this.mutating || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.busy'));
    try {
      this.device.reload();
    } catch {
      throw Error(hostText('services.deviceSettingsStore.targetRecoveryRequired'));
    }
  }
  override uiStateStorage(
    section:
      | 'ribbon'
      | 'spaceView'
      | 'spaceManagement'
      | 'logs'
      | 'commandCenter'
      | 'gestureAssignments'
      | 'notificationCenter'
      | 'jobCenter'
      | 'systemManagement'
      | 'applets'
      | 'windows',
    key?: string,
    entryKey?: string,
  ): StateStorage {
    if (
      (section === 'windows' || section === 'applets') !== (typeof key === 'string' && !!key) ||
      (section === 'applets'
        ? !validUiStateKey(key) || !validUiStateKey(entryKey)
        : entryKey !== undefined) ||
      (key && ['__proto__', 'constructor', 'prototype'].includes(key))
    )
      throw Error('Invalid UI state target');
    const current = () =>
      section === 'applets'
        ? this.device.value.uiState?.applets?.[key!]?.[entryKey!]
        : section === 'windows'
          ? this.device.value.uiState?.windows?.[key!]
          : this.device.value.uiState?.[section];
    let previous: unknown;
    let read = false;
    return {
      read: () => {
        if (section === 'applets') {
          if (this.mutating || fs.existsSync(this.journal))
            throw Error(hostText('services.deviceSettingsStore.busy'));
          this.device.reload();
          if (this.device.recovered || this.writesBlocked)
            throw Error(hostText('services.deviceSettingsStore.recoveryRequired'));
        }
        read = true;
        previous = structuredClone(current());
        return structuredClone(previous);
      },
      write: (value) => {
        if (!read) throw Error('Read UI state before saving');
        if (this.writesBlocked || this.mutating || fs.existsSync(this.journal))
          throw Error(hostText('services.deviceSettingsStore.busy'));
        this.device.reload();
        if (this.device.recovered || !same(previous, current()))
          throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
        const next = structuredClone(this.device.value);
        const ui = (next.uiState ??= {});
        const uiRecord = ui as Record<string, unknown>;
        if (section === 'applets') ((ui.applets ??= {})[key!] ??= {})[entryKey!] = value;
        else if (section === 'windows') ((ui.windows ??= {}) as Record<string, unknown>)[key!] = value;
        else uiRecord[section] = value;
        next.uiState = parseDeviceUiState(ui);
        this.device.save(next, this.device.revision);
        previous = structuredClone(current());
      },
    };
  }
  hostPageLocalSettings(pageId: HostPageSettingsId) {
    return (
      isDeviceOnlyHostPage(pageId) ||
      (this.device.value.hostPages[pageId]?.useLocalSettings ?? false)
    );
  }
  override settingScope(path: readonly string[]): SettingsScope {
    if (path[0] === 'extensions' && path[2] === 'enabled')
      return this.extensionEnablementScope('applets');
    if (
      path[0] === 'extensions' &&
      path[2] === 'settings' &&
      this.applets()
        .find((a) => a.id === path[1])
        ?.settingsProviders?.some((p) => p.key === path[3])
    )
      return 'device';
    if (
      ['ai', 'tts', 'imageAi'].includes(path[0]) ||
      (path[0] === 'touchpadGestures' && path[1] === 'inputs') ||
      (path[0] === 'notificationPreferences' && path[1] === 'speech' && path[2] === 'connectionId')
    )
      return 'device';
    const pageId = hostPageForPath(path);
    if (pageId) return this.hostPageLocalSettings(pageId) ? 'device' : 'shared';
    return path[0] === 'host' && (deviceHostKeys as readonly string[]).includes(path[1])
      ? 'device'
      : 'shared';
  }
  override storedValue(): Record<string, unknown> {
    const shared = this.shared.storedValue(),
      device = this.device.storedValue();
    const result = structuredClone(shared);
    delete result.operationPermissions;
    delete result.mcpToolModules;
    delete result.corePlugins;
    delete result.extensionEnablement;
    const host: Record<string, unknown> = isObject(result.host) ? result.host : (result.host = {});
    const deviceHost = isObject(device.host) ? device.host : undefined;
    for (const key of deviceHostKeys) {
      const pageId = hostPageForPath(['host', key]);
      if (pageId) continue;
      delete host[key];
      if (deviceHost && Object.hasOwn(deviceHost, key)) host[key] = deviceHost[key];
    }
    const deviceHostPages = isObject(device.hostPages) ? device.hostPages : undefined;
    for (const pageId of hostPageSettingsIds) {
      const rawEntry = deviceHostPages?.[pageId];
      const entry = isObject(rawEntry) ? rawEntry : undefined;
      if (isDeviceOnlyHostPage(pageId) || entry?.useLocalSettings)
        applyHostPageConfiguration(
          result as Partial<Settings>,
          (isObject(entry?.configuration) ? entry.configuration : {}) as Partial<Settings>,
          pageId,
        );
    }
    return withGenerationSettings(result, this.device.value.generationAi) as Record<string, unknown>;
  }
  override appletConfigurationScope(owner: string): 'shared' | 'device' {
    return this.localSettings(owner) ? 'device' : 'shared';
  }
  override storedAppletConfiguration(owner: string): Record<string, unknown> {
    const deviceExtensions = this.device.storedValue().extensions;
    const rawLocal = isObject(deviceExtensions) ? deviceExtensions[owner] : undefined;
    const local = isObject(rawLocal) ? rawLocal : undefined;
    const sharedExtensions = this.shared.storedValue().extensions;
    const entry = local?.useLocalSettings
      ? local.configuration
      : isObject(sharedExtensions)
        ? sharedExtensions[owner]
        : undefined;
    const savedEnabled = this.extensionEnablementScope('applets') === 'shared'
      ? this.shared.value.extensionEnablement?.applets?.[owner]?.enabled
      : this.device.value.extensions[owner]?.enabled;
    const { enabled: _legacyEnabled, ...configuration } = isObject(entry) ? entry : {};
    return savedEnabled === undefined ? configuration : { ...configuration, enabled: savedEnabled };
  }
  confirmedAppletSources() {
    if (!this.loaded || this.mutating || this.writesBlocked || fs.existsSync(this.journal)) return;
    const shared = this.shared.confirmedValue();
    const device = this.device.confirmedValue();
    if (shared && device) return { shared: shared.extensions, device: device.extensions };
  }
  override storedSettingOverrides(owner: string, collection?: CollectionBinding) {
    if (owner === 'appdock') return storedSettingRecord(this.storedValue(), owner);
    const shared = this.shared.storedValue(),
      device = this.device.storedValue();
    const actualOwner = collection?.owner ?? owner;
    const deviceExtensions = isObject(device.extensions) ? device.extensions : undefined;
    const rawLocal = deviceExtensions?.[actualOwner];
    const local = isObject(rawLocal) ? rawLocal : undefined;
    const raw = local?.useLocalSettings
      ? { extensions: { [actualOwner]: local.configuration } }
      : shared;
    const record = { ...storedSettingRecord(raw, owner, collection) };
    if (!collection) {
      const localSettings = isObject(local?.settings) ? local.settings : undefined;
      for (const provider of this.applets().find((a) => a.id === owner)?.settingsProviders ?? []) {
        delete record[provider.key];
        if (localSettings && Object.hasOwn(localSettings, provider.key))
          record[provider.key] = localSettings[provider.key];
      }
    }
    if (collection) {
      delete record.enabled;
      const collectionEnabled = isObject(device.collectionEnabled)
        ? device.collectionEnabled
        : undefined;
      const ownerCollections = collectionEnabled?.[collection.owner];
      const states = isObject(ownerCollections) ? ownerCollections[collection.key] : undefined;
      if (isObject(states) && Object.hasOwn(states, collection.itemId))
        record.enabled = states[collection.itemId];
    }
    return record;
  }
  constructor(
    file: string,
    private localRoot: string,
    readonly machineName: string,
    private collections: () => DeviceCollection[] = () => [],
    private applets: () => ExtensionManifest[] = () => [],
    recoveryRoot = localRoot,
    private initialData = initialDataDirectory,
  ) {
    super(file);
    deviceName(machineName);
    const backups = path.join(recoveryRoot, 'settings-backups');
    const deviceBackups = path.join(backups, 'device', machineName.toLowerCase());
    this.marker = path.join(deviceBackups, 'initialized.json');
    this.journal = path.join(recoveryRoot, 'settings-transactions', 'settings.json');
    this.gestureFiles = new GestureFiles(path.dirname(file));
    this.customFiles = new CustomCommandFiles(path.dirname(file));
    this.shared = new SettingsStore(file, backups, {
      cleanStored: (raw) => migrateWindowSettings(discardRetiredMcpClient(discardRetiredSettings(raw))),
      defaults: createDefaultSettings,
      parse: (raw) => {
        const stored =
          jsonObject(raw) && raw.customCommandFilesVersion === 1
            ? { ...raw, customCommands: undefined }
            : raw;
        return restoreSettingsCollections(
          parseSettings(withoutGenerationSettings(stored)),
          this.applets(),
        );
      },
      serialize: (value) =>
        withoutGenerationSettings(
          settingsStorageValue(
            value,
            this.applets(),
            this.usingGestureFiles,
            this.usingCustomFiles,
          ),
        ),
    });
    this.device = new SettingsStore(
      path.join(path.dirname(file), `settings-${machineName}.json`),
      deviceBackups,
      {
        cleanStored: (raw) => migrateDeviceWindowSettings(discardRetiredMcpClient(raw)),
        defaults: () => initialDeviceSettings(machineName),
        parse: (raw) => {
          const value = parseDeviceSettings(raw, machineName);
          const applets = this.applets();
          for (const [owner, entry] of Object.entries(value.extensions))
            if (entry.configuration)
              entry.configuration = restoreAppletConfiguration(
                entry.configuration,
                applets.find((a) => a.id === owner),
                owner,
              );
          return value;
        },
        serialize: (value) => deviceSettingsStorageValue(value, this.applets()),
        transientChange: (before, after) =>
          same(before.mcpServer, after.mcpServer) &&
          this.configurationSignature(before) === this.configurationSignature(after),
      },
    );
    for (const store of [this.shared, this.device]) {
      store.on('changed', () => {
        if (
          store === this.device &&
          this.deviceConfiguration === this.configurationSignature(this.device.value)
        )
          return;
        if (this.loaded && !this.mutating) this.refreshCombined(true);
      });
      store.on('statusChanged', () => {
        if (!this.mutating) this.syncHealth();
      });
    }
    const spaceExtensionSettings = () => {
      const view = this.device.value.uiState?.spaceView;
      return [view?.extensionEnabled, view?.extensionOrder, view?.extensionDisabledSuffixes,
        view?.extensionDisabledThumbnailSuffixes, view?.extensionSettings];
    };
    let spaceExtensions = spaceExtensionSettings();
    this.device.on('changed', () => {
      const next = spaceExtensionSettings();
      if (same(spaceExtensions, next)) return;
      spaceExtensions = next;
      this.emit('spaceExtensionsChanged');
    });
  }
  private syncHealth() {
    const keys = new Set<string>();
    for (const [scope, store] of [
      ['shared', this.shared],
      ['device', this.device],
    ] as const) {
      for (const issue of store.health.all()) {
        const key = `${scope}-${issue.key}`;
        keys.add(key);
        this.health.set(
          key,
          issue.kind,
          0,
          issue.immediate,
          hostText('services.deviceSettingsStore.scopedIssue', {
            scope: String(
              scope === 'device'
                ? hostText('services.deviceSettingsStore.deviceScope')
                : hostText('services.deviceSettingsStore.sharedScope'),
            ),
            message: String(issue.message.replaceAll('settings.json', path.basename(store.file))),
          }),
        );
      }
    }
    for (const key of this.healthKeys) if (!keys.has(key)) this.health.clear(key);
    this.healthKeys = keys;
    this.recovered = this.shared.recovered || this.device.recovered;
  }
  private sharedWithFiles(shared: Settings) {
    if (this.usingGestureFiles) shared = withTriggerStacks(shared, this.gestureFiles.stacks);
    return this.usingCustomFiles
      ? {
          ...shared,
          customCommands: { version: customCommandVersion, items: this.customFiles.items },
        }
      : shared;
  }
  private refreshCombined(notify: boolean, allowBlockedWrite = false) {
    if (this.recoveryNeedsReload) return;
    const shared = this.sharedWithFiles(this.shared.value);
    const initialized = initializeHostPageSettings(this.device.value, shared);
    if (
      initialized !== this.device.value &&
      !this.shared.recovered &&
      !this.device.recovered &&
      (!this.writesBlocked || allowBlockedWrite)
    ) {
      const mutating = this.mutating;
      this.mutating = true;
      try {
        if (allowBlockedWrite)
          this.runChildWrite(this.device, () => this.device.save(initialized, this.device.revision));
        else this.device.save(initialized, this.device.revision);
      } finally {
        this.mutating = mutating;
      }
    }
    this.value = hostStartupTiming.measure('settingsCombine', () =>
      combineSettings(shared, initialized, this.collections(), this.applets()),
    );
    this.deviceConfiguration = this.configurationSignature(this.device.value);
    this.syncHealth();
    this.revision++;
    if (notify) this.emit('changed', this.snapshot());
  }
  private persistMarker() {
    if (!fs.existsSync(this.marker))
      atomicWrite(
        this.marker,
        JSON.stringify({ schemaVersion: 1, machineName: this.machineName }),
        { previous: undefined },
      );
  }
  private loadDevice() {
    if (!fs.existsSync(this.device.file) && !this.device.backupCandidate()) {
      if (fs.existsSync(this.marker)) {
        this.device.recovered = true;
        this.device.health.set('read', 'read-unavailable');
        throw Error(hostText('services.deviceSettingsStore.recoveryRequired'));
      }
      atomicWrite(
        this.device.file,
        this.device.serialize(
          initializeHostPageSettings(
            initialDeviceSettings(this.machineName, this.shared.value, this.collections()),
          ),
        ),
        { previous: undefined },
      );
    }
    this.device.load();
    this.persistMarker();
  }
  override load() {
    if (this.mutating) throw Error(hostText('services.deviceSettingsStore.busy'));
    this.recoverTransaction();
    this.shared.load();
    this.loadDevice();
    this.loadDefinitionFiles();
    this.recoveryNeedsReload = false;
    this.loaded = true;
    this.refreshCombined(false);
    try {
      removeRetiredMcpClientFiles(this.localRoot);
      this.health.clear('retired-mcp-client');
    } catch {
      this.health.set('retired-mcp-client', 'save-failed');
    }
    return this.snapshot();
  }
  private readGestureFiles() {
    const { changed, issuesChanged } = this.gestureFiles.scan();
    if (issuesChanged) this.emit('gestureFileIssuesChanged');
    this.health.clear('gesture-files');
    return changed;
  }
  get gestureFileIssues() {
    return this.gestureFiles.issues;
  }
  get fileBackedGestures() {
    return this.usingGestureFiles;
  }
  ensureGestureDirectory(kind: TriggerStackKind | 'all') {
    if (!this.usingGestureFiles) throw Error(hostText('services.gestureFiles.invalid'));
    return this.gestureFiles.directory(kind, true);
  }
  private gestureResetPreview?: { scope: string; revision: number; changes: GestureFileChange[] };
  previewGestureReset(scope: TriggerStackKind | 'page', revision: number): GestureResetFolder[] {
    this.assertRevision(revision);
    if (!this.usingGestureFiles) throw Error(hostText('services.gestureFiles.invalid'));
    const kinds = scope === 'page' ? commandTriggerKinds : [scope];
    const changes = this.gestureFiles.resetChanges(this.initialData, kinds);
    const folders = new Map<TriggerStackKind, GestureResetFolder>();
    for (const kind of kinds)
      folders.set(kind, {
        kind,
        directory: this.gestureFiles.directory(kind),
        created: 0,
        updated: 0,
        removed: 0,
      });
    for (const change of changes) {
      const folder = folders.get(change.kind)!;
      if (change.after === null) folder.removed++;
      else if (change.before === null) folder.created++;
      else folder.updated++;
    }
    this.gestureResetPreview = { scope, revision, changes };
    return [...folders.values()];
  }
  resetGestureAssignments(scope: TriggerStackKind | 'page', revision: number) {
    this.assertRevision(revision);
    const preview = this.gestureResetPreview;
    const kinds = scope === 'page' ? commandTriggerKinds : [scope];
    if (
      !preview ||
      preview.scope !== scope ||
      preview.revision !== revision ||
      !same(preview.changes, this.gestureFiles.resetChanges(this.initialData, kinds))
    )
      throw Error(hostText('settings.inputError.confirmationChanged'));
    const saved = this.commitPair(
      this.shared.value, this.device.value, revision, undefined, [], preview.changes,
    );
    this.gestureResetPreview = undefined;
    return saved;
  }
  gestureAssignmentTarget(expected: unknown) {
    this.assertRevision(this.revision);
    if (!this.usingGestureFiles || !expected || typeof expected !== 'object')
      throw Error(hostText('services.gestureFiles.invalid'));
    const { kind, input } = expected as TriggerStack;
    this.gestureFiles.file({ kind, input });
    const before = this.gestureFiles.assignmentBytes({ kind, input });
    const current = triggerStacks(this.value, kind).find((stack) => stack.input === input);
    if (!same(current ?? { kind, input, executionMode: 'inherit', entries: [] }, expected))
      throw new SettingsConflictError(hostText('settings.commandTriggers.conflict'));
    const change: GestureFileChange = { scope: 'gesture', kind, input, before, after: null };
    return {
      assigned: !!current,
      change,
    };
  }
  gestureClipboardFile(trigger: Pick<GestureFileChange, 'kind' | 'input'>) {
    const file = this.gestureFiles.file(trigger);
    const root = path.dirname(this.gestureFiles.root);
    const expected = path.join(fs.realpathSync.native(root), path.relative(root, file));
    if (
      !fs.lstatSync(file).isFile() ||
      fs.realpathSync.native(file).toLowerCase() !== expected.toLowerCase()
    )
      throw Error(hostText('services.gestureFiles.invalid'));
    return expected;
  }
  saveGestureAssignment(change: GestureFileChange) {
    if (this.writesBlocked) throw Error(hostText('services.deviceSettingsStore.restoring'));
    this.assertRevision(this.revision);
    if (this.gestureFiles.assignmentBytes(change) !== change.before)
      throw new SettingsConflictError(hostText('settings.commandTriggers.conflict'));
    if (change.before !== change.after)
      this.commitPair(this.shared.value, this.device.value, this.revision, undefined, [], [change]);
  }
  saveStartupDefaults(value: Settings, revision: number) {
    const damaged = new Set(this.gestureFileIssues.map(triggerStackKey));
    if (damaged.size) {
      const good = triggerStacks(value).filter((stack) => !damaged.has(triggerStackKey(stack)));
      const retained = this.gestureFiles.stacks.filter((stack) =>
        damaged.has(triggerStackKey(stack)),
      );
      value = withTriggerStacks(value, [...good, ...retained]);
    }
    return this.save(value, revision);
  }
  private readCustomFiles() {
    const result = this.customFiles.scan();
    // A changed catalog publishes its issues with the same settings revision.
    if (result.issuesChanged && !result.changed) this.emit('customCommandFileIssuesChanged');
    return result.changed;
  }
  get customCommandFilesById() {
    return this.customFiles.filesById;
  }
  get customCommandFileIssues() {
    return this.customFiles.issues;
  }
  ensureCustomCommandDirectory() {
    this.customFiles.ensureDirectory();
    return this.customFiles.root;
  }
  private loadDefinitionFiles(allowBlockedWrite = false) {
    this.readGestureFiles();
    this.readCustomFiles();
    if (this.shared.recovered) {
      this.usingGestureFiles ||= fs.existsSync(this.gestureFiles.root);
      this.usingCustomFiles ||=
        fs.existsSync(this.customFiles.root) &&
        (!this.shared.value.customCommands ||
          this.shared.value.customCommands.version === customCommandVersion);
      return;
    }
    const before = read(this.shared.file);
    const raw = JSON.parse(before.toString('utf8').replace(/^\uFEFF/, ''));
    if (raw.gestureFilesVersion !== undefined && raw.gestureFilesVersion !== 1)
      throw Error(hostText('services.gestureFiles.invalid'));
    if (raw.customCommandFilesVersion !== undefined && raw.customCommandFilesVersion !== 1)
      throw Error(hostText('services.customCommandFiles.invalid'));
    this.usingGestureFiles = true;
    // Preserve an unsupported legacy block until the user explicitly replaces it.
    this.usingCustomFiles =
      raw.customCommandFilesVersion === 1 ||
      !raw.customCommands ||
      raw.customCommands.version === customCommandVersion;
    const splitGestures = raw.gestureFilesVersion !== 1;
    const newCommandFolder = this.usingCustomFiles && raw.customCommandFilesVersion !== 1;
    if (newCommandFolder) this.customFiles.ensureDirectory();
    // A gesture-split profile with no inline commands already has the correct contents.
    const legacyCommands = customItems(this.shared.value.customCommands);
    const splitCommands =
      newCommandFolder && (splitGestures || raw.customCommands !== undefined || legacyCommands.length > 0);
    if (!splitGestures && !splitCommands) return;
    let files: DefinitionFileChange[] = [];
    let stored = raw;
    if (splitGestures) {
      files = this.gestureFiles.changes(triggerStacks(this.shared.value), true);
      this.gestureFiles.createDirectories();
      stored = gestureFilesSettingsRecord(stored);
    }
    if (splitCommands) {
      files = files.concat(
        this.customFiles.changes(legacyCommands, true),
      );
      stored = { ...stored, customCommandFilesVersion: 1 };
      delete stored.customCommands;
    }
    this.commitPair(
      this.shared.value,
      this.device.value,
      this.revision,
      undefined,
      [],
      files,
      {
        before,
        after: JSON.stringify(stored, null, 2) + '\n',
      },
      allowBlockedWrite,
    );
  }
  override assertRevision(revision: number) {
    // Finish a partially applied backup before an edit can serialize over its inline definitions.
    if (this.recoveryNeedsReload && !this.mutating && !fs.existsSync(this.journal)) this.reload();
    this.checkRevision(revision);
  }
  private checkRevision(revision: number, nestedSplit = false) {
    if ((this.mutating && !nestedSplit) || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.busy'));
    for (const store of [this.shared, this.device]) {
      try {
        store.assertRevision(store.revision);
      } catch (error) {
        if (!store.recovered) throw error;
      }
    }
    const gestureChanged = this.usingGestureFiles && this.readGestureFiles();
    const customChanged = this.usingCustomFiles && this.readCustomFiles();
    if (!nestedSplit) {
      if ((gestureChanged || customChanged) && this.loaded) this.refreshCombined(true);
      this.syncHealth();
    }
    if (revision !== this.revision)
      throw new SettingsConflictError(hostText('services.deviceSettingsStore.revisionConflict'));
  }
  private fileFor(scope: SettingsScope | SettingsCredentialScope) {
    return isCredentialScope(scope)
      ? path.join(this.localRoot, settingsCredentialFiles[scope])
      : this.storeFor(scope).file;
  }
  private storeFor(scope: SettingsScope) {
    return scope === 'device' ? this.device : this.shared;
  }
  private transactionPath(item: TransactionFile) {
    if (item.scope === 'gesture') return this.gestureFiles.file(item);
    if (item.scope === 'custom-command') return this.customFiles.transactionFile(item);
    if (item.scope === 'applet-secret')
      return appletSecretPath(this.localRoot, item.owner, item.key);
    return this.fileFor(item.scope);
  }
  private recoverTransaction() {
    if (!fs.existsSync(this.journal)) return;
    try {
      const journal = JSON.parse(fs.readFileSync(this.journal, 'utf8')) as Journal;
      if (
        journal.version !== 1 ||
        journal.machineName.toLowerCase() !== this.machineName.toLowerCase() ||
        typeof journal.committed !== 'boolean' ||
        !Array.isArray(journal.files) ||
        new Set(
          journal.files.map((item) =>
            item.scope === 'gesture'
              ? JSON.stringify([item.scope, item.kind, item.input])
              : item.scope === 'custom-command'
                ? item.scope + '/' + item.relative.toLowerCase()
                : item.scope === 'applet-secret'
                  ? `${item.scope}/${item.owner}/${item.key}`
                  : item.scope,
          ),
        ).size !== journal.files.length
      )
        throw Error('journal schema');
      // Older journals may include the retired generation file alongside active settings.
      const files = journal.files.filter(
        (item): item is TransactionFile =>
          item.scope !== 'local' && (item.scope as string) !== 'mcp-secrets',
      );
      for (const item of files) {
        if (item.scope === 'gesture' || item.scope === 'custom-command') {
          this.transactionPath(item);
          if (
            ![item.before, item.after].every(
              (value) =>
                value === null ||
                (typeof value === 'string' &&
                  Buffer.from(value, 'base64').toString('base64') === value),
            )
          )
            throw Error('definition file journal entry');
          continue;
        }
        if (item.scope === 'applet-secret') {
          appletSecretPath(this.localRoot, item.owner, item.key);
          if (
            ![item.before, item.after].every(
              (v) => v === null || (typeof v === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(v)),
            )
          )
            throw Error('secret journal entry');
          continue;
        }
        const credential = isCredentialScope(item.scope);
        if (
          (!credential && item.scope !== 'shared' && item.scope !== 'device') ||
          (typeof item.before !== 'string' && !(credential && item.before === null)) ||
          typeof item.after !== 'string' ||
          !/^[A-Za-z0-9+/=]*$/.test((item.before ?? '') + item.after)
        )
          throw Error('journal entry');
        // An explicitly reset secret document may contain invalid original bytes.
        for (const text of credential ? [item.after] : [item.before!, item.after]) {
          const value = JSON.parse(
            Buffer.from(text, 'base64')
              .toString('utf8')
              .replace(/^\uFEFF/, ''),
          );
          if (credential) {
            if (
              !value ||
              value.version !== 1 ||
              !value.entries ||
              typeof value.entries !== 'object' ||
              Array.isArray(value.entries)
            )
              throw Error('secret journal schema');
          } else if (item.scope === 'shared')
            parseSettings(withoutGenerationSettings(discardInvalidStoredAssets(value)));
          else parseDeviceSettings(discardInvalidStoredAssets(value), this.machineName);
        }
      }
      if (!journal.committed) {
        // Check every target before restoring any file; never overwrite an external writer.
        for (const item of files) {
          const file = this.transactionPath(item);
          const current = fs.existsSync(file) ? read(file).toString('base64') : null;
          // Synchronized definition files are independent. Keep a later external edit (including
          // malformed bytes) for the file scanner and roll back the other unchanged targets.
          if (
            current !== item.before &&
            current !== item.after &&
            item.scope !== 'gesture' &&
            item.scope !== 'custom-command'
          )
            throw Error('external settings change');
        }
        for (const item of files.reverse()) {
          if (item.scope === 'custom-command' && item.previousRelative !== undefined) {
            this.customFiles.applyCaseRename(item, true);
            continue;
          }
          const file = this.transactionPath(item),
            current = fs.existsSync(file) ? read(file) : undefined;
          if ((current?.toString('base64') ?? null) === item.after)
            writeTransactionBytes(file, item.before, item.after);
        }
      }
      fs.unlinkSync(this.journal);
      this.health.clear('transaction');
    } catch {
      this.health.set('transaction', 'save-failed');
      throw Error(hostText('services.deviceSettingsStore.unsafeRecovery'));
    }
  }
  private commitPair(
    shared: Settings,
    device: DeviceSettings,
    revision: number,
    asset?: SettingsAsset,
    rewrite: SettingsScope[] = [],
    definitionChanges: DefinitionFileChange[] = [],
    initialSplit?: { before: Buffer; after: string },
    allowBlockedWrite = false,
  ) {
    shared = parseSettings(withoutGenerationSettings(shared));
    device = parseDeviceSettings(device, this.machineName);
    if (this.writesBlocked && !allowBlockedWrite)
      throw Error(hostText('services.deviceSettingsStore.restoring'));
    // Only a definition-file split can join its caller's recovery or reload.
    const nestedSplit = this.mutating && initialSplit !== undefined;
    this.checkRevision(revision, nestedSplit);
    const files: TransactionFile[] = [...definitionChanges];
    const gesturesChanged = definitionChanges.some((change) => change.scope === 'gesture');
    const commandsChanged = definitionChanges.some((change) => change.scope === 'custom-command');
    const auditBefore = {
      shared: this.shared.value,
      device: this.device.value,
      ...(gesturesChanged ? { gestures: this.gestureFiles.stacks } : {}),
      ...(commandsChanged ? { customCommands: this.customFiles.items } : {}),
    };
    if (
      initialSplit ||
      (this.usingGestureFiles
        ? this.shared.serialize(shared) !== this.shared.serialize(this.shared.value)
        : !same(shared, this.shared.value)) ||
      rewrite.includes('shared')
    )
      files.push({
        scope: 'shared',
        before: (initialSplit?.before ?? read(this.shared.file)).toString('base64'),
        after: Buffer.from(initialSplit?.after ?? this.shared.serialize(shared)).toString('base64'),
      });
    if (!same(device, this.device.value) || rewrite.includes('device'))
      files.push({
        scope: 'device',
        before: read(this.device.file).toString('base64'),
        after: Buffer.from(this.device.serialize(device)).toString('base64'),
      });
    for (const item of files)
      if (
        (item.scope === 'shared' || item.scope === 'device') &&
        this.storeFor(item.scope).recovered
      )
        throw Error(hostText('services.deviceSettingsStore.targetRecoveryRequired'));
    if (asset?.recovery) files.unshift(asset.recovery);
    if (asset?.recoveries) files.unshift(...asset.recoveries);
    if (!files.length && !asset) return this.snapshot();
    this.mutating = true;
    const journal: Journal = { version: 1, machineName: this.machineName, committed: false, files };
    let wroteJournal = false;
    let needsFileRecovery = false;
    try {
      atomicWrite(this.journal, JSON.stringify(journal), { previous: undefined });
      wroteJournal = true;
      asset?.commit();
      needsFileRecovery = true;
      for (const item of files)
        if (item.scope === 'custom-command' && item.previousRelative !== undefined)
          this.customFiles.applyCaseRename(item);
        else if (item.scope === 'gesture' || item.scope === 'custom-command')
          writeTransactionBytes(this.transactionPath(item), item.after, item.before);
        else if (item.scope === 'shared')
          this.shared.withoutAudit(() => {
            if (initialSplit) {
              atomicWrite(this.shared.file, initialSplit.after, { previous: initialSplit.before });
              this.shared.reload();
            } else if (allowBlockedWrite)
              this.runChildWrite(this.shared, () => this.shared.save(shared, this.shared.revision));
            else this.shared.save(shared, this.shared.revision);
          });
        else if (item.scope === 'device')
          this.device.withoutAudit(() => {
            if (allowBlockedWrite)
              this.runChildWrite(this.device, () => this.device.save(device, this.device.revision));
            else this.device.save(device, this.device.revision);
          });
      journal.committed = true;
      atomicWrite(this.journal, JSON.stringify(journal));
      try {
        fs.unlinkSync(this.journal);
      } catch {
        this.health.set('transaction', 'save-failed');
      } // Durable success must never roll back assets or the OS task.
    } catch (error) {
      try {
        asset?.rollback();
      } catch {
        // The asset may already have written journaled files even if its commit threw.
        needsFileRecovery = true;
      }
      try {
        if (wroteJournal) {
          if (needsFileRecovery) this.recoverTransaction();
          else fs.unlinkSync(this.journal);
        }
      } catch {
        this.health.set('transaction', 'save-failed');
      }
      this.health.set('save', 'save-failed');
      if (!fs.existsSync(this.journal)) {
        for (const store of [this.shared, this.device])
          try {
            store.withoutAudit(() => store.reload());
          } catch {
            /* Retain last-good with its read error. */
          }
        this.readGestureFiles();
        this.readCustomFiles();
        if (!nestedSplit) this.refreshCombined(this.loaded);
      }
      throw error;
    } finally {
      this.mutating = nestedSplit;
      if (!nestedSplit) this.syncHealth();
    }
    this.health.clear('save');
    if (gesturesChanged) this.readGestureFiles();
    if (commandsChanged) this.readCustomFiles();
    if (!nestedSplit) this.refreshCombined(this.loaded, allowBlockedWrite);
    auditChanges(
      'settings',
      auditBefore,
      {
        shared: this.shared.value,
        device: this.device.value,
        ...(gesturesChanged ? { gestures: this.gestureFiles.stacks } : {}),
        ...(commandsChanged ? { customCommands: this.customFiles.items } : {}),
      },
      this.revision,
    );
    if (asset?.recovery || asset?.recoveries?.length)
      beginAudit({ source: 'settings', name: 'credentials.change' }).emit({
        event: 'change',
        status: 'succeeded',
        changes: { scope: asset.recovery?.scope ?? 'applet-secret', credentialChanged: true },
        evidence: { settingsSaved: true },
      });
    return this.snapshot();
  }
  override save(
    value: unknown,
    revision: number,
    asset?: SettingsAsset,
    rewrite: SettingsScope[] = [],
  ) {
    if (this.writesBlocked) throw Error(hostText('services.deviceSettingsStore.restoring'));
    this.assertRevision(revision);
    const next = restoreSettingsCollections(parseSettings(value), this.applets());
    assertTtsServerNameChanges(this.value.tts?.connections ?? [], next.tts?.connections ?? []);
    const split = splitSettings(
      next,
      this.value,
      this.shared.value,
      this.device.value,
      this.collections(),
      this.applets(),
    );
    const gestures = this.usingGestureFiles ? this.gestureFiles.changes(triggerStacks(next)) : [];
    const replaceUnsupported =
      !this.usingCustomFiles &&
      next.customCommands?.version === customCommandVersion &&
      !!this.shared.value.customCommands &&
      !this.shared.recovered;
    if (
      this.usingCustomFiles &&
      next.customCommands &&
      next.customCommands.version !== customCommandVersion
    )
      throw Error(hostText('services.customCommands.fixedStorageVersion'));
    const commands =
      (this.usingCustomFiles && !same(next.customCommands, this.value.customCommands)) ||
      replaceUnsupported
        ? this.customFiles.changes(customItems(next.customCommands), replaceUnsupported)
        : [];
    if (replaceUnsupported) {
      this.customFiles.ensureDirectory();
      this.usingCustomFiles = true;
      rewrite = [...rewrite, 'shared'];
    }
    try {
      return this.commitPair(split.shared, split.device, revision, asset, rewrite, [
        ...gestures,
        ...commands,
      ]);
    } catch (error) {
      if (replaceUnsupported) this.usingCustomFiles = false;
      throw error;
    }
  }
  setLocalSettings(
    owner: string,
    enabled: boolean,
    revision: number,
    validate?: (value: Settings) => void,
    disposition: 'keep' | 'share' | 'clear' = 'keep',
  ) {
    if (this.writesBlocked) throw Error(hostText('services.deviceSettingsStore.restoring'));
    this.assertRevision(revision);
    if (typeof enabled !== 'boolean')
      throw Error(hostText('services.deviceSettingsStore.appletMissing'));
    if (!['keep', 'share', 'clear'].includes(disposition) || (enabled && disposition !== 'keep'))
      throw Error(hostText('services.deviceSettingsStore.invalidScope'));
    const shared = structuredClone(this.shared.value);
    const next = structuredClone(this.device.value);
    const entry = (next.extensions[owner] ??= {
      enabled:
        this.extensionEnablementScope('applets') === 'shared'
          ? defaultAppletEnabled
          : appletEnabled(this.value, owner),
      useLocalSettings: false,
    });
    if (entry.useLocalSettings === enabled) return this.snapshot();
    if (enabled && !entry.configuration) {
      if (this.shared.recovered)
        throw Error(hostText('services.deviceSettingsStore.sharedRecoveryBeforeCopy'));
      entry.configuration = configuration(this.value, owner);
      for (const provider of this.applets().find((a) => a.id === owner)?.settingsProviders ?? [])
        delete entry.configuration.settings[provider.key];
    }
    if (!enabled && this.shared.recovered)
      throw Error(hostText('services.deviceSettingsStore.sharedRecoveryBeforeSwitch'));
    if (!enabled && disposition === 'share') {
      const stored = (shared.extensions[owner] ??= { enabled: false, settings: {} });
      const candidate = configuration(this.value, owner);
      for (const provider of this.applets().find((a) => a.id === owner)?.settingsProviders ?? []) {
        delete candidate.settings[provider.key];
        if (Object.hasOwn(stored.settings, provider.key))
          candidate.settings[provider.key] = structuredClone(stored.settings[provider.key]);
      }
      // Collection flags remain local. Copy only the original persisted configuration values.
      for (const { owner: collectionOwner, definition } of this.collections()) {
        if (collectionOwner !== owner) continue;
        const rows = candidate.settings[definition.key];
        const raw = entry.configuration?.settings[definition.key];
        if (Array.isArray(rows))
          for (const row of rows) {
            const original = Array.isArray(raw)
              ? raw.find((item) => item?.id === row.id)
              : undefined;
            row.enabled = original?.enabled ?? false;
          }
      }
      stored.settings = candidate.settings;
      delete stored.pages;
      for (const key of appletCommonKeys()) delete stored[key];
      Object.assign(stored, candidate);
    }
    if (!enabled && disposition !== 'keep') delete entry.configuration;
    entry.useLocalSettings = enabled;
    parseDeviceSettings(next, this.machineName);
    validate?.(
      combineSettings(this.sharedWithFiles(shared), next, this.collections(), this.applets()),
    );
    return this.commitPair(parseSettings(shared), next, revision);
  }
  localSettings(owner: string) {
    return this.device.value.extensions[owner]?.useLocalSettings ?? false;
  }
  setHostPageLocalSettings(
    pageId: HostPageSettingsId,
    enabled: boolean,
    revision: number,
    validate?: (value: Settings) => void,
    disposition: 'keep' | 'share' | 'clear' = 'keep',
    applets: ExtensionSnapshot[] = [],
  ) {
    if (this.writesBlocked) throw Error(hostText('services.deviceSettingsStore.restoring'));
    this.assertRevision(revision);
    if (
      !canSwitchHostPageSettings(pageId) ||
      typeof enabled !== 'boolean' ||
      !['keep', 'share', 'clear'].includes(disposition) ||
      (enabled && disposition !== 'keep')
    )
      throw Error(hostText('services.deviceSettingsStore.invalidScope'));
    const shared = structuredClone(this.shared.value);
    const next = structuredClone(initializeHostPageSettings(this.device.value, shared));
    const entry = next.hostPages[pageId]!;
    if (entry.useLocalSettings === enabled) return this.snapshot();
    if (enabled && !entry.configuration) {
      if (this.shared.recovered)
        throw Error(hostText('services.deviceSettingsStore.sharedRecoveryBeforeCopy'));
      entry.configuration = hostPageConfiguration(this.value, pageId);
      if (pageId === 'tray' && this.value.trayMenu === undefined)
        entry.configuration.trayMenu = getTrayMenu(this.value, applets);
    }
    if (!enabled && this.shared.recovered)
      throw Error(hostText('services.deviceSettingsStore.sharedRecoveryBeforeSwitch'));
    if (!enabled && disposition === 'share')
      applyHostPageConfiguration(shared, hostPageConfiguration(this.value, pageId), pageId);
    if (!enabled && disposition !== 'keep') delete entry.configuration;
    entry.useLocalSettings = enabled;
    const parsed = parseDeviceSettings(next, this.machineName);
    validate?.(
      combineSettings(this.sharedWithFiles(shared), parsed, this.collections(), this.applets()),
    );
    return this.commitPair(parseSettings(shared), parsed, revision);
  }
  targetFile(scope: SettingsScope) {
    return this.fileFor(scope);
  }
  diagnostics() {
    return (['shared', 'device'] as const).map((scope) => {
      const store = this.storeFor(scope);
      return {
        scope,
        path: store.file,
        recovered: store.recovered,
        errors: store.health.all().map((item) => item.message),
        canRestore: store.recovered && !!store.backupCandidate(),
      };
    });
  }
  override watch(
    onError: (error: Error) => void,
    assistance?: import('./file-watch-assistance').FileWatchAssistance,
  ) {
    this.stopCustomWatch?.();
    this.stopCustomWatch = watchDataFolder(
      this.customFiles.root,
      'custom-command-files',
      () => {
        if (!this.mutating && this.usingCustomFiles && this.readCustomFiles())
          this.refreshCombined(true);
      },
      onError,
      assistance,
    );
    this.shared.watch(onError, assistance);
    this.device.watch(onError, assistance);
    this.gestureFiles.watch(
      () => {
        if (!this.mutating && this.usingGestureFiles && this.readGestureFiles())
          this.refreshCombined(true);
      },
      (error) => {
        this.health.set(
          'gesture-files',
          'read-unavailable',
          0,
          false,
          hostText('services.gestureFiles.invalid'),
        );
        onError(error);
      },
      assistance,
    );
  }
  override reload() {
    if (this.mutating) throw Error(hostText('services.deviceSettingsStore.busy'));
    this.recoverTransaction();
    this.mutating = true;
    try {
      this.shared.reload();
      if (this.loaded) this.device.reload();
      else this.loadDevice();
      this.loadDefinitionFiles(this.recoveryNeedsReload);
      this.recoveryNeedsReload = false;
      this.loaded = true;
    } finally {
      this.mutating = false;
      this.syncHealth();
    }
    this.refreshCombined(true);
    return this.snapshot();
  }
  private recoveryStore(scope?: SettingsScope) {
    return scope ? this.storeFor(scope) : this.device.recovered ? this.device : this.shared;
  }
  override backupCandidate() {
    return this.recoveryStore().backupCandidate();
  }
  recoveryPath() {
    return this.recoveryStore().file;
  }
  private assertRecoveryIdle() {
    if (this.mutating || fs.existsSync(this.journal))
      throw Error(hostText('services.deviceSettingsStore.unsafeRecovery'));
  }
  override prepareRecovery(file?: string, scope?: SettingsScope): SettingsRecoveryPlan {
    this.assertRecoveryIdle();
    const store = this.recoveryStore(scope);
    return {
      ...store.prepareRecovery(file),
      scope: store === this.device ? 'device' : 'shared',
    };
  }
  override restoreRecovery(plan: SettingsRecoveryPlan) {
    return this.applyRecovery(plan);
  }
  override prepareInitialization(scope?: SettingsScope): SettingsInitializationPlan {
    this.assertRecoveryIdle();
    const store = this.recoveryStore(scope);
    return {
      ...store.prepareInitialization(),
      scope: store === this.device ? 'device' : 'shared',
    };
  }
  override initializeSettings(plan: SettingsInitializationPlan) {
    return this.applyRecovery(plan);
  }
  private applyRecovery(plan: SettingsRecoveryPlan | SettingsInitializationPlan) {
    this.assertRecoveryIdle();
    const target = this.recoveryStore(plan.scope);
    const previousRevision = target.revision;
    const previousCustomFiles = this.usingCustomFiles;
    const previousGestureFiles = this.usingGestureFiles;
    let applied = false;
    let publish = false;
    this.mutating = true;
    try {
      if ('candidate' in plan) {
        if (target === this.shared) {
          // Keep inline commands when serializing an older backup for the file split below.
          const raw = JSON.parse(read(plan.candidate).toString('utf8').replace(/^\uFEFF/, ''));
          if (raw.customCommands && raw.customCommandFilesVersion === undefined)
            this.usingCustomFiles = false;
        }
        target.restoreRecovery(plan);
      } else target.initializeSettings(plan);
      applied = true;
      // Startup recovery relaunches before loading the other scope and its definitions.
      if (this.loaded) {
        this.persistMarker();
        this.loadDefinitionFiles(true);
        this.recoveryNeedsReload = false;
        this.refreshCombined(false, true);
        publish = true;
      }
    } catch (error) {
      this.usingCustomFiles = previousCustomFiles;
      this.usingGestureFiles = previousGestureFiles;
      if (applied) {
        this.recoveryNeedsReload = true;
      } else if (
        this.loaded && !this.recoveryNeedsReload &&
        error instanceof SettingsConflictError && target.revision !== previousRevision
      ) {
        // A healthy sync received during confirmation supersedes the requested recovery.
        this.refreshCombined(false);
        publish = true;
      }
      throw error;
    } finally {
      this.mutating = false;
      if (publish) this.emit('changed', this.snapshot());
      else this.syncHealth();
    }
    return this.snapshot();
  }
  override restoreBackup(revision: number) {
    if (revision !== this.revision)
      throw new SettingsConflictError(hostText('services.deviceSettingsStore.changed'));
    return this.restoreRecovery(this.prepareRecovery());
  }
  override close() {
    this.stopCustomWatch?.();
    this.gestureFiles.close();
    this.shared.close();
    this.device.close();
    super.close();
  }
}
