import { ttsVoicesPath, ttsInstructionsPath, parseTtsExtraBody } from './tts-connection-validation';
export { ttsVoicesPath, ttsInstructionsPath, parseTtsExtraBody } from './tts-connection-validation';
import {
  updateGenerationField,
  validGenerationFieldValue as validTtsPresetFieldValue,
} from './generation-fields';
export { validGenerationFieldValue as validTtsPresetFieldValue } from './generation-fields';
import { hostText } from './i18n';
import { generationServerNameKey } from './generation-server-name';
import { validateJson } from './custom-commands';
import {
  defaultGenerationTimeoutSeconds,
  validGenerationTimeoutSeconds,
} from './generation-timeout';
import { generationValue, setGenerationValue, generationPathsOverlap } from './generation-json';
import { speechAdapterDescriptor } from './speech-adapter-settings';
import { parseGenerationAdapter, generationAdapterControls } from './generation-adapter-settings';
import type { GenerationAdapterSelection, GenerationPresetSpeechField } from './generation-presets';
import {
  generationPresetId,
  generationPresetLabel,
  resolveGenerationPresets,
} from './generation-presets';
export interface TtsVoice {
  id: string;
  name: string;
}
/** One connection's configuration; independent of selection and playback queue ownership. */
export interface TtsConnectionSettings {
  timeoutSeconds: number;
  adapter?: GenerationAdapterSelection;
  baseUrl: string;
  model: string;
  defaultVoice: string;
  preset: TtsPresetId;
  speechPath: string;
  instructionsMode: 'none' | 'json';
  instructionsParameter: string;
  extraBody: Record<string, unknown>;
  voicesSource: 'endpoint' | 'manual';
  voicesPath: string;
  manualVoices: TtsVoice[];
}
export interface TtsSettings extends TtsConnectionSettings {
  defaultInstructions: string;
  alwaysInstructions: string;
}
export interface TtsServer extends TtsSettings {
  /** Omitted on older presets, which use a stored key when present. */
  authentication?: 'none' | 'bearer';
  id: string;
  name: string;
}
export interface TtsConfiguration {
  connections: TtsServer[];
  defaultConnectionId?: string;
}
export const defaultTtsConfiguration = (): TtsConfiguration => ({ connections: [] });
export const newTtsServer = (id: string): TtsServer =>
  applyTtsServerPreset(
    { ...defaultTtsSettings(), id, name: '', authentication: 'none' },
    defaultTtsPreset,
  );
export const ttsServerId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value);

/** Keep legacy duplicate names usable by ID while validating new registrations and renames. */
export function assertTtsServerNameChanges(
  before: readonly TtsServer[],
  after: readonly TtsServer[],
) {
  const oldNames = new Map(
    before.map((server) => [server.id, generationServerNameKey(server.name)]),
  );
  const seen = new Set<string>(),
    changed = new Set<string>();
  for (const server of after) {
    const key = generationServerNameKey(server.name);
    if (oldNames.get(server.id) !== key) changed.add(key);
    if (seen.has(key) && changed.has(key))
      throw Error(hostText('settings.ttsServers.duplicateName'));
    seen.add(key);
  }
}

