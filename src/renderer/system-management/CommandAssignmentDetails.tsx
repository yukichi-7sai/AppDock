import { useRef, useState, useEffect } from 'react';
import { useHostTranslation } from '../HostTranslation';
import type { ExtensionSnapshot, GlobalHotKeyStatus, Settings } from '../../shared/contracts';
import type { UiCommand } from '../../shared/commands';
import {
  commandTriggerBindings,
  commandTriggerInput,
  commandTriggerText,
  deleteCommandTrigger,
  type CommandTriggerBinding,
  type CommandTriggerKind,
} from '../../shared/command-triggers';
import { externalShortcutScope, keybindingConditionLabel } from '../../shared/keybindings';
import { gestureConditionLabel } from '../../shared/gestures';
import { CommandTriggerMark, CommandTriggerDisabledBadge } from '../settings-ui/CommandTriggerMark';
import { shortcutPageChoices } from '../../shared/shortcut-pages';
import { Icon } from '../../shared/ui-icons';
import { CommandBindingList, type BindingAddRequest } from './CommandBindingList';
import { useSettingsControls } from '../settings-ui/api';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { TriggerStackDialog, type TriggerStackEdit } from './TriggerStackDialog';
import { emptyGestureStack } from './gesture-assignment-targets';
import { newCommandStackEntry } from '../settings/CommandStackEditor';
import {
  normalizeStackInput,
  triggerStacks,
  type GestureFileIssue,
} from '../../shared/trigger-stacks';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';

