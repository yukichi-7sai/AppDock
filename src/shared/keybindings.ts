import { discardRetiredConditions } from './retired-command-conditions';
import { isNumpadFallbackPair, numpadFallbacks } from './numpad-keys';
import { localizedMetadata } from './translation-metadata';
import { hostText } from './i18n';
import { inputRows } from './settings-indexes';
import { applyBindingOrder } from './binding-order';
import {
  inputExecutionMode,
  parseInputSwitches,
  parseInputExecutionModes,
  type InputExecutionModes,
} from './input-execution';
import {
  defaultShortcuts,
  defaultGlobalShortcutCommands,
  normalizeShortcut,
  isKanaModeKey,
  validCommandId,
} from './commands';
import type { Settings } from './contracts';
import { getCommandTriggerOptions } from './command-trigger-options';
import { pageKey } from './applet-pages';
import {
  collectionActions,
  collectionIdentity,
  collectionPages,
  type CollectionPage,
} from './page-collections';
import { shortcutTargetTitle } from './shortcut-pages';
import {
  commandCondition,
  matchesCommandCondition,
  parseBindingWhen,
  processNames,
  type CommandTarget,
  type ConditionEnvironment,
} from './command-conditions';
import { planCommandBatch, type CommandBatchPlan, type CommandCatalog } from './command-execution';
import type { GestureExecutionMode } from './command-execution-mode';

export const shortcutScopes = localizedMetadata(
  () =>
    [
      { id: 'global', title: hostText('settings.keybindings.global') },
      { id: 'app', title: hostText('settings.keybindings.app') },
      { id: 'applets', title: hostText('settings.keybindings.selectedPages') },
    ] as const,
);
export type ShortcutScope = (typeof shortcutScopes)[number]['id'];
export const externalShortcutScopes = localizedMetadata(
  () =>
    [
      { id: 'desktop', title: hostText('settings.keybindings.desktop'), after: 'global' },
      { id: 'taskbar', title: hostText('settings.keybindings.taskbar'), after: 'global' },
      { id: 'explorer', title: hostText('settings.keybindings.explorer'), after: 'global' },
      { id: 'exe', title: hostText('settings.keybindings.exe'), after: 'global' },
      { id: 'browser', title: hostText('settings.keybindings.browser'), after: 'global' },
    ] as const,
);
export type KeybindingScope = ShortcutScope | (typeof externalShortcutScopes)[number]['id'];
export const keybindingScopes = localizedMetadata<
  readonly { id: KeybindingScope; title: string }[]
>(() =>
  shortcutScopes.flatMap((scope) => [
    scope,
    ...externalShortcutScopes.filter((extra) => extra.after === scope.id),
  ]),
);
export const externalShortcutScope = (scope: string) =>
  ['global', 'desktop', 'taskbar', 'explorer', 'browser', 'exe'].includes(scope);
