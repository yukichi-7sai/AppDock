import {
  matchesCommandCondition,
  type CommandCondition,
  type ConditionEnvironment,
  type TriggerContext,
} from './command-conditions';
import { commandExecutionLimit, type CommandExecutionMode } from './command-execution-mode';

export type { CommandExecutionMode } from './command-execution-mode';
export interface TriggerBinding {
  id: string;
  command: string;
  enabled: boolean;
  when: CommandCondition;
}
export interface CommandCatalogEntry {
  id: string;
  extensionId?: string | null;
  available?: boolean;
}
export interface CommandBatchPlan {
  readonly commands: readonly string[];
  readonly rowIds: readonly string[];
}

type CommandIndex = ReadonlyMap<string, CommandCatalogEntry>;
export type CommandCatalog = readonly CommandCatalogEntry[] | (() => CommandIndex);

function indexCommands(commands: readonly CommandCatalogEntry[]): CommandIndex {
  const index = new Map<string, CommandCatalogEntry>();
  for (const command of commands) {
    if (command.available !== false) index.set(command.id, command);
  }
  return index;
}

/** Scope this lookup to one press or to one renderer snapshot. */
export function lazyCommandCatalog(read: () => readonly CommandCatalogEntry[]): () => CommandIndex {
  let index: CommandIndex | undefined;
  return () => (index ??= indexCommands(read()));
}

export function planCommandBatch(
  rows: readonly TriggerBinding[],
  context: TriggerContext,
  catalog: CommandCatalog,
  mode: CommandExecutionMode,
  environment: ConditionEnvironment = {},
): CommandBatchPlan {
  let available: CommandIndex | undefined;
  const limit = commandExecutionLimit(mode);
  const selected: TriggerBinding[] = [];
  for (const row of rows) {
    if (!row.enabled) continue;
    available ??= typeof catalog === 'function' ? catalog() : indexCommands(catalog);
    const command = available.get(row.command);
    if (
      !command ||
      !matchesCommandCondition(row.when, context, command.extensionId, environment)
    )
      continue;
    selected.push(row);
    if (selected.length >= limit) break;
  }
  const commands = selected.map((row) => row.command);
  return Object.freeze({
    commands: Object.freeze(commands),
    rowIds: Object.freeze(selected.map((row) => row.id)),
  });
}