import { assignmentMethodTitles } from '../../shared/system-management';
export const triggerKindKeys = {
  shortcuts: 'settings.commandTriggers.keyTrigger',
  gestures: 'settings.commandTriggers.mouseTrigger',
  'touchpad-gestures': 'settings.commandTriggers.touchpadTrigger',
} as const;
export const triggerKindIcons = {
  shortcuts: 'keyboard',
  gestures: 'mouse',
  'touchpad-gestures': 'touchpad',
} as const;
export function CommandAssignmentDetails({
  settings,
  onChange,
  commands,
  applets,
  statuses,
  issues,
  inheritedModes,
  triggerEnablement,
  releaseSwipes,
  touchpadInputEnablement,
  commandId,
  addRequest,
  onOpenInput,
  onRevealInput,
}: {
  settings: Settings;
  onChange(settings: Settings): void | Promise<unknown>;
  commands: UiCommand[];
  applets: ExtensionSnapshot[];
  statuses: GlobalHotKeyStatus[];
  issues?: GestureFileIssue[];
  inheritedModes?: SettingsPageAuxiliary['triggerExecutionModes'];
  triggerEnablement?: SettingsPageAuxiliary['triggerEnablement'];
  releaseSwipes?: boolean;
  touchpadInputEnablement?: SettingsPageAuxiliary['touchpadInputEnablement'];
  commandId: string;
  addRequest?: BindingAddRequest;
  onOpenInput(id: string, kind: CommandTriggerKind, input: string): void;
  onRevealInput?(kind: CommandTriggerKind, input: string): void;
}) {
  const { t } = useHostTranslation();
  const controls = useSettingsControls();
  const [editor, setEditor] = useState<TriggerStackEdit>();
  const [error, setError] = useState('');
  const lastStatuses = useRef(statuses);
  useEffect(() => {
    if (statuses.length) lastStatuses.current = statuses;
  }, [statuses]);
  useSettingsFeedback({ error });
  const targets = shortcutPageChoices(applets);
  const allRows = commandTriggerBindings(settings);
  const known = new Map(commands.map((command) => [command.id, command]));
  for (const row of allRows)
    if (!known.has(row.command))
      known.set(row.command, {
        id: row.command,
        title: row.command,
        extension: t('settings.gesturesEditor.unknownCommand'),
        available: false,
      });
  const catalog = [...known.values()].filter(
    (command) => !command.hidden || allRows.some((row) => row.command === command.id),
  );
  const inputText = commandTriggerText;
  const inputLabel = (row: CommandTriggerBinding) =>
    t('settings.commandTriggers.input', {
      kind: t(assignmentMethodTitles[row.kind]),
      input: inputText(row),
    });
  const renderInput = (row: CommandTriggerBinding, showState = true) => {
    return (
      <span className="binding-trigger-display">
        {showState && (
          <CommandTriggerDisabledBadge
            kind={row.kind}
            input={row.kind === 'shortcuts' ? row.binding.key : row.binding.gesture}
            methodEnabled={triggerEnablement?.[row.kind]}
            touchpadInputs={touchpadInputEnablement}
          />
        )}
        <CommandTriggerMark kind={row.kind} input={inputText(row)} />
      </span>
    );
  };
  const conditionLabel = (row: CommandTriggerBinding, command: UiCommand) =>
    row.kind === 'shortcuts'
      ? keybindingConditionLabel(
          row.binding.when,
          command.extensionId ? command.extension : undefined,
          targets,
        ) +
        (settings.keybindingOptions?.inputBlockOriginalInput?.[row.binding.key] === false
          ? t('settings.shortcutCommandList.pass')
          : t('settings.shortcutCommandList.block'))
      : gestureConditionLabel(
          row.binding.when,
          command.extensionId ? command.extension : undefined,
          targets,
        );
  const statusError = (row: CommandTriggerBinding) =>
    row.kind === 'shortcuts' &&
    triggerEnablement?.shortcuts !== false &&
    row.enabled &&
    externalShortcutScope(row.binding.when.scope) &&
    known.get(row.command)?.available
      ? (statuses.length ? statuses : lastStatuses.current).find(
          (status) => status.commandId === row.command && status.shortcut === row.binding.key,
        )?.error
      : undefined;
  return (
    <>
      <CommandBindingList<CommandTriggerBinding>
        commands={catalog.filter((command) => command.id === commandId)}
        bindings={allRows}
        addRequest={addRequest}
        inputName={t('settings.commandTriggers.trigger')}
        inputKey={commandTriggerInput}
        inputLabel={inputLabel}
        renderInput={(row) => {
          const input = normalizeStackInput(
            row.kind,
            row.kind === 'shortcuts' ? row.binding.key : row.binding.gesture,
          );
          const name = inputLabel(row);
          return (
            <span className="command-binding-links">
              <button
                type="button"
                className="management-assignment-link"
                aria-label={t('management.revealInput', { input: name })}
                disabled={!onRevealInput}
                onClick={() => onRevealInput?.(row.kind, input)}
              >
                {renderInput(row)}
              </button>
              <button
                type="button"
                className="management-assignment-link"
                data-open-binding={row.id}
                aria-label={t('management.openInput', { input: name })}
                title={t('management.openInput', { input: name })}
                onClick={() => onOpenInput(row.id, row.kind, input)}
              >
                <Icon name="external-link" size={14} />
              </button>
            </span>
          );
        }}
        conditionLabel={conditionLabel}
        editing={!!editor}
        onAdd={(command, kind) => {
          const input = kind === 'shortcuts' ? '' : kind === 'gestures' ? 'move-up' : 'three.tap';
          setEditor({
            initial: emptyGestureStack(kind, input),
            original: null,
            appendEntry: newCommandStackEntry(command, 'app'),
          });
        }}
        onEdit={(row) => {
          const input = row.kind === 'shortcuts' ? row.binding.key : row.binding.gesture;
          const initial = triggerStacks(settings, row.kind).find((stack) => stack.input === input);
          if (initial) setEditor({ initial, initialEntryId: row.id });
        }}
        deleteBinding={(row) => onChange(deleteCommandTrigger(settings, row))}
        statusError={statusError}
        onRetry={() =>
          void controls.retryGlobalHotKeys().catch((reason) => setError(String(reason)))
        }
      />
      {editor && (
        <TriggerStackDialog
          {...editor}
          settings={settings}
          releaseSwipes={releaseSwipes}
          inheritedMode={inheritedModes?.[editor.initial.kind]}
          unavailableInput={(input) =>
            !!issues?.some((issue) => issue.kind === editor.initial.kind && issue.input === input)
          }
          commands={catalog}
          applets={targets}
          onChange={onChange}
          onClose={() => setEditor(undefined)}
        />
      )}
    </>
  );
}
