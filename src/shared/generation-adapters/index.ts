import { objectSchema, string, type GenerationAdapterSchema } from './schema';
import { openaiSpeechSchema } from './openai-speech';
import { openaiChatSchema } from './openai-chat-completions';
import { openaiImagesSchema } from './openai-images';
import { voicevoxSchema } from './voicevox';
import { comfyuiSchema } from './comfyui';
export type { GenerationAdapterSchema } from './schema';
/** A new adapter owns its config schema and registers it here. */
export const generationAdapterSchemas: GenerationAdapterSchema[] = [
  openaiSpeechSchema,
  openaiChatSchema,
  openaiImagesSchema,
  voicevoxSchema,
  comfyuiSchema,
];
export const generationPresetEnvelopeSchema = objectSchema(
  {
    $schema: string,
    schemaVersion: { const: 2 },
    id: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]*$' },
    kind: { enum: ['text', 'speech', 'image'] },
    label: { type: 'string', minLength: 1, pattern: '\\S' },
    labelKey: string,
    order: { type: 'number' },
    hidden: { type: 'boolean' },
    urlPlaceholder: string,
    adapter: objectSchema(
      { id: string, schemaVersion: { type: 'integer' }, config: { type: 'object' } },
      ['id', 'schemaVersion', 'config'],
    ),
  },
  ['schemaVersion', 'id', 'kind', 'label', 'adapter'],
);
/** Editor schema is composed from the same registry used by the loader. */
export function generationPresetSchema(adapters = generationAdapterSchemas) {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    ...generationPresetEnvelopeSchema,
    oneOf: adapters.map((adapter) => ({
      properties: {
        kind: { const: adapter.kind },
        adapter: {
          properties: {
            id: { const: adapter.id },
            schemaVersion: { const: adapter.schemaVersion },
            config: adapter.configSchema,
          },
        },
      },
    })),
  };
}
