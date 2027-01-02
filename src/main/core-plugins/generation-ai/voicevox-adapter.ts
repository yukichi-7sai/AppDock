import {
  parseVoicevoxRuntime,
  parseVoicevoxSpeakers,
  voicevoxStyle,
  voicevoxSynthesisQuery,
} from '../../../shared/voicevox';
import type { SpeechAdapter } from './speech-adapters';
import { TtsError } from './tts-error';
import { hostText } from '../../../shared/i18n';

export const voicevoxAdapter: SpeechAdapter = {
  id: 'voicevox',
  schemaVersion: 1,
  canList: (_settings, kind) => kind === 'voices',
  async list(settings, kind, context) {
    if (kind !== 'voices') throw Error('Catalog unavailable');
    const routes = parseVoicevoxRuntime(settings.adapter?.config ?? {});
    const bytes = await context.download(settings.baseUrl + '/' + routes.speakersPath, {
      headers: context.key ? { Authorization: 'Bearer ' + context.key } : {},
      signal: context.signal,
    });
    return parseVoicevoxSpeakers(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    );
  },
  async generate(settings, speech, context) {
    if (!voicevoxStyle(speech.voice)) throw Error('VOICEVOX style required');
    const routes = parseVoicevoxRuntime(settings.adapter?.config ?? {});
    const headers: Record<string, string> = context.key
      ? { Authorization: 'Bearer ' + context.key }
      : {};
    const speaker = String(Number(speech.voice));
    const query = new URLSearchParams({ text: speech.text, speaker });
    const response = await context.json(
      settings.baseUrl + '/' + routes.audioQueryPath + '?' + query,
      {
        method: 'POST',
        headers,
        signal: context.signal,
      },
    );
    let body: Record<string, unknown>;
    try {
      body = voicevoxSynthesisQuery(response, settings.extraBody);
    } catch {
      throw new TtsError('TTS_INVALID_RESPONSE', hostText('settings.tts.voicevox.invalidQuery'));
    }
    context.signal.throwIfAborted();
    return context.download(
      settings.baseUrl + '/' + routes.synthesisPath + '?' + new URLSearchParams({ speaker }),
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: context.signal,
      },
    );
  },
};
