import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { enterCommand, type InputInvocation } from './command-contexts';
import type { UiCommand } from '../../../shared/commands';
import { hostText } from '../../../shared/i18n';
import {
  commandSetCommandId,
  commandSetInstallFileName,
  parseCommandSet,
  type CommandSet,
  type CommandSetsSnapshot,
} from '../../../shared/command-sets';

/** Read command sets from the selected data folder. Reloading never changes files or assignments. */
export class CommandSetService {
  private state: CommandSetsSnapshot = { revision: '', sets: [], problems: [] };
  private commands: UiCommand[] = [];
  private files: { file: string; definition: CommandSet; hash: string; normalizedHash: string }[] =
    [];
  sources() {
    return this.files as Readonly<typeof this.files>;
  }
  private input = new Map<string, { keys: string; owner: string }>();
  constructor(
    private options: {
      directory: string;
      available?(): boolean;
      authorized(context: InputInvocation): boolean;
      send(keys: string, owner: string, context: InputInvocation): Promise<unknown>;
      changed(): void;
      problem(error?: string): void;
      failed?(): void;
    },
  ) {
    this.reload(false);
  }
  reload(notify = true) {
    const state: CommandSetsSnapshot = { revision: '', sets: [], problems: [] };
    const candidates: typeof this.files = [];
    const contents: unknown[] = [];
    const directories = [''];
    const files: string[] = [];
    while (directories.length) {
      const directory = directories.pop()!;
      try {
        for (const entry of fs.readdirSync(path.join(this.options.directory, directory), {
          withFileTypes: true,
        })) {
          const relative = directory ? `${directory}/${entry.name}` : entry.name;
          // Do not follow links/junctions: they can loop or leave the configured catalog.
          if (entry.isSymbolicLink()) continue;
          if (entry.isDirectory()) directories.push(relative);
          else if (
            entry.isFile() &&
            relative.toLowerCase() !== commandSetInstallFileName &&
            entry.name.toLowerCase().endsWith('.json')
          )
            files.push(relative);
        }
      } catch (error) {
        if (directory || (error as NodeJS.ErrnoException).code !== 'ENOENT')
          state.problems.push({
            file: directory || 'command-sets',
            message: hostText('commandSets.readFailed'),
          });
      }
    }
    for (const file of files.sort()) {
      try {
        const bytes = fs.readFileSync(path.join(this.options.directory, file));
        const text = bytes.toString('utf8');
        contents.push([file, text]);
        const definition = parseCommandSet(JSON.parse(text));
        const hash = createHash('sha256').update(bytes).digest('hex');
        const normalizedHash = text.includes('\r\n')
          ? createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex')
          : hash;
        candidates.push({ file, definition, hash, normalizedHash });
      } catch {
        state.problems.push({ file, message: hostText('commandSets.invalid') });
      }
    }
    state.problems.sort((a, b) => a.file.localeCompare(b.file));
    const counts = new Map<string, number>();
    for (const { definition } of candidates)
      counts.set(definition.id, (counts.get(definition.id) ?? 0) + 1);
    const commands: UiCommand[] = [];
    const input = new Map<string, { keys: string; owner: string }>();
    for (const { file, definition: set } of candidates) {
      if (counts.get(set.id)! > 1) {
        state.problems.push({ file, message: hostText('commandSets.duplicate') });
        continue;
      }
      state.sets.push({ file, id: set.id, title: set.title, commandCount: set.commands.length });
      for (const command of set.commands) {
        const id = commandSetCommandId(set.id, command.id);
        commands.push({
          id,
          title: command.title,
          description: command.description,
          category: command.category,
          extension: set.title,
          extensionId: null,
          commandSetId: set.id,
          ...((command.defaults ?? set.defaults)
            ? { defaults: command.defaults ?? set.defaults }
            : {}),
          available: true,
        });
        input.set(id, { keys: command.keys, owner: `host:command-set:${set.id}` });
      }
    }
    state.revision = createHash('sha256')
      .update(JSON.stringify([contents, state.problems]))
      .digest('hex');
    const changed = state.revision !== this.state.revision;
    this.files = candidates;
    this.state = state;
    this.commands = commands;
    this.input = input;
    if (notify && changed) {
      this.reportProblem();
      this.options.changed();
    }
    return this.snapshot();
  }
  snapshot(): CommandSetsSnapshot {
    return structuredClone(this.state);
  }
  async openSource(id: unknown, open: (file: string) => Promise<string>) {
    try {
      const set = this.state.sets.find((entry) => entry.id === id);
      if (!set) throw Error('Unknown set');
      const root = fs.realpathSync(this.options.directory);
      const file = fs.realpathSync(path.join(root, set.file));
      const relative = path.relative(root, file);
      if (
        !relative ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative) ||
        path.extname(file).toLowerCase() !== '.json' ||
        !fs.statSync(file).isFile()
      )
        throw Error('Invalid source');
      const error = await open(file);
      if (error) throw Error('Open failed');
    } catch {
      throw Error(hostText('commandSets.openFailed'));
    }
  }
  uiCommands() {
    if (this.options.available?.() === false)
      return this.commands.map((command) => ({ ...command, available: false, disabledReason: hostText('corePlugins.unavailable') }));
    return this.commands;
  }
  get stateKey() {
    return this.state.revision;
  }
  reportProblem() {
    this.options.problem(
      this.state.problems.length ? hostText('commandSets.readFailed') : undefined,
    );
  }
  owns(id: string) {
    return id.startsWith('commandset.');
  }
  async execute(id: string, invocation: InputInvocation = {}) {
    if (this.options.available?.() === false) throw Error(hostText('corePlugins.unavailable'));
    const input = this.input.get(id);
    if (!input) throw Error(hostText('commandSets.unavailable'));
    const context = enterCommand(id, invocation);
    if (context.signal?.aborted)
      throw Object.assign(Error(hostText('commandSets.notAllowed')), { code: 'CANCELLED' });
    if (!this.options.authorized(context)) throw Error(hostText('commandSets.notAllowed'));
    try {
      return await this.options.send(input.keys, input.owner, context);
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'CANCELLED') throw error;
      if (context.signal?.aborted)
        throw Object.assign(
          Error(error instanceof Error ? error.message : hostText('commandSets.notAllowed')),
          { code: 'CANCELLED' },
        );
      this.options.failed?.();
      throw Error(hostText('commandSets.executeFailed'));
    }
  }
}
