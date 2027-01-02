import type { Settings } from '../../../shared/contracts';
import { aiObject, parseAiSettings } from '../../../shared/ai';
import { parseTtsConfiguration, ttsServerId } from '../../../shared/tts';
import { parseImageAiSettings } from '../../../shared/image-ai';

/** The device file owns generator configuration and the notification's server selection. */
export interface GenerationSettings {
  version: 2;
  text: NonNullable<Settings['ai']>;
  image: NonNullable<Settings['imageAi']>;
  speech: NonNullable<Settings['tts']>;
  notificationConnectionId?: string;
}
export function parseGenerationSettings(raw: unknown): GenerationSettings {
  if (
    !aiObject(raw) ||
    raw.version !== 2 ||
    Object.keys(raw).some(
      (key) => !['version', 'text', 'image', 'speech', 'notificationConnectionId'].includes(key),
    ) ||
    (raw.notificationConnectionId !== undefined && !ttsServerId(raw.notificationConnectionId))
  )
    throw Error('Invalid device generation settings');
  // Retired image prompts are removed only when reading saved device settings.
  // Public request/settings schemas remain strict and cannot restore these fields.
  const image = structuredClone(raw.image);
  if (aiObject(image) && Array.isArray(image.connections))
    for (const connection of image.connections) {
      if (!aiObject(connection)) continue;
      delete connection.alwaysPrompt;
      delete connection.defaultPrompt;
    }
  return {
    version: 2,
    text: parseAiSettings(raw.text),
    image: parseImageAiSettings(image),
    speech: parseTtsConfiguration(raw.speech),
    ...(raw.notificationConnectionId === undefined
      ? {}
      : { notificationConnectionId: raw.notificationConnectionId }),
  };
}
export function generationSettings(value: Settings): GenerationSettings {
  return parseGenerationSettings({
    version: 2,
    text: value.ai,
    image: value.imageAi,
    speech: value.tts,
    notificationConnectionId: value.notificationPreferences?.speech?.connectionId,
  });
}
/** Never import old shared/device generator values, including malformed legacy values. */
export function withoutGenerationSettings<T>(value: T): T {
  const next = structuredClone(value);
  if (!aiObject(next)) return next;
  delete next.ai;
  delete next.tts;
  delete next.imageAi;
  const preferences = aiObject(next.notificationPreferences)
    ? next.notificationPreferences
    : undefined;
  const speech = preferences && aiObject(preferences.speech) ? preferences.speech : undefined;
  if (preferences && speech) {
    delete speech.connectionId;
    if (!Object.keys(speech).length) delete preferences.speech;
  }
  const hostPages = aiObject(next.hostPages) ? next.hostPages : undefined;
  const notifications =
    hostPages && aiObject(hostPages.notifications) ? hostPages.notifications : undefined;
  if (notifications && notifications.configuration)
    notifications.configuration = withoutGenerationSettings(notifications.configuration);
  return next as T;
}
export function withGenerationSettings<T>(value: T, generation?: GenerationSettings): T {
  const next = withoutGenerationSettings(value);
  if (!aiObject(next)) return next;
  const record = next as Record<string, unknown>;
  delete record.generationAi;
  if (!generation) return next as T;
  record.ai = structuredClone(generation.text);
  record.imageAi = structuredClone(generation.image);
  record.tts = structuredClone(generation.speech);
  if (generation.notificationConnectionId !== undefined) {
    const preferences: Record<string, unknown> = aiObject(record.notificationPreferences)
      ? record.notificationPreferences
      : (record.notificationPreferences = { overrides: [] });
    const speech: Record<string, unknown> = aiObject(preferences.speech)
      ? preferences.speech
      : (preferences.speech = {});
    speech.connectionId = generation.notificationConnectionId;
  }
  return next as T;
}
