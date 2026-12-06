import { hostText } from './i18n';

const platformNames = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' } as const;
export type DesktopPlatform = keyof typeof platformNames;

export function validPlatforms(value: unknown): value is DesktopPlatform[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
    value.every((id) => typeof id === 'string' && Object.hasOwn(platformNames, id));
}

export function platformRestriction(platforms: readonly DesktopPlatform[] | undefined, t = hostText) {
  if (!platforms?.length) return t('corePlugins.unsupported');
  const names = platforms.map((id) => platformNames[id]).join(', ');
  return platforms.length === 1
    ? t('platforms.only', { platform: names })
    : t('platforms.supported', { platforms: names });
}
