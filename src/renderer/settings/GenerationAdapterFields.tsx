import { GenerationPresetFields } from './GenerationPresetFields';
import { useEffect } from 'react';
import { updateGenerationField } from '../../shared/generation-fields';
import { parseGenerationAdapter } from '../../shared/generation-adapter-settings';
import type {
  GenerationAdapterSelection,
  GenerationPresetDefinition,
} from '../../shared/generation-presets';
export function GenerationAdapterFields({
  preset,
  adapter,
  change,
  onValidityChange,
  onValidationReveal,
}: {
  preset?: GenerationPresetDefinition;
  adapter?: GenerationAdapterSelection;
  change(adapter: GenerationAdapterSelection): void;
  onValidityChange?(valid: boolean): void;
  onValidationReveal?(): void;
}) {
  useEffect(() => onValidityChange?.(true), [preset?.id, adapter?.id, onValidityChange]);
  if (
    !preset ||
    !adapter ||
    preset.adapter.id !== adapter.id ||
    preset.adapter.schemaVersion !== adapter.schemaVersion
  )
    return null;
  return (
    <GenerationPresetFields
      body={adapter.config}
      fields={preset.fields ?? []}
      identity={preset.id}
      settingKey="adapter.config"
      extraBodyValid={true}
      onValidityChange={onValidityChange}
      onValidationReveal={onValidationReveal}
      updateValue={(key, text) => {
        const field = preset.fields!.find((field) => field.key === key)!;
        change(
          parseGenerationAdapter(
            { ...adapter, config: updateGenerationField(adapter.config, field, text) },
            preset.kind,
          )!,
        );
      }}
    />
  );
}
