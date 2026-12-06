import { hostText } from './i18n';
/** JSON objects use defaults recursively; arrays are complete, ordered values. */
export const settingsObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function sameSetting(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => sameSetting(item, b[index]));
  if (settingsObject(a) && settingsObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => Object.hasOwn(b, key) && sameSetting(a[key], b[key]))
    );
  }
  return false;
}

export function omitSettingDefaults(
  value: object,
  defaults: object,
): Record<string, unknown> | undefined;
export function omitSettingDefaults(value: unknown, defaults: unknown): unknown;
export function omitSettingDefaults(value: unknown, defaults: unknown): unknown {
  if (sameSetting(value, defaults)) return undefined;
  if (!settingsObject(value) || !settingsObject(defaults)) return structuredClone(value);
  const result: Record<string, unknown> = {};
  for (const [key, part] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key))
      throw Error(hostText('services.sharedSettingsInput.invalidKey'));
    const next = Object.hasOwn(defaults, key)
      ? omitSettingDefaults(part, defaults[key])
      : structuredClone(part);
    if (next !== undefined) result[key] = next;
  }
  return Object.keys(result).length ? result : undefined;
}

export function fillSettingDefaults<T>(value: unknown, defaults: T): T;
export function fillSettingDefaults(value: unknown, defaults: unknown): unknown;
export function fillSettingDefaults(value: unknown, defaults: unknown): unknown {
  if (value === undefined) return structuredClone(defaults);
  if (!settingsObject(value) || !settingsObject(defaults)) return structuredClone(value);
  const result: Record<string, unknown> = structuredClone(defaults);
  for (const [key, part] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(key))
      throw Error(hostText('services.sharedSettingsInput.invalidKey'));
    result[key] = Object.hasOwn(defaults, key)
      ? fillSettingDefaults(part, defaults[key])
      : structuredClone(part);
  }
  return result;
}
