import { hostText } from './i18n';
import { localizedMetadata } from './translation-metadata';

/** Persist the operation; the active platform adapter owns its implementation. */
const groups = {
  'appdock.edit.copy': 'edit',
  'appdock.edit.cut': 'edit',
  'appdock.edit.paste': 'edit',
  'appdock.edit.select-all': 'edit',
  'appdock.edit.undo': 'edit',
  'appdock.tab.close': 'tab',
  'appdock.tab.previous': 'tab',
  'appdock.tab.next': 'tab',
} as const;

export type PlatformCommandId = keyof typeof groups;
export const platformCommandIds = Object.keys(groups) as PlatformCommandId[];
export function isPlatformCommand(id: string): id is PlatformCommandId {
  return Object.hasOwn(groups, id);
}

export const platformCommands = localizedMetadata(() =>
  platformCommandIds.map((id) => ({
    id,
    title: hostText(`${id}.title`),
    description: hostText(`${id}.description`),
    category: hostText(`platformCommands.category.${groups[id]}`),
    extension: 'AppDock',
    available: true,
  })),
);
