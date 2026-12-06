import type { ExtensionManifest, ExtensionSettings, Settings } from './contracts';
import { configuredAppletDefault, createDefaultSettings } from './settings-schema';
import { getKeybindings } from './keybindings';
import { fillSettingDefaults, omitSettingDefaults, settingsObject } from './settings-defaults';
import { customCommandVersion } from './custom-commands';
import { triggerStacks } from './trigger-stacks';
import { appletCommonDefinitions, type AppletCommonKey } from './applet-common-settings';

export function appletConfigurationDefaults(applet?: ExtensionManifest, id = applet?.id) {
  return fillSettingDefaults(configuredAppletConfiguration(id), {
    settings: Object.fromEntries(
      (applet?.settings ?? [])
        .filter((field) => field.default !== undefined)
        .map((field) => [field.key, field.default]),
    ),
    ...Object.fromEntries(
      appletCommonDefinitions(applet)
        .filter((field) => field.default !== undefined)
        .map((field) => [field.key, field.default]),
    ),
    pages: Object.fromEntries(
      (applet?.pages ?? []).map((page) => [page.id, { display: page.defaultDisplay ?? 'page' }]),
    ),
  });
}

function configuredAppletConfiguration(id: string | undefined) {
  const entry = id && configuredAppletDefault(id);
  if (!entry) return undefined;
  const { enabled: _enabled, updateSource: _updateSource, ...configuration } = entry;
  return configuration;
}

export function compactAppletConfiguration<
  T extends Pick<ExtensionSettings, 'settings' | 'pages' | AppletCommonKey>,
>(value: T, applet?: ExtensionManifest, id = applet?.id): T {
  if (!applet && (!id || !configuredAppletDefault(id))) return structuredClone(value);
  const result: Record<string, unknown> =
    omitSettingDefaults(value, appletConfigurationDefaults(applet, id)) ?? {};
  const pages = settingsObject(result.pages) ? result.pages : undefined;
  // A retained future page property still needs display for the existing page parser.
  for (const [pageId, page] of Object.entries(value.pages ?? {})) {
    const currentPage = pages?.[pageId];
    if (settingsObject(currentPage) && currentPage.display === undefined)
      currentPage.display = page.display;
  }
  // A configuration's presence isolates it from the shared file, even when all fields use defaults.
  const settings = settingsObject(result.settings) ? result.settings : (result.settings = {});
  for (const collection of applet?.pageCollections ?? []) {
    const rows = settings[collection.key];
    if (Array.isArray(rows)) {
      const defaults = collectionFieldDefaults(applet!, collection);
      settings[collection.key] = rows.map((row) =>
        settingsObject(row) ? (omitSettingDefaults(row, defaults) ?? {}) : row,
      );
    }
  }
  return result as unknown as T;
}

function collectionFieldDefaults(
  applet: ExtensionManifest,
  collection: NonNullable<ExtensionManifest['pageCollections']>[number],
) {
  const fields = applet.settings?.find((field) => field.key === collection.key)?.fields ?? [];
  const defaults = Object.fromEntries(
    fields
      .filter((field) => field.default !== undefined && !field.propertyPath)
      .map((field) => [field.key, field.default]),
  );
  for (const field of collection.fields)
    if (field.default !== undefined && !field.propertyPath) defaults[field.key] = field.default;
  // Registration identity is never defaulted away, even for a malformed declaration.
  delete defaults.id;
  return defaults;
}

export function restoreAppletConfiguration<
  T extends Pick<ExtensionSettings, 'settings' | 'pages' | AppletCommonKey>,
>(value: T, applet?: ExtensionManifest, id = applet?.id): T {
  const result = fillSettingDefaults(value, configuredAppletConfiguration(id)) as T;
  if (!applet) return result;
  for (const collection of applet.pageCollections ?? []) {
    const rows =
      result.settings[collection.key] === undefined
        ? applet.settings?.find((field) => field.key === collection.key)?.default
        : result.settings[collection.key];
    if (Array.isArray(rows)) {
      let defaults: Record<string, unknown> | undefined;
      result.settings[collection.key] = rows.map((row) => {
        if (!settingsObject(row)) return row;
        defaults ??= collectionFieldDefaults(applet, collection);
        return fillSettingDefaults(row, defaults);
      });
    }
  }
  return result;
}

