import { hostText } from './i18n';
import { validCommandId } from './commands';
import { parseBindingWhen } from './command-conditions';
import type { Keybinding } from './keybindings';
import { parseCommandExecutionMode, type CommandExecutionMode } from './command-execution-mode';

export interface CommandStackEntry {
  id: string;
  command: string;
  enabled: boolean;
  when: Keybinding['when'];
}
export interface CommandStack {
  executionMode: CommandExecutionMode;
  entries: CommandStackEntry[];
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function invalid(): never {
  throw Error(hostText('settings.commandStacks.invalid'));
}
export function parseCommandStack(value: unknown): CommandStack {
  if (
    !object(value) ||
    Object.keys(value).some((key) => !['executionMode', 'entries'].includes(key)) ||
    !Array.isArray(value.entries)
  )
    invalid();
  const seen = new Set<string>();
  const entries = value.entries.map((raw: unknown): CommandStackEntry => {
    if (
      !object(raw) ||
      !validCommandId(raw.id) ||
      seen.has(raw.id) ||
      !validCommandId(raw.command) ||
      typeof raw.enabled !== 'boolean' ||
      !object(raw.when) ||
      Object.keys(raw).some(
        (key) => !['id', 'command', 'enabled', 'when', 'blockOriginalInput'].includes(key),
      )
    )
      invalid();
    seen.add(raw.id as string);
    const when = parseBindingWhen(raw.when, {
      scopeError: () => hostText('settings.commandStacks.invalid'),
    });
    return {
      id: raw.id as string,
      command: raw.command as string,
      enabled: raw.enabled as boolean,
      when,
    };
  });
  return { executionMode: parseCommandExecutionMode(value.executionMode), entries };
}
