import { useHostTranslation } from '../HostTranslation';
import { useContext } from 'react';
import { GroupedDraft, useDraftField } from '../settings-ui/grouped-draft';
import { SettingsInput, SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsField, SettingsChoice } from '../settings-ui/SettingsSections';
import { defaultProcessLaunch } from '../../shared/process-launch';
import { SettingsDescriptionIcon } from '../settings-ui/SettingsHintIcon';
import { jsonInputMessage } from '../../shared/input-validation';
type ProcessFieldsProps = {
  config: Record<string, unknown>;
  onChange(value: Record<string, unknown>): void;
  onReveal(): void;
};

export function ProcessCommandFields({ config, onChange, onReveal }: ProcessFieldsProps) {
  const { t: translate } = useHostTranslation();
  const draft = useContext(GroupedDraft);
  return (
    <>
      <SettingsField title={translate('settings.processCommandFields.mode')}>
        <div className="custom-command-select">
          <select
            data-testid="custom-command-process-mode"
            aria-label={translate('settings.processCommandFields.mode')}
            value={String(config.mode ?? 'executable')}
            onChange={(e) => {
              const mode = e.target.value;
              draft?.delete('action.process.args');
              onChange({
                ...(mode === 'executable'
                  ? defaultProcessLaunch()
                  : mode === 'cmd'
                    ? { mode, command: '' }
                    : { mode, script: '' }),
                workingDirectory: config.workingDirectory ?? '',
                showConsole: config.showConsole ?? false,
              });
            }}
          >
            <option value="executable">
              {translate('settings.processCommandFields.executable')}
            </option>
            <option value="cmd">{translate('settings.processCommandFields.cmd')}</option>
            <option value="powershell">Windows PowerShell</option>
          </select>
          <SettingsDescriptionIcon
            title={translate('settings.processCommandFields.mode')}
            description={translate('settings.processCommandFields.modeHint')}
            testId="custom-command-process-info"
          />
        </div>
      </SettingsField>
      {config.mode === 'executable' ? (
        <>
          <SettingsField title={translate('settings.processCommandFields.executable')}>
            <SettingsInput
              aria-label={translate('settings.processCommandFields.executable')}
              required
              validation={{ required: true }}
              onValidationReveal={onReveal}
              validationKey="config.executable"
              value={String(config.executable ?? '')}
              placeholder={translate('settings.processCommandFields.path')}
              onChange={(e) => onChange({ ...config, executable: e.target.value })}
            />
          </SettingsField>
        </>
      ) : (
        <SettingsField
          title={
            config.mode === 'cmd'
              ? translate('settings.processCommandFields.command')
              : translate('settings.processCommandFields.script')
          }
        >
          <SettingsTextarea
            key={String(config.mode)}
            required
            validation={{ required: true }}
            onValidationReveal={onReveal}
            validationKey={config.mode === 'cmd' ? 'config.command' : 'config.script'}
            aria-label={
              config.mode === 'cmd'
                ? translate('settings.processCommandFields.command')
                : translate('settings.processCommandFields.script')
            }
            rows={6}
            value={String(config[config.mode === 'cmd' ? 'command' : 'script'] ?? '')}
            onChange={(e) =>
              onChange({
                ...config,
                [config.mode === 'cmd' ? 'command' : 'script']: e.target.value,
              })
            }
          />
        </SettingsField>
      )}
      {config.mode === 'executable' && (
        <ProcessArguments config={config} onChange={onChange} onReveal={onReveal} />
      )}
      <SettingsField title={translate('settings.processCommandFields.directory')}>
        <SettingsInput
          aria-label={translate('settings.processCommandFields.directory')}
          value={String(config.workingDirectory ?? '')}
          placeholder={translate('settings.processCommandFields.directoryHint')}
          onChange={(e) => onChange({ ...config, workingDirectory: e.target.value })}
        />
      </SettingsField>
      <SettingsChoice
        label={translate('settings.processCommandFields.showConsole')}
        checked={config.showConsole === true}
        onChange={(showConsole) => onChange({ ...config, showConsole })}
      />
    </>
  );
}

function ProcessArguments({ config, onChange, onReveal }: ProcessFieldsProps) {
  const { t } = useHostTranslation();
  const [args, setArgs] = useDraftField('action.process.args', () =>
    JSON.stringify(config.arguments ?? [], null, 2),
  );
  const check = (text: string) =>
    jsonInputMessage(
      text,
      (value) => Array.isArray(value) && value.every((arg) => typeof arg === 'string'),
      t('settings.processCommandFields.argsArray'),
    );
  return (
    <SettingsField
      title={t('settings.processCommandFields.args')}
      hint={t('settings.processCommandFields.argsHint')}
    >
      <SettingsTextarea
        aria-label={t('settings.processCommandFields.args')}
        rows={3}
        value={args}
        validation={{ check }}
        validationKey="config.arguments"
        onValidationReveal={onReveal}
        data-json-draft
        onChange={(event) => {
          const text = event.target.value;
          setArgs(text);
          if (!check(text)) onChange({ ...config, arguments: JSON.parse(text) });
        }}
      />
    </SettingsField>
  );
}
