import { discardRetiredMcpClient } from '../../../shared/retired-mcp-client';
import { parseProviders } from '../../../shared/providers';
import { hostText } from '../../../shared/i18n';
import {
  defaultTouchpadGestures,
  parseTouchpadGestures,
  type TouchpadGestureSettings,
} from '../../../shared/touchpad-gestures';
import { parseSpaceFolderSettings, type SpaceFolderSettings } from '../../../shared/folder-sources';

import { parseMcpToolModules, type McpToolModuleSettings } from '../../../shared/mcp-tool-modules';
import { parseCorePluginSettings, type CorePluginSettings } from '../../../shared/core-plugins/catalog';
import {
  getExtensionEnablementScope,
  parseExtensionEnablementScopes,
  type ExtensionEnablementScopes,
} from '../../../shared/extension-enablement';
import type { McpServerSettings } from '../../../shared/automation';
import { parseMcpServerSettings } from '../../core-plugins/mcp-integration/automation-network';
import { parseDeviceUiState, type DeviceUiState } from './device-ui-state';
import {
  generationSettings,
  parseGenerationSettings,
  withGenerationSettings,
  withoutGenerationSettings,
  type GenerationSettings,
} from '../../core-plugins/generation-ai/generation-settings';
import { hostSettingDefinitions } from '../../../shared/host-settings';
import {
  appletCommonKeys,
  validateAppletCommonValues,
  type AppletCommonKey,
} from '../../../shared/applet-common-settings';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionManifest, ExtensionSettings, Settings } from '../../../shared/contracts';
import { createDefaultSettings, parseSettings } from '../../../shared/settings-schema';
import { defaultAppletEnabled } from '../../../shared/applet-state';
import { fillSettingDefaults, omitSettingDefaults } from '../../../shared/settings-defaults';
import { compactAppletConfiguration, settingsStorageDefaults } from '../../../shared/settings-storage';
import {
  applyHostPageConfiguration,
  deviceOnlyHostKeys,
  hostPageConfiguration,
  hostPageForPath,
  hostPageSettingsIds,
  hostPageSettingsPaths,
  isHostPageSettingsId,
  isDeviceOnlyHostPage,
  readHostPagePath,
  writeHostPagePath,
  type HostPageConfiguration,
  type HostPageSettingsId,
} from '../../../shared/host-page-settings';
import { migrateDeviceWindowSettings } from '../../../shared/window-behavior';
import { parseSettingDefinitions } from '../../../shared/setting-definitions';
import { parseAppletPages } from '../../../shared/applet-pages';
import {
  parsePageCollections,
  validateCollectionRecords,
  type PageCollectionDefinition,
} from '../../../shared/page-collections';

export const deviceHostKeys = [
  ...hostSettingDefinitions.map((field) => field.key),
  'startAtLogon',
  'runAsAdministrator',
] as const;
export type DeviceConfiguration = Pick<ExtensionSettings, 'settings' | AppletCommonKey | 'pages'>;
export interface DeviceHostPage {
  useLocalSettings: boolean;
  configuration?: HostPageConfiguration;
}

