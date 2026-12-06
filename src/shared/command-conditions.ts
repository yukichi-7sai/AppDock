import { hostText } from './i18n';
import { validShortcutTarget } from './shortcut-pages';
import {
  normalizeProcessName,
  prepareProcessNames,
  processNameIndex,
  stringNameIndex,
} from './settings-indexes';
export const commandScopes = [
  'global',
  'app',
  'applets',
  'desktop',
  'taskbar',
  'explorer',
  'browser',
  'exe',
] as const;
export type CommandScope = (typeof commandScopes)[number];

export interface CommandCondition {
  scope: CommandScope;
  pageOrAppletIds: readonly string[];
  processes: readonly string[];
  excludeDesktop: boolean;
  excludeTaskbar?: boolean;
  excludeExplorer?: boolean;
  excludedProcesses?: readonly string[];
}
export interface CommandTarget {
  window: string;
  processName?: string;
  windowClass?: string;
  desktop?: boolean;
  taskbar?: boolean;
}
export interface TriggerContext {
  host: { focused?: boolean; pageId?: string; subpageId?: string; appletId?: string };
  target?: CommandTarget;
}
export interface ConditionEnvironment {
  excludedProcesses?: readonly string[];
  browsers?: readonly string[];
  requireChromiumWindowClass?: boolean;
}
export const defaultConditionEnvironment = () => ({
  browsers: ['chrome', 'msedge', 'brave', 'vivaldi', 'opera', 'chromium', 'thorium'],
  requireChromiumWindowClass: false,
});
export function processNames(value: unknown): string[] {
  if (!Array.isArray(value)) throw Error(hostText('settings.command-conditions.processes'));
  const normalized = value.map((v) => {
    if (typeof v !== 'string') throw Error(hostText('settings.command-conditions.processes'));
    const trimmed = v.trim();
    if (!/^[\p{L}\p{N}_. -]{1,120}$/u.test(trimmed))
      throw Error(hostText('settings.command-conditions.processes'));
    const name = trimmed.replace(/\.exe$/i, '').trim().toLowerCase();
    if (!name || /^\.+$/.test(name))
      throw Error(hostText('settings.command-conditions.processes'));
    return name;
  });
  const names = [...new Set(normalized)];
  prepareProcessNames(names);
  return names;
}

export interface ParsedBindingWhen {
  scope: CommandScope;
  appletIds: string[];
  processes?: string[];
  excludeDesktop?: boolean;
  excludeTaskbar?: boolean;
  excludeExplorer?: boolean;
  excludedProcesses?: string[];
}

const bindingWhenKeys = [
  'scope',
  'appletIds',
  'processes',
  'excludeDesktop',
  'excludeTaskbar',
  'excludeExplorer',
  'excludedProcesses',
];

export function parseBindingWhen(
  raw: unknown,
  options: {
    requireProcesses?: boolean;
    scopeError: () => string;
    processesError?: () => string;
    bindingError?: () => string;
  },
): ParsedBindingWhen {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error((options.bindingError ?? options.scopeError)());
  const when = raw as Record<string, unknown>;
  if (
    typeof when.scope !== 'string' ||
    !(commandScopes as readonly string[]).includes(when.scope) ||
    !Array.isArray(when.appletIds) ||
    when.appletIds.some((id) => !validShortcutTarget(id)) ||
    new Set(when.appletIds).size !== when.appletIds.length ||
    (when.scope !== 'applets' && !!when.appletIds.length) ||
    (when.excludeTaskbar !== undefined && typeof when.excludeTaskbar !== 'boolean') ||
    (when.excludeTaskbar === true && when.scope !== 'global') ||
    (when.excludeDesktop !== undefined && typeof when.excludeDesktop !== 'boolean') ||
    (when.excludeDesktop !== undefined && when.scope !== 'global') ||
    (when.excludeExplorer !== undefined &&
      (typeof when.excludeExplorer !== 'boolean' || when.scope !== 'global'))
  )
    throw Error((options.bindingError ?? options.scopeError)());
  if (Object.keys(when).some((key) => !bindingWhenKeys.includes(key)))
    throw Error(options.scopeError());
  const processes = options.requireProcesses
    ? processNames(when.processes)
    : when.processes === undefined
      ? []
      : processNames(when.processes);
  const excludedProcesses =
    when.excludedProcesses === undefined ? [] : processNames(when.excludedProcesses);
  if (when.scope !== 'global' && excludedProcesses.length) throw Error(options.scopeError());
  if (when.scope !== 'exe' && processes.length)
    throw Error((options.processesError ?? options.scopeError)());
  return {
    scope: when.scope as CommandScope,
    appletIds: [...when.appletIds] as string[],
    ...(options.requireProcesses || when.processes !== undefined ? { processes } : {}),
    ...(when.excludedProcesses === undefined ? {} : { excludedProcesses }),
    ...(when.excludeTaskbar === undefined
      ? {}
      : { excludeTaskbar: when.excludeTaskbar as boolean }),
    ...(when.excludeExplorer === undefined
      ? {}
      : { excludeExplorer: when.excludeExplorer as boolean }),
    ...(when.excludeDesktop === undefined
      ? {}
      : { excludeDesktop: when.excludeDesktop as boolean }),
  };
}

