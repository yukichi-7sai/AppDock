import { validateJson } from './custom-commands';
import {
  defaultGenerationTimeoutSeconds,
  validGenerationTimeoutSeconds,
} from './generation-timeout';
import {
  connectionAdapter,
  generationAdapterDescriptor,
  parseGenerationAdapter,
} from './generation-adapter-settings';
import type { GenerationAdapterSelection } from './generation-presets';
import { hostText } from './i18n';
import { aiId, aiObject } from './ai';
import {
  generationPresetId,
  generationPresetLabel,
  resolveGenerationPresets,
} from './generation-presets';

export type ImageFormat = 'png' | 'jpeg' | 'webp';
export const imageQualities = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
// OpenAI Images edits protocol limits, independent of asset storage capacity.
export const imageReferenceMaxCount = 16;
export const imageReferenceMaxBytes = 50_000_000;
export interface ImageGenerationOptions {
  size: string;
  count: number;
  format: ImageFormat;
  providerOptions: {
    quality: string;
    background: 'auto' | 'opaque' | 'transparent';
    compression?: number;
    moderation?: 'auto' | 'low';
  };
}
export interface ImageAiConnection {
  id: string;
  name: string;
  protocol: string;
  adapter?: GenerationAdapterSelection;
  preset?: string;
  baseUrl: string;
  authentication: 'none' | 'bearer';
  defaultModel: string;
  timeoutSeconds: number;
  defaults: ImageGenerationOptions;
}
export interface ImageAiSettings {
  connections: ImageAiConnection[];
  defaultConnectionId?: string;
}
export interface ImageReferenceLimits {
  maxCount?: number;
  maxBytesExclusive?: number;
}
export interface ImageAiCapabilities {
  referenceImageLimits?: ImageReferenceLimits;
  textToImage: boolean;
  imageEditing: boolean;
  formats: ImageFormat[];
  progress: boolean;
  cancellation: 'best-effort';
}
export const defaultImageAiSettings = (): ImageAiSettings => ({ connections: [] });
const imageAiConnectionDefaults = (id: string): ImageAiConnection => ({
  id,
  name: '',
  protocol: 'openai-images',
  baseUrl: '',
  authentication: 'none',
  defaultModel: '',
  timeoutSeconds: defaultGenerationTimeoutSeconds,
  defaults: {
    size: 'auto',
    count: 1,
    format: 'png',
    providerOptions: { quality: 'auto', background: 'auto' },
  },
});
export function newImageAiConnection(id: string, preset = defaultImageAiPreset): ImageAiConnection {
  return {
    ...imageAiConnectionDefaults(id),
    ...structuredClone(imageAiPresetById.get(preset)?.values ?? {}),
    id,
    name: '',
    preset,
  };
}
export const imageAiPresetLabel = (id: string) =>
  generationPresetLabel(imageAiPresetById.get(id), id);