export interface DeviceSettings {
  schemaVersion: 1;
  machineName: string;
  mcpServer?: McpServerSettings;
  generationAi?: GenerationSettings;
  space?: SpaceFolderSettings;
  mcpToolModules?: McpToolModuleSettings;
  corePlugins?: CorePluginSettings;
  extensionEnablementScopes?: ExtensionEnablementScopes;
  uiState?: DeviceUiState;
  host: Pick<Settings['host'], (typeof deviceHostKeys)[number]>;
  hostPages: Partial<Record<HostPageSettingsId, DeviceHostPage>>;
  extensions: Record<
    string,
    {
      enabled: boolean;
      useLocalSettings: boolean;
      configuration?: DeviceConfiguration;
      settings?: Record<string, unknown>;
    }
  >;
  touchpadGestures: Pick<TouchpadGestureSettings, 'inputs'>;
  collectionEnabled: Record<string, Record<string, Record<string, boolean>>>;
}
export interface DeviceCollection {
  owner: string;
  definition: PageCollectionDefinition;
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const id = (value: string) =>
  /^[a-z0-9][a-z0-9.-]{0,100}$/.test(value) &&
  !['__proto__', 'constructor', 'prototype'].includes(value);
export function deviceName(name: string) {
  if (
    !name ||
    name.length > 255 ||
    /[<>:"/\\|?*\x00-\x1f\x7f]/.test(name) ||
    /[ .]$/.test(name) ||
    name === '.' ||
    name === '..'
  )
    throw Error(hostText('services.deviceSettings.invalidComputerName'));
  return name;
}
function safeJson(value: unknown, depth = 0) {
  if (depth > 40) throw Error(hostText('services.deviceSettings.structureLimit'));
  if (value && typeof value === 'object')
    for (const [key, child] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key))
        throw Error(hostText('services.deviceSettings.invalidKey'));
      safeJson(child, depth + 1);
    }
}
export function configuration(settings: Settings, owner: string): DeviceConfiguration {
  const entry = settings.extensions[owner];
  return structuredClone({
    settings: entry?.settings ?? {},
    ...Object.fromEntries(
      appletCommonKeys().flatMap((key) => (entry?.[key] === undefined ? [] : [[key, entry[key]]])),
    ),
    ...(entry?.pages !== undefined ? { pages: entry.pages } : {}),
  });
}
export function initialDeviceSettings(
  name: string,
  shared?: Settings,
  collections: DeviceCollection[] = [],
): DeviceSettings {
  const defaults = createDefaultSettings();
  const touchpad = defaults.touchpadGestures ?? defaultTouchpadGestures();
  shared ??= defaults;
  const value: DeviceSettings = {
    schemaVersion: 1,
    machineName: deviceName(name),
    host: Object.fromEntries(
      deviceHostKeys.map((key) => [key, structuredClone(shared.host[key] ?? {})]),
    ) as DeviceSettings['host'],
    hostPages: {},
    extensions: {},
    touchpadGestures: { inputs: touchpad.inputs },
    collectionEnabled: {},
  };
  for (const [owner, entry] of Object.entries(shared.extensions))
    value.extensions[owner] = { enabled: entry.enabled, useLocalSettings: false };
  for (const { owner, definition } of collections) {
    let rows;
    try {
      rows = validateCollectionRecords(shared.extensions[owner]?.settings[definition.key] ?? []);
    } catch {
      continue;
    } // Discovery reports invalid lists; migration never activates their children.
    const states = ((value.collectionEnabled[owner] ??= {})[definition.key] ??= {});
    for (const row of rows) states[row.id] = row.enabled;
  }
  return value;
}

