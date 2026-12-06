import { hostText } from './i18n';
import { localizedMetadata } from './translation-metadata';
import type { SettingOption } from './contracts';

export const builtinHostPages = localizedMetadata(() => [
  { id: 'custom-commands', title: hostText('settings.settings-navigation.customCommands') },
  { id: 'command-center', title: hostText('commandCenter.title') },
  { id: 'command-sets', title: hostText('commandSets.title') },
  { id: 'gesture-assignments', title: hostText('gestureAssignments.title') },
  {
    id: 'space',
    title: hostText('space.title'),
    ribbonIcon: 'folder' as const,
  },
  {
    id: 'settings',
    title: hostText('settings.applet-pages.settings'),
    ribbonIcon: 'settings-gear' as const,
  },
  { id: 'logs', title: hostText('settings.applet-pages.logs') },
  { id: 'notifications', title: hostText('settings.applet-pages.notifications') },
  { id: 'jobs', title: hostText('jobs.title') },
  { id: 'core-plugins', title: hostText('corePlugins.management') },
  { id: 'applet-management', title: hostText('settings.settings-navigation.applets') },
  {
    id: 'system-management',
    title: hostText('management.title'),
    ribbonIcon: 'system-management' as const,
  },
]);

/** The built-in destination used when no startup page is selected or a page is unavailable. */
export const defaultNavigation = { route: 'settings', section: 'about' } as const;

export const builtinStartPages = [
  ['about', 'settings.aboutSettings.title'],
  ['space', 'space.title'],
  ['system-management', 'management.title'],
] as const;

export function builtinStartPageOptions(): SettingOption[] {
  return builtinStartPages.map(([value, title]) => ({ value, label: hostText(title) }));
}

export const navigationCommands = {
  back: 'appdock.navigation.back',
  forward: 'appdock.navigation.forward',
} as const;
export type HistoryDirection = keyof typeof navigationCommands;
export type HistoryAvailability = Record<HistoryDirection, boolean>;

export type PageRoute =
  | 'space'
  | 'core-plugins'
  | 'custom-commands'
  | 'applet-management'
  | 'command-center'
  | 'command-sets'
  | 'gesture-assignments'
  | 'extensions'
  | 'settings'
  | 'logs'
  | 'notifications'
  | 'jobs'
  | 'system-management'
  | `page:${string}`;

export function isPageRoute(value: unknown): value is PageRoute {
  return (
    typeof value === 'string' &&
    (value === 'extensions' ||
      builtinHostPages.some((page) => page.id === value) ||
      /^page:[a-z0-9.-]+:[a-z0-9.-]+$/.test(value))
  );
}
