import { desktopActionIds } from './windows-desktop';
import { mouseClickButtons } from '../mouse-click-commands';
import { platformCommandIds } from '../platform-commands';
import type { HostTextKey } from '../i18n';
import type { DesktopPlatform } from '../platform-support';
import type { IconName } from '../ui-icon-name';
import { spaceExtensionCatalog, type CorePluginExtension } from './space-extensions';

export interface CorePluginDefinition {
  id: string;
  icon: IconName;
  titleKey: HostTextKey;
  descriptionKey: HostTextKey;
  platforms: readonly DesktopPlatform[];
  activation?: 'platform';
  requestAdministratorFor?: 'inputHost';
  customCommandTypes?: readonly string[];
  disableMessageKey?: HostTextKey;
  extensions?: readonly CorePluginExtension[];
  pages: readonly string[];
  commands: readonly { id: string; page?: string }[];
}

// Settings subpages keep their existing IDs and are visible from the saved startup preference.
export const gesturePluginIds = {
  shortcuts: 'key-gestures',
  gestures: 'mouse-gestures',
  'touchpad-gestures': 'touchpad-gestures',
} as const;

export const pluginSettingsPages = {
  ...gesturePluginIds,
  ai: 'generation-ai',
  'image-ai': 'generation-ai',
  tts: 'generation-ai',
  'ai-tools': 'mcp-integration',
  'mcp-server': 'mcp-integration',
  'mcp-tools': 'mcp-integration',
  'windows-desktop': 'windows-desktop',
} as const;

export function corePluginForSettingsPage(id: string) {
  return Object.hasOwn(pluginSettingsPages, id)
    ? pluginSettingsPages[id as keyof typeof pluginSettingsPages]
    : undefined;
}

export const corePluginCatalog = [
  {
    id: 'windows-desktop',
    icon: 'layers',
    titleKey: 'corePlugins.windowsDesktop',
    descriptionKey: 'corePlugins.windowsDesktopDescription',
    activation: 'platform',
    platforms: ['win32'],
    customCommandTypes: [
      'appdock.input.sendKeys',
      'appdock.process.start',
      'appdock.windows-desktop.process-window',
    ],
    pages: [],
    commands: [
      ...desktopActionIds.keys(),
      ...platformCommandIds,
      ...mouseClickButtons.map((button) => `appdock.mouse.click.${button}`),
    ].map((id) => ({ id })),
  },
  {
    id: 'space',
    icon: 'folder',
    titleKey: 'corePlugins.spaceName',
    descriptionKey: 'space.openDescription',
    platforms: ['win32'],
    disableMessageKey: 'corePlugins.spaceDisableImpact',
    extensions: Object.values(spaceExtensionCatalog),
    pages: ['space'],
    customCommandTypes: ['appdock.space.openWorkView'],
    commands: [{ id: 'appdock.space.open', page: 'space' }],
  },
  {
    id: gesturePluginIds.shortcuts,
    icon: 'keyboard',
    requestAdministratorFor: 'inputHost',
    titleKey: 'settings.settings-navigation.shortcuts',
    descriptionKey: 'corePlugins.keyGesturesDescription',
    platforms: ['win32'],
    pages: [],
    commands: [],
  },
  {
    id: gesturePluginIds.gestures,
    icon: 'mouse',
    requestAdministratorFor: 'inputHost',
    titleKey: 'settings.settings-navigation.gestures',
    descriptionKey: 'corePlugins.mouseGesturesDescription',
    platforms: ['win32'],
    pages: [],
    commands: [],
  },
  {
    id: gesturePluginIds['touchpad-gestures'],
    icon: 'touchpad',
    requestAdministratorFor: 'inputHost',
    titleKey: 'settings.settings-navigation.touchpad',
    descriptionKey: 'corePlugins.touchpadGesturesDescription',
    platforms: ['win32'],
    pages: [],
    commands: [],
  },
  {
    id: 'generation-ai',
    icon: 'sparkles',
    titleKey: 'corePlugins.generationAi',
    descriptionKey: 'corePlugins.generationAiDescription',
    disableMessageKey: 'corePlugins.generationAiDisableImpact',
    platforms: ['win32', 'darwin', 'linux'],
    pages: [],
    commands: [],
  },
  {
    id: 'mcp-integration',
    icon: 'ai-rounded',
    titleKey: 'corePlugins.mcpIntegration',
    descriptionKey: 'corePlugins.mcpIntegrationDescription',
    disableMessageKey: 'corePlugins.mcpIntegrationDisableImpact',
    platforms: ['win32', 'darwin', 'linux'],
    pages: [],
    commands: [],
  },
] as const satisfies readonly CorePluginDefinition[];

export type CorePluginId = (typeof corePluginCatalog)[number]['id'];
export function corePluginDefinition(id: CorePluginId): CorePluginDefinition {
  return corePluginCatalog.find((entry) => entry.id === id)!;
}

export type CorePluginSettings = Record<string, { enabled: boolean }>;
export type CorePluginStatus = 'active' | 'disabled' | 'unsupported' | 'failed';

export interface CorePluginState {
  id: CorePluginId;
  savedEnabled: boolean;
  startupEnabled: boolean;
  status: CorePluginStatus;
  restartPending: boolean;
}

export function parseCorePluginSettings(value: unknown): CorePluginSettings {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid core plugin settings');
  return Object.fromEntries(
    Object.entries(value).map(([id, entry]) => {
      if (
        !/^[a-z0-9][a-z0-9.-]*$/.test(id) ||
        ['constructor', 'prototype', '__proto__'].includes(id) ||
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        Object.keys(entry).length !== 1 ||
        !Object.hasOwn(entry, 'enabled') ||
        typeof entry.enabled !== 'boolean'
      )
        throw Error('Invalid core plugin settings');
      return [id, { enabled: entry.enabled }];
    }),
  );
}
