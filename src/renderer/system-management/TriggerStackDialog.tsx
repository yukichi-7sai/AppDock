import { useLayoutEffect, useRef, useState } from 'react';
import type { Settings } from '../../shared/contracts';
import type { UiCommand } from '../../shared/commands';
import {
  triggerStacks,
  applyTriggerStack,
  normalizeStackInput,
  inheritedTriggerExecutionMode,
  type TriggerStack,
} from '../../shared/trigger-stacks';
import { gestureTitle } from '../../shared/gestures';
import { touchpadTitle } from '../../shared/touchpad-gestures';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField } from '../settings-ui/SettingsSections';
import { ShortcutCaptureField } from '../settings-ui/ShortcutCaptureField';
import { GestureInputPicker } from '../settings-ui/GestureInputPicker';
import { GestureStrokeIcon } from '../settings-ui/GestureStrokeIcon';
import { CommandExecutionModeSelect } from '../command-editor/CommandExecutionModeSelect';
import { BindingToggleField } from '../settings-ui/BindingEditorLayout';
import { KeyTriggerBlockField } from '../settings-ui/KeyTriggerBlockField';
import { CommandStackEditor } from '../settings/CommandStackEditor';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { settingsItemId } from '../../shared/settings-catalog';
import { parseCommandExecutionMode } from '../../shared/command-execution-mode';

export const triggerStackTitle = (stack: Pick<TriggerStack, 'kind' | 'input'>) =>
  stack.kind === 'shortcuts'
    ? stack.input
    : stack.kind === 'gestures'
      ? gestureTitle(stack.input)
      : touchpadTitle(stack.input);

export interface TriggerStackEdit {
  initial: TriggerStack;
  original?: TriggerStack | null;
  initialStep?: 'trigger' | 'commands';
  initialEntryId?: string;
  appendEntry?: TriggerStack['entries'][number];
}

