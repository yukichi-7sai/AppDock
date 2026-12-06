import type { UiCommand } from '../../shared/commands';
import { keybindingConditionLabel } from '../../shared/keybindings';
import type { ShortcutPageChoice } from '../../shared/shortcut-pages';
import type { GestureFileIssue, TriggerStack } from '../../shared/trigger-stacks';
import { useHostTranslation } from '../HostTranslation';
import { triggerStackTitle } from './TriggerStackDialog';
import { GestureStrokeIcon } from '../settings-ui/GestureStrokeIcon';
import { TriggerStackCommand } from '../settings-ui/TriggerStackCommands';
import { Icon } from '../../shared/ui-icons';

export function GestureAssignmentDetails({
  stack,
  issue,
  commands,
  pages,
  inheritedMode,
  onOpenCommand,
}: {
  stack?: TriggerStack;
  issue?: GestureFileIssue;
  commands: ReadonlyMap<string, UiCommand>;
  pages: ShortcutPageChoice[];
  inheritedMode: 'first' | 'all';
  onOpenCommand?(entry: string, commandId: string): void;
}) {
  const { t } = useHostTranslation();
  if (!stack)
    return <p className="gesture-assignment-details muted">{t('gestureAssignments.noTriggers')}</p>;
  const mode = stack.executionMode;
  const modeLabel =
    typeof mode === 'object'
      ? t('settings.commandStacks.firstCount', { count: mode.count })
      : mode === 'inherit'
        ? `${t('settings.inputExecution.inherit')} (${t(`settings.commandExecutionModeField.${inheritedMode}`)})`
        : t(`settings.commandExecutionModeField.${mode}`);
  return (
    <section
      className="gesture-assignment-details"
      aria-label={triggerStackTitle(stack)}
      tabIndex={0}
    >
      <h3>
        <GestureStrokeIcon {...stack} />
        {triggerStackTitle(stack)}
      </h3>
      {issue && (
        <>
          <p className="gesture-file-issue">
            {t(
              issue.reason === 'invalid'
                ? 'gestureAssignments.fileInvalid'
                : 'gestureAssignments.fileUnavailable',
            )}
          </p>
          <p>{t('gestureAssignments.repairFile', { file: issue.file })}</p>
          {!!stack.entries.length && <p>{t('gestureAssignments.usingPrevious')}</p>}
        </>
      )}
      {stack.entries.length ? (
        <>
          <dl>
            <dt>{t('settings.commandStacks.mode')}</dt>
            <dd>{modeLabel}</dd>
          </dl>
          <h4>{t('gestureAssignments.orderAndConditions')}</h4>
          <ol>
            {stack.entries.map((entry) => {
              const command = commands.get(entry.command);
              const title = <TriggerStackCommand entry={entry} command={command} />;
              return (
                <li key={entry.id}>
                  <strong>
                    {onOpenCommand && command && !command.hidden && !command.missing ? (
                      <button
                        type="button"
                        className="management-assignment-link"
                        data-open-command={entry.id}
                        aria-label={t('management.openCommand', { command: command.title })}
                        onClick={() => onOpenCommand(entry.id, command.id)}
                      >
                        {title}
                        <Icon name="external-link" size={14} />
                      </button>
                    ) : (
                      title
                    )}
                  </strong>
                  <span className="gesture-assignment-condition">
                    {keybindingConditionLabel(
                      entry.when,
                      command?.extensionId ? command.extension : undefined,
                      pages,
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      ) : issue ? null : (
        <p className="muted">{t('commandCenter.unassigned')}</p>
      )}
    </section>
  );
}
