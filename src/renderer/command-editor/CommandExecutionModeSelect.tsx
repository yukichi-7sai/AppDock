import { useRef } from 'react';
import type { CommandExecutionMode } from '../../shared/command-execution-mode';
import { useHostTranslation } from '../HostTranslation';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { SettingsActions, SettingsField } from '../settings-ui/SettingsSections';
import './command-execution-mode.css';

export function CommandExecutionModeSelect({
  value,
  onChange,
  inherited,
  disabled,
  testId = 'stack-execution-mode',
}: {
  value: 'inherit' | CommandExecutionMode;
  onChange(value: 'inherit' | CommandExecutionMode): void;
  inherited?: 'first' | 'all';
  disabled?: boolean;
  testId?: string;
}) {
  const { t } = useHostTranslation();
  const inheritedLabel = inherited && t(`settings.commandExecutionModeField.${inherited}`);
  const count = useRef(typeof value === 'object' ? value.count : 3);
  if (typeof value === 'object') count.current = value.count;
  return (
    <SettingsField title={t('settings.commandStacks.mode')}>
      <SettingsActions className="stack-execution-controls">
        <select
          aria-label={t('settings.commandStacks.mode')}
          data-testid={testId}
          disabled={disabled}
          value={typeof value === 'object' ? 'count' : value}
          onChange={(event) =>
            onChange(
              event.target.value === 'count'
                ? { mode: 'count', count: count.current }
                : (event.target.value as 'inherit' | 'first' | 'all'),
            )
          }
        >
          {inherited && (
            <option value="inherit">
              {t('settings.inputExecution.inherit')}
              {` (${inheritedLabel})`}
            </option>
          )}
          <option value="first">{t('settings.commandExecutionModeField.first')}</option>
          <option value="count">{t('settings.commandExecutionModeField.count')}</option>
          <option value="all">{t('settings.commandExecutionModeField.all')}</option>
        </select>
        {typeof value === 'object' && (
          <label className="stack-execution-count">
            <span>{t('settings.commandStacks.executionCount')}</span>
            <SettingsInput
              type="number"
              min={1}
              step={1}
              data-testid="stack-execution-count"
              value={value.count}
              disabled={disabled}
              aria-invalid={!Number.isSafeInteger(value.count) || value.count < 1}
              onChange={(event) =>
                onChange({ mode: 'count', count: numberInput(event.target.value) })
              }
            />
          </label>
        )}
      </SettingsActions>
    </SettingsField>
  );
}
