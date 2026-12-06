import { validateJson } from './custom-commands';
import { hostText } from './i18n';
import { ttsVoicesPath } from './tts-connection-validation';
import type { TtsVoice } from './tts';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export const voicevoxQueryParameters = [
  'speedScale',
  'pitchScale',
  'intonationScale',
  'volumeScale',
] as const;
export function voicevoxStyle(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}
export function parseVoicevoxRuntime(config: Record<string, unknown>) {
  const defaults = {
    speakersPath: 'speakers',
    audioQueryPath: 'audio_query',
    synthesisPath: 'synthesis',
  };
  if (Object.keys(config).some((key) => !Object.hasOwn(defaults, key)))
    throw Error('Invalid VOICEVOX runtime');
  const result = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const value = config[key] === undefined ? defaults[key] : config[key];
    if (typeof value !== 'string') throw Error('Invalid VOICEVOX route');
    result[key] = ttsVoicesPath(value);
  }
  return result;
}
/** Keep unrelated saved values; only declared query overrides are sent by this adapter. */
export function parseVoicevoxExtra(value: unknown): Record<string, unknown> {
  if (!object(value)) throw Error(hostText('settings.tts.extraBodyInvalid'));
  validateJson(value);
  for (const key of voicevoxQueryParameters) {
    const item = value[key];
    if (item === undefined) continue;
    if (
      typeof item !== 'number' ||
      !Number.isFinite(item) ||
      (key === 'speedScale' && item <= 0) ||
      (key === 'volumeScale' && item < 0)
    )
      throw Error(hostText('settings.tts.voicevox.invalidParameter'));
  }
  return structuredClone(value);
}
export function parseVoicevoxSpeakers(value: unknown): TtsVoice[] {
  const invalid = (): never => {
    throw Error(hostText('settings.tts.voicevox.invalidSpeakers'));
  };
  if (!Array.isArray(value)) return invalid();
  const ids = new Set<string>();
  const voices: TtsVoice[] = [];
  for (const speaker of value) {
    if (
      !object(speaker) ||
      typeof speaker.name !== 'string' ||
      !speaker.name.trim() ||
      !Array.isArray(speaker.styles)
    )
      return invalid();
    for (const style of speaker.styles) {
      if (
        !object(style) ||
        !Number.isSafeInteger(style.id) ||
        Number(style.id) < 0 ||
        typeof style.name !== 'string' ||
        !style.name.trim() ||
        (style.type !== undefined && typeof style.type !== 'string')
      )
        return invalid();
      if (style.type !== undefined && style.type !== 'talk') continue;
      const id = String(style.id);
      if (ids.has(id)) return invalid();
      ids.add(id);
      voices.push({ id, name: `${speaker.name}（${style.name}）` });
    }
  }
  return voices;
}
export function voicevoxSynthesisQuery(value: unknown, extra: Record<string, unknown>) {
  const invalid = (): never => {
    throw Error(hostText('settings.tts.voicevox.invalidQuery'));
  };
  if (
    !object(value) ||
    !Array.isArray(value.accent_phrases) ||
    !Number.isSafeInteger(value.outputSamplingRate) ||
    Number(value.outputSamplingRate) <= 0 ||
    typeof value.outputStereo !== 'boolean'
  )
    return invalid();
  validateJson(value);
  for (const key of [...voicevoxQueryParameters, 'prePhonemeLength', 'postPhonemeLength'])
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key])) return invalid();
  if (
    Number(value.speedScale) <= 0 ||
    Number(value.volumeScale) < 0 ||
    Number(value.prePhonemeLength) < 0 ||
    Number(value.postPhonemeLength) < 0
  )
    return invalid();
  const overrides = parseVoicevoxExtra(extra);
  return {
    ...structuredClone(value),
    ...Object.fromEntries(
      voicevoxQueryParameters
        .filter((key) => Object.hasOwn(overrides, key))
        .map((key) => [key, overrides[key]]),
    ),
  };
}
