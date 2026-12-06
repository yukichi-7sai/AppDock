import { generationAdapterControls } from '../../shared/generation-adapter-settings';
import { speechInstructionsEnabled } from '../../shared/tts';
import { useEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsField, SettingsInputActions } from '../settings-ui/SettingsSections';
import { SettingsCombobox } from '../settings-ui/SettingsCombobox';
import { settingAnchor } from '../settings-ui/setting-anchor';
import type { TtsSettings, TtsVoice } from '../../shared/tts';
import { TtsPresetFields } from './TtsPresetFields';
import { availableSpeechCatalog } from '../../shared/speech-adapter-settings';

export interface TtsDiscoveryResult {
  models?: TtsVoice[];
  voices?: TtsVoice[];
}
export function TtsSpeechFields({
  value,
  change,
  discover,
  busy = false,
  extraBodyValid = true,
  discoveryRevision = '',
  onError,
  onMessage,
  onValidityChange,
  onValidationReveal,
}: {
  value: TtsSettings;
  change(patch: Partial<TtsSettings>): void;
  discover(kind: 'models' | 'voices'): Promise<TtsDiscoveryResult>;
  busy?: boolean;
  extraBodyValid?: boolean;
  discoveryRevision?: string;
  onError(error: string): void;
  onMessage?(message: string): void;
  onValidityChange?(valid: boolean): void;
  onValidationReveal?(): void;
}) {
  const { t: translate } = useHostTranslation();
  const [models, setModels] = useState<TtsVoice[]>([]),
    [voices, setVoices] = useState<TtsVoice[]>([]);
  const [pending, setPending] = useState(false);
  const signature = JSON.stringify([value, discoveryRevision]),
    current = useRef(signature),
    mounted = useRef(true),
    operation = useRef(false);
  current.current = signature;
  useEffect(() => {
    setModels([]);
  }, [value.baseUrl, JSON.stringify(value.adapter), discoveryRevision]);
  useEffect(() => {
    setVoices([]);
  }, [
    value.baseUrl,
    value.model,
    value.voicesSource,
    value.voicesPath,
    JSON.stringify(value.adapter),
    discoveryRevision,
  ]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const controls = generationAdapterControls('speech', value.adapter);
  const voiceOptions = value.voicesSource === 'manual' ? value.manualVoices : voices;
  const load = async (kind: 'models' | 'voices') => {
    if (busy || operation.current) return;
    operation.current = true;
    setPending(true);
    onError('');
    const started = current.current;
    try {
      const result = await discover(kind);
      if (!mounted.current || started !== current.current) return;
      const items = result[kind] ?? [];
      (kind === 'models' ? setModels : setVoices)(items);
      onMessage?.(
        items.length
          ? translate('settings.ttsSettings.loaded', {
              length: items.length,
              value: translate(
                kind === 'models' ? 'settings.ttsSettings.model' : 'settings.ttsSettings.voice',
              ),
            })
          : translate('settings.ttsSettings.empty'),
      );
    } catch (e) {
      if (mounted.current && started === current.current)
        onError(e instanceof Error ? e.message : String(e));
    } finally {
      operation.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return (
    <div className="server-editor-grid">
      <SettingsField
        hidden={!controls.includes('model')}
        title={translate('settings.ttsEditor.model')}
        hint={translate('settings.ttsSettings.modelHint')}
        {...settingAnchor('tts', 'model')}
      >
        <SettingsInputActions wrap>
          <SettingsCombobox
            label={translate('settings.ttsEditor.model')}
            value={value.model}
            options={models}
            onChange={(model) => change({ model })}
          />
          {availableSpeechCatalog(value, 'models') && (
            <button
              type="button"
              disabled={busy || pending || !value.baseUrl}
              aria-label={translate('settings.ttsSettings.refreshModels')}
              onClick={() => load('models')}
            >
              {translate('settings.ttsEditor.fetchOptions')}
            </button>
          )}
        </SettingsInputActions>
      </SettingsField>
      <SettingsField
        title={translate('settings.ttsEditor.voice')}
        hint={translate('settings.ttsSettings.defaultVoiceHint')}
        {...settingAnchor('tts', 'defaultVoice')}
      >
        <SettingsInputActions wrap>
          <SettingsCombobox
            label={translate('settings.ttsEditor.voice')}
            value={value.defaultVoice}
            options={voiceOptions}
            onChange={(defaultVoice) => change({ defaultVoice })}
          />
          {value.voicesSource === 'endpoint' && availableSpeechCatalog(value, 'voices') && (
            <button
              type="button"
              disabled={busy || pending || !value.baseUrl}
              aria-label={translate('settings.ttsSettings.refreshVoices')}
              onClick={() => load('voices')}
            >
              {translate('settings.ttsEditor.fetchOptions')}
            </button>
          )}
        </SettingsInputActions>
      </SettingsField>
      <TtsPresetFields
        value={value}
        change={change}
        extraBodyValid={extraBodyValid}
        onValidityChange={onValidityChange}
        onValidationReveal={onValidationReveal}
      />
      {speechInstructionsEnabled(value) && (
        <>
          <SettingsField
            className="server-editor-full"
            title={translate('settings.ttsEditor.alwaysInstructions')}
            hint={translate('settings.ttsSettings.alwaysInstructionsHint')}
            {...settingAnchor('tts', 'alwaysInstructions')}
          >
            <SettingsTextarea
              aria-label={translate('settings.ttsEditor.alwaysInstructions')}
              rows={2}
              value={value.alwaysInstructions}
              onChange={(e) => change({ alwaysInstructions: e.target.value })}
            />
          </SettingsField>
          <SettingsField
            className="server-editor-full"
            title={translate('settings.ttsEditor.defaultInstructions')}
            hint={translate('settings.ttsSettings.defaultInstructionsHint')}
            {...settingAnchor('tts', 'defaultInstructions')}
          >
            <SettingsTextarea
              aria-label={translate('settings.ttsEditor.defaultInstructions')}
              rows={2}
              value={value.defaultInstructions}
              placeholder={translate('settings.ttsSettings.instructionsPlaceholder')}
              onChange={(e) => change({ defaultInstructions: e.target.value })}
            />
          </SettingsField>
        </>
      )}
    </div>
  );
}
