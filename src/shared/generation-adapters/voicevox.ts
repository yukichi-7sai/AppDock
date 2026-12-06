import { objectSchema, string, endpointSchema, type GenerationAdapterSchema } from './schema';
import { generationFieldSchema } from './fields';
import { parseVoicevoxRuntime, parseVoicevoxExtra, voicevoxStyle } from '../voicevox';
export const voicevoxSchema: GenerationAdapterSchema = {
  id: 'voicevox',
  displayName: 'VOICEVOX Engine',
  generationRoutes(config) {
    const routes = parseVoicevoxRuntime(config);
    return [
      { path: routes.audioQueryPath, usage: 'generationRoute.audioQuery' },
      { path: routes.synthesisPath, usage: 'generationRoute.synthesis' },
    ];
  },
  kind: 'speech',
  schemaVersion: 1,
  parseRuntime: parseVoicevoxRuntime,
  controls: () => ['extraBody'],
  configSchema: objectSchema(
    {
      defaults: objectSchema({
        baseUrl: string,
        defaultVoice: string,
        extraBody: { type: 'object' },
      }),
      runtime: objectSchema({
        speakersPath: endpointSchema,
        audioQueryPath: endpointSchema,
        synthesisPath: endpointSchema,
      }),
      fields: { type: 'array', items: generationFieldSchema },
    },
    ['defaults'],
  ),
  project(config) {
    return {
      defaults: {
        ...(config.defaults as Record<string, unknown>),
        instructionsMode: 'none',
        voicesSource: 'endpoint',
      },
      runtimeSettings: parseVoicevoxRuntime((config.runtime ?? {}) as Record<string, unknown>),
      speechFields: config.fields,
    };
  },
  speech: {
    parseRuntime: parseVoicevoxRuntime,
    canList: (_settings, kind) => kind === 'voices',
    validateGeneration(settings) {
      if (!voicevoxStyle(settings.defaultVoice)) throw Error('VOICEVOX style required');
    },
    parseExtra: (value) => parseVoicevoxExtra(value),
  },
};
