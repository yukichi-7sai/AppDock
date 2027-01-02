import {
  appletManagementCommands,
  appletManagementOperations,
} from '../../../shared/applet-management';
import type { CommandCatalogEntry } from '../../../shared/command-execution';
import { hostCommandsForApplets, type UiCommand } from '../../../shared/commands';
import type { AppletCommand, ExtensionSnapshot } from '../../../shared/contracts';
import type { HistoryAvailability } from '../../../shared/navigation';
import {
  appletSettingsCommandId,
  appletSettingsPageCommands,
} from '../../../shared/settings-navigation';

type ShortcutApplet = Pick<ExtensionSnapshot, 'id' | 'sourceKind' | 'enabled' | 'state'> & {
  commands: readonly (Pick<AppletCommand, 'id' | 'available'> & { title?: string })[];
};
type KeyboardSources = { labeled: false; applets: readonly ShortcutApplet[] };
type LabeledSources = { labeled: true; applets: ExtensionSnapshot[] };
interface CommandGroups {
  history: HistoryAvailability;
  custom: readonly UiCommand[];
  sets: readonly UiCommand[];
  hostCommandAvailable?(id: string): boolean;
}

/** Preserve catalog order, including ownership when two sources declare the same command ID. */
export function shortcutCommandCatalog(
  sources: LabeledSources,
  groups: CommandGroups,
): (CommandCatalogEntry & { title: string })[];
export function shortcutCommandCatalog(
  sources: KeyboardSources,
  groups: CommandGroups,
): CommandCatalogEntry[];
export function shortcutCommandCatalog(
  sources: KeyboardSources | LabeledSources,
  { history, custom, sets, hostCommandAvailable }: CommandGroups,
): CommandCatalogEntry[] {
  const settings: readonly { id: string; title?: string }[] = sources.labeled
    ? appletSettingsPageCommands(sources.applets)
    : sources.applets.map((applet) => ({ id: appletSettingsCommandId(applet.id) }));
  const management = sources.labeled
    ? appletManagementCommands(sources.applets)
    : sources.applets.flatMap(appletManagementOperations);
  return [
    ...hostCommandsForApplets([], history)
      .filter((command) => command.available && hostCommandAvailable?.(command.id) !== false)
      .map(({ id, title }) => ({ id, title, extensionId: null })),
    ...settings.map(({ id, title }) => ({ id, title, extensionId: null })),
    ...custom.filter((command) => command.available),
    ...sets.filter((command) => command.available),
    ...management.filter((command) => command.available),
    ...sources.applets.flatMap((applet) =>
      applet.commands
        .filter((command) => command.available)
        .map(({ id, title }) => ({ id, title, extensionId: applet.id })),
    ),
  ];
}