export interface Keybinding {
  id: string;
  command: string;
  key: string;
  enabled: boolean;
  when: {
    scope: KeybindingScope;
    appletIds: string[];
    processes?: string[];
    excludeDesktop?: boolean;
    excludeTaskbar?: boolean;
    excludeExplorer?: boolean;
    excludedProcesses?: string[];
  };
}
export type KeybindingDefault = Omit<Keybinding, 'id'>;
export interface ShortcutContext {
  appFocused: boolean;
  appletId?: string;
  pageId?: string;
  subpageId?: string;
  target?: CommandTarget;
}
export interface KeybindingOptions {
  executionMode: GestureExecutionMode;
  inputEnabled?: Record<string, boolean>;
  inputExecutionModes: InputExecutionModes;
  inputBlockOriginalInput?: Record<string, boolean>;
  excludedProcesses: string[];
}
export const defaultKeybindingOptions = (): KeybindingOptions => ({
  executionMode: 'all',
  inputEnabled: {},
  inputExecutionModes: {},
  inputBlockOriginalInput: {},
  excludedProcesses: [],
});
export function parseKeybindingOptions(value: unknown): KeybindingOptions {
  if (value === undefined) return defaultKeybindingOptions();
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(hostText('settings.keybindings.options'));
  const source = value as Record<string, unknown>;
  if (
    source.executionMode !== undefined &&
    source.executionMode !== 'first' &&
    source.executionMode !== 'all'
  )
    throw Error(hostText('settings.keybindings.executionMode'));
  const { enabled: _retired, browsers: _browsers, requireChromiumWindowClass: _chromium, ...current } = source;
  return {
    ...current,
    inputBlockOriginalInput: parseInputSwitches(
      source.inputBlockOriginalInput, normalizeShortcut, 'settings.keybindings.options',
    ),
    executionMode: source.executionMode ?? 'all',
    inputEnabled: parseInputSwitches(source.inputEnabled, normalizeShortcut),
    inputExecutionModes: parseInputExecutionModes(source.inputExecutionModes, normalizeShortcut),
    excludedProcesses: processNames(
      source.excludedProcesses === undefined ? [] : source.excludedProcesses,
    ),
  } as KeybindingOptions;
}
export function getKeybindingOptions(
  settings: Pick<Settings, 'keybindingOptions' | 'commandTriggerOptions'>,
) {
  return {
    ...defaultKeybindingOptions(),
    ...settings.keybindingOptions,
    ...getCommandTriggerOptions(settings),
  };
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function parseKeybindings(value: unknown): Keybinding[] {
  if (!Array.isArray(value)) throw Error(hostText('settings.keybindings.list'));
  const ids = new Set<string>();
  return value.map((row) => {
    if (
      !object(row) ||
      !validCommandId(row.id) ||
      ids.has(row.id) ||
      !validCommandId(row.command) ||
      typeof row.enabled !== 'boolean' ||
      !object(row.when)
    )
      throw Error(hostText('settings.keybindings.binding'));
    ids.add(row.id);
    const when = parseBindingWhen(row.when, {
      scopeError: () => hostText('settings.keybindings.scope'),
      processesError: () => hostText('settings.keybindings.processes'),
    });
    const key = normalizeShortcut(row.key);
    return {
      id: row.id,
      command: row.command,
      key,
      enabled: row.enabled,
      when,
    };
  });
}
/** Manifest defaults may only name commands declared by the same Applet. */
export function parseKeybindingDefaults(
  value: unknown,
  commands: readonly string[],
  collectionPage?: string,
): KeybindingDefault[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw Error(hostText('settings.keybindings.list'));
  const allowed = new Set(commands);
  return parseKeybindings(
    (discardRetiredConditions(value) as unknown[]).map((row, index) => {
      if (
        !object(row) ||
        typeof row.command !== 'string' ||
        !allowed.has(row.command) ||
        Object.keys(row).some(
          (key) => !['command', 'key', 'enabled', 'when', 'blockOriginalInput'].includes(key),
        )
      )
        throw Error(hostText('settings.keybindings.defaultOwner'));
      let when = row.when;
      if (collectionPage !== undefined && object(when) && when.scope === 'thisPage') {
        if (!Array.isArray(when.appletIds) || when.appletIds.length)
          throw Error(hostText('settings.keybindings.scope'));
        when = { ...when, scope: 'applets', appletIds: [pageKey(collectionPage, 'main')] };
      }
      return { ...row, when, id: `default.${index}` };
    }),
  ).map(({ id: _id, ...row }) => row);
}

export function addDefaultBindings(
  rows: Keybinding[],
  owner: string,
  defaults: KeybindingDefault[],
): Keybinding[] {
  const assigned = new Set(rows.map((row) => row.command));
  return [
    ...rows,
    ...defaults.flatMap((row, index) =>
      assigned.has(row.command)
        ? []
        : [
            {
              ...row,
              id: `applet-default.${owner}.${index}`,
              when: structuredClone(row.when),
            },
          ],
    ),
  ];
}

export function initializeExtensionDefaults(
  settings: Settings,
  applets: { id: string; defaultKeybindings?: KeybindingDefault[] }[],
): Settings {
  const initialized = new Set(settings.keybindingDefaultsInitialized ?? []);
  let rows = getKeybindings(settings);
  for (const applet of applets) {
    if (initialized.has(applet.id)) continue;
    // An Applet already present in older settings has user-owned shortcut state.
    if (!settings.extensions[applet.id])
      rows = addDefaultBindings(rows, applet.id, applet.defaultKeybindings ?? []);
    initialized.add(applet.id);
  }
  return withKeybindings({ ...settings, keybindingDefaultsInitialized: [...initialized] }, rows);
}

export function collectionKeybindingDefaults(
  settings: Settings,
  page: CollectionPage,
): KeybindingDefault[] {
  const key = page.definition.shortcutDefaultsKey;
  if (!key) return [];
  const template =
    settings.extensions[page.binding.owner]?.settings[key] ??
    page.parent.settings?.find((field) => field.key === key)?.default;
  return parseKeybindingDefaults(template, collectionActions(page.definition.source), page.id).map(
    (binding) => ({ ...binding, command: `${page.id}.${binding.command}` }),
  );
}

export function initializeCollectionDefaults(
  settings: Settings,
  previous: Settings,
  parents: import('./contracts').ExtensionSnapshot[],
): Settings {
  const prior = new Set(
    parents.flatMap((parent) =>
      (parent.pageCollections ?? []).flatMap((definition) => {
        const rows = previous.extensions[parent.id]?.settings[definition.key];
        return Array.isArray(rows)
          ? rows
              .filter((row) => typeof row?.id === 'string')
              .map((row) => collectionIdentity(parent.id, definition.key, row.id))
          : [];
      }),
    ),
  );
  let rows = getKeybindings(settings);
  for (const page of collectionPages(settings, parents)) {
    const bindings = collectionKeybindingDefaults(settings, page);
    if (bindings.length && !prior.has(page.id)) rows = addDefaultBindings(rows, page.id, bindings);
  }
  return withKeybindings(settings, rows);
}

export function resetAppletKeybindings(
  settings: Settings,
  applet: {
    id: string;
    runtime: string;
    commands: { id: string }[];
    defaultKeybindings?: KeybindingDefault[];
  },
): Settings {
  const owned = new Set(applet.commands.map((command) => command.id));
  const remaining = getKeybindings(settings).filter((row) => !owned.has(row.command));
  const defaults = applet.defaultKeybindings ?? [];
  return withKeybindings(settings, addDefaultBindings(remaining, applet.id, defaults));
}
export function migrateKeybindings(
  shortcuts: Record<string, string[]>,
  globals: string[],
): Keybinding[] {
  return Object.entries(shortcuts).flatMap(([command, keys], i) =>
    keys.map((key, j) => ({
      id: `legacy.${i}.${j}`,
      command,
      key,
      enabled: true,
      when: {
        scope: globals.includes(command) ? ('global' as const) : ('app' as const),
        appletIds: [],
      },
    })),
  );
}
export function getKeybindings(
  settings: Pick<Settings, 'keybindings' | 'shortcuts' | 'globalShortcutCommands'>,
): Keybinding[] {
  return (
    settings.keybindings ?? migrateKeybindings(settings.shortcuts, settings.globalShortcutCommands)
  );
}
export function defaultKeybindings() {
  return migrateKeybindings(defaultShortcuts, defaultGlobalShortcutCommands);
}

export function protectedShortcut(key: string) {
  const parts = normalizeShortcut(key).split('+');
  return (
    (parts.includes('Win') && parts.at(-1) === 'L') ||
    (parts.includes('Ctrl') && parts.includes('Alt') && parts.at(-1) === 'Delete')
  );
}
export function globalShortcutInputs(
  rows: Keybinding[],
  available: string[],
  blocks?: Record<string, boolean>,
) {
  const groups = new Map<string, boolean>();
  const commands = new Set(available);
  for (const row of rows) {
    if (!row.enabled || !externalShortcutScope(row.when.scope) || !commands.has(row.command))
      continue;
    groups.set(row.key, blocks?.[row.key] !== false);
  }
  return [...groups].map(([shortcut, blockOriginalInput]) => ({ shortcut, blockOriginalInput }));
}
/** Native preselection only decides input ownership; the common planner owns first/all execution. */
export function nativeShortcutInputs(
  rows: Keybinding[],
  available: string[],
  environment: ConditionEnvironment &
    Pick<KeybindingOptions, 'inputBlockOriginalInput' | 'inputEnabled'> & { enabled?: boolean },
) {
  if (environment.enabled === false) return [];
  rows = rows.filter((row) => environment.inputEnabled?.[row.key] !== false);
  const availableIds = new Set(available);
  const membersByKey = new Map<string, Keybinding[]>();
  for (const row of rows) {
    if (!row.enabled || !availableIds.has(row.command) || !externalShortcutScope(row.when.scope))
      continue;
    const members = membersByKey.get(row.key) ?? [];
    members.push(row);
    membersByKey.set(row.key, members);
  }
  const conditionEnvironment = {
    browsers: environment.browsers,
    requireChromiumWindowClass: environment.requireChromiumWindowClass,
    ...(environment.excludedProcesses?.length ? { excludedProcesses: environment.excludedProcesses } : {}),
  };
  const external = globalShortcutInputs(rows, available, environment.inputBlockOriginalInput);
  const native = external.map((input) => {
    const members = membersByKey.get(input.shortcut)!;
    if (
      !environment.excludedProcesses?.length &&
      !members.some(
        (row) =>
          row.when.scope !== 'global' ||
          row.when.excludeDesktop ||
          row.when.excludeTaskbar ||
          row.when.excludeExplorer ||
          row.when.excludedProcesses?.length,
      )
    )
      return input;
    return {
      ...input,
      conditions: members.map((row) => ({
        when: {
          scope: row.when.scope,
          appletIds: [],
          processes: row.when.processes ?? [],
          excludeDesktop: row.when.excludeDesktop ?? false,
          ...(row.when.excludeTaskbar === undefined
            ? {}
            : { excludeTaskbar: row.when.excludeTaskbar }),
          ...(row.when.excludeExplorer === undefined
            ? {}
            : { excludeExplorer: row.when.excludeExplorer }),
          ...(row.when.excludedProcesses?.length
            ? { excludedProcesses: row.when.excludedProcesses }
            : {}),
        },
        blockOriginalInput: input.blockOriginalInput,
      })),
      environment: conditionEnvironment,
    };
  });
  // A local keypad binding must outrank an external ordinary fallback on the same press.
  // Local-only families stay in the DOM path so text editing retains its existing contract.
  const externalKeys = new Set(external.map((input) => input.shortcut));
  const externalFallbacks = new Set([...externalKeys].flatMap(numpadFallbacks));
  const local = rows.filter(
    (row) =>
      row.enabled &&
      availableIds.has(row.command) &&
      !externalShortcutScope(row.when.scope) &&
      (externalKeys.has(row.key) ||
        externalFallbacks.has(row.key) ||
        numpadFallbacks(row.key).some((key) => externalKeys.has(key))),
  );
  return [
    ...native,
    ...local.map((row) => ({
      shortcut: row.key,
      blockOriginalInput: environment.inputBlockOriginalInput?.[row.key] !== false,
      localOnly: true,
      ...(externalFallbacks.has(row.key) && !externalKeys.has(row.key)
        ? { keypadFallbackOnly: true }
        : {}),
      conditions: [
        {
          when: {
            ...row.when,
            appletIds: row.when.appletIds,
            processes: row.when.processes ?? [],
            excludeDesktop: row.when.excludeDesktop ?? false,
          },
          blockOriginalInput: environment.inputBlockOriginalInput?.[row.key] !== false,
        },
      ],
      environment: conditionEnvironment,
    })),
  ];
}

/** Group display is derived; never sort the stored dispatch array to render it. */
export function keybindingGroups(rows: Keybinding[]) {
  const groups = new Map<string, Keybinding[]>();
  for (const row of rows) {
    const key = normalizeShortcut(row.key);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
}

export function moveKeybindingWithinKey(rows: Keybinding[], id: string, target: string) {
  const source = rows.find((row) => row.id === id);
  const destination = rows.find((row) => row.id === target);
  if (!source || !destination) return rows;
  const key = normalizeShortcut(source.key);
  if (normalizeShortcut(destination.key) !== key) return rows;
  const members = rows.filter((row) => normalizeShortcut(row.key) === key);
  const from = members.indexOf(source),
    to = members.indexOf(destination);
  if (from === to) return rows;
  members.splice(from, 1);
  members.splice(to, 0, source);
  let index = 0;
  return rows.map((row) => (normalizeShortcut(row.key) === key ? members[index++] : row));
}

export function appendKeybinding(rows: Keybinding[], binding: Keybinding) {
  const key = normalizeShortcut(binding.key);
  const last = rows.reduce(
    (index, row, current) => (normalizeShortcut(row.key) === key ? current : index),
    -1,
  );
  const index = last < 0 ? rows.length : last + 1;
  return [...rows.slice(0, index), { ...binding, key }, ...rows.slice(index)];
}

/** Apply only reordered key groups, preserving newer edits to unrelated keys. */
export function applyKeybindingOrder(
  current: Keybinding[],
  original: Keybinding[],
  ordered: Keybinding[],
) {
  return applyBindingOrder(
    current,
    original,
    ordered,
    (row) => normalizeShortcut(row.key),
    (key) => key,
  );
}

export function changeKeybindingKey(rows: Keybinding[], id: string, value: string) {
  const row = rows.find((row) => row.id === id);
  if (!row) return rows;
  const key = normalizeShortcut(value);
  if (normalizeShortcut(row.key) === key) return rows;
  return appendKeybinding(
    rows.filter((item) => item.id !== id),
    { ...row, key },
  );
}

export function changeKeybindingCommand(
  row: Keybinding,
  command: { id: string; extensionId?: string | null },
): Keybinding {
  return {
    ...row,
    command: command.id,
    when: row.when,
  };
}

export function keybindingConditionLabel(
  when: Keybinding['when'],
  _ownerTitle: string | undefined,
  applets: { id: string; title: string }[],
) {
  if (when.scope === 'applets')
    return (
      when.appletIds.map((id) => shortcutTargetTitle(id, applets)).join(' / ') ||
      hostText('settings.keybindings.noPages')
    );
  if (when.scope === 'exe') return (when.processes ?? []).join(' / ') || hostText('gestureAssignments.noExe');
  if (when.scope === 'global') {
    const title = hostText(
      when.excludeDesktop
        ? 'settings.keybindings.globalExcludeDesktop'
        : 'settings.keybindings.global',
    );
    return (
      title +
      (when.excludeTaskbar ? hostText('settings.keybindings.excludeTaskbarSuffix') : '') +
      (when.excludeExplorer ? hostText('settings.keybindings.excludeExplorerSuffix') : '') +
      (when.excludedProcesses?.length
        ? hostText('settings.keybindings.excludedProcesses', {
            value: when.excludedProcesses.join(' / '),
          })
        : '')
    );
  }
  return keybindingScopes.find((scope) => scope.id === when.scope)?.title ?? when.scope;
}
/** Legacy fields are derived display/compatibility data once keybindings exists. */
export function withKeybindings(settings: Settings, rows: Keybinding[]): Settings {
  const shortcuts: Record<string, string[]> = {};
  for (const row of rows) {
    shortcuts[row.command] ??= [];
    if (row.enabled && !shortcuts[row.command].includes(row.key))
      shortcuts[row.command].push(row.key);
  }
  return {
    ...settings,
    keybindings: rows,
    shortcuts,
    globalShortcutCommands: [
      ...new Set(
        rows.filter((r) => r.enabled && externalShortcutScope(r.when.scope)).map((r) => r.command),
      ),
    ],
  };
}
export function matchesWhen(
  when: Keybinding['when'],
  context: ShortcutContext,
  extensionId?: string | null,
  environment: ConditionEnvironment = {},
): boolean {
  return matchesCommandCondition(
    commandCondition(when),
    {
      host: {
        focused: context.appFocused,
        appletId: context.appletId,
        pageId: context.pageId,
        subpageId: context.subpageId,
      },
      target: context.target,
    },
    extensionId,
    environment,
  );
}
export function planKeybindings(
  rows: Keybinding[],
  key: string | readonly string[],
  context: ShortcutContext,
  available: CommandCatalog,
  globalEvent = false,
  mode: GestureExecutionMode = 'all',
  environment: ConditionEnvironment & {
    enabled?: boolean;
    inputEnabled?: KeybindingOptions['inputEnabled'];
    inputExecutionModes?: InputExecutionModes;
  } = {},
): CommandBatchPlan {
  if (environment.enabled === false) return { commands: [], rowIds: [] };
  const keys = new Set(
    (typeof key === 'string' ? [key] : key).filter((input) => environment.inputEnabled?.[input] !== false),
  );
  if (!keys.size) return { commands: [], rowIds: [] };
  if (isNumpadFallbackPair([...keys])) {
    for (const candidate of keys) {
      const plan = planKeybindings(
        rows,
        candidate,
        context,
        available,
        globalEvent,
        mode,
        environment,
      );
      if (plan.rowIds.length) return plan;
    }
    return { commands: [], rowIds: [] };
  }
  return planCommandBatch(
    inputRows(rows, [...keys])
      .filter((row) => globalEvent || !externalShortcutScope(row.when.scope))
      .map((row) => ({ ...row, when: commandCondition(row.when) })),
    {
      host: {
        focused: context.appFocused,
        appletId: context.appletId,
        pageId: context.pageId,
        subpageId: context.subpageId,
      },
      target: context.target,
    },
    available,
    inputExecutionMode(mode, environment.inputExecutionModes, [...keys]),
    environment,
  );
}
export function resolveKeybindings(...args: Parameters<typeof planKeybindings>): string[] {
  return [...planKeybindings(...args).commands];
}
/** No host IPC or text inspection is injected into remote documents. */
export function safePageShortcut(input: {
  control: boolean;
  alt: boolean;
  key: string;
  code?: string;
}) {
  return (
    input.control ||
    input.alt ||
    isKanaModeKey(input) ||
    /^F([1-9]|1[0-9]|2[0-4])$/i.test(input.key) ||
    ['Pause', 'CapsLock', 'ScrollLock', 'Alphanumeric', 'Convert', 'NonConvert'].includes(input.key)
  );
}
