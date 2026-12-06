import type { GenerationPresetField } from './generation-presets';
import { validateJson } from './custom-commands';
import { setGenerationValue } from './generation-json';
export function validGenerationFieldValue(field: GenerationPresetField, value: unknown): boolean {
  if (field.type === 'json') {
    try {
      validateJson(value);
      return true;
    } catch {
      return false;
    }
  }
  if (field.type === 'number' || field.type === 'integer')
    return (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (field.type !== 'integer' || Number.isInteger(value)) &&
      (field.minimum === undefined || value >= field.minimum) &&
      (field.maximum === undefined || value <= field.maximum)
    );
  if (field.type === 'boolean') return typeof value === 'boolean';
  if (field.type === 'string-list')
    return (
      Array.isArray(value) &&
      value.every(
        (item) => typeof item === 'string' && !item.includes('\n') && !item.includes('\r'),
      )
    );
  return (
    typeof value === 'string' &&
    (field.type !== 'select' || !!field.options?.some((option) => option.value === value))
  );
}

export function updateGenerationField(
  body: Record<string, unknown>,
  field: GenerationPresetField,
  text: string,
) {
  if ((field.type === 'number' || field.type === 'integer') && text !== '' && !text.trim())
    throw Error('Invalid field value');
  const value =
    text === ''
      ? undefined
      : field.type === 'json'
        ? JSON.parse(text)
        : field.type === 'boolean'
          ? text === 'true'
            ? true
            : text === 'false'
              ? false
              : text
          : field.type === 'number' || field.type === 'integer'
            ? Number(text)
            : field.type === 'string-list'
              ? text.split(/\r?\n/).filter(Boolean)
              : text;
  if (value !== undefined && !validGenerationFieldValue(field, value))
    throw Error('Invalid field value');
  const next = structuredClone(body);
  setGenerationValue(next, field.key, value);
  return next;
}