export function TriggerStackDialog({
  settings,
  initial,
  original = initial,
  initialStep = original ? 'commands' : 'trigger',
  onChooseInput,
  choosePurpose,
  unavailableInput,
  onSaved,
  resolveReturnFocus,
  commands,
  applets,
  onChange,
  onClose,
  initialEntryId,
  appendEntry,
  releaseSwipes,
  inheritedMode,
}: TriggerStackEdit & {
  settings: Settings;
  onChooseInput?(value: TriggerStack, original?: TriggerStack): void | Promise<void>;
  choosePurpose?: 'move' | 'duplicate';
  unavailableInput?(input: string): boolean;
  onSaved?(input: string, deleted: boolean): void;
  resolveReturnFocus?(): HTMLElement | null;
  commands: UiCommand[];
  applets: { id: string; title: string }[];
  onChange(settings: Settings): void | Promise<unknown>;
  onClose(): void;
  releaseSwipes?: boolean;
  inheritedMode?: 'first' | 'all';
}) {
  const { t } = useHostTranslation();
  const [value, setValue] = useState(() =>
    structuredClone(
      appendEntry ? { ...initial, entries: [...initial.entries, appendEntry] } : initial,
    ),
  );
  const [before, setBefore] = useState(() => (original ? structuredClone(original) : undefined));
  const [valid, setValid] = useState(true);
  const [selecting, setSelecting] = useState(initialStep === 'trigger');
  const selection = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = selecting
        ? selection.current?.querySelector<HTMLElement>('[data-initial-focus], .shortcut-capture')
        : editor.current?.querySelector<HTMLElement>('[data-testid="stack-add-command"]');
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selecting]);
  const inherited = inheritedMode ?? inheritedTriggerExecutionMode(settings, value.kind);
  let validInput = true;
  let normalizedInput = value.input;
  let validMode = true;
  try {
    if (value.executionMode !== 'inherit') parseCommandExecutionMode(value.executionMode);
  } catch {
    validMode = false;
  }
  try {
    normalizedInput = normalizeStackInput(value.kind, value.input);
  } catch {
    validInput = false;
  }
  const existing = triggerStacks(settings, value.kind).find(
    (stack) => stack.input === normalizedInput,
  );
  const openingExisting = selecting && !before && !!existing;
  const destination = choosePurpose === 'move' || choosePurpose === 'duplicate';
  const duplicate = destination
    ? !!existing || normalizedInput === initial.input
    : !!existing && existing.input !== before?.input && !openingExisting;
  const unavailable =
    unavailableInput?.(normalizedInput) || (before && unavailableInput?.(before.input));
  const deleting = !!before && value.entries.length === 0;
  return (
    <SettingsMcpScope itemId={settingsItemId(value.kind, 'bindings')}>
      <SettingsDialog
        className="command-stack-dialog"
        collapseStatusWhenEmpty
        title={t(
          choosePurpose === 'move'
            ? 'gestureAssignments.moveTrigger'
            : choosePurpose === 'duplicate'
              ? 'gestureAssignments.duplicate'
              : before
                ? 'settings.commandStacks.editTrigger'
                : 'settings.commandStacks.addTrigger',
        )}
        description={
          choosePurpose ? (
            triggerStackTitle(initial)
          ) : (
            <span className="stack-creation-steps">
              <span aria-current={selecting ? 'step' : undefined}>
                {t('settings.commandStacks.chooseTriggerStep')}
              </span>
              <span aria-current={!selecting ? 'step' : undefined}>
                {t('settings.commandStacks.editStackStep')}
              </span>
            </span>
          )
        }
        onClose={onClose}
        resolveReturnFocus={resolveReturnFocus}
        valid={
          (!selecting && deleting && !unavailable) ||
          (validInput &&
            !duplicate &&
            !unavailable &&
            (selecting || (valid && validMode && value.entries.length > 0)))
        }
        errorAction={
          !selecting &&
          deleting && (
            <span
              className="stack-deletion-notice"
              role="status"
              title={t('settings.commandStacks.emptyDeletesTrigger')}
            >
              {t('settings.commandStacks.emptyDeletesTrigger')}
            </span>
          )
        }
        error={
          unavailable
            ? t('gestureAssignments.fileUnavailable')
            : duplicate
              ? t('settings.commandStacks.triggerExists')
              : !validMode && !deleting
                ? t('settings.commandStacks.invalidCount')
                : undefined
        }
        applyLabel={
          choosePurpose
            ? t('common.ok')
            : selecting
              ? t('settings.commandStacks.next')
              : before
                ? t('common.ok')
                : t('common.add')
        }
        closeAfterApply={!selecting || !!onChooseInput}
        resetAction={
          !selecting
            ? {
                label: t('settings.commandStacks.backToTrigger'),
                onClick: () => setSelecting(true),
              }
            : undefined
        }
        onApply={async () => {
          if (selecting) {
            if (onChooseInput) {
              await onChooseInput(existing ?? { ...value, input: normalizedInput }, existing);
              return;
            }
            if (!before && existing) {
              setBefore(structuredClone(existing));
              // Only the command explicitly sent by the opener follows a new draft into an existing trigger.
              const entry = appendEntry && value.entries.find((row) => row.id === appendEntry.id);
              setValue(
                structuredClone(
                  entry ? { ...existing, entries: [...existing.entries, entry] } : existing,
                ),
              );
              setValid(true);
            }
            setSelecting(false);
            return;
          }
          await onChange(applyTriggerStack(settings, deleting ? null : value, before));
          onSaved?.(deleting ? before.input : normalizedInput, deleting);
        }}
      >
        {(ready, setError) => (
          <>
            <div
              ref={selection}
              className="stack-trigger-selection"
              hidden={!selecting}
              data-testid="stack-trigger-selection"
            >
              {value.kind === 'shortcuts' ? (
                <ShortcutCaptureField
                  label={t('settings.commandStacks.input')}
                  showDescription={false}
                  value={value.input}
                  onChange={(input) => setValue({ ...value, input })}
                  recordingReady={ready && selecting}
                  setError={setError}
                />
              ) : (
                <GestureInputPicker
                  releaseSwipes={releaseSwipes}
                  touchpad={value.kind === 'touchpad-gestures'}
                  value={value.input}
                  onChange={(input) => setValue({ ...value, input })}
                  recordingReady={ready && selecting}
                  setError={setError}
                />
              )}
            </div>
            {!choosePurpose && (
              <div
                ref={editor}
                className="stack-command-step"
                hidden={selecting}
                data-testid="stack-command-step"
              >
                <div className="stack-trigger-header">
                  <div className="stack-trigger-identity">
                    <SettingsField
                      title={t('settings.commandStacks.input')}
                      settingKey={value.kind === 'shortcuts' ? 'key' : 'gesture'}
                    >
                      <div className="stack-trigger-summary" data-testid="stack-trigger-readonly">
                        <GestureStrokeIcon kind={value.kind} input={value.input} />
                        {triggerStackTitle(value)}
                      </div>
                    </SettingsField>
                    <BindingToggleField
                      title={t('gestureAssignments.enableTrigger')}
                      checked={value.enabled !== false}
                      onChange={(enabled) => setValue({ ...value, enabled })}
                    />
                  </div>
                  <div className="stack-trigger-execution">
                    <SettingsMcpScope fieldKey="inputExecutionModes">
                      <CommandExecutionModeSelect
                        value={value.executionMode}
                        inherited={inherited}
                        onChange={(executionMode) => setValue({ ...value, executionMode })}
                      />
                    </SettingsMcpScope>
                    {value.kind === 'shortcuts' && (
                      <KeyTriggerBlockField
                        checked={value.blockOriginalInput !== false}
                        onChange={(blockOriginalInput) => setValue({ ...value, blockOriginalInput })}
                      />
                    )}
                  </div>
                </div>
                <CommandStackEditor
                  key={before ? JSON.stringify([before.kind, before.input]) : 'new'}
                  entries={value.entries}
                  onChange={(entries) => setValue({ ...value, entries })}
                  commands={commands}
                  applets={applets}
                  onValidity={setValid}
                  initialEntryId={appendEntry?.id ?? initialEntryId}
                />
              </div>
            )}
          </>
        )}
      </SettingsDialog>
    </SettingsMcpScope>
  );
}