export function applyImageAiPreset(value: ImageAiConnection, preset: string): ImageAiConnection {
  const definition = imageAiPresetById.get(preset);
  if (!definition) return { ...value, preset };
  const next = newImageAiConnection(value.id, preset);
  const previous = newImageAiConnection(value.id, value.preset ?? 'openai');
  return {
    ...value,
    ...Object.fromEntries(
      Object.keys(definition.defaults).map((key) => [
        key,
        structuredClone(next[key as keyof ImageAiConnection]),
      ]),
    ),
    preset,
    protocol: next.protocol,
    adapter: structuredClone(next.adapter),
    baseUrl: !value.baseUrl || value.baseUrl === previous.baseUrl ? next.baseUrl : value.baseUrl,
  };
}
const invalid = (): never => {
  throw Error(hostText('imageAi.invalidSettings'));
};
export function imageAiUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return invalid();
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[\\\s]/.test(value.trim())
  )
    return invalid();
  return url.href.replace(/\/+$/, '');
}
const keys = (v: Record<string, unknown>, allowed: string[]) => {
  if (Object.keys(v).some((k) => !allowed.includes(k))) invalid();
};
export function parseImageOptions(
  value: unknown,
  connection?: ImageAiConnection,
): ImageGenerationOptions {
  const adapter = generationAdapterDescriptor(
    'image',
    connection ? connectionAdapter('image', connection) : undefined,
  );
  if (adapter?.image) return adapter.image.parseOptions(value, connection?.adapter?.config);
  if (!aiObject(value)) return invalid();
  validateJson(value);
  return structuredClone(value) as unknown as ImageGenerationOptions;
}
export function parseImageAiSettings(value: unknown): ImageAiSettings {
  if (value === undefined) return defaultImageAiSettings();
  if (!aiObject(value)) return invalid();
  keys(value, ['connections', 'defaultConnectionId']);
  if (!Array.isArray(value.connections)) return invalid();
  const connections = value.connections.map((c): ImageAiConnection => {
    if (!aiObject(c)) return invalid();
    c = { ...c };
    delete c.mcpEnabled;
    keys(c, [
      'id',
      'name',
      'protocol',
      'adapter',
      'preset',
      'baseUrl',
      'authentication',
      'defaultModel',
      'timeoutSeconds',
      'defaults',
    ]);
    if (
      !aiId(c.id) ||
      !generationPresetId(c.protocol) ||
      (c.preset !== undefined && !generationPresetId(c.preset)) ||
      typeof c.authentication !== 'string' ||
      !['none', 'bearer'].includes(c.authentication) ||
      ['name', 'baseUrl', 'defaultModel'].some((k) => typeof c[k] !== 'string') ||
      !(c.name as string).trim() ||
      !validGenerationTimeoutSeconds(c.timeoutSeconds)
    )
      return invalid();
    const adapter = parseGenerationAdapter(c.adapter, 'image');
    if (adapter && adapter.id !== c.protocol) return invalid();
    return {
      ...c,
      ...(adapter ? { adapter } : {}),
      baseUrl: imageAiUrl(c.baseUrl as string),
      defaults: parseImageOptions(c.defaults, c as unknown as ImageAiConnection),
    } as unknown as ImageAiConnection;
  });
  if (
    new Set(connections.map((c) => c.id)).size !== connections.length ||
    (value.defaultConnectionId !== undefined &&
      !connections.some((c) => c.id === value.defaultConnectionId))
  )
    return invalid();
  return {
    connections,
    ...(value.defaultConnectionId === undefined
      ? {}
      : { defaultConnectionId: value.defaultConnectionId as string }),
  };
}

export const imageAiPresets = resolveGenerationPresets('image', (definition) => {
  if (definition.fillEmpty) throw Error('Unsupported image preset');
  if (definition.defaults.defaults !== undefined && !aiObject(definition.defaults.defaults))
    throw Error('Invalid image defaults');
  const base = imageAiConnectionDefaults('preset');
  const options = definition.defaults.defaults as Partial<ImageGenerationOptions> | undefined;
  if (options?.providerOptions !== undefined && !aiObject(options.providerOptions))
    throw Error('Invalid provider defaults');
  // A registration template may leave its URL blank; saved connections still require one.
  const baseUrl =
    definition.defaults.baseUrl === undefined ? base.baseUrl : definition.defaults.baseUrl;
  const connection = parseImageAiSettings({
    connections: [
      {
        ...base,
        ...definition.defaults,
        protocol: definition.adapter.id,
        adapter: {
          id: definition.adapter.id,
          schemaVersion: definition.adapter.schemaVersion,
          config: definition.runtimeSettings ?? {},
        },
        baseUrl: baseUrl === '' ? 'http://127.0.0.1' : baseUrl,
        name: 'Preset',
        defaults: {
          ...base.defaults,
          ...options,
          providerOptions: { ...base.defaults.providerOptions, ...options?.providerOptions },
        },
      },
    ],
  }).connections[0];
  return { ...connection, baseUrl: baseUrl === '' ? '' : connection.baseUrl };
});
const imageAiPresetById = new Map(imageAiPresets.map((preset) => [preset.id, preset]));
const defaultImageAiPreset = imageAiPresets.find((preset) => !preset.hidden)?.id ?? 'openai';
