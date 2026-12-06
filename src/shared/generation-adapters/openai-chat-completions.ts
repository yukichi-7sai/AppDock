import { hostText } from '../i18n';
import {
  objectSchema,
  string,
  commonDefaults,
  projectDefaults,
  type GenerationAdapterSchema,
} from './schema';
export const openaiChatSchema: GenerationAdapterSchema = {
  id: 'openai-chat-completions',
  displayName: 'OpenAI Chat Completions API',
  generationRoutes: () => [{ path: 'chat/completions' }],
  kind: 'text',
  schemaVersion: 1,
  project: projectDefaults,
  parseRuntime(config) {
    if (Object.keys(config).length) throw Error('Invalid chat runtime settings');
    return {};
  },
  controls: () => ['model', 'models', 'defaultMaxOutputTokens', 'compatibility'],
  text: {
    validateSettings(item) {
      const c = item.compatibility;
      if (
        Object.keys(c).some(
          (key) => !['tokenLimitField', 'temperature', 'reasoningEffort', 'store'].includes(key),
        )
      )
        throw Error(hostText('settings.ai.fields'));
      if (
        typeof c.tokenLimitField !== 'string' ||
        !['max_tokens', 'max_completion_tokens'].includes(c.tokenLimitField) ||
        typeof c.store !== 'string' ||
        !['omit', 'false'].includes(c.store) ||
        (c.temperature !== undefined &&
          (typeof c.temperature !== 'number' ||
            !Number.isFinite(c.temperature) ||
            c.temperature < 0 ||
            c.temperature > 2)) ||
        (c.reasoningEffort !== undefined &&
          (typeof c.reasoningEffort !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(c.reasoningEffort)))
      )
        throw Error(hostText('settings.ai.compatibility'));
    },
  },
  configSchema: objectSchema(
    {
      defaults: objectSchema({
        ...commonDefaults,
        defaultPrompt: string,
        alwaysPrompt: string,
        defaultMaxOutputTokens: { type: 'integer' },
        defaultTimeoutSeconds: { type: 'number' },
        compatibility: { type: 'object' },
      }),
    },
    ['defaults'],
  ),
};
