import { validateJson } from '../custom-commands';
import { objectSchema, commonDefaults, type GenerationAdapterSchema } from './schema';
import { generationFieldSchema } from './fields';
import { hostText } from '../i18n';
import type { ImageGenerationOptions } from '../image-ai';
const aiObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const invalid = (): never => {
  throw Error(hostText('imageAi.invalidSettings'));
};
const keys = (v: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(v).some((key) => !allowed.includes(key))) invalid();
};

export const imageOptionalParameters = {
  n: 'count',
  size: 'size',
  quality: 'quality',
  background: 'background',
  moderation: 'moderation',
  output_format: 'format',
  output_compression: 'compression',
} as const;
type ImageParameter = keyof typeof imageOptionalParameters;
const optionalNames = Object.keys(imageOptionalParameters) as ImageParameter[];
const reserved = ['model', 'prompt', 'image', 'image[]', 'mask', ...optionalNames];

export function parseOpenAiImageRuntime(config: Record<string, unknown>) {
  keys(config, ['extraBody', 'omitParameters', 'imageEditing']);
  const { extraBody, omitParameters, imageEditing } = config;
  if (extraBody !== undefined) {
    if (!aiObject(extraBody) || reserved.some((key) => Object.hasOwn(extraBody, key)))
      return invalid();
    validateJson(extraBody);
  }
  if (
    omitParameters !== undefined &&
    (!Array.isArray(omitParameters) ||
      !omitParameters.every((key) => optionalNames.includes(key)) ||
      new Set(omitParameters).size !== omitParameters.length)
  )
    return invalid();
  if (imageEditing !== undefined && typeof imageEditing !== 'boolean') return invalid();
  return {
    ...(extraBody !== undefined ? { extraBody: structuredClone(extraBody) } : {}),
    ...(omitParameters !== undefined
      ? { omitParameters: [...omitParameters] as ImageParameter[] }
      : {}),
    ...(imageEditing !== undefined ? { imageEditing } : {}),
  };
}
const extraBodyField = {
  key: 'extraBody',
  type: 'json',
  label: '追加パラメーター（JSON）',
  labelKey: 'imageAi.extraBody',
  description:
    '例 {"seed": 42, "steps": 20}。モデル・本文・参照画像・標準パラメーターは専用の項目で設定します。',
  descriptionKey: 'imageAi.extraBodyHint',
};
export const openaiImagesSchema: GenerationAdapterSchema = {
  id: 'openai-images',
  displayName: 'OpenAI Images API',
  generationRoutes: (config) => [
    { path: 'images/generations', usage: 'generationRoute.newImage' },
    ...(config.imageEditing === false
      ? []
      : [{ path: 'images/edits', usage: 'generationRoute.referenceImage' }]),
  ],
  kind: 'image',
  schemaVersion: 1,
  project(config) {
    const models = config.models as string[] | undefined;
    return {
      defaults: {
        ...(config.defaults as Record<string, unknown>),
        ...(models?.length ? { defaultModel: models[0] } : {}),
      },
      ...(models ? { models } : {}),
      runtimeSettings: parseOpenAiImageRuntime((config.runtime ?? {}) as Record<string, unknown>),
      fields: config.fields ?? [extraBodyField],
    };
  },
  parseRuntime: parseOpenAiImageRuntime,
  controls(config) {
    const omitted = parseOpenAiImageRuntime(config).omitParameters ?? [];
    return [
      'model',
      ...optionalNames
        .filter((key) => !omitted.includes(key))
        .map((key) => imageOptionalParameters[key]),
    ];
  },
  image: {
    parseOptions: parseOpenAiImageOptions,
    capabilities: (connection) => ({
      textToImage: true,
      imageEditing: connection.adapter?.config.imageEditing !== false,
      referenceImageLimits: {
        maxCount: connection.adapter?.config.imageEditing === false ? 0 : 16,
        maxBytesExclusive: 50_000_000,
      },
      formats: parseOpenAiImageRuntime(connection.adapter?.config ?? {}).omitParameters?.includes(
        'output_format',
      )
        ? ['png']
        : ['png', 'jpeg', 'webp'],
      progress: false,
      cancellation: 'best-effort',
    }),
  },
  configSchema: objectSchema(
    {
      fields: { type: 'array', items: generationFieldSchema },
      runtime: objectSchema({
        imageEditing: { type: 'boolean' },
        omitParameters: { type: 'array', items: { enum: optionalNames }, uniqueItems: true },
        extraBody: { type: 'object' },
      }),
      models: {
        type: 'array',
        items: { type: 'string', minLength: 1, pattern: '^\\S+$' },
        uniqueItems: true,
      },
      defaults: objectSchema({
        ...commonDefaults,
        timeoutSeconds: { type: 'number' },
        defaults: { type: 'object' },
      }),
    },
    ['defaults'],
  ),
};

export function parseOpenAiImageOptions(
  value: unknown,
  config: Record<string, unknown> = {},
): ImageGenerationOptions {
  if (!aiObject(value)) return invalid();
  const omitted = parseOpenAiImageRuntime(config).omitParameters ?? [];
  if (
    (omitted.includes('n') && value.count !== 1) ||
    (omitted.includes('output_format') && value.format !== 'png')
  )
    return invalid();
  keys(value, ['size', 'count', 'format', 'providerOptions']);
  const p = value.providerOptions;
  if (!aiObject(p)) return invalid();
  keys(p, ['quality', 'background', 'compression', 'moderation']);
  if (
    typeof value.size !== 'string' ||
    !/^(auto|[1-9]\d*x[1-9]\d*)$/.test(value.size) ||
    !Number.isSafeInteger(value.count) ||
    Number(value.count) < 1 ||
    Number(value.count) > 10 ||
    typeof value.format !== 'string' ||
    !['png', 'jpeg', 'webp'].includes(value.format) ||
    typeof p.quality !== 'string' ||
    !['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(p.quality) ||
    typeof p.background !== 'string' ||
    !['auto', 'opaque', 'transparent'].includes(p.background) ||
    (p.moderation !== undefined && p.moderation !== 'auto' && p.moderation !== 'low') ||
    (p.compression !== undefined &&
      (!Number.isInteger(p.compression) ||
        Number(p.compression) < 0 ||
        Number(p.compression) > 100)) ||
    (value.format === 'jpeg' && p.background === 'transparent') ||
    (value.format === 'png' && p.compression !== undefined)
  )
    return invalid();
  return structuredClone(value) as unknown as ImageGenerationOptions;
}
