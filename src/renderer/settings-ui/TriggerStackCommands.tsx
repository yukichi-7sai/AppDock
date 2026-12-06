import type { CommandStackEntry } from '../../shared/command-stacks';
import type { UiCommand } from '../../shared/commands';
import { useHostTranslation } from '../HostTranslation';

export function TriggerStackCommand({
  entry,
  command,
}: {
  entry: CommandStackEntry;
  command?: UiCommand;
}) {
  const { t } = useHostTranslation();
  const state = !entry.enabled ? 'disabled' : !command?.available ? 'unavailable' : undefined;
  return (
    <span className="trigger-stack-command" data-state={state} title={command?.disabledReason}>
      <span className="trigger-stack-command-name">{command?.title ?? entry.command}</span>
      {state && (
        <span className="trigger-stack-command-state">
          {' '}
          ({t(`settings.bindingOrderDialog.${state}`)})
        </span>
      )}
    </span>
  );
}

export function TriggerStackCommands({
  entries,
  commands,
}: {
  entries: readonly CommandStackEntry[];
  commands: ReadonlyMap<string, UiCommand>;
}) {
  return (
    <span className="trigger-stack-commands">
      {entries.map((entry, index) => (
        <span key={entry.id}>
          {index > 0 && <span aria-hidden="true"> → </span>}
          <TriggerStackCommand entry={entry} command={commands.get(entry.command)} />
        </span>
      ))}
    </span>
  );
}
