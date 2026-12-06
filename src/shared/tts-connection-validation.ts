import { hostText } from './i18n';
import { validateJson } from './custom-commands';
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function ttsVoicesPath(value: string): string {
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(value))
    throw Error(hostText('settings.tts.voicePath'));
  return value;
}
/** Dot-separated object properties, never array indices or executable expressions. */
export function ttsInstructionsPath(value: string): string[] {
  const parts = value.split('.');
  if (
    !parts.every((part) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(part)) ||
    parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part)) ||
    ['model', 'input', 'voice', 'speed', 'response_format'].includes(parts[0])
  )
    throw Error(hostText('settings.tts.instructionsParameterInvalid'));
  return parts;
}
/** Extra JSON never overrides speech fields or the configured instruction destination. */
export function parseTtsExtraBody(
  value: unknown,
  instructionsParameter: string,
): Record<string, unknown> {
  const invalid = () => {
    throw Error(hostText('settings.tts.extraBodyInvalid'));
  };
  if (!object(value)) return invalid();
  try {
    validateJson(value);
  } catch {
    return invalid();
  }
  if (
    ['model', 'input', 'voice', 'speed', 'response_format'].some((key) => Object.hasOwn(value, key))
  )
    return invalid();
  let current = value;
  const parts = ttsInstructionsPath(instructionsParameter);
  for (const [index, key] of parts.entries()) {
    if (!Object.hasOwn(current, key)) break;
    if (index === parts.length - 1 || !object(current[key])) return invalid();
    current = current[key] as Record<string, unknown>;
  }
  return structuredClone(value);
}
