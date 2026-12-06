import { objectSchema, commonDefaults, type GenerationAdapterSchema } from './schema';
import { generationFieldSchema } from './fields';
import { parseComfySettings, parseComfyOptions } from '../comfyui';

const binding = objectSchema(
  { node: { type: 'string', minLength: 1 }, input: { type: 'string', minLength: 1 } },
  ['node', 'input'],
);
const bindings = { type: 'array', items: binding };
export const comfyuiSchema: GenerationAdapterSchema = {
  id: 'comfyui',
  displayName: 'ComfyUI',
  generationRoutes: () => [{ path: 'prompt', usage: 'generationRoute.workflow' }],
  kind: 'image',
  schemaVersion: 1,
  configSchema: objectSchema(
    {
      defaults: objectSchema({ ...commonDefaults, timeoutSeconds: { type: 'number' } }),
      runtime: objectSchema({
        workflow: { type: 'object' },
        promptInputs: bindings,
        referenceInputs: bindings,
        randomSeedInputs: bindings,
        outputNodes: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
      }),
      fields: { type: 'array', items: generationFieldSchema },
    },
    ['runtime'],
  ),
  project: (config) => ({
    defaults: (config.defaults ?? {}) as Record<string, unknown>,
    runtimeSettings: { ...parseComfySettings(config.runtime as Record<string, unknown>) },
    fields: config.fields,
  }),
  parseRuntime: (config) => ({ ...parseComfySettings(config) }),
  controls: () => [],
  image: {
    parseOptions: parseComfyOptions,
    capabilities: (connection) => ({
      textToImage: true,
      imageEditing: parseComfySettings(connection.adapter?.config ?? {}).referenceInputs.length > 0,
      referenceImageLimits: {
        maxCount: parseComfySettings(connection.adapter?.config ?? {}).referenceInputs.length,
      },
      formats: ['png', 'jpeg', 'webp'],
      progress: true,
      cancellation: 'best-effort',
    }),
  },
};