export function parseTtsServer(value: unknown): TtsServer {
  if (!object(value)) throw Error(hostText('settings.tts.object'));
  const { id, name, mcpEnabled, authentication, ...speech } = value;
  if (
    (authentication !== undefined && authentication !== 'none' && authentication !== 'bearer') ||
    !ttsServerId(id) ||
    typeof name !== 'string' ||
    !name.trim()
  )
    throw Error(hostText('settings.ttsServers.invalidServer'));
  return {
    ...parseTtsSettings(speech),
    id,
    name: name.trim(),
    ...(authentication === undefined ? {} : { authentication }),
  };
}
export function parseTtsConfiguration(value: unknown): TtsConfiguration {
  if (value === undefined) return defaultTtsConfiguration();
  if (!object(value)) throw Error(hostText('settings.tts.object'));
  // Retire the former single-server configuration without invalidating unrelated settings.
  if (!Object.keys(value).length) return defaultTtsConfiguration();
  if (
    !Object.hasOwn(value, 'connections') &&
    Object.keys(value).every(
      (key) =>
        Object.hasOwn(defaultTtsSettings(), key) || ['defaultSpeed', 'speedMode'].includes(key),
    )
  ) {
    parseTtsSettings(value);
    return defaultTtsConfiguration();
  }
  if (
    Object.keys(value).some((k) => !['connections', 'defaultConnectionId'].includes(k)) ||
    !Array.isArray(value.connections)
  )
    throw Error(hostText('settings.tts.fields'));
  const connections = value.connections.map(parseTtsServer);
  if (new Set(connections.map((c) => c.id)).size !== connections.length)
    throw Error(hostText('settings.ttsServers.invalidServer'));
  const id = value.defaultConnectionId;
  if (id !== undefined && (typeof id !== 'string' || !connections.some((c) => c.id === id)))
    throw Error(hostText('settings.ttsServers.missingServer'));
  return { connections, ...(id === undefined ? {} : { defaultConnectionId: id as string }) };
}
export function selectedTtsServer(value?: TtsConfiguration, id = value?.defaultConnectionId) {
  return value?.connections.find((c) => c.id === id);
}
export function ttsServerSpeech(server?: TtsServer): TtsSettings {
  if (!server) return defaultTtsSettings();
  const { id: _id, name: _name, authentication: _authentication, ...speech } = server;
  return parseTtsSettings(speech);
}
export type TtsPresetId = string;
export function applyTtsPreset(value: TtsSettings, preset: TtsPresetId): TtsSettings {
  const definition = ttsPresetById.get(preset);
  const next = { ...value, ...structuredClone(definition?.values ?? {}), preset };
  const fill = definition?.fillEmpty;
  const previous = ttsPresetById.get(value.preset)?.fillEmpty;
  for (const key of ['baseUrl', 'model'] as const) {
    if (!value[key] || (value.preset !== preset && value[key] === previous?.[key]))
      next[key] = typeof fill?.[key] === 'string' ? fill[key] : (definition?.values[key] ?? '');
  }
  if (!next.defaultVoice && typeof fill?.defaultVoice === 'string')
    next.defaultVoice = fill.defaultVoice.trim();
  if (!next.manualVoices.length && Array.isArray(fill?.manualVoices))
    next.manualVoices = parseTtsVoices(fill.manualVoices);
  return next;
}
export function applyTtsServerPreset(server: TtsServer, preset: string): TtsServer {
  const previous = ttsPresetById.get(server.preset)?.defaults.authentication;
  const authentication =
    ttsPresetById.get(preset)?.defaults.authentication ??
    (previous === 'bearer' && server.authentication === previous ? 'none' : server.authentication);
  return {
    ...server,
    ...applyTtsPreset(server, preset),
    ...(authentication === 'bearer' || authentication === 'none' ? { authentication } : {}),
  };
}
export function isTtsPresetCustomized(value: TtsSettings): boolean {
  const definition = ttsPresetById.get(value.preset);
  if (!definition) return true;
  return (
    Boolean(
      (definition.fillEmpty?.defaultVoice && !value.defaultVoice) ||
      (definition.fillEmpty?.manualVoices && !value.manualVoices.length),
    ) ||
    Object.entries(definition.values).some(
      ([key, v]) =>
        JSON.stringify(
          key === 'adapter'
            ? (value.adapter ?? { id: 'openai-speech', schemaVersion: 1, config: {} })
            : value[key as keyof TtsSettings],
        ) !== JSON.stringify(v),
    )
  );
}
export interface TtsJob {
  sequence?: import('./tts-sequences').TtsSequenceProgress;
  jobId: string;
  state:
    'queued' | 'generating' | 'waitingPlayback' | 'playing' | 'completed' | 'failed' | 'canceled';
  createdAt: string;
  updatedAt: string;
  error?: { code: string; message: string };
}
export const defaultTtsSettings = (): TtsSettings => ({
  timeoutSeconds: defaultGenerationTimeoutSeconds,
  baseUrl: '',
  model: '',
  defaultVoice: '',
  defaultInstructions: '',
  alwaysInstructions: '',
  preset: 'custom',
  speechPath: 'audio/speech',
  instructionsMode: 'none',
  instructionsParameter: 'instructions',
  voicesSource: 'endpoint',
  voicesPath: 'audio/voices',
  manualVoices: [],
  extraBody: {},
});
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export function parseSpeechExtra(
  value: unknown,
  settings: TtsConnectionSettings,
): Record<string, unknown> {
  const parse = speechAdapterDescriptor(settings.adapter)?.speech?.parseExtra;
  if (parse) return parse(value, settings);
  if (!object(value)) throw Error(hostText('settings.tts.extraBodyInvalid'));
  validateJson(value);
  return structuredClone(value);
}
export const speechInstructionsEnabled = (settings: TtsConnectionSettings) =>
  generationAdapterControls('speech', settings.adapter).includes('instructions') &&
  settings.instructionsMode === 'json';
