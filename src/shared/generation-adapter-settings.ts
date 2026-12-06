import { generationAdapterSchemas } from './generation-adapters';
import { validateJson } from './custom-commands';
import type { GenerationAdapterSelection, GenerationPresetKind } from './generation-presets';

const fallback = {
  text: 'openai-chat-completions',
  speech: 'openai-speech',
  image: 'openai-images',
};
export function generationAdapterDescriptor(
  kind: GenerationPresetKind,
  selection?: GenerationAdapterSelection,
) {
  return generationAdapterSchemas.find(
    (adapter) =>
      adapter.kind === kind &&
      adapter.id === (selection?.id ?? fallback[kind]) &&
      adapter.schemaVersion === (selection?.schemaVersion ?? 1),
  );
}
/** Unknown saved adapters remain readable; execution must reject them explicitly. */
export function parseGenerationAdapter(
  value: unknown,
  kind: GenerationPresetKind,
): GenerationAdapterSelection | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid generation adapter');
  const v = value as GenerationAdapterSelection;
  if (
    Object.keys(v).some((key) => !['id', 'schemaVersion', 'config'].includes(key)) ||
    typeof v.id !== 'string' ||
    !/^[a-z0-9][a-z0-9._-]*$/.test(v.id) ||
    ['constructor', 'prototype', '__proto__'].includes(v.id) ||
    !Number.isSafeInteger(v.schemaVersion) ||
    v.schemaVersion < 1 ||
    !v.config ||
    typeof v.config !== 'object' ||
    Array.isArray(v.config)
  )
    throw Error('Invalid generation adapter');
  validateJson(v.config);
  const descriptor = generationAdapterDescriptor(kind, v);
  const parse = descriptor?.parseRuntime ?? descriptor?.speech?.parseRuntime;
  return {
    id: v.id,
    schemaVersion: v.schemaVersion,
    config: structuredClone(parse ? parse(v.config) : v.config),
  };
}
export function generationAdapterControls(
  kind: GenerationPresetKind,
  selection?: GenerationAdapterSelection,
) {
  return generationAdapterDescriptor(kind, selection)?.controls?.(selection?.config ?? {}) ?? [];
}
export function connectionAdapter(
  kind: 'text' | 'image',
  connection: { protocol: string; adapter?: GenerationAdapterSelection },
) {
  return connection.adapter ?? { id: connection.protocol, schemaVersion: 1, config: {} };
}
export function generationSettingSupported(
  kind: GenerationPresetKind,
  connection: { protocol?: string; adapter?: GenerationAdapterSelection },
  key: string,
) {
  const selection =
    connection.adapter ??
    (connection.protocol ? { id: connection.protocol, schemaVersion: 1, config: {} } : undefined);
  let control: string | undefined;
  if (kind === 'text')
    control =
      key === 'defaultModel'
        ? 'model'
        : key.startsWith('compatibility.')
          ? 'compatibility'
          : key === 'defaultMaxOutputTokens'
            ? key
            : undefined;
  if (kind === 'image')
    control =
      key === 'defaultModel'
        ? 'model'
        : key.startsWith('defaults.')
          ? key.split('.').at(-1)
          : undefined;
  if (kind === 'speech')
    control = ['alwaysInstructions', 'defaultInstructions'].includes(key)
      ? 'instructions'
      : [
            'model',
            'speechPath',
            'instructionsMode',
            'instructionsParameter',
            'voicesSource',
            'voicesPath',
            'manualVoices',
            'extraBody',
          ].includes(key)
        ? key
        : undefined;
  return !control || generationAdapterControls(kind, selection).includes(control);
}
