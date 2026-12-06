import { hostText } from '../../shared/i18n';
import { useHostTranslation } from '../HostTranslation';
import { useDraftField } from './grouped-draft';
import { processNames } from '../../shared/command-conditions';
import type { Keybinding } from '../../shared/keybindings';
import './command-condition-details.css';
import { SettingsField } from './SettingsSections';
import { SettingsInput, SettingsTextarea } from './SettingsInput';

function parseProcessList(text: string) {
  return processNames(
    text
      .split(/[,\n]/)
      .map((part) => part.trim())
      .filter(Boolean),
  );
}

export function useConditionProcesses(when: Keybinding['when'], key = 'defaults') {
  const [processText, setProcessText] = useDraftField(
    key + '.processes',
    (when.processes ?? []).join(', '),
  );
  const [excludedProcessText, setExcludedProcessText] = useDraftField(
    key + '.excluded',
    (when.excludedProcesses ?? []).join(', '),
  );
  let processes: string[] = [],
    processError = '';
  let excludedProcesses: string[] = [],
    excludedProcessError = '';
  if (when.scope === 'global') {
    try {
      excludedProcesses = parseProcessList(excludedProcessText);
    } catch {
      excludedProcessError = hostText('settings.commandConditionDetails.processHint');
    }
  }
  if (when.scope === 'exe') {
    try {
      processes = parseProcessList(processText);
    } catch {
      processError = hostText('settings.commandConditionDetails.processHint');
    }
  }
  return {
    processText,
    setProcessText,
    processes,
    processError,
    excludedProcessText,
    setExcludedProcessText,
    excludedProcesses,
    excludedProcessError,
  };
}

/** Keep optional fields absent for old bindings and discard exclusions outside global scope. */
export function conditionExclusions(
  when: Keybinding['when'],
  draft: ReturnType<typeof useConditionProcesses>,
) {
  const { excludedProcesses: _excluded, ...rest } = when;
  return {
    ...rest,
    ...(when.scope === 'global' && draft.excludedProcesses.length
      ? { excludedProcesses: draft.excludedProcesses }
      : {}),
  };
}

/** Shared condition controls for all command trigger types. */
export function CommandConditionDetails({
  when,
  onChange,
  draft,
}: {
  when: Keybinding['when'];
  onChange(when: Keybinding['when']): void;
  draft: ReturnType<typeof useConditionProcesses>;
}) {
  const { t: translate } = useHostTranslation();
  const { processText, excludedProcessText } = draft;
  return (
    <>
      {when.scope === 'global' && (
        <fieldset className="command-excluded-places">
          <legend>{translate('gestureAssignments.excludedPlaces')}</legend>
          <div>
            {(
              [
                ['excludeDesktop', 'settings.keybindings.desktop'],
                ['excludeTaskbar', 'settings.keybindings.taskbar'],
                ['excludeExplorer', 'settings.keybindings.explorer'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <SettingsInput
                  type="checkbox"
                  checked={when[key] === true}
                  onChange={(event) => onChange({ ...when, [key]: event.currentTarget.checked })}
                />
                {translate(label)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {when.scope === 'exe' && (
        <SettingsField
          title={translate('settings.commandConditionDetails.processes')}
          hint={translate('settings.commandConditionDetails.anyProcess')}
          error={draft.processError}
          description={!processText.trim() ? translate('gestureAssignments.emptyExe') : undefined}
        >
          <SettingsTextarea
            aria-label={translate('settings.commandConditionDetails.processes')}
            rows={2}
            value={processText}
            placeholder="notepad, explorer"
            onChange={(event) => draft.setProcessText(event.target.value)}
          />
        </SettingsField>
      )}
      {when.scope === 'global' && (
        <SettingsField
          title={translate('settings.commandConditionDetails.excludedProcesses')}
          hint={translate('settings.commandConditionDetails.excludedProcessesHint')}
          className="command-excluded-exes"
          error={draft.excludedProcessError}
        >
          <SettingsTextarea
            data-testid="binding-excluded-processes"
            aria-label={translate('settings.commandConditionDetails.excludedProcesses')}
            rows={2}
            value={excludedProcessText}
            placeholder="notepad, explorer"
            onChange={(event) => draft.setExcludedProcessText(event.target.value)}
          />
        </SettingsField>
      )}
    </>
  );
}