export function restoreSettingsCollections(value: Settings, applets: ExtensionManifest[]) {
  const result = structuredClone(value);
  for (const [id, entry] of Object.entries(result.extensions))
    result.extensions[id] = restoreAppletConfiguration(
      entry,
      applets.find((applet) => applet.id === id),
      id,
    );
  return result;
}

export function settingsStorageDefaults(): Settings {
  const defaults = createDefaultSettings();
  return {
    ...defaults,
    keybindings: getKeybindings(defaults),
    notificationPreferences: defaults.notificationPreferences ?? { overrides: [] },
    customCommands: defaults.customCommands ?? { version: customCommandVersion, items: [] },
  };
}

/** Preserve all unrelated raw fields, including explicit defaults, when splitting a profile. */
export function gestureFilesSettingsRecord(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const stored: Record<string, unknown> = { ...raw, gestureFilesVersion: 1 };
  for (const key of ['triggerStacks', 'keybindings', 'shortcuts', 'globalShortcutCommands'])
    delete stored[key];
  for (const key of ['gestures', 'touchpadGestures', 'keybindingOptions']) {
    const current = stored[key];
    if (!current || typeof current !== 'object' || Array.isArray(current)) continue;
    const options: Record<string, unknown> = { ...(current as Record<string, unknown>) };
    delete options.inputEnabled;
    delete options.inputExecutionModes;
    if (key === 'keybindingOptions') delete options.inputBlockOriginalInput;
    if (key !== 'keybindingOptions') delete options.bindings;
    stored[key] = options;
  }
  return stored;
}

export function settingsStorageValue(
  value: Settings,
  applets: ExtensionManifest[] = [],
  separateTriggerFiles = false,
  separateCustomCommandFiles = false,
): Record<string, unknown> {
  const defaults = settingsStorageDefaults();
  const result: Record<string, unknown> = omitSettingDefaults(value, defaults) ?? {};
  if (separateTriggerFiles) result.gestureFilesVersion = 1;
  else {
    const stacks = triggerStacks(value);
    if (JSON.stringify(stacks) !== JSON.stringify(triggerStacks(defaults)))
      result.triggerStacks = { version: 1, items: stacks };
  }
  delete result.keybindings;
  delete result.shortcuts;
  delete result.globalShortcutCommands;
  for (const key of ['keybindingOptions', 'gestures', 'touchpadGestures']) {
    const section = result[key];
    if (!settingsObject(section)) continue;
    delete section.inputEnabled;
    delete section.inputExecutionModes;
    if (key === 'keybindingOptions') delete section.inputBlockOriginalInput;
    if (key !== 'keybindingOptions') delete section.bindings;
    if (!Object.keys(section).length) delete result[key];
  }
  if (separateCustomCommandFiles) {
    delete result.customCommands;
    result.customCommandFilesVersion = 1;
  } else if (settingsObject(result.customCommands))
    result.customCommands.version = value.customCommands!.version;
  result.schemaVersion = 1;
  // Keep compatibility metadata and the identity of known/unknown Applets.
  const extensions = structuredClone(value.extensions) as unknown as Record<
    string,
    Record<string, unknown>
  >;
  for (const [id, entry] of Object.entries(value.extensions)) {
    const applet = applets.find((a) => a.id === id);
    extensions[id] = compactAppletConfiguration(entry, applet, id) as unknown as Record<
      string,
      unknown
    >;
    const updateSource =
      defaults.extensions[id]?.updateSource ??
      (applet?.updateRepository ? `github:${applet.updateRepository}` : undefined);
    if (entry.updateSource === updateSource) delete extensions[id].updateSource;
  }
  result.extensions = extensions;
  // An empty group still records that the shared setting was initialized.
  if (value.extensionEnablement !== undefined)
    result.extensionEnablement = structuredClone(value.extensionEnablement);
  return result;
}
