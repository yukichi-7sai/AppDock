import { generationAdapterControls } from '../../shared/generation-adapter-settings';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import {
  parseSpeechExtra,
  ttsInstructionsPath,
  ttsVoicesPath,
  type TtsConnectionSettings,
} from '../../shared/tts';
import { SettingsInput, SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsField } from '../settings-ui/SettingsSections';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { TtsManualVoices } from './TtsManualVoices';
import {
  maximumGenerationTimeoutSeconds,
  validGenerationTimeoutSeconds,
} from '../../shared/generation-timeout';

/** Connection-only fields for the server registration dialog. */
export function TtsConnectionDetails({
  value,
  change,
  onValidityChange,
  onExtraBodyValidityChange,
  onValidationReveal,
}: {
  value: TtsConnectionSettings;
  change(patch: Partial<TtsConnectionSettings>): void;
  onValidityChange?(valid: boolean): void;
  onExtraBodyValidityChange?(valid: boolean): void;
  onValidationReveal?(): void;
}) {
  const { t } = useHostTranslation();
  const [manualValid, setManualValid] = useState(true);
  const [extra, setExtra] = useState<string>();
  const [timeout, setTimeoutValue] = useState(String(value.timeoutSeconds));
  useEffect(() => setTimeoutValue(String(value.timeoutSeconds)), [value.timeoutSeconds]);
  useEffect(
    () =>
      setExtra((current) => {
        if (current !== undefined) {
          try {
            parseSpeechExtra(JSON.parse(current), value);
          } catch {
            return current;
          }
        }
        return undefined;
      }),
    [JSON.stringify(value.extraBody)],
  );
  const validationError = (validate: () => unknown) => {
    try {
      validate();
      return '';
    } catch (reason) {
      return reason instanceof Error ? reason.message : String(reason);
    }
  };
  const controls = generationAdapterControls('speech', value.adapter);
  const speechPathError = controls.includes('speechPath')
    ? validationError(() => ttsVoicesPath(value.speechPath))
    : '';
  const voicePathError = controls.includes('voicesPath')
    ? validationError(() => ttsVoicesPath(value.voicesPath))
    : '';
  const parameterError = controls.includes('instructionsParameter')
    ? validationError(() => ttsInstructionsPath(value.instructionsParameter))
    : '';
  const extraError = validationError(() => {
    try {
      return parseSpeechExtra(extra === undefined ? value.extraBody : JSON.parse(extra), value);
    } catch {
      throw Error(t('settings.tts.extraBodyInvalid'));
    }
  });
  const valid =
    timeout.trim() !== '' &&
    validGenerationTimeoutSeconds(Number(timeout)) &&
    (!controls.includes('manualVoices') || manualValid) &&
    !speechPathError &&
    !voicePathError &&
    !parameterError &&
    !extraError;
  useLayoutEffect(() => onValidityChange?.(valid), [valid, onValidityChange]);
  useLayoutEffect(
    () => onExtraBodyValidityChange?.(!extraError),
    [extraError, onExtraBodyValidityChange],
  );
  return (
    <div className="server-editor-grid">
      <SettingsField
        title={t('settings.generationTimeout.title')}
        description={t('settings.generationTimeout.description')}
        {...settingAnchor('tts', 'timeoutSeconds')}
      >
        <SettingsInput
          type="number"
          min={0}
          max={maximumGenerationTimeoutSeconds}
          aria-label={t('settings.generationTimeout.title')}
          value={timeout}
          validation={{
            required: true,
            number: true,
            integer: true,
            minimum: 0,
            maximum: maximumGenerationTimeoutSeconds,
          }}
          validationKey="timeoutSeconds"
          onValidationReveal={onValidationReveal}
          onChange={(event) => {
            const raw = event.target.value;
            setTimeoutValue(raw);
            if (raw.trim() && validGenerationTimeoutSeconds(Number(raw)))
              change({ timeoutSeconds: Number(raw) });
          }}
        />
      </SettingsField>
      <SettingsField
        hidden={!controls.includes('speechPath')}
        error={speechPathError}
        title={t('settings.ttsSettings.speechPath')}
        hint={t('settings.ttsSettings.speechPathHint')}
        {...settingAnchor('tts', 'speechPath')}
      >
        <SettingsInput
          aria-label={t('settings.ttsSettings.speechPath')}
          value={value.speechPath}
          onChange={(e) => change({ speechPath: e.target.value })}
        />
      </SettingsField>
      <SettingsField
        hidden={!controls.includes('instructionsMode')}
        title={t('settings.ttsSettings.instructionsMode')}
        {...settingAnchor('tts', 'instructionsMode')}
      >
        <select
          aria-label={t('settings.ttsSettings.instructionsMode')}
          value={value.instructionsMode}
          onChange={(e) =>
            change({
              instructionsMode: e.target.value as TtsConnectionSettings['instructionsMode'],
            })
          }
        >
          <option value="none">{t('settings.ttsSettings.instructionsNone')}</option>
          <option value="json">{t('settings.ttsSettings.instructionsJson')}</option>
        </select>
      </SettingsField>
      <SettingsField
        title={t('settings.ttsSettings.instructionsParameter')}
        error={parameterError}
        hidden={
          !controls.includes('instructionsParameter') ||
          (value.instructionsMode !== 'json' && !parameterError)
        }
        hint={t('settings.ttsSettings.instructionsParameterHint')}
        {...settingAnchor('tts', 'instructionsParameter')}
      >
        <SettingsInput
          aria-label={t('settings.ttsSettings.instructionsParameter')}
          value={value.instructionsParameter}
          onChange={(e) => change({ instructionsParameter: e.target.value })}
        />
      </SettingsField>

      <SettingsField
        hidden={!controls.includes('voicesSource')}
        title={t('settings.ttsSettings.voiceMode')}
        {...settingAnchor('tts', 'voicesSource')}
      >
        <select
          aria-label={t('settings.ttsSettings.voiceMode')}
          value={value.voicesSource}
          onChange={(e) =>
            change({ voicesSource: e.target.value as TtsConnectionSettings['voicesSource'] })
          }
        >
          <option value="endpoint">{t('settings.ttsSettings.serverVoices')}</option>
          <option value="manual">{t('settings.ttsSettings.manualVoices')}</option>
        </select>
      </SettingsField>
      <SettingsField
        title={t('settings.ttsSettings.voicePath')}
        error={voicePathError}
        hidden={
          !controls.includes('voicesPath') || (value.voicesSource !== 'endpoint' && !voicePathError)
        }
        hint={t('settings.ttsSettings.voicePathHint')}
        {...settingAnchor('tts', 'voicesPath')}
      >
        <SettingsInput
          aria-label={t('settings.ttsSettings.voicePath')}
          value={value.voicesPath}
          onChange={(e) => change({ voicesPath: e.target.value })}
        />
      </SettingsField>
      <TtsManualVoices
        value={value.manualVoices}
        onChange={(manualVoices) => change({ manualVoices })}
        onValidityChange={setManualValid}
        visible={controls.includes('manualVoices') && value.voicesSource === 'manual'}
      />
      <SettingsField
        className="server-editor-full"
        hidden={!controls.includes('extraBody')}
        title={t('settings.ttsSettings.extraBody')}
        error={extraError}
        hint={t('settings.ttsSettings.extraBodyHint')}
        {...settingAnchor('tts', 'extraBody')}
      >
        <SettingsTextarea
          aria-label={t('settings.ttsSettings.extraBody')}
          value={extra ?? JSON.stringify(value.extraBody, null, 2)}
          placeholder={'{"language":"Japanese"}'}
          spellCheck={false}
          onChange={(e) => {
            setExtra(e.target.value);
            try {
              const extraBody = parseSpeechExtra(JSON.parse(e.target.value), value);
              change({ extraBody });
            } catch {
              // Invalid JSON stays local until corrected; the common field reports the error.
            }
          }}
        />
      </SettingsField>
    </div>
  );
}
