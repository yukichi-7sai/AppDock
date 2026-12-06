import { defaultTitlebarLayout, parseTitlebarLayout } from './titlebar';
import { discardRetiredMcpClient } from './retired-mcp-client';
import { discardStoredRetiredConditions } from './retired-command-conditions';
import { hostSettingsDefaults, hostSettingDefinitions } from './host-settings';
import { isStartPage } from './start-page';
import { isWorkspaceThemeField, themeKey, validThemeId, workspaceThemeRegions } from './theme';
import { validateSettingValue } from './setting-definitions';
import { defaultHostLanguage, validHostLanguageCode } from './host-language';
import { hostText } from './i18n';
import { parseSharedExtensionEnablement } from './extension-enablement';
import { prepareSettingsLookups } from './settings-lookups';
import { minimumZoomFactor, maximumZoomFactor } from './display-zoom';
import { displayFontKeys, validFontFamily } from './display-fonts';
import { isAccentColor, isAccentHex } from './appearance';
import { defaultTtsConfiguration, parseTtsConfiguration } from './tts';
import { defaultAiSettings, parseAiSettings } from './ai';
import { defaultImageAiSettings, parseImageAiSettings } from './image-ai';
import { parseNotificationPreferences } from './notification-types';
import {
  parseKeybindings,
  withKeybindings,
  defaultKeybindingOptions,
  parseKeybindingOptions,
} from './keybindings';
import { parseTrayMenu, trayMenuCommandIds, defaultTrayMenu } from './tray-menu';
import { parseGestures, defaultGestures } from './gestures';
import { defaultTouchpadGestures, parseTouchpadGestures } from './touchpad-gestures';
import {
  defaultCommandTriggerOptions,
  parseCommandTriggerOptions,
} from './command-trigger-options';
import type { ExtensionSettings, Settings } from './contracts';
import { validateUpdateSource } from './update-sources';
import { validPageId, parseRibbon, defaultRibbon } from './applet-pages';
import { fillSettingDefaults } from './settings-defaults';
import { restoreTriggerStackStorage } from './trigger-stacks';
import { validateAppletCommonValues } from './applet-common-settings';
import {
  defaultShortcuts,
  defaultGlobalShortcutCommands,
  parseShortcuts,
  validCommandId,
} from './commands';
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export const createFactorySettings = (): Settings => ({
  tts: defaultTtsConfiguration(),
  ai: defaultAiSettings(),
  imageAi: defaultImageAiSettings(),
  appletOrder: [],
  touchpadGestures: defaultTouchpadGestures(),
  gestures: defaultGestures(),
  keybindingOptions: defaultKeybindingOptions(),
  commandTriggerOptions: defaultCommandTriggerOptions(),
  gestureDefaultsInitialized: [],
  schemaVersion: 1,
  host: hostSettingsDefaults(),
  extensions: {},
  updates: {
    hostSource: 'github:yukichi-7sai/AppDock',
    checkHostOnAboutOpen: false,
    checkHostOnStartup: false,
    checkAppletsOnStartup: false,
    startupDelaySeconds: 10,
    notifyOnStartup: true,
    allowSameVersion: false,
  },
  shortcuts: structuredClone(defaultShortcuts),
  globalShortcutCommands: [...defaultGlobalShortcutCommands],
  trayCommands: ['appdock.open'],
  titlebar: defaultTitlebarLayout(),
  trayMenu: defaultTrayMenu(),
  pinnedCommands: [],
  ribbon: defaultRibbon(),
});

let startupDefaults: Settings | undefined;
export function setStartupSettingsDefaults(value: Settings) {
  startupDefaults = structuredClone(value);
}
export const createDefaultSettings = (): Settings =>
  startupDefaults ? structuredClone(startupDefaults) : createFactorySettings();
export function configuredAppletDefault(id: string): ExtensionSettings | undefined {
  const entries = startupDefaults?.extensions;
  return entries && Object.hasOwn(entries, id) ? structuredClone(entries[id]) : undefined;
}