export function speechGenerationReady(settings: TtsSettings) {
  const adapter = speechAdapterDescriptor(settings.adapter);
  if (!settings.baseUrl || !adapter?.speech) return false;
  try {
    adapter.speech.validateGeneration?.(settings);
    return true;
  } catch {
    return false;
  }
}
export function ttsBaseUrl(value: string): string {
  if (!value) return '';
  if (/[\\\s?#]/.test(value)) throw Error(hostText('settings.tts.urlCredentials'));
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error(hostText('settings.tts.urlInvalid'));
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error(hostText('settings.tts.urlProtocol'));
  return url.href.replace(/\/+$/, '');
}
export function parseTtsVoices(value: unknown): TtsVoice[] {
  if (!Array.isArray(value)) throw Error(hostText('settings.tts.voiceLimit'));
  const ids = new Set<string>();
  return value.map((v) => {
    if (
      !object(v) ||
      typeof v.id !== 'string' ||
      !v.id.trim() ||
      (v.name !== undefined && typeof v.name !== 'string') ||
      ids.has(v.id)
    )
      throw Error(hostText('settings.tts.voiceItem'));
    ids.add(v.id);
    return { id: v.id, name: typeof v.name === 'string' ? v.name : v.id };
  });
}
/** OpenAI-compatible catalogs and Qwen3-TTS catalogs use different envelopes. */
export function parseTtsModels(value: unknown): TtsVoice[] {
  if (!object(value)) throw Error(hostText('settings.tts.modelObject'));
  if (Object.hasOwn(value, 'data')) return parseTtsVoices(value.data);
  if (!Array.isArray(value.models)) throw Error(hostText('settings.tts.modelLimit'));
  const rows = value.models.map((model) => {
    if (!object(model) || (model.downloaded !== undefined && typeof model.downloaded !== 'boolean'))
      throw Error(hostText('settings.tts.modelItem'));
    return { id: model.id ?? model.name, name: model.name, downloaded: model.downloaded };
  });
  const models = parseTtsVoices(rows);
  // Never offer a known-unavailable model or trigger an implicit server download.
  return models.filter((_, index) => rows[index].downloaded !== false);
}
export function parseTtsSettings(value: unknown): TtsSettings {
  if (value === undefined) return defaultTtsSettings();
  if (!object(value)) throw Error(hostText('settings.tts.object'));
  // Discard retired speed preferences without losing the registered connection.
  const { defaultSpeed: _defaultSpeed, speedMode: _speedMode, ...settings } = value;
  const defaults = defaultTtsSettings();
  if (Object.keys(settings).some((k) => k !== 'adapter' && !Object.hasOwn(defaults, k)))
    throw Error(hostText('settings.tts.fields'));
  const v = { ...defaults, ...settings };
  if (!validGenerationTimeoutSeconds(v.timeoutSeconds))
    throw Error(hostText('settings.generationTimeout.invalid'));
  v.adapter = parseGenerationAdapter(v.adapter, 'speech');
  for (const key of [
    'baseUrl',
    'model',
    'defaultVoice',
    'voicesPath',
    'speechPath',
    'defaultInstructions',
    'alwaysInstructions',
    'instructionsParameter',
  ] as const)
    if (typeof v[key] !== 'string') throw Error(hostText('settings.tts.strings'));
  if (!['endpoint', 'manual'].includes(v.voicesSource))
    throw Error(hostText('settings.tts.voiceSource'));
  if (!generationPresetId(v.preset) || !['none', 'json'].includes(v.instructionsMode))
    throw Error(hostText('settings.tts.connectionOptions'));
  speechAdapterDescriptor(v.adapter)?.speech?.validateSettings?.(v as TtsSettings);
  return {
    ...v,
    baseUrl: ttsBaseUrl(v.baseUrl),
    model: v.model.trim(),
    defaultVoice: v.defaultVoice.trim(),
    voicesPath: v.voicesPath,
    speechPath: v.speechPath,
    extraBody: parseSpeechExtra(v.extraBody, v as TtsSettings),
    manualVoices: parseTtsVoices(v.manualVoices),
  } as TtsSettings;
}
export type TtsSpeakInput = {
  text: string;
  connectionId?: string;
  instructions?: string;
  requestId: string;
};
export type TtsSpeakResult = TtsJob & { completion: 'accepted' };
export type TtsConnectionsResult = {
  connections: Pick<TtsServer, 'id' | 'name'>[];
  defaultConnectionId?: string;
};
export type TtsVoicesResult = { voices: TtsVoice[]; source: 'endpoint' | 'manual' };

export const ttsPresets = resolveGenerationPresets('speech', (definition) => {
  if (
    !speechAdapterDescriptor({ ...definition.adapter, config: definition.runtimeSettings ?? {} }) ||
    Object.keys(definition.fillEmpty ?? {}).some(
      (key) => !['baseUrl', 'model', 'defaultVoice', 'manualVoices'].includes(key),
    )
  )
    throw Error('Unsupported speech preset');
  const { authentication, ...speechDefaults } = definition.defaults;
  const values = parseTtsSettings({
    ...defaultTtsSettings(),
    ...speechDefaults,
    preset: definition.id,
    adapter: {
      id: definition.adapter.id,
      schemaVersion: definition.adapter.schemaVersion,
      config: definition.runtimeSettings ?? {},
    },
  });
  parseTtsSettings({ ...values, ...definition.fillEmpty });
  for (const field of definition.speechFields ?? []) {
    const probe = {};
    setGenerationValue(probe, field.key, '');
    if (generationAdapterControls('speech', values.adapter).includes('instructionsParameter'))
      parseTtsExtraBody(probe, values.instructionsParameter);
    const stored = generationValue(values.extraBody, field.key);
    if (stored !== undefined && !validTtsPresetFieldValue(field, stored))
      throw Error('Invalid speech field default');
  }
  return Object.fromEntries(
    [...Object.keys(speechDefaults), 'adapter'].map((key) => [
      key,
      values[key as keyof TtsSettings],
    ]),
  ) as Partial<TtsSettings>;
});
export const ttsPresetIds = ttsPresets.filter((p) => !p.hidden).map((p) => p.id);
const ttsPresetById = new Map(ttsPresets.map((preset) => [preset.id, preset]));
const ttsFieldKeysByPreset = new Map(
  ttsPresets.map((preset) => [preset.id, new Set(preset.speechFields?.map((field) => field.key))]),
);
const defaultTtsPreset = ttsPresets.find((preset) => !preset.hidden)?.id ?? 'custom';
export const ttsPresetLabel = (id: string) => generationPresetLabel(ttsPresetById.get(id), id);
export const ttsPresetSpeechFields = (id: string) => ttsPresetById.get(id)?.speechFields ?? [];

/** A preset field edits the same extra body as the JSON editor; an empty input omits its key. */
export function updateTtsPresetField(value: TtsSettings, key: string, text: string) {
  if (!ttsFieldKeysByPreset.get(value.preset)?.has(key))
    throw Error(hostText('settings.tts.extraBodyInvalid'));
  const field = ttsPresetSpeechFields(value.preset).find((field) => field.key === key)!;
  return parseSpeechExtra(updateGenerationField(value.extraBody, field, text), value);
}

export function ttsPresetFieldConflict(value: TtsSettings, key: string) {
  if (
    generationAdapterControls('speech', value.adapter).includes('instructionsParameter') &&
    generationPathsOverlap(value.instructionsParameter, key)
  )
    return true;
  const probe = structuredClone(value.extraBody);
  try {
    setGenerationValue(probe, key, '');
    return false;
  } catch {
    return true;
  }
}
