import { generationFieldSchema } from './fields';
import {
  objectSchema,
  string,
  pathSchema,
  endpointSchema,
  type GenerationAdapterSchema,
} from './schema';
import { parseSpeechRuntime, speechCatalog } from '../speech-catalog';
import {
  parseTtsExtraBody,
  ttsInstructionsPath,
  ttsVoicesPath,
} from '../tts-connection-validation';

const voice = objectSchema({ id: string, name: string }, ['id']);
const response = objectSchema(
  {
    itemsPath: pathSchema,
    idPath: pathSchema,
    namePath: pathSchema,
    fallbackIdPath: pathSchema,
    availablePath: pathSchema,
  },
  ['itemsPath', 'idPath'],
);
export const speechCatalogSchema = objectSchema(
  {
    path: endpointSchema,
    responses: { type: 'array', minItems: 1, items: response },
  },
  ['path', 'responses'],
);
export const speechRuntimeSchema = objectSchema({
  catalogs: objectSchema({
    models: { anyOf: [speechCatalogSchema, { type: 'null' }] },
    voices: { anyOf: [speechCatalogSchema, { type: 'null' }] },
  }),
});
export const openaiSpeechSchema: GenerationAdapterSchema = {
  id: 'openai-speech',
  displayName: 'OpenAI Speech API',
  generationRoutes: (_config, speechPath = 'audio/speech') => [{ path: ttsVoicesPath(speechPath) }],
  kind: 'speech',
  schemaVersion: 1,
  controls: () => [
    'model',
    'instructions',
    'speechPath',
    'instructionsMode',
    'instructionsParameter',
    'voicesSource',
    'voicesPath',
    'manualVoices',
    'extraBody',
  ],
  project(config) {
    const runtime = parseSpeechRuntime((config.runtime ?? {}) as Record<string, unknown>);
    const defaults = { ...(config.defaults as Record<string, unknown>) };
    const voices = runtime.catalogs?.voices;
    if (voices) {
      if (defaults.voicesPath !== undefined && defaults.voicesPath !== voices.path)
        throw Error('Conflicting voice paths');
      defaults.voicesPath = voices.path;
    }
    return {
      defaults,
      runtimeSettings: runtime,
      ...(config.fillEmpty === undefined
        ? {}
        : { fillEmpty: config.fillEmpty as Record<string, unknown> }),
      ...(config.fields === undefined ? {} : { speechFields: config.fields }),
    };
  },
  speech: {
    parseRuntime: parseSpeechRuntime,
    canList: (settings, kind) => !!speechCatalog(settings, kind),
    validateSettings(settings) {
      ttsInstructionsPath(settings.instructionsParameter);
      ttsVoicesPath(settings.speechPath);
      ttsVoicesPath(settings.voicesPath);
    },
    validateGeneration(settings) {
      if (!settings.model) throw Error('Model required');
    },
    parseExtra: (value, settings) => parseTtsExtraBody(value, settings.instructionsParameter),
  },
  configSchema: objectSchema(
    {
      defaults: objectSchema({
        baseUrl: string,
        authentication: { enum: ['none', 'bearer'] },
        model: string,
        defaultVoice: string,
        defaultInstructions: string,
        alwaysInstructions: string,
        speechPath: endpointSchema,
        instructionsMode: { enum: ['none', 'json'] },
        instructionsParameter: pathSchema,
        voicesSource: { enum: ['manual', 'endpoint'] },
        voicesPath: endpointSchema,
        manualVoices: { type: 'array', items: voice },
        extraBody: { type: 'object' },
      }),
      fillEmpty: objectSchema({
        baseUrl: string,
        model: string,
        defaultVoice: string,
        manualVoices: { type: 'array', items: voice },
      }),
      fields: { type: 'array', items: generationFieldSchema },
      runtime: speechRuntimeSchema,
    },
    ['defaults'],
  ),
};