export function parseDeviceSettings(raw: unknown, name: string): DeviceSettings {
  raw = migrateDeviceWindowSettings(discardRetiredMcpClient(withoutGenerationSettings(raw)));
  // Discard the retired generator section independently of the other device settings.
  if (object(raw) && object(raw.generationAi) && raw.generationAi.version === 1) {
    const { generationAi: retiredGeneration, ...current } = raw;
    raw = current;
  }
  if (object(raw) && Object.hasOwn(raw, 'operationPermissions')) {
    raw = { ...raw };
    delete (raw as Record<string, unknown>).operationPermissions;
  }
  // Retire the former cross-feature registrations without affecting other device preferences.
  if (object(raw) && ('librarySources' in raw || 'folderSources' in raw)) {
    const { librarySources, folderSources, ...current } = raw;
    raw = current;
  }
  if (object(raw) && raw.schemaVersion === 1 && typeof raw.machineName === 'string')
    raw = fillSettingDefaults(raw, initialDeviceSettings(name));
  if (
    !object(raw) ||
    raw.schemaVersion !== 1 ||
    typeof raw.machineName !== 'string' ||
    raw.machineName.toLowerCase() !== deviceName(name).toLowerCase() ||
    !object(raw.host) ||
    !object(raw.hostPages) ||
    !object(raw.extensions) ||
    !object(raw.collectionEnabled) ||
    !object(raw.touchpadGestures) ||
    Object.keys(raw.touchpadGestures).some(
      (key) => !['enabled', 'inputs', 'recognition'].includes(key),
    ) ||
    Object.keys(raw).some(
      (key) =>
        ![
          'schemaVersion',
          'machineName',
          'host',
          'hostPages',
          'extensions',
          'collectionEnabled',
          'touchpadGestures',
          'uiState',
          'mcpServer',
          'generationAi',
          'space',
          'mcpToolModules',
          'corePlugins',
          'extensionEnablementScopes',
        ].includes(key),
    )
  )
    throw Error(hostText('services.deviceSettings.invalidJson'));
  safeJson(raw);
  // Read only the inputs from older PC files. Shared settings own enabled and recognition.
  const { inputs } = parseTouchpadGestures({ inputs: raw.touchpadGestures.inputs });
  if (raw.space !== undefined) {
    if (!object(raw.space) || Object.keys(raw.space).some((key) => !['folderSources', 'standardFolder'].includes(key)))
      throw Error(hostText('services.deviceSettings.invalidJson'));
    raw.space = parseSpaceFolderSettings(raw.space);
  }
  if (raw.mcpToolModules !== undefined)
    raw.mcpToolModules = parseMcpToolModules(raw.mcpToolModules);
  if (Object.hasOwn(raw, 'corePlugins')) raw.corePlugins = parseCorePluginSettings(raw.corePlugins);
  if (Object.hasOwn(raw, 'extensionEnablementScopes'))
    raw.extensionEnablementScopes = parseExtensionEnablementScopes(raw.extensionEnablementScopes);
  const uiState = raw.uiState === undefined ? undefined : parseDeviceUiState(raw.uiState);
  if (
    Object.keys(raw.host).some(
      (key) => key !== 'recordSpeechSource' && !(deviceHostKeys as readonly string[]).includes(key),
    )
  )
    throw Error(hostText('services.deviceSettings.invalidHost'));
  const probe = createDefaultSettings();
  probe.host = { ...probe.host, ...raw.host };
  for (const [owner, entry] of Object.entries(raw.extensions)) {
    if (
      !id(owner) ||
      !object(entry) ||
      typeof entry.enabled !== 'boolean' ||
      typeof entry.useLocalSettings !== 'boolean' ||
      Object.keys(entry).some(
        (key) => !['enabled', 'useLocalSettings', 'configuration', 'settings'].includes(key),
      ) ||
      (entry.settings !== undefined && !object(entry.settings)) ||
      (entry.useLocalSettings && !object(entry.configuration))
    )
      throw Error(hostText('services.deviceSettings.invalidApplet'));
    if (entry.configuration !== undefined) {
      if (
        !object(entry.configuration) ||
        Object.keys(entry.configuration).some(
          (key) => !['settings', ...appletCommonKeys(), 'pages'].includes(key),
        )
      )
        throw Error(hostText('services.deviceSettings.invalidScope'));
      probe.extensions[owner] = {
        ...entry.configuration,
        enabled: entry.enabled,
      } as ExtensionSettings;
    }
  }
  const parsedHost = parseSettings(probe).host;
  const hostPages: DeviceSettings['hostPages'] = {};
  for (const [pageId, entry] of Object.entries(raw.hostPages)) {
    // Palette owns the retired palette settings; do not import the old host page.
    if (pageId === 'text-palette') continue;
    if (
      !isHostPageSettingsId(pageId) ||
      !object(entry) ||
      typeof entry.useLocalSettings !== 'boolean' ||
      Object.keys(entry).some((key) => !['useLocalSettings', 'configuration'].includes(key)) ||
      (entry.useLocalSettings && !object(entry.configuration))
    )
      throw Error(hostText('services.deviceSettings.invalidHostPage'));
    const page: DeviceHostPage = { useLocalSettings: entry.useLocalSettings };
    if (entry.configuration !== undefined) {
      // Parse older profiles and project only the settings currently owned by each page.
      const paths = hostPageSettingsPaths(pageId);
      if (pageId === 'tray') paths.push(['host', 'trayDoubleClickCommand']);
      if (pageId === 'about') paths.push(['host', 'recordSpeechSource']);
      if (pageId === 'general')
        paths.push(
          ['host', 'fileWatchAssistanceEnabled'],
          ['host', 'fileWatchAssistanceIntervalSeconds'],
          ['host', 'soundEnabled'],
        );
      assertHostPageConfiguration(entry.configuration, paths);
      const candidate = createDefaultSettings();
      applyHostPageConfiguration(candidate, entry.configuration, pageId);
      if (pageId === 'tray') delete (candidate as Partial<Settings>).trayCommands;
      page.configuration = hostPageConfiguration(parseSettings(candidate), pageId);
    }
    hostPages[pageId] = page;
  }
  for (const [owner, groups] of Object.entries(raw.collectionEnabled)) {
    if (!id(owner) || !object(groups))
      throw Error(hostText('services.deviceSettings.invalidPages'));
    for (const [key, rows] of Object.entries(groups)) {
      if (!id(key) || !object(rows))
        throw Error(hostText('services.deviceSettings.invalidCollection'));
      for (const [item, enabled] of Object.entries(rows))
        if (!id(item) || typeof enabled !== 'boolean')
          throw Error(hostText('services.deviceSettings.invalidEnabled'));
    }
  }
  const current = raw;
  return {
    ...structuredClone(current),
    ...(uiState === undefined ? {} : { uiState }),
    touchpadGestures: { inputs },
    ...(raw.mcpServer === undefined ? {} : { mcpServer: parseMcpServerSettings(raw.mcpServer) }),
    ...(raw.generationAi === undefined
      ? {}
      : { generationAi: parseGenerationSettings(raw.generationAi) }),
    hostPages,
    host: Object.fromEntries(deviceHostKeys.map((key) => [key, parsedHost[key]])),
  } as DeviceSettings;
}
function assertHostPageConfiguration(
  value: unknown,
  paths: string[][],
): asserts value is HostPageConfiguration {
  if (!object(value)) throw Error(hostText('services.deviceSettings.invalidHostPage'));
  for (const [key, child] of Object.entries(value)) {
    const matching = paths.filter((path) => path[0] === key);
    if (!matching.length) throw Error(hostText('services.deviceSettings.invalidHostPage'));
    if (!matching.some((path) => path.length === 1))
      assertHostPageConfiguration(
        child,
        matching.map((path) => path.slice(1)),
      );
  }
}
export function deviceSettingsStorageValue(
  value: DeviceSettings,
  applets: ExtensionManifest[] = [],
) {
  const result = structuredClone(value);
  const defaults = initialDeviceSettings(value.machineName);
  result.host = (omitSettingDefaults(value.host, defaults.host) ?? {}) as DeviceSettings['host'];
  for (const pageId of hostPageSettingsIds) {
    const entry = result.hostPages[pageId];
    if (!entry) continue;
    for (const path of hostPageSettingsPaths(pageId))
      if (path[0] === 'host') delete (result.host as Record<string, unknown>)[path[1]];
    if (entry.configuration)
      entry.configuration =
        omitSettingDefaults(
          entry.configuration,
          hostPageConfiguration(settingsStorageDefaults(), pageId),
        ) ?? {};
  }
  for (const [owner, entry] of Object.entries(result.extensions))
    if (entry.configuration)
      entry.configuration = compactAppletConfiguration(
        entry.configuration,
        applets.find((a) => a.id === owner),
        owner,
      );
  return {
    ...result,
    touchpadGestures: omitSettingDefaults(value.touchpadGestures, defaults.touchpadGestures) ?? {},
  };
}
export function readDeviceManifests(roots: string[]): ExtensionManifest[] {
  const result: ExtensionManifest[] = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const directory of fs.readdirSync(root, { withFileTypes: true })) {
      if (!directory.isDirectory()) continue;
      try {
        const file = path.join(root, directory.name, 'extension.json');
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as ExtensionManifest;
        if (!id(manifest.id) || result.some((item) => item.id === manifest.id)) continue;
        validateAppletCommonValues(manifest as unknown as Record<string, unknown>, true);
        manifest.settings = parseSettingDefinitions(manifest.settings);
        manifest.pages = parseAppletPages(manifest);
        manifest.pageCollections = parsePageCollections(manifest);
        Object.assign(manifest, parseProviders(manifest as unknown as Record<string, unknown>));
        result.push(manifest);
      } catch {
        /* Invalid or unavailable manifests are diagnosed by discovery, never executed here. */
      }
    }
  }
  return result;
}
export function readDeviceCollections(roots: string[]): DeviceCollection[] {
  return readDeviceManifests(roots).flatMap((manifest) =>
    (manifest.pageCollections ?? []).map((definition) => ({ owner: manifest.id, definition })),
  );
}
export function combineSettings(
  shared: Settings,
  device: DeviceSettings,
  collections: DeviceCollection[],
  applets: ExtensionManifest[] = [],
): Settings {
  const result = structuredClone(shared);
  delete result.extensionEnablement;
  Object.assign(
    result.host,
    Object.fromEntries(deviceOnlyHostKeys.map((key) => [key, device.host[key]])),
  );
  for (const pageId of hostPageSettingsIds) {
    const entry = device.hostPages?.[pageId];
    if (isDeviceOnlyHostPage(pageId) || entry?.useLocalSettings) {
      applyHostPageConfiguration(result, entry?.configuration ?? {}, pageId);
      if (pageId === 'tray') delete (result as Partial<Settings>).trayCommands;
    }
  }
  result.touchpadGestures = {
    ...parseTouchpadGestures(shared.touchpadGestures),
    inputs: device.touchpadGestures?.inputs ?? defaultTouchpadGestures().inputs,
  };
  const appletsShared = getExtensionEnablementScope(device.extensionEnablementScopes, 'applets') === 'shared';
  const sharedAppletFlags = appletsShared ? shared.extensionEnablement?.applets : undefined;
  for (const owner of new Set([
    ...Object.keys(shared.extensions),
    ...Object.keys(device.extensions),
    ...Object.keys(sharedAppletFlags ?? {}),
  ])) {
    const local = device.extensions[owner];
    const enabled = (appletsShared ? sharedAppletFlags?.[owner]?.enabled : local?.enabled) ?? defaultAppletEnabled;
    if (!result.extensions[owner] && !local?.useLocalSettings && !local?.settings && enabled === defaultAppletEnabled)
      continue;
    const entry = (result.extensions[owner] ??= { enabled: defaultAppletEnabled, settings: {} });
    entry.enabled = enabled;
    if (local?.useLocalSettings) {
      for (const key of appletCommonKeys()) delete entry[key];
      delete entry.pages;
      Object.assign(entry, structuredClone(local.configuration));
    }
  }
  for (const applet of applets) {
    if (!applet.settingsProviders?.length) continue;
    const entry = (result.extensions[applet.id] ??= {
      enabled: defaultAppletEnabled,
      settings: {},
    });
    for (const provider of applet.settingsProviders) {
      delete entry.settings[provider.key];
      const local = device.extensions[applet.id]?.settings;
      if (local && Object.hasOwn(local, provider.key))
        entry.settings[provider.key] = structuredClone(local[provider.key]);
    }
  }
  for (const { owner, definition } of collections) {
    const rows = result.extensions[owner]?.settings[definition.key];
    if (!Array.isArray(rows)) continue;
    for (const row of rows)
      if (object(row) && typeof row.id === 'string')
        row.enabled =
          device.collectionEnabled[owner]?.[definition.key]?.[row.id] ?? defaultAppletEnabled;
  }
  return parseSettings(withGenerationSettings(result, device.generationAi));
}
/** Selectable pages start shared; fixed local pages never inherit shared configuration. */
export function initializeHostPageSettings(
  device: DeviceSettings,
  legacyShared?: Settings,
): DeviceSettings {
  if (
    hostPageSettingsIds.every((pageId) => {
      const entry = device.hostPages?.[pageId];
      return (
        entry && (!isDeviceOnlyHostPage(pageId) || (entry.useLocalSettings && entry.configuration))
      );
    })
  )
    return device;
  const legacyHost = legacyShared && omitSettingDefaults(device.host, createDefaultSettings().host);
  const legacy = legacyShared && {
    ...legacyShared,
    host: { ...legacyShared.host, ...device.host },
  };
  const result = structuredClone(device);
  result.hostPages ??= {};
  for (const pageId of hostPageSettingsIds) {
    if (isDeviceOnlyHostPage(pageId)) {
      result.hostPages[pageId] = {
        useLocalSettings: true,
        configuration: hostPageConfiguration(
          result.hostPages[pageId]?.configuration ?? createDefaultSettings(),
          pageId,
        ),
      };
      continue;
    }
    if (result.hostPages[pageId]) continue;
    const entry: DeviceHostPage = { useLocalSettings: false };
    if (legacy && hostPageConfiguration({ host: legacyHost }, pageId).host)
      entry.configuration = hostPageConfiguration(legacy, pageId);
    result.hostPages[pageId] = entry;
  }
  return result;
}
/** Route only edited fields, retaining the original shared values hidden by local overrides. */
export function splitSettings(
  next: Settings,
  before: Settings,
  originalShared: Settings,
  originalDevice: DeviceSettings,
  collections: DeviceCollection[],
  applets: ExtensionManifest[] = [],
) {
  const shared = structuredClone(originalShared),
    device = structuredClone(initializeHostPageSettings(originalDevice, originalShared));
  const generation = generationSettings(next);
  if (!equal(generationSettings(before), generation)) device.generationAi = generation;
  next = withoutGenerationSettings(next);
  before = withoutGenerationSettings(before);
  const copyChanges = (
    getTarget: () => Record<string, unknown>,
    previous: Record<string, unknown>,
    after: Record<string, unknown>,
    skip: string[],
  ) => {
    for (const key of new Set([...Object.keys(previous), ...Object.keys(after)]))
      if (!skip.includes(key) && !equal(previous[key], after[key])) {
        const target = getTarget();
        if (after[key] === undefined) delete target[key];
        else target[key] = structuredClone(after[key]);
      }
  };
  copyChanges(
    () => shared as unknown as Record<string, unknown>,
    before as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    [
      'host',
      'extensions',
      'extensionEnablement',
      'touchpadGestures',
      ...(device.hostPages.tray?.useLocalSettings ? ['trayCommands'] : []),
      ...new Set(
        hostPageSettingsIds.flatMap((pageId) => hostPageSettingsPaths(pageId).map((path) => path[0])),
      ),
    ],
  );
  if (!equal(before.touchpadGestures, next.touchpadGestures)) {
    const defaults = createDefaultSettings().touchpadGestures ?? defaultTouchpadGestures();
    const previous = { ...before.touchpadGestures, inputs: defaults.inputs };
    const updated = { ...next.touchpadGestures, inputs: defaults.inputs };
    if (!equal(previous, updated))
      shared.touchpadGestures = structuredClone(updated) as Settings['touchpadGestures'];
    device.touchpadGestures = {
      inputs: structuredClone(next.touchpadGestures?.inputs ?? defaults.inputs),
    };
  }
  copyChanges(
    () => shared.host as unknown as Record<string, unknown>,
    before.host as unknown as Record<string, unknown>,
    next.host as unknown as Record<string, unknown>,
    [
      ...deviceHostKeys,
      ...hostPageSettingsIds.flatMap((pageId) =>
        hostPageSettingsPaths(pageId)
          .filter((path) => path[0] === 'host')
          .map((path) => path[1]),
      ),
    ],
  );
  const deviceHost = device.host as unknown as Record<string, unknown>;
  for (const key of deviceHostKeys)
    if (!hostPageForPath(['host', key]) && !equal(before.host[key], next.host[key]))
      deviceHost[key] = structuredClone(next.host[key]);
  for (const pageId of hostPageSettingsIds) {
    const entry = device.hostPages[pageId]!;
    const target = entry.useLocalSettings ? entry.configuration! : shared;
    for (const path of hostPageSettingsPaths(pageId)) {
      const after = readHostPagePath(next, path);
      if (!equal(readHostPagePath(before, path), after)) writeHostPagePath(target, path, after);
    }
  }
  const shareAppletEnablement =
    getExtensionEnablementScope(device.extensionEnablementScopes, 'applets') === 'shared';
  for (const owner of new Set([
    ...Object.keys(before.extensions),
    ...Object.keys(next.extensions),
  ])) {
    const after = next.extensions[owner],
      previous = before.extensions[owner];
    if (equal(after, previous)) continue;
    if (!after) {
      delete shared.extensions[owner];
      continue;
    }
    const enabledChanged = after.enabled !== (previous?.enabled ?? defaultAppletEnabled);
    if (shareAppletEnablement) {
      if (enabledChanged) {
        const flags = ((shared.extensionEnablement ??= {}).applets ??= {});
        flags[owner] = { enabled: after.enabled };
      }
      const { enabled: _afterEnabled, ...afterSettings } = after;
      const { enabled: _beforeEnabled, ...beforeSettings } =
        previous ?? { enabled: defaultAppletEnabled, settings: {} };
      if (equal(afterSettings, beforeSettings)) continue;
    }
    const local = (device.extensions[owner] ??= {
      enabled: defaultAppletEnabled,
      useLocalSettings: false,
    });
    if (enabledChanged && !shareAppletEnablement) local.enabled = after.enabled;
    const sharedEntry = () => (shared.extensions[owner] ??= { enabled: false, settings: {} });
    copyChanges(
      () => sharedEntry() as unknown as Record<string, unknown>,
      (previous ?? {}) as unknown as Record<string, unknown>,
      after as unknown as Record<string, unknown>,
      ['enabled', 'settings', 'pages', ...appletCommonKeys()],
    );
    const candidate = configuration(next, owner);
    if (equal(candidate, configuration(before, owner))) continue;
    const fixed = applets.find((a) => a.id === owner)?.settingsProviders ?? [];
    for (const provider of fixed) {
      const key = provider.key;
      if (!equal(previous?.settings[key], after.settings[key])) {
        const values = (local.settings ??= {});
        if (Object.hasOwn(after.settings, key)) values[key] = structuredClone(after.settings[key]);
        else delete values[key];
      }
      delete candidate.settings[key];
      // Retain pre-existing shared bytes; they are never inherited by a fixed device setting.
      const original = local.useLocalSettings
        ? local.configuration?.settings
        : originalShared.extensions[owner]?.settings;
      if (original && Object.hasOwn(original, key))
        candidate.settings[key] = structuredClone(original[key]);
    }
    const raw = local.useLocalSettings ? local.configuration : configuration(originalShared, owner);
    for (const { owner: collectionOwner, definition } of collections) {
      if (owner !== collectionOwner) continue;
      const rows = candidate.settings[definition.key];
      if (!Array.isArray(rows)) continue;
      const oldRows = raw?.settings[definition.key];
      const beforeRows = previous?.settings[definition.key];
      const states = ((device.collectionEnabled[owner] ??= {})[definition.key] ??= {});
      for (const row of rows) {
        if (!object(row) || typeof row.id !== 'string') continue;
        const old = Array.isArray(oldRows)
          ? oldRows.find((item): item is Record<string, unknown> => object(item) && item.id === row.id)
          : undefined;
        const effective = Array.isArray(beforeRows)
          ? beforeRows.find(
              (item): item is Record<string, unknown> => object(item) && item.id === row.id,
            )
          : undefined;
        if ((!effective || row.enabled !== effective.enabled) && typeof row.enabled === 'boolean')
          states[row.id] = row.enabled;
        row.enabled = typeof old?.enabled === 'boolean' ? old.enabled : false;
      }
    }
    if (local.useLocalSettings) local.configuration = candidate;
    else if (!isDeepStrictEqual(candidate, raw)) {
      const stored = sharedEntry();
      stored.settings = candidate.settings;
      const storedRecord = stored as unknown as Record<string, unknown>;
      for (const key of ['pages', ...appletCommonKeys()] as const) {
        delete stored[key];
        if (candidate[key] !== undefined) storedRecord[key] = candidate[key];
      }
    }
  }
  return {
    shared: parseSettings(shared),
    device: parseDeviceSettings(device, originalDevice.machineName),
  };
}
