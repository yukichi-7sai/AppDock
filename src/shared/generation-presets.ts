import { generationPresetDefinitions, generationPresetProblems } from '#generation-presets';
import { hostText } from './i18n';
import { generationValue } from './generation-json';
import { validGenerationFieldValue } from './generation-fields';

export type GenerationPresetKind = 'text' | 'speech' | 'image';
export interface GenerationPresetSpeechField {
  key: string;
  type: 'text' | 'textarea' | 'number' | 'integer' | 'boolean' | 'select' | 'string-list' | 'json';
  label: string;
  labelKey?: string;
  description?: string;
  descriptionKey?: string;
  options?: { value: string; label: string }[];
  minimum?: number;
  maximum?: number;
}
export type GenerationPresetField = GenerationPresetSpeechField;
export interface GenerationAdapterSelection {
  id: string;
  schemaVersion: number;
  config: Record<string, unknown>;
}
export interface GenerationPresetDefinition {
  schemaVersion: 2;
  adapter: GenerationAdapterSelection;
  runtimeSettings?: Record<string, unknown>;
  id: string;
  kind: GenerationPresetKind;
  label: string;
  labelKey?: string;
  protocol: string;
  order?: number;
  hidden?: boolean;
  urlPlaceholder?: string;
  defaults: Record<string, unknown>;
  fillEmpty?: Record<string, unknown>;
  speechFields?: GenerationPresetSpeechField[];
  fields?: GenerationPresetField[];
  models?: string[];
}
export const generationPresetId = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-z0-9][a-z0-9._-]*$/.test(value) &&
  !['constructor', 'prototype', '__proto__'].includes(value);

/** Validate each template with the same parser used for saved connections. */
export function resolveGenerationPresets<T>(
  kind: GenerationPresetKind,
  validate: (definition: GenerationPresetDefinition) => T,
): (GenerationPresetDefinition & { values: T })[] {
  return generationPresetDefinitions
    .filter((definition) => definition.kind === kind)
    .flatMap((definition) => {
      try {
        for (const field of definition.fields ?? []) {
          const value = generationValue(definition.runtimeSettings ?? {}, field.key);
          if (value !== undefined && !validGenerationFieldValue(field, value))
            throw Error('Invalid adapter field default');
        }
        return [{ ...definition, values: validate(definition) }];
      } catch {
        generationPresetProblems.push(
          'Invalid preset defaults: ' + definition.kind + '/' + definition.id,
        );
        return [];
      }
    });
}
export function generationPresetLabel(preset: GenerationPresetDefinition | undefined, id: string) {
  return preset
    ? preset.labelKey
      ? hostText(preset.labelKey, undefined, preset.label)
      : preset.label
    : id;
}
export function generationPresetChoices<T extends GenerationPresetDefinition>(
  presets: T[],
  current?: string,
): T[] {
  return presets.filter((preset) => !preset.hidden || preset.id === current);
}
export function generationPresetOptions(presets: GenerationPresetDefinition[], current?: string) {
  const options = generationPresetChoices(presets, current).map((preset) => ({
    value: preset.id,
    label: generationPresetLabel(preset, preset.id),
  }));
  if (current && !presets.some((preset) => preset.id === current))
    options.push({ value: current, label: current });
  return options;
}

declare global {
  interface Window {
    appdockGenerationPresets: { snapshot(): Promise<GenerationPresetDefinition[]> };
  }
}
