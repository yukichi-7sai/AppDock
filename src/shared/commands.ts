import { localizedMetadata } from './translation-metadata';
import type { Command } from './contracts';
import { legacyWindowSettingDefinitions } from './host-settings';
import { generatedSettingCommands, hostSettingDefinitions } from './settings-commands';
import { hostSettingsPageCommands, appletSettingsPageCommands } from './settings-navigation';
import { updateCommands } from './update-commands';
import { navigationCommands, type HistoryAvailability } from './navigation';
import { hostText } from './i18n';
import { hostOperationCategory } from './command-category';
import { hostActionCommands } from './host-action-commands';
import { windowsDesktopCommands } from './core-plugins/windows-desktop';
import { platformCommands } from './platform-commands';
import { mouseClickCommands } from './mouse-click-commands';
import { hostToggleCommands } from './host-toggle-settings';
import { normalizeNumpadKey, isNumpadFallbackPair } from './numpad-keys';
function historyCommands(history?: HistoryAvailability) {
  return (['back', 'forward'] as const).map((direction) => ({
    id: navigationCommands[direction],
    category: hostOperationCategory('navigation'),
    title: hostText(`navigation.${direction}`),
    description: hostText(`commands.navigation.${direction}Description`),
    extension: 'AppDock',
    available: history?.[direction] === true,
    disabledReason: history?.[direction]
      ? undefined
      : hostText(`navigation.${direction}Unavailable`),
  }));
}
const fixedHostCommands = localizedMetadata<UiCommand[]>(() => [
  {
    id: 'appdock.custom-commands.open',
    category: hostOperationCategory('navigation'),
    title: hostText('management.manageCustom'),
    description: hostText('management.manageCustomHint'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.command-sets.open',
    category: hostOperationCategory('navigation'),
    title: hostText('setCatalog.manage'),
    description: hostText('setCatalog.description'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.gesture-assignments.open',
    category: hostOperationCategory('navigation'),
    title: hostText('gestureAssignments.open'),
    description: hostText('gestureAssignments.description'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.command-center.open',
    category: hostOperationCategory('navigation'),
    title: hostText('commandCenter.open'),
    description: hostText('commandCenter.description'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.noop',
    category: hostOperationCategory('basic'),
    title: hostText('commands.noop.title'),
    description: hostText('commands.noop.description'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.open',
    category: hostOperationCategory('navigation'),
    title: hostText('commands.basic.open'),
    description: hostText('commands.basic.openDescription'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.commands.search',
    category: hostOperationCategory('navigation'),
    title: hostText('commands.palette.search'),
    description: hostText('commands.basic.searchDescription'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.settings.open',
    category: hostOperationCategory('settings'),
    title: hostText('commands.basic.settings'),
    description: hostText('commands.basic.settingsDescription'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.space.open',
    category: hostText('commands.category.space'),
    title: hostText('space.open'),
    description: hostText('space.openDescription'),
    extension: 'AppDock',
    available: true,
  },

  {
    id: 'appdock.applets.open',
    category: hostOperationCategory('settings'),
    title: hostText('commands.basic.applets'),
    description: hostText('commands.basic.appletsDescription'),
    extension: 'AppDock',
    available: true,
  },

  {
    id: 'appdock.jobs.open',
    category: hostOperationCategory('navigation'),
    title: hostText('jobs.open'),
    description: hostText('jobs.description'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.notifications.open',
    category: hostOperationCategory('navigation'),
    title: hostText('commands.basic.notifications'),
    description: hostText('commands.basic.notificationsDescription'),
    extension: 'AppDock',
    available: true,
  },
  {
    id: 'appdock.logs.open',
    category: hostOperationCategory('navigation'),
    title: hostText('commands.basic.logs'),
    description: hostText('commands.basic.logsDescription'),
    extension: 'AppDock',
    available: true,
  },
  ...hostSettingsPageCommands,
  ...updateCommands.map(({ scope, ...command }) => ({
    ...command,
    category: hostOperationCategory('updates'),
    extension: 'AppDock',
    available: true,
  })),
  {
    id: 'appdock.restart',
    category: hostOperationCategory('basic'),
    title: hostText('services.index.restart'),
    description: hostText('commands.basic.restartDescription'),
    extension: 'AppDock',
    available: true,
  },
  ...hostActionCommands,
  ...mouseClickCommands,
  ...windowsDesktopCommands,
  ...platformCommands,
  ...hostToggleCommands,
  {
    id: 'appdock.quit',
    category: hostOperationCategory('basic'),
    title: hostText('services.index.quit'),
    description: hostText('commands.basic.quitDescription'),
    extension: 'AppDock',
    available: true,
  },
  ...generatedSettingCommands('appdock', [...hostSettingDefinitions, ...legacyWindowSettingDefinitions()], true).map((c) => ({
    ...c,
    extension: 'AppDock',
  })),
]);
export const hostCommands = localizedMetadata<UiCommand[]>(() => [
  ...fixedHostCommands,
  ...historyCommands(),
]);
export function hostCommandsForApplets(
  applets: import('./contracts').ExtensionSnapshot[],
  history?: HistoryAvailability,
): UiCommand[] {
  return [
    ...fixedHostCommands,
    ...historyCommands(history),
    ...appletSettingsPageCommands(applets),
  ];
}
export interface UiCommand extends Command {
  commandSetId?: string;
  corePluginId?: import('./core-plugins/catalog').CorePluginId;
  /** Local-only execution metadata; never projected into the external command catalog. */
  customDefinitionId?: string;
  providerSettings?: {
    page: `applet:${string}`;
    providerId: string;
    tab: string;
    rowId: string;
    action: string;
  };
  extension: string;
  /** Stable owner ID; null is the host, undefined is an unknown saved command. */
  extensionId?: string | null;
  available: boolean;
  disabledReason?: string;
  hidden?: boolean;
  /** Settings-only history for displaying existing references; not a new selection candidate. */
  missing?: boolean;
}
export const defaultShortcuts: Record<string, string[]> = {
  'appdock.commands.search': ['Ctrl+P'],
  'appdock.settings.open': ['Ctrl+,'],
};
export const defaultGlobalShortcutCommands: string[] = [];
export { validCommandId } from './command-id';
import { validCommandId } from './command-id';
const specialKeys: Record<string, string> = {
  space: 'Space',
  tab: 'Tab',
  enter: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  plus: 'Plus',
  pause: 'Pause',
  capslock: 'CapsLock',
  scrolllock: 'ScrollLock',
  alphanumeric: 'Alphanumeric',
  convert: 'Convert',
  nonconvert: 'NonConvert',
  kana: 'KanaMode',
  kanamode: 'KanaMode',
  clear: 'Clear',
};
export function normalizeShortcut(value: unknown): string {
  if (typeof value !== 'string' || value.length > 80)
    throw new Error(hostText('commands.basic.invalidShortcut'));
  const parts = value.split('+').map((p) => p.trim());
  const rawKey = parts.pop()!;
  const modifiers = new Set<string>();
  for (const part of parts) {
    const modifier = (
      {
        ctrl: 'Ctrl',
        control: 'Ctrl',
        alt: 'Alt',
        shift: 'Shift',
        win: 'Win',
        windows: 'Win',
        meta: 'Win',
      } as Record<string, string>
    )[part.toLowerCase()];
    if (!modifier || modifiers.has(modifier))
      throw new Error(hostText('commands.basic.invalidModifiers', { value }));
    modifiers.add(modifier);
  }
  let key: string;
  if (/^[a-z0-9]$/i.test(rawKey) || /^f([1-9]|1[0-9]|2[0-4])$/i.test(rawKey))
    key = rawKey.toUpperCase();
  else if (normalizeNumpadKey(rawKey)) key = normalizeNumpadKey(rawKey)!;
  else if (specialKeys[rawKey.toLowerCase()]) key = specialKeys[rawKey.toLowerCase()];
  else if (/^[,./\\;\[\]'=*-]$/.test(rawKey)) key = rawKey;
  else throw new Error(hostText('commands.basic.invalidKey', { value }));
  return [...['Ctrl', 'Alt', 'Shift', 'Win'].filter((m) => modifiers.has(m)), key].join('+');
}
/** Unmodified keys owned by the focused dialog or palette. */
export const dialogNavigationShortcuts = ['Tab', 'Escape', 'Enter', 'Up', 'Down', 'Left', 'Right'];
export const isDialogNavigationShortcut = (key: string, hasConfirm = false) =>
  dialogNavigationShortcuts.includes(key) ||
  key === 'NumpadEnter' ||
  (hasConfirm && (key === 'Ctrl+Enter' || key === 'Ctrl+NumpadEnter'));

export interface KeyStroke {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  isComposing?: boolean;
}
export function isKanaModeKey(input: { key: string; code?: string }): boolean {
  return (
    input.key === 'KanaMode' ||
    (input.code === 'KanaMode' &&
      ['Hiragana', 'Katakana', 'HiraganaKatakana', 'Romaji'].includes(input.key))
  );
}
export function shortcutFromEvent(event: KeyStroke): string | null {
  return shortcutKeysFromEvent(event)[0] ?? null;
}
export function shortcutKeysFromEvent(event: KeyStroke): string[] {
  if (
    event.isComposing ||
    ['Control', 'Alt', 'Shift', 'Meta', 'Process', 'Dead', 'Unidentified'].includes(event.key)
  )
    return [];
  let key = event.key;
  if (isKanaModeKey(event)) key = 'KanaMode';
  if (event.code?.startsWith('Digit') && event.shiftKey) key = event.code.slice(5);
  if (key === ' ') key = 'Space';
  if (key === '+') key = 'Plus';
  try {
    const modifiers = [
      ...(event.ctrlKey ? ['Ctrl'] : []),
      ...(event.altKey ? ['Alt'] : []),
      ...(event.shiftKey ? ['Shift'] : []),
      ...(event.metaKey ? ['Win'] : []),
    ];
    const physical = normalizeNumpadKey(event.code ?? '');
    if (physical === 'NumpadDecimal' && key !== 'Delete') key = '.';
    const keys = physical ? [normalizeShortcut([...modifiers, physical].join('+'))] : [];
    try {
      keys.push(normalizeShortcut([...modifiers, key].join('+')));
    } catch {
      /* Physical key may have no supported logical fallback. */
    }
    return [...new Set(keys)];
  } catch {
    return [];
  }
}
/** Local IPC accepts one shortcut or the physical/logical pair from a keypad event. */
export function normalizeShortcutInput(value: unknown): string[] {
  if (!Array.isArray(value)) return [normalizeShortcut(value)];
  const keys = value.map(normalizeShortcut);
  if (keys.length !== 1 && !isNumpadFallbackPair(keys))
    throw new Error(hostText('commands.basic.invalidShortcut'));
  return keys;
}
export function parseShortcuts(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(hostText('commands.basic.invalidShortcutMap'));
  const result = structuredClone(defaultShortcuts);
  for (const [id, bindings] of Object.entries(value)) {
    if (!validCommandId(id) || !Array.isArray(bindings))
      throw new Error(hostText('commands.basic.invalidBinding', { id }));
    result[id] = bindings.map(normalizeShortcut);
  }
  const assigned = new Map<string, string>();
  for (const [id, bindings] of Object.entries(result))
    for (const binding of bindings) {
      if (assigned.has(binding))
        throw new Error(
          hostText('commands.basic.duplicateBinding', {
            binding,
            first: assigned.get(binding)!,
            second: id,
          }),
        );
      assigned.set(binding, id);
    }
  return result;
}
export function rankCommands<T extends Command>(commands: T[], pins: string[]): T[] {
  const rank = new Map(pins.map((id, index) => [id, index]));
  return [...commands].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}
export function movePinnedCommand(
  pins: string[],
  id: string,
  direction: -1 | 1,
  visibleIds = pins,
): string[] {
  const visible = pins.filter((pin) => visibleIds.includes(pin));
  const index = visible.indexOf(id);
  const target = visible[index + direction];
  if (index === -1 || !target) return [...pins];
  const next = [...pins];
  const from = next.indexOf(id);
  const to = next.indexOf(target);
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
