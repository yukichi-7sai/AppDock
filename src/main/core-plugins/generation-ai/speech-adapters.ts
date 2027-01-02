import { ttsSpeechRequest } from '../../../shared/tts-request';
import { speechCatalog, parseSpeechCatalog } from '../../../shared/speech-catalog';
import type { TtsSettings, TtsVoice } from '../../../shared/tts';
import { voicevoxAdapter } from './voicevox-adapter';

export interface SpeechAdapter {
  id: string;
  schemaVersion: number;
  generate(
    settings: TtsSettings,
    speech: { text: string; voice: string; instructions: string },
    context: {
      key?: string;
      signal: AbortSignal;
      download(url: string, init: RequestInit): Promise<Buffer>;
      json(url: string, init: RequestInit): Promise<unknown>;
    },
  ): Promise<Buffer>;
  canList(settings: TtsSettings, kind: 'models' | 'voices'): boolean;
  list(
    settings: TtsSettings,
    kind: 'models' | 'voices',
    context: {
      key?: string;
      signal: AbortSignal;
      download(url: string, init: RequestInit): Promise<Buffer>;
    },
  ): Promise<TtsVoice[]>;
}
/** Transport and request construction belong to the adapter, not the job/playback queue. */
export const openaiSpeechAdapter: SpeechAdapter = {
  id: 'openai-speech',
  schemaVersion: 1,
  async generate(settings, speech, context) {
    const request = ttsSpeechRequest(settings, speech);
    return context.download(request.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(context.key ? { Authorization: 'Bearer ' + context.key } : {}),
      },
      body: JSON.stringify(request.body),
      signal: context.signal,
    });
  },
  canList: (settings, kind) => !!speechCatalog(settings, kind),
  async list(settings, kind, context) {
    const catalog = speechCatalog(settings, kind);
    if (!catalog) throw Error('Catalog unavailable');
    const bytes = await context.download(settings.baseUrl + '/' + catalog.path, {
      headers: context.key ? { Authorization: 'Bearer ' + context.key } : {},
      signal: context.signal,
    });
    return parseSpeechCatalog(JSON.parse(bytes.toString('utf8')), catalog);
  },
};
export const speechAdapters: SpeechAdapter[] = [openaiSpeechAdapter, voicevoxAdapter];
