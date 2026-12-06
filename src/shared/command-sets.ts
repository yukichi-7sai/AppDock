import { parseCommandDefaults, type CommandDefaults } from './command-defaults';
import type { Command } from './contracts';
import { normalizeInputKeys } from './input-command';
import { validCommandId } from './command-id';
import { hostText } from './i18n';

export interface CommandSet {
  schemaVersion: 1;
  id: string;
  title: string;
  description?: string;
  defaults?: CommandDefaults;
  commands: (Command & { keys: string })[];
}
export interface CommandSetsSnapshot {
  revision: string;
  sets: { file: string; id: string; title: string; commandCount: number }[];
  problems: { file: string; message: string }[];
}
export const commandSetCommandId = (set: string, command: string) => `commandset.${set}.${command}`;
export const commandSetInstallFileName = 'command-set-installs.json';
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  if (!object(value) || Object.keys(value).some((key) => !allowed.includes(key)))
    throw Error(hostText('commandSets.invalid'));
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw Error(hostText('commandSets.invalid'));
  return value.trim();
}
function id(value: unknown): string {
  const result = text(value);
  // Dots delimit the set and command, so neither component can contain a dot.
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(result) || !validCommandId(result))
    throw Error(hostText('commandSets.invalid'));
  return result;
}
export function parseCommandSet(value: unknown): CommandSet {
  fields(value, ['schemaVersion', 'id', 'title', 'description', 'defaults', 'commands']);
  if (value.schemaVersion !== 1 || !Array.isArray(value.commands) || !value.commands.length)
    throw Error(hostText('commandSets.invalid'));
  const setId = id(value.id);
  const defaults = parseCommandDefaults(value.defaults);
  const ids = new Set<string>();
  const commands = value.commands.map((raw) => {
    fields(raw, ['id', 'title', 'description', 'category', 'keys', 'defaults']);
    const commandId = id(raw.id);
    if (ids.has(commandId) || !validCommandId(commandSetCommandId(setId, commandId)))
      throw Error(hostText('commandSets.invalid'));
    ids.add(commandId);
    const defaults = parseCommandDefaults(raw.defaults);
    return {
      id: commandId,
      title: text(raw.title),
      keys: normalizeInputKeys(raw.keys),
      ...(raw.description !== undefined ? { description: text(raw.description) } : {}),
      ...(raw.category !== undefined ? { category: text(raw.category) } : {}),
      ...(defaults ? { defaults } : {}),
    };
  });
  return {
    schemaVersion: 1,
    id: setId,
    title: text(value.title),
    commands,
    ...(value.description !== undefined ? { description: text(value.description) } : {}),
    ...(defaults ? { defaults } : {}),
  };
}