export function parseSettings(
  value: unknown,
  defaults = startupDefaults ?? createFactorySettings(),
): Settings {
  value = discardRetiredMcpClient(value);
  if (object(value)) {
    const { operationPermissions: _operationPermissions, ...settings } = value;
    value = restoreTriggerStackStorage(discardStoredRetiredConditions(settings));
  }
  // Files may omit default-valued fields. Explicit invalid values still reach validation.
  if (object(value) && value.schemaVersion === 1) {
    const raw = value;
    // Sparse files omit unchanged sides. A configured item owns its position even if a
    // later factory default would put it on the omitted side (or at the root).
    const layoutDefaults = (page: 'ribbon' | 'titlebar', sides: readonly string[]) => {
      const saved = raw[page];
      const fallback = defaults[page] as unknown as Record<string, unknown>;
      if (!object(saved)) return defaults[page];
      const placed = new Set<unknown>();
      const collect = (rows: unknown) => {
        if (Array.isArray(rows))
          for (const item of rows)
            if (object(item)) {
              placed.add(item.id);
              if (Array.isArray(item.children))
                for (const child of item.children) if (object(child)) placed.add(child.id);
            }
      };
      for (const side of sides) collect(saved[side]);
      return {
        ...fallback,
        ...Object.fromEntries(
          sides
            .filter((side) => saved[side] === undefined && Array.isArray(fallback[side]))
            .map((side) => [
              side,
              (fallback[side] as import('./bar-layout').BarItem[])
                .filter((item) => !placed.has(item.id))
                .map((item) =>
                  item.children
                    ? { ...item, children: item.children.filter((c) => !placed.has(c.id)) }
                    : item,
                ),
            ]),
        ),
      };
    };
    const filled: Record<string, unknown> = fillSettingDefaults(value, {
      ...defaults,
      ribbon: layoutDefaults('ribbon', ['top', 'bottom']),
      titlebar: layoutDefaults('titlebar', ['left', 'right']),
      // Explicit legacy keyboard assignments own the layout until they are migrated.
      ...(raw.keybindings === undefined &&
      (raw.shortcuts !== undefined || raw.globalShortcutCommands !== undefined)
        ? { keybindings: undefined }
        : {}),
      // An explicit legacy command list owns its layout until its usual migration.
      ...(raw.trayMenu === undefined && raw.trayCommands !== undefined
        ? { trayMenu: undefined }
        : {}),
      ...(raw.notificationPreferences === undefined
        ? {}
        : { notificationPreferences: defaults.notificationPreferences ?? { overrides: [] } }),

      ...(raw.tts === undefined ? {} : { tts: undefined }),
    });
    // A stored trigger stack block owns all row assignments and per-input modes.
    if (raw.keybindings !== undefined) {
      for (const key of ['keybindingOptions', 'gestures', 'touchpadGestures'] as const) {
        const rawOptions = raw[key];
        const options = filled[key];
        if (!object(rawOptions) || !object(options)) continue;
        for (const field of ['inputExecutionModes', 'inputEnabled'])
          if (Object.hasOwn(rawOptions, field)) options[field] = rawOptions[field];
        if (key === 'keybindingOptions' && Object.hasOwn(rawOptions, 'inputBlockOriginalInput'))
          options.inputBlockOriginalInput = rawOptions.inputBlockOriginalInput;
      }
    }
    value = filled;
  }
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    !object(value.host) ||
    !object(value.extensions)
  )
    throw new Error(hostText('settings.settings-schema.required'));
  if (!validThemeId(value.host.theme)) throw new Error(hostText('validation.theme'));
  for (const region of workspaceThemeRegions) {
    const selection = value.host[`${region}Theme`];
    if (selection !== '' && (!validThemeId(selection) || themeKey(selection) === 'system'))
      throw new Error(hostText('validation.workspaceTheme', { key: `${region}Theme` }));
  }
  if (!isAccentColor(value.host.accentColor)) throw new Error(hostText('validation.accent'));
  if (
    typeof value.host.zoomFactor !== 'number' ||
    !Number.isFinite(value.host.zoomFactor) ||
    value.host.zoomFactor < minimumZoomFactor ||
    value.host.zoomFactor > maximumZoomFactor
  )
    throw new Error(hostText('validation.zoom'));
  for (const key of displayFontKeys)
    if (!validFontFamily(value.host[key]))
      throw new Error(hostText('validation.fontFamily', { key }));
  for (const key of ['customAccentDark', 'customAccentLight'])
    if (!isAccentHex(value.host[key])) throw new Error(hostText('validation.hostColor', { key }));
  for (const key of ['closeToTray', 'startMinimized'])
    if (typeof value.host[key] !== 'boolean')
      throw new Error(hostText('validation.hostBoolean', { key }));
  const language = value.host.language === undefined ? defaultHostLanguage : value.host.language;
  // A shared profile can select a pack installed only on another PC.
  if (!validHostLanguageCode(language)) throw new Error(hostText('language.invalid'));
  const showHints = value.host.showHints === undefined ? true : value.host.showHints;
  if (typeof showHints !== 'boolean')
    throw new Error(hostText('validation.hostBoolean', { key: 'showHints' }));
  const {
    speechPlaybackEnabled = true,
    recordSpeechText = false,
    notificationSoundEnabled = true,
    speechPlaybackVolume = 100,
    notificationSoundVolume = 100,
    notificationSoundMode = 'queued',
  } = value.host;
  for (const [key, enabled] of Object.entries({
    speechPlaybackEnabled,
    recordSpeechText,
    notificationSoundEnabled,
  })) {
    if (typeof enabled !== 'boolean') throw Error(hostText('validation.hostBoolean', { key }));
  }
  for (const [key, volume] of Object.entries({ speechPlaybackVolume, notificationSoundVolume })) {
    if (typeof volume !== 'number' || !Number.isInteger(volume) || volume < 0 || volume > 100)
      throw Error(hostText('validation.audioVolume', { key }));
  }
  if (notificationSoundMode !== 'queued' && notificationSoundMode !== 'overlay')
    throw Error(hostText('validation.notificationSoundMode'));
  const {
    shellProvider: legacyShellProvider,
    shellProviders: legacyShellProviders,
    notifications: legacyNotifications,
    textPaletteHistory: retiredPaletteHistory,
    textPaletteRows: retiredPaletteRows,
    clipboardPaletteRows: retiredClipboardRows,
    textPaletteWidth: retiredPaletteWidth,
    clipboardPaletteWidth: retiredClipboardWidth,
    paletteShowGuide: retiredPaletteGuide,
    recordSpeechSource: retiredSpeechSource,
    soundEnabled: retiredSoundEnabled,
    trayDoubleClickCommand: retiredTrayDoubleClickCommand,
    ...host
  } = value.host;
  const hardwareAcceleration =
    value.host.hardwareAcceleration === undefined ? true : value.host.hardwareAcceleration;
  if (typeof hardwareAcceleration !== 'boolean')
    throw new Error(hostText('validation.hostBoolean', { key: 'hardwareAcceleration' }));
  const startAtLogon = value.host.startAtLogon ?? false;
  const runAsAdministrator = value.host.runAsAdministrator ?? false;
  for (const key of ['startAtLogon', 'runAsAdministrator'])
    if (value.host[key] !== undefined && typeof value.host[key] !== 'boolean')
      throw new Error(hostText('validation.hostBoolean', { key }));
  const trayClickCommand =
    value.host.trayClickCommand === undefined ? 'appdock.open' : value.host.trayClickCommand;
  if (!validCommandId(trayClickCommand))
    throw new Error(hostText('settings.settings-schema.trayClick'));
  for (const field of hostSettingDefinitions)
    // These IDs can be saved even if the selected resource is unavailable on this PC.
    if (
      field.key !== 'language' &&
      field.key !== 'accentColor' &&
      field.key !== 'theme' &&
      !isWorkspaceThemeField(field.key)
    )
      validateSettingValue(field, value.host[field.key]);
  if (!Number.isSafeInteger(value.host.logFileRetentionCount))
    throw Error(hostText('logs.retention.invalid'));
  if (!Number.isSafeInteger(value.host.ribbonHoverCollapseDelayMs))
    throw Error(hostText('settings.ribbonSettings.invalidCollapseDelay'));
  if (!Number.isSafeInteger(value.host.ribbonExpandedWidth))
    throw Error(hostText('settings.ribbonSettings.invalidExpandedWidth'));
  if (!isStartPage(value.host.startPage)) throw Error(hostText('general.startPage.invalid'));
  const trayMenu = value.trayMenu === undefined ? undefined : parseTrayMenu(value.trayMenu);
  const trayCommands =
    trayMenu !== undefined
      ? trayMenuCommandIds(trayMenu)
      : value.trayCommands === undefined
        ? []
        : value.trayCommands;
  if (
    !Array.isArray(trayCommands) ||
    trayCommands.some((id) => !validCommandId(id)) ||
    new Set(trayCommands).size !== trayCommands.length
  )
    throw new Error(hostText('settings.settings-schema.trayCommands'));
  for (const [id, item] of Object.entries(value.extensions)) {
    if (
      !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(id) ||
      ['constructor', 'prototype', '__proto__'].includes(id) ||
      !object(item) ||
      typeof item.enabled !== 'boolean' ||
      !object(item.settings)
    )
      throw new Error(hostText('settings.settings-schema.extension', { id: id }));
    validateAppletCommonValues(item);
    if (item.updateSource !== undefined) validateUpdateSource(item.updateSource);
    if (
      item.pages !== undefined &&
      (!object(item.pages) ||
        Object.entries(item.pages).some(
          ([pageId, page]) =>
            !validPageId(pageId) ||
            !object(page) ||
            typeof page.display !== 'string' ||
            !['page', 'window'].includes(page.display),
        ))
    )
      throw Error(hostText('settings.settings-schema.extensionDisplay', { id: id }));
  }
  const appletOrder = value.appletOrder === undefined ? [] : value.appletOrder;
  if (
    !Array.isArray(appletOrder) ||
    appletOrder.some(
      (id) =>
        typeof id !== 'string' ||
        !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(id) ||
        ['constructor', 'prototype', '__proto__'].includes(id),
    ) ||
    new Set(appletOrder).size !== appletOrder.length
  )
    throw Error(hostText('settings.settings-schema.appletOrder'));
  const ribbon = parseRibbon(value.ribbon);
  const keybindings =
    value.keybindings === undefined ? undefined : parseKeybindings(value.keybindings);
  const keybindingDefaultsInitialized =
    value.keybindingDefaultsInitialized === undefined ? [] : value.keybindingDefaultsInitialized;
  if (
    !Array.isArray(keybindingDefaultsInitialized) ||
    keybindingDefaultsInitialized.some(
      (id) => typeof id !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(id),
    ) ||
    new Set(keybindingDefaultsInitialized).size !== keybindingDefaultsInitialized.length
  )
    throw Error(hostText('settings.settings-schema.shortcutsApplied'));
  const shortcuts = keybindings
    ? {}
    : parseShortcuts(value.shortcuts === undefined ? {} : value.shortcuts);
  const globalShortcutCommands = keybindings
    ? []
    : value.globalShortcutCommands === undefined
      ? [...defaultGlobalShortcutCommands]
      : value.globalShortcutCommands;
  if (
    !Array.isArray(globalShortcutCommands) ||
    globalShortcutCommands.some((id) => !validCommandId(id)) ||
    new Set(globalShortcutCommands).size !== globalShortcutCommands.length
  )
    throw new Error(hostText('settings.settings-schema.globalShortcuts'));
  const pinnedCommands = value.pinnedCommands === undefined ? [] : value.pinnedCommands;
  if (
    !Array.isArray(pinnedCommands) ||
    pinnedCommands.some((id) => !validCommandId(id)) ||
    new Set(pinnedCommands).size !== pinnedCommands.length
  )
    throw new Error(hostText('settings.settings-schema.pinnedCommands'));
  const updates = {
    ...defaults.updates,
    ...(object(value.updates) ? value.updates : {}),
  };
  if (value.updates !== undefined && !object(value.updates))
    throw Error(hostText('settings.settings-schema.updates'));
  validateUpdateSource(updates.hostSource);
  for (const key of [
    'checkHostOnAboutOpen',
    'checkHostOnStartup',
    'checkAppletsOnStartup',
    'notifyOnStartup',
    'allowSameVersion',
  ] as const)
    if (typeof updates[key] !== 'boolean')
      throw Error(hostText('settings.settings-schema.updateBoolean', { key: key }));
  if (
    !Number.isInteger(updates.startupDelaySeconds) ||
    updates.startupDelaySeconds < 0 ||
    updates.startupDelaySeconds > 3600
  )
    throw Error(hostText('settings.settings-schema.updateDelay'));
  const next = {
    ...(value.extensionEnablement === undefined
      ? {}
      : { extensionEnablement: parseSharedExtensionEnablement(value.extensionEnablement) }),
    ...(value.customCommands === undefined
      ? {}
      : { customCommands: parseCustomCommands(value.customCommands) }),
    tts: parseTtsConfiguration(value.tts),
    ai: parseAiSettings(value.ai),
    imageAi: parseImageAiSettings(value.imageAi),
    touchpadGestures: parseTouchpadGestures(value.touchpadGestures),
    gestures: value.gestures === undefined ? defaultGestures() : parseGestures(value.gestures),
    keybindingOptions: parseKeybindingOptions(value.keybindingOptions),
    commandTriggerOptions: parseCommandTriggerOptions(value.commandTriggerOptions),
    gestureDefaultsInitialized: parseGestureInitialized(value.gestureDefaultsInitialized),
    ...(keybindings ? { keybindings } : {}),
    ...(value.keybindingDefaultsInitialized === undefined ? {} : { keybindingDefaultsInitialized }),
    updates,
    schemaVersion: value.schemaVersion,
    extensions: value.extensions,
    host: {
      ...host,
      language,
      showHints,
      speechPlaybackEnabled,
      recordSpeechText,
      speechPlaybackVolume,
      notificationSoundEnabled,
      notificationSoundVolume,
      notificationSoundMode,
      trayClickCommand,
      hardwareAcceleration,
      startAtLogon,
      runAsAdministrator,
    },
    titlebar: parseTitlebarLayout(value.titlebar),
    trayCommands,
    ...(trayMenu === undefined ? {} : { trayMenu }),
    shortcuts,
    globalShortcutCommands,
    pinnedCommands,
    appletOrder,
    ...(value.notificationPreferences === undefined
      ? {}
      : { notificationPreferences: parseNotificationPreferences(value.notificationPreferences) }),
    ribbon,
    ...(Object.hasOwn(value, 'profile') ? { profile: structuredClone(value.profile) } : {}),
  };
  const parsed = structuredClone(next) as unknown as Settings;
  const result = keybindings ? withKeybindings(parsed, keybindings) : parsed;
  prepareSettingsLookups(result);
  return result;
}
function parseGestureInitialized(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => !validCommandId(v)))
    throw Error(hostText('settings.settings-schema.gesturesApplied'));
  return [...new Set(value)] as string[];
}
import { parseCustomCommands } from './custom-commands';
