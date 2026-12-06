import { localizedMetadata } from './translation-metadata';
import { effectiveGestureExclusions } from './gesture-exclusions';
import { hostText } from './i18n';
import { validIndicatorHtml } from './gesture-html';
import { inputRows } from './settings-indexes';
import type { CommandCatalogEntry } from './command-execution';
import { normalizeShortcut, validCommandId } from './commands';
import { applyBindingOrder } from './binding-order';
import {
  inputExecutionMode,
  parseInputSwitches,
  parseInputExecutionModes,
  type InputExecutionModes,
} from './input-execution';
import { keybindingConditionLabel } from './keybindings';
import { matchesWhen, type ShortcutContext, type ShortcutScope } from './keybindings';
import type { Settings } from './contracts';
import { getCommandTriggerOptions, type CommandTriggerOptions } from './command-trigger-options';
import {
  commandCondition,
  defaultConditionEnvironment,
  parseBindingWhen,
  processNames,
  type CommandTarget,
} from './command-conditions';
export { processNames } from './command-conditions';
import { planCommandBatch } from './command-execution';
import {
  defaultGestureIndicator,
  defaultGestureIndicatorTheme,
  gestureIndicatorThemes,
  type GestureIndicatorSettings,
} from './gesture-indicator-settings';

export const moveDirections = localizedMetadata(
  () =>
    [
      ['up', hostText('settings.gestures.up')],
      ['down', hostText('settings.gestures.down')],
      ['left', hostText('settings.gestures.left')],
      ['right', hostText('settings.gestures.right')],
    ] as const,
);
export const gestureTypes = localizedMetadata(
  () =>
    [
      ...moveDirections.map(
        ([id, label]) =>
          [`move-${id}`, hostText('settings.gestures.movement', { direction: label })] as const,
      ),
      ...moveDirections.flatMap(([first, firstLabel]) =>
        moveDirections
          .filter(([second]) => second !== first)
          .map(
            ([second, secondLabel]) =>
              [
                `move-${first}-${second}`,
                hostText('settings.gestures.movementSequence', {
                  first: firstLabel,
                  second: secondLabel,
                }),
              ] as const,
          ),
      ),
      ['click-left', hostText('settings.gestures.clickLeft')],
      ['click-middle', hostText('settings.gestures.clickMiddle')],
      ['wheel-up', hostText('settings.gestures.wheelUp')],
      ['wheel-down', hostText('settings.gestures.wheelDown')],
    ] as const,
);
export type GestureScope = ShortcutScope | 'browser' | 'exe' | 'desktop' | 'taskbar' | 'explorer';
export interface GestureBinding {
  id: string;
  command: string;
  gesture: string;
  enabled: boolean;
  when: {
    scope: GestureScope;
    appletIds: string[];
    processes: string[];
    excludeDesktop?: boolean;
    excludeTaskbar?: boolean;
    excludeExplorer?: boolean;
    excludedProcesses?: string[];
  };
}
export interface GestureSettings extends GestureIndicatorSettings {
  activateOnStart: boolean;
  excludeRemoteDesktop: boolean;
  excludeExplorerItems: boolean;
  excludedProcesses: string[];
  distance: number;
  wheelDelayMs: number;
  executionMode: 'all' | 'first';
  inputEnabled?: Record<string, boolean>;
  inputExecutionModes: InputExecutionModes;
  bindings: GestureBinding[];
}
/** Different gestures never share an execution batch; ordering is local to each group. */
export function groupGestureBindings(rows: GestureBinding[]) {
  const order = [
    ...gestureTypes.map(([id]) => id as string),
    ...new Set(
      rows
        .filter((r) => r.gesture.startsWith('key:'))
        .map((r) => r.gesture)
        .sort(),
    ),
  ];
  return order
    .map((gesture) => ({ gesture, bindings: rows.filter((r) => r.gesture === gesture) }))
    .filter((g) => g.bindings.length);
}
export function gestureTitle(gesture: string) {
  return (
    gestureTypes.find(([id]) => id === gesture)?.[1] ??
    hostText('settings.gestures.key', { value: gesture.slice(4) })
  );
}
export function gestureConditionLabel(
  when: GestureBinding['when'],
  ownerTitle?: string,
  applets: { id: string; title: string }[] = [],
) {
  if (when.scope === 'browser') return hostText('settings.gestures.browser');
  if (when.scope === 'desktop') return hostText('settings.gestures.desktop');
  if (when.scope === 'exe') return when.processes.join(' / ') || hostText('gestureAssignments.noExe');
  return keybindingConditionLabel(when, ownerTitle, applets);
}
export function applyGestureOrder(
  current: GestureBinding[],
  original: GestureBinding[],
  ordered: GestureBinding[],
) {
  return applyBindingOrder(current, original, ordered, (row) => row.gesture, gestureTitle);
}
/** New inputs go at the end of their execution group; condition-only edits retain their slot. */
export function applyGestureBinding(
  rows: GestureBinding[],
  row: GestureBinding,
  original?: GestureBinding,
) {
  if (
    original &&
    JSON.stringify(rows.find((item) => item.id === original.id)) !== JSON.stringify(original)
  )
    throw Error(hostText('settings.gestures.conflict'));
  if (original?.gesture === row.gesture)
    return rows.map((item) => (item.id === row.id ? row : item));
  const next = rows.filter((item) => item.id !== row.id);
  const last = next.map((item) => item.gesture).lastIndexOf(row.gesture);
  next.splice(last < 0 ? next.length : last + 1, 0, row);
  return next;
}
export function moveGestureBinding(rows: GestureBinding[], id: string, target: string) {
  const source = rows.find((r) => r.id === id),
    destination = rows.find((r) => r.id === target);
  if (!source || !destination || source.gesture !== destination.gesture || id === target)
    return rows;
  const group = rows.filter((r) => r.gesture === source.gesture);
  const from = group.findIndex((r) => r.id === id),
    to = group.findIndex((r) => r.id === target);
  group.splice(to, 0, ...group.splice(from, 1));
  let index = 0;
  return rows.map((r) => (r.gesture === source.gesture ? group[index++] : r));
}
export function defaultGestures(): GestureSettings {
  return {
    activateOnStart: false,
    excludeRemoteDesktop: true,
    excludeExplorerItems: true,
    excludedProcesses: [],
    distance: 50,
    wheelDelayMs: 20,
    executionMode: 'all',
    inputEnabled: {},
    inputExecutionModes: {},
    ...defaultGestureIndicator(),
    bindings: [],
  };
}
export function normalizeGesture(value: unknown): string {
  if (gestureTypes.some(([id]) => id === value)) return value as string;
  if (typeof value === 'string' && value.startsWith('key:')) {
    const key = normalizeShortcut(value.slice(4));
    if (key.split('+').includes('Win')) throw Error(hostText('settings.gestures.windowsModifier'));
    return 'key:' + key;
  }
  throw Error(hostText('settings.gestures.gesture'));
}
export function parseGestures(value: unknown): GestureSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(hostText('settings.gestures.settings'));
  const v = value as GestureSettings;
  if (
    (v.activateOnStart !== undefined && typeof v.activateOnStart !== 'boolean') ||
    (v.excludeRemoteDesktop !== undefined && typeof v.excludeRemoteDesktop !== 'boolean') ||
    (v.excludeExplorerItems !== undefined && typeof v.excludeExplorerItems !== 'boolean') ||
    !Number.isInteger(v.distance) ||
    v.distance < 5 ||
    v.distance > 500 ||
    !Number.isInteger(v.wheelDelayMs) ||
    v.wheelDelayMs < 0 ||
    v.wheelDelayMs > 5000 ||
    !Number.isFinite(v.indicatorOpacity) ||
    v.indicatorOpacity < 0.1 ||
    v.indicatorOpacity > 1 ||
    (v.indicatorStyle !== undefined &&
      !['compact', 'pill', 'ring', 'classic'].includes(v.indicatorStyle)) ||
    (v.indicatorHtml !== undefined && !validIndicatorHtml(v.indicatorHtml)) ||
    (v.indicatorTheme !== undefined && !gestureIndicatorThemes.includes(v.indicatorTheme)) ||
    (v.executionMode !== undefined && !['all', 'first'].includes(v.executionMode)) ||
    !['gesture-start', 'cursor-follow', 'window-center', 'monitor-center', 'none'].includes(
      v.indicatorPosition,
    ) ||
    (v.indicatorShowNoAction !== undefined && typeof v.indicatorShowNoAction !== 'boolean') ||
    !Array.isArray(v.bindings)
  )
    throw Error(hostText('settings.gestures.options'));
  const bindings = parseGestureBindings(v.bindings);
  const {
    enabled: _retired,
    browsers: _browsers,
    requireChromiumWindowClass: _chromium,
    ...current
  } = v as GestureSettings & Partial<CommandTriggerOptions> & { enabled?: unknown };
  return {
    ...current,
    activateOnStart: v.activateOnStart ?? false,
    excludeRemoteDesktop: v.excludeRemoteDesktop ?? true,
    excludeExplorerItems: v.excludeExplorerItems ?? true,
    indicatorShowNoAction: v.indicatorShowNoAction ?? true,
    indicatorStyle: v.indicatorStyle ?? 'compact',
    indicatorHtml: v.indicatorHtml ?? '',
    indicatorTheme: v.indicatorTheme ?? defaultGestureIndicatorTheme,
    executionMode: v.executionMode ?? 'all',
    inputEnabled: parseInputSwitches(v.inputEnabled, normalizeGesture),
    inputExecutionModes: parseInputExecutionModes(v.inputExecutionModes, normalizeGesture),
    excludedProcesses: processNames(v.excludedProcesses),
    bindings,
  };
}
export function getGestureSettings(settings: Pick<Settings, 'gestures' | 'commandTriggerOptions'>) {
  return { ...(settings.gestures ?? defaultGestures()), ...getCommandTriggerOptions(settings) };
}
export interface GestureContext extends ShortcutContext {
  window: string;
}
export function initializeGestureDefaults(
  settings: Settings,
  applets: { id: string; defaultGestureBindings?: GestureBinding[] }[],
): Settings {
  const initialized = new Set(settings.gestureDefaultsInitialized ?? []);
  const gestures = structuredClone(settings.gestures ?? defaultGestures());
  const ids = new Set(gestures.bindings.map((row) => row.id));
  let sequence = 0;
  for (const applet of applets) {
    if (initialized.has(applet.id)) continue;
    if (!settings.extensions[applet.id]) {
      for (const row of applet.defaultGestureBindings ?? []) {
        let id: string;
        do {
          id = `gesture.default.${sequence++}`;
        } while (ids.has(id));
        ids.add(id);
        gestures.bindings.push({ ...structuredClone(row), id });
      }
    }
    initialized.add(applet.id);
  }
  return { ...settings, gestures, gestureDefaultsInitialized: [...initialized] };
}
export function nativeGestureRows(
  settings: GestureSettings,
  context: GestureContext,
  commands: (CommandCatalogEntry & { title: string })[],
  includeInactive = false,
) {
  const available = new Map(commands.map((c) => [c.id, c]));
  return settings.bindings.flatMap((row) => {
    const command = available.get(row.command);
    if (!row.enabled || !command || settings.inputEnabled?.[row.gesture] === false) return [];
    const external = ['global', 'browser', 'exe', 'desktop', 'taskbar', 'explorer'].includes(
      row.when.scope,
    );
    const matches =
      external ||
      matchesWhen(
        { ...row.when, scope: row.when.scope as ShortcutScope },
        context,
        command.extensionId,
      );
    if (!matches && !includeInactive) return [];
    // Keep hooks available for a click that activates AppDock, without authorizing inactive rows.
    return [
      {
        ...row,
        title: command.title,
        ownerId: command.extensionId ?? null,
        window: !matches ? '-1' : external ? '' : context.window,
      },
    ];
  });
}
export function planGestureCommands(
  settings: GestureSettings & Partial<CommandTriggerOptions>,
  gesture: string,
  context: GestureContext,
  target: CommandTarget,
  commands: { id: string; extensionId?: string | null }[],
) {
  if (settings.inputEnabled?.[gesture] === false) return { commands: [], rowIds: [] };
  return planCommandBatch(
    inputRows(settings.bindings, [gesture], 'gesture').map((row) => ({
      ...row,
      when: commandCondition(row.when),
    })),
    {
      host: {
        focused: context.appFocused && context.window === target.window,
        pageId: context.pageId,
        subpageId: context.subpageId,
        appletId: context.appletId,
      },
      target,
    },
    commands,
    inputExecutionMode(settings.executionMode, settings.inputExecutionModes, gesture),
    {
      browsers: settings.browsers ?? defaultConditionEnvironment().browsers,
      requireChromiumWindowClass: settings.requireChromiumWindowClass ?? false,
      excludedProcesses: effectiveGestureExclusions(settings),
    },
  );
}

export function parseGestureBindings(
  value: unknown,
  normalize: (value: unknown) => string = normalizeGesture,
): GestureBinding[] {
  if (!Array.isArray(value)) throw Error(hostText('settings.gestures.limit'));
  const rows = value as GestureBinding[];
  const ids = new Set<string>();
  return rows.map((r) => {
    if (
      !r ||
      !validCommandId(r.id) ||
      ids.has(r.id) ||
      !validCommandId(r.command) ||
      typeof r.enabled !== 'boolean'
    )
      throw Error(hostText('settings.gestures.binding'));
    ids.add(r.id);
    const when = parseBindingWhen(r.when, {
      requireProcesses: true,
      bindingError: () => hostText('settings.gestures.binding'),
      scopeError: () => hostText('settings.gestures.scope'),
      processesError: () => hostText('settings.gestures.processes'),
    });
    return {
      id: r.id,
      command: r.command,
      enabled: r.enabled,
      gesture: normalize(r.gesture),
      when: {
        ...when,
        processes: when.processes!,
      },
    };
  });
}
