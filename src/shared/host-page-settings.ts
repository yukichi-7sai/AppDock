import type { Settings } from './contracts';
import { hostSettingDefinitions } from './host-settings';

export const hostPageSettingsIds = [
  'appearance',
  'general',
  'windows-desktop',
  'sound',
  'notifications',
  'ribbon',
  'titlebar',
  'statusbar',
  'tray',
  'about',
] as const;
export type HostPageSettingsId = (typeof hostPageSettingsIds)[number];
export const deviceOnlyHostKeys = [
  'startAtLogon',
  'runAsAdministrator',
  'hardwareAcceleration',
  'graphicsBackend',
] as const;
export type HostPageConfiguration = Partial<
  Pick<
    Settings,
    'host' | 'notificationPreferences' | 'ribbon' | 'titlebar' | 'trayMenu' | 'updates'
  >
>;
export const updateSettingKeys = [
  'hostSource',
  'checkHostOnAboutOpen',
  'checkHostOnStartup',
  'checkAppletsOnStartup',
  'startupDelaySeconds',
  'notifyOnStartup',
  'allowSameVersion',
] as const;
const paths: Record<HostPageSettingsId, string[][]> = {
  appearance: [],
  general: [],
  'windows-desktop': [],
  sound: [],
  notifications: [['notificationPreferences']],
  ribbon: ['top', 'bottom', 'rightClickCommand'].map((key) => ['ribbon', key]),
  titlebar: ['left', 'right'].map((key) => ['titlebar', key]),
  statusbar: [],
  tray: [['trayMenu'], ['host', 'trayClickCommand']],
  about: updateSettingKeys.map((key) => ['updates', key]),
};
export function isHostPageSettingsId(value: string): value is HostPageSettingsId {
  return (hostPageSettingsIds as readonly string[]).includes(value);
}
export function isDeviceOnlyHostPage(pageId: string): boolean {
  return pageId === 'about';
}
export function canSwitchHostPageSettings(pageId: string): pageId is HostPageSettingsId {
  return isHostPageSettingsId(pageId) && !isDeviceOnlyHostPage(pageId);
}
export function hostPageSettingsPaths(pageId: HostPageSettingsId): string[][] {
  const ordinary = hostSettingDefinitions
    .filter(
      (field) =>
        field.pageId === pageId && !(deviceOnlyHostKeys as readonly string[]).includes(field.key),
    )
    .map((field) => ['host', field.key]);
  const specialized = paths[pageId].map((path) => [...path]);
  return pageId === 'appearance' ? [...ordinary, ...specialized] : [...specialized, ...ordinary];
}
export function hostPageForPath(path: readonly string[]): HostPageSettingsId | undefined {
  return hostPageSettingsIds.find((pageId) =>
    hostPageSettingsPaths(pageId).some((candidate) =>
      candidate.every((key, index) => path[index] === key),
    ),
  );
}
export const readHostPagePath = (value: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (current, key) =>
      current && typeof current === 'object' && Object.hasOwn(current, key)
        ? (current as Record<string, unknown>)[key]
        : undefined,
    value,
  );
export function writeHostPagePath(target: object, path: readonly string[], value: unknown) {
  let current = target as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    const next = current[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      const created: Record<string, unknown> = {};
      current[key] = created;
      current = created;
    } else {
      current = next as Record<string, unknown>;
    }
  }
  const key = path[path.length - 1];
  if (value === undefined) delete current[key];
  else current[key] = structuredClone(value);
}
export function hostPageConfiguration(value: object, pageId: HostPageSettingsId) {
  const result: HostPageConfiguration = {};
  for (const path of hostPageSettingsPaths(pageId)) {
    const field = readHostPagePath(value, path);
    if (field !== undefined) writeHostPagePath(result, path, field);
  }
  return result;
}
export function applyHostPageConfiguration(
  target: object,
  configuration: HostPageConfiguration,
  pageId: HostPageSettingsId,
) {
  for (const path of hostPageSettingsPaths(pageId))
    writeHostPagePath(target, path, readHostPagePath(configuration, path));
}
