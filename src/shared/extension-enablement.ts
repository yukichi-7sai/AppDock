import { parseCorePluginSettings, type CorePluginSettings } from './core-plugins/catalog';
import { hostText } from './i18n';

export const extensionEnablementKinds = ['corePlugins', 'applets'] as const;
export type ExtensionEnablementKind = (typeof extensionEnablementKinds)[number];
export type ExtensionEnablementScope = 'device' | 'shared';
export type ExtensionEnablementScopes = Partial<
  Record<ExtensionEnablementKind, ExtensionEnablementScope>
>;
export type SharedExtensionEnablement = Partial<
  Record<ExtensionEnablementKind, CorePluginSettings>
>;

export function isExtensionEnablementKind(value: unknown): value is ExtensionEnablementKind {
  return value === 'corePlugins' || value === 'applets';
}

export function getExtensionEnablementScope(
  scopes: ExtensionEnablementScopes | undefined,
  kind: ExtensionEnablementKind,
): ExtensionEnablementScope {
  return scopes?.[kind] ?? 'device';
}

function parseGroups<T>(
  value: unknown,
  parse: (group: unknown) => T,
): Partial<Record<ExtensionEnablementKind, T>> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(hostText('settings.extensionEnablement.invalid'));
  const groups: Partial<Record<ExtensionEnablementKind, T>> = {};
  for (const [key, group] of Object.entries(value)) {
    if (!isExtensionEnablementKind(key) || group === undefined)
      throw Error(hostText('settings.extensionEnablement.invalid'));
    groups[key] = parse(group);
  }
  return groups;
}

export function parseSharedExtensionEnablement(value: unknown): SharedExtensionEnablement {
  return parseGroups(value, parseCorePluginSettings);
}

export function parseExtensionEnablementScopes(value: unknown): ExtensionEnablementScopes {
  return parseGroups(value, (scope) => {
    if (scope === 'device' || scope === 'shared') return scope;
    throw Error(hostText('settings.extensionEnablement.invalid'));
  });
}

export interface ExtensionEnablementSettings {
  revision: number;
  writable: boolean;
  groups: Record<
    ExtensionEnablementKind,
    { scope: ExtensionEnablementScope; sharedExists: boolean }
  >;
}
