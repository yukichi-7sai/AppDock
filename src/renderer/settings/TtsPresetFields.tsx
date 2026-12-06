import {
  ttsPresetSpeechFields,
  updateTtsPresetField,
  ttsPresetFieldConflict,
  type TtsSettings,
} from '../../shared/tts';
import { GenerationPresetFields } from './GenerationPresetFields';
export function TtsPresetFields({
  value,
  change,
  extraBodyValid,
  onValidityChange,
  onValidationReveal,
}: {
  value: TtsSettings;
  change(patch: Partial<TtsSettings>): void;
  extraBodyValid: boolean;
  onValidityChange?(valid: boolean): void;
  onValidationReveal?(): void;
}) {
  return (
    <GenerationPresetFields
      body={value.extraBody}
      fields={ttsPresetSpeechFields(value.preset)}
      identity={value.preset}
      extraBodyValid={extraBodyValid}
      onValidityChange={onValidityChange}
      onValidationReveal={onValidationReveal}
      hasConflict={(key) => ttsPresetFieldConflict(value, key)}
      updateValue={(key, text) => change({ extraBody: updateTtsPresetField(value, key, text) })}
    />
  );
}
