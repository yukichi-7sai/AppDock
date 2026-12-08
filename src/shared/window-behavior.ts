import { hostText } from './i18n';
import { settingsObject } from './settings-defaults';

export const windowCloseActions = ['minimize', 'tray', 'quit'] as const;
export type WindowCloseAction = (typeof windowCloseActions)[number];
export const startupWindowDisplays = ['show', 'minimize', 'tray'] as const;
export type StartupWindowDisplay = (typeof startupWindowDisplays)[number];

// Both old switches used true for the tray, but their off actions were different.
export const legacyWindowSettings = [
  { key: 'closeToTray', setting: 'windowCloseAction', off: 'quit', applies: 'nextClose' },
  { key: 'startMinimized', setting: 'startupWindowDisplay', off: 'show', applies: 'nextStart' },
] as const;

export function projectLegacyWindowSettings(values: Record<string, unknown>) {
  for (const { key, setting } of legacyWindowSettings) {
    if (Object.hasOwn(values, setting)) values[key] = values[setting] === 'tray';
    else delete values[key];
  }
  return values;
}

export function migrateWindowSettings(source: unknown): unknown {
  if (!settingsObject(source) || !settingsObject(source.host)) return source;
  let host = source.host;
  for (const { key, setting, off } of legacyWindowSettings) {
    if (!Object.hasOwn(host, key)) continue;
    const value = host[key];
    if (typeof value !== 'boolean') throw Error(hostText('validation.hostBoolean', { key }));
    if (host === source.host) host = { ...host };
    delete host[key];
    host[setting] = value ? 'tray' : off;
  }
  return host === source.host ? source : { ...source, host };
}

export function migrateDeviceWindowSettings(source: unknown): unknown {
  const value = migrateWindowSettings(source);
  if (!settingsObject(value) || !settingsObject(value.hostPages) || !settingsObject(value.hostPages.general))
    return value;
  const general = value.hostPages.general;
  const configuration = migrateWindowSettings(general.configuration);
  if (configuration === general.configuration) return value;
  return { ...value, hostPages: { ...value.hostPages, general: { ...general, configuration } } };
}