/** Normalize binding formats without changing their persisted representation. */
export function commandCondition(when: {
  scope: CommandScope;
  appletIds: readonly string[];
  processes?: readonly string[];
  excludeDesktop?: boolean;
  excludeTaskbar?: boolean;
  excludeExplorer?: boolean;
  excludedProcesses?: readonly string[];
}): CommandCondition {
  return {
    scope: when.scope,
    pageOrAppletIds: when.appletIds,
    processes: when.processes ?? [],
    excludeDesktop: when.excludeDesktop ?? false,
    excludeTaskbar: when.excludeTaskbar ?? false,
    excludeExplorer: when.excludeExplorer ?? false,
    excludedProcesses: when.excludedProcesses ?? [],
  };
}

export function matchesCommandCondition(
  when: CommandCondition,
  context: TriggerContext,
  _ownerId?: string | null,
  environment: ConditionEnvironment = {},
): boolean {
  const { host, target } = context;
  const process = target?.processName ? normalizeProcessName(target.processName) : undefined;
  if (
    (environment.excludedProcesses?.length || when.excludedProcesses?.length) &&
    (!process ||
      (environment.excludedProcesses &&
        processNameIndex(environment.excludedProcesses).has(process)) ||
      (when.excludedProcesses && processNameIndex(when.excludedProcesses).has(process)))
  )
    return false;
  if (when.scope === 'global' && when.excludeDesktop && target?.desktop !== false) return false;
  if (when.excludeTaskbar && target?.taskbar !== false) return false;
  if (when.scope === 'global' && when.excludeExplorer && explorerTarget(target) !== false)
    return false;
  switch (when.scope) {
    case 'global':
      return true;
    case 'app':
      return host.focused === true;
    case 'applets':
      return (
        host.focused === true &&
        ((!!host.pageId && stringNameIndex(when.pageOrAppletIds).has(host.pageId)) ||
          (!!host.subpageId && stringNameIndex(when.pageOrAppletIds).has(host.subpageId)) ||
          (!!host.appletId && stringNameIndex(when.pageOrAppletIds).has(host.appletId)))
      );
    case 'taskbar':
      return target?.taskbar === true;
    case 'desktop':
      return target?.desktop === true;
    case 'explorer':
      return explorerTarget(target) === true;
    case 'browser':
      return (
        !!process &&
        !!environment.browsers &&
        processNameIndex(environment.browsers).has(process) &&
        (!environment.requireChromiumWindowClass ||
          target?.windowClass?.startsWith('Chrome_WidgetWin_') === true)
      );
    case 'exe':
      return !!process && processNameIndex(when.processes).has(process);
    default:
      return false;
  }
}

/** Explorer's folder windows share a process with the desktop and taskbar. */
export function explorerTarget(target: CommandTarget | undefined): boolean | undefined {
  if (target?.desktop === true || target?.taskbar === true) return false;
  if (!target?.processName) return undefined;
  if (normalizeProcessName(target.processName) !== 'explorer') return false;
  if (!target.windowClass) return undefined;
  return target.windowClass === 'CabinetWClass' || target.windowClass === 'ExploreWClass';
}

/** Only the owned InputHost connection may supply these facts to a trigger adapter. */
export function readCommandTarget(value: unknown): CommandTarget | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const target = value as Record<string, unknown>;
  if (
    typeof target.window !== 'string' ||
    !/^\d{1,20}$/.test(target.window) ||
    (target.processName != null &&
      (typeof target.processName !== 'string' || target.processName.length > 120)) ||
    (target.windowClass != null &&
      (typeof target.windowClass !== 'string' || target.windowClass.length > 256)) ||
    (target.desktop != null && typeof target.desktop !== 'boolean') ||
    (target.taskbar != null && typeof target.taskbar !== 'boolean')
  )
    return;
  return {
    window: target.window,
    processName: target.processName == null ? undefined : (target.processName as string),
    windowClass: target.windowClass == null ? undefined : (target.windowClass as string),
    desktop: target.desktop == null ? undefined : (target.desktop as boolean),
    taskbar: target.taskbar == null ? undefined : (target.taskbar as boolean),
  };
}
