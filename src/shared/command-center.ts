import { commandSelectionCatalog } from './command-selection';
import type { UiCommand } from './commands';
import type { CommandSetsSnapshot } from './command-sets';
import {
  commandTriggerKinds,
  type CommandTriggerBinding,
  type CommandTriggerKind,
} from './command-triggers';
import { hostText } from './i18n';

type Sets = CommandSetsSnapshot['sets'];
export type CommandCenterAssignment = 'all' | 'assigned' | 'unassigned';
export type CommandCenterTrigger = 'all' | CommandTriggerKind;
export function commandCenterCatalog(commands: UiCommand[], pins: string[], sets: Sets) {
  const files = new Map(sets.map((set) => [set.id, set.file]));
  return commandSelectionCatalog(commands, pins).map((entry) => {
    const { corePluginId, extensionId, customDefinitionId } = entry.command;
    const provider = corePluginId
      ? `core-plugin:${corePluginId}`
      : customDefinitionId && extensionId
      ? `applet:${extensionId}`
      : entry.provider;
    const providers = ['all', provider];
    if (customDefinitionId && provider !== 'custom') providers.push('custom');
    if (entry.command.commandSetId) {
      providers.push('group:sets');
      const folders = files.get(entry.command.commandSetId)?.split('/').slice(0, -1) ?? [];
      for (let depth = 1; depth <= folders.length; depth++)
        providers.push(`set-folder:${folders.slice(0, depth).join('/')}`);
    } else if (corePluginId) providers.push('group:plugins');
    else if (provider.startsWith('applet:') || provider.startsWith('unknown:'))
      providers.push('group:applets');
    return { ...entry, provider, providers };
  });
}

export interface CommandCenterProvider {
  id: string;
  label: string;
  kind: 'all' | 'custom' | 'host' | 'plugins' | 'core-plugin' | 'applets' | 'applet' | 'sets' | 'folder' | 'set';
  setId?: string;
  file?: string;
  children?: CommandCenterProvider[];
}
export function commandCenterProviders(
  catalog: ReturnType<typeof commandCenterCatalog>,
  sets: Sets,
) {
  const corePlugins = new Map<string, CommandCenterProvider>();
  const applets = new Map<string, CommandCenterProvider>();
  for (const entry of catalog) {
    if (entry.command.corePluginId)
      corePlugins.set(entry.provider, {
        id: entry.provider,
        label: entry.providerTitle,
        kind: 'core-plugin',
      });
    else if (entry.providers.includes('group:applets'))
      applets.set(entry.provider, {
        id: entry.provider,
        label: entry.providerTitle,
        kind: 'applet',
      });
  }
  const setRoot: CommandCenterProvider = {
    id: 'group:sets',
    label: hostText('commandSets.title'),
    kind: 'sets',
    children: [],
  };
  const folders = new Map<string, CommandCenterProvider>();
  for (const set of sets) {
    let parent = setRoot;
    const parts = set.file.split('/').slice(0, -1);
    for (let depth = 1; depth <= parts.length; depth++) {
      const relative = parts.slice(0, depth).join('/');
      let folder = folders.get(relative);
      if (!folder) {
        folder = {
          id: `set-folder:${relative}`,
          label: parts[depth - 1],
          kind: 'folder',
          children: [],
        };
        folders.set(relative, folder);
        parent.children!.push(folder);
      }
      parent = folder;
    }
    parent.children!.push({
      id: `set:${set.id}`,
      label: set.title,
      kind: 'set',
      setId: set.id,
      file: set.file,
    });
  }
  const compare = (a: CommandCenterProvider, b: CommandCenterProvider) =>
    Number(b.kind === 'folder') - Number(a.kind === 'folder') ||
    a.label.localeCompare(b.label, 'ja') ||
    a.id.localeCompare(b.id);
  for (const folder of [setRoot, ...folders.values()]) folder.children!.sort(compare);
  return [
    { id: 'all', label: hostText('settings.commandSelection.all'), kind: 'all' },
    { id: 'host', label: 'AppDock', kind: 'host' },
    {
      id: 'group:plugins',
      label: hostText('commandCenter.plugins'),
      kind: 'plugins',
      children: [...corePlugins.values()].sort(compare),
    },
    {
      id: 'group:applets',
      label: hostText('commandCenter.applets'),
      kind: 'applets',
      children: [...applets.values()].sort(compare),
    },
    { id: 'custom', label: hostText('commandCenter.custom'), kind: 'custom' },
    setRoot,
  ] satisfies CommandCenterProvider[];
}

export function commandCenterProviderCounts(entries: ReturnType<typeof commandCenterCatalog>) {
  const counts = new Map<string, number>();
  for (const entry of entries)
    for (const provider of entry.providers) counts.set(provider, (counts.get(provider) ?? 0) + 1);
  return counts;
}
export function commandCenterAssignments(rows: CommandTriggerBinding[]) {
  const counts = new Map<string, Record<CommandCenterTrigger, number>>();
  for (const row of rows) {
    const command = counts.get(row.command) ?? {
      all: 0,
      shortcuts: 0,
      gestures: 0,
      'touchpad-gestures': 0,
    };
    command.all++;
    command[row.kind]++;
    counts.set(row.command, command);
  }
  return counts;
}
export function commandCenterAssignmentMatches(
  id: string,
  counts: ReturnType<typeof commandCenterAssignments>,
  assignment: CommandCenterAssignment,
  kind: CommandCenterTrigger,
) {
  const count = counts.get(id)?.[kind] ?? 0;
  return assignment === 'unassigned'
    ? count === 0
    : assignment === 'assigned' || kind !== 'all'
      ? count > 0
      : true;
}
export { commandTriggerKinds };
