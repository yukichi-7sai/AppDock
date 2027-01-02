import { randomUUID } from 'node:crypto';
import type { SettingDefinition, Settings } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import { generationSettingSupported } from '../../../shared/generation-adapter-settings';
import { generationAdapterSchemas } from '../../../shared/generation-adapters';
import { generationPresetOptions } from '../../../shared/generation-presets';
import {
  aiOutputTokenLimits,
  aiPresets,
  aiTimeoutLimits,
  applyAiPreset,
  newAiConnection,
  parseAiSettings,
  type AiConnectionSettings,
} from '../../../shared/ai';
import {
  applyImageAiPreset,
  imageAiPresets,
  newImageAiConnection,
  parseImageAiSettings,
  type ImageAiConnection,
} from '../../../shared/image-ai';
import { sameSetting } from '../../../shared/settings-defaults';
import { settingInputSchema } from '../../../shared/settings-commands';
import { settingsUiFields, settingsUiGroup } from '../../../shared/settings-mcp-access';
import { SettingsTargetError, type SettingsListTarget } from './settings-target-types';
import {
  assign,
  at,
  fail,
  object,
  options,
  project,
  rethrowSettingsSaveError,
  updateRecord,
  type Field,
  type RecordValue,
  type ServiceTargetOptions,
  type Target,
} from './settings-service-target-helpers';

interface GenerationConnectionConfig<
  TSettings extends { connections: TConnection[] },
  TConnection extends { id: string; name: string; preset?: string },
> {
  kind: 'text' | 'image';
  settingsKey: 'ai' | 'imageAi';
  targetIdPrefix: string;
  category: 'ai' | 'image-ai';
  appliesEvent: 'aiSettingsChanged' | 'imageAiSettingsChanged';
  listTitleKey: 'settings.aiSettings.connections' | 'imageAi.connections';
  readOnlyKeys: readonly string[];
  parse: (value: unknown) => TSettings;
  assignSettings: (settings: Settings, next: TSettings) => void;
  defaultFields: () => Field[];
  connectionFields: (current: TConnection, protectedKey: boolean) => Field[];
  applyPreset: (current: TConnection, preset: string) => Partial<TConnection>;
  createConnectionRow: (values: RecordValue) => RecordValue;
  controller: () => {
    configurationState(id: string): { protected: boolean; revision: string };
    preparePublicConnection(value: TConnection, nameEdited: boolean): TConnection;
    preparePublicConnections(connections: unknown): TSettings;
    validatePublic(value: TSettings): void;
  };
}

function buildGenerationGeneralTarget<
  TSettings extends { connections: TConnection[] },
  TConnection extends { id: string; name: string; preset?: string },
>(
  serviceOptions: ServiceTargetOptions,
  config: GenerationConnectionConfig<TSettings, TConnection>,
): Target {
  const fields: Field[] = [
    {
      key: 'defaultConnectionId',
      title: hostText('settings.aiSettings.defaultConnection'),
      type: 'select',
      options: config.parse(serviceOptions.settings.value[config.settingsKey]).connections.map(
        (connection) => ({
          value: connection.id,
          label: connection.name,
        }),
      ),
    },
  ];
  return {
    id: config.targetIdPrefix,
    ui: settingsUiFields(config.category),
    title: hostText('settings.aiSettings.defaultConnection'),
    category: config.category,
    fields,
    values: (settings) => project(config.parse(settings[config.settingsKey]), fields),
    overrides: (raw) => project(raw[config.settingsKey], fields),
    replace: (settings, changes, reset) => {
      const parsed = { ...config.parse(settings[config.settingsKey]) };
      updateRecord(parsed as unknown as RecordValue, changes, reset, fields);
      config.assignSettings(settings, config.parse(parsed));
      return settings;
    },
    guard: (settings) => config.controller().validatePublic(config.parse(settings[config.settingsKey])),
  };
}

function buildGenerationConnectionTarget<
  TSettings extends { connections: TConnection[] },
  TConnection extends { id: string; name: string; preset?: string },
>(
  serviceOptions: ServiceTargetOptions,
  config: GenerationConnectionConfig<TSettings, TConnection>,
  id: string,
): Target {
  const connection = (settings: Settings) =>
    config.parse(settings[config.settingsKey]).connections.find((item) => item.id === id) ??
    fail('NOT_FOUND');
  const current = connection(serviceOptions.settings.value);
  const fields = config.connectionFields(current, config.controller().configurationState(id).protected);
  return {
    id: `${config.targetIdPrefix}.connection.${Buffer.from(id).toString('base64url')}`,
    title: current.name,
    category: config.category,
    fields,
    values: (settings) =>
      Object.fromEntries(
        fields.map((field) => [
          field.key,
          at(connection(settings), field.key.split('.')) ?? field.default,
        ]),
      ),
    overrides: (raw) =>
      project(
        (object(raw[config.settingsKey]).connections as unknown[] | undefined)?.find(
          (value) => object(value).id === id,
        ),
        fields,
      ),
    replace: (settings, changes, reset) => {
      const parsed = config.parse(settings[config.settingsKey]);
      const value = parsed.connections.find((item) => item.id === id)!;
      if (typeof changes.preset === 'string')
        Object.assign(value, config.applyPreset(value, changes.preset));
      updateRecord(value as unknown as RecordValue, changes, reset, fields);
      for (const key of reset) {
        const field = fields.find((item) => item.key === key)!;
        if (field.default !== undefined)
          assign(value as unknown as RecordValue, key.split('.'), field.default);
      }
      Object.assign(
        value,
        config.controller().preparePublicConnection(
          value,
          Object.hasOwn(changes, 'name') || reset.includes('name'),
        ),
      );
      config.assignSettings(settings, config.parse(parsed));
      return settings;
    },
    guard: (settings) => config.controller().validatePublic(config.parse(settings[config.settingsKey])),
    guardRevision: () => config.controller().configurationState(id).revision,
  };
}

function buildGenerationConnectionsListTarget<
  TSettings extends { connections: TConnection[] },
  TConnection extends { id: string; name: string; preset?: string },
>(
  serviceOptions: ServiceTargetOptions,
  config: GenerationConnectionConfig<TSettings, TConnection>,
): SettingsListTarget {
  const rows = () =>
    config.parse(serviceOptions.settings.value[config.settingsKey])
      .connections as unknown as RecordValue[];
  const protectedKey = (row: RecordValue) =>
    config.controller().configurationState(String(row.id)).protected;
  const fields: Field[] = [
    { key: 'id', title: hostText('settings.aiSettings.connectionId'), type: 'string' },
    ...config.defaultFields().map((field) => ({
      ...field,
      propertyPath: field.key.split('.'),
    })),
  ];
  const definition: SettingDefinition = {
    key: 'connections',
    title: hostText(config.listTitleKey),
    type: 'object-list',
    fields,
    list: { idKey: 'id', titleKey: 'name', columns: ['name', 'baseUrl'] },
  };
  return {
    kind: 'list',
    targetId: `${config.targetIdPrefix}.connections`,
    ui: settingsUiGroup(config.category, 'connections'),
    ownerId: 'appdock',
    title: definition.title,
    category: config.category,
    available: true,
    definition,
    fields,
    rows,
    applies: () => config.appliesEvent,
    inputSchema: (field) => (field as Field).schema ?? settingInputSchema(field),
    writable: (field) => !config.readOnlyKeys.includes(field.key),
    removable: (row) => !protectedKey(row),
    itemWritable: (row, field) =>
      generationSettingSupported(config.kind, row, field.key) &&
      !config.readOnlyKeys.includes(field.key) &&
      (field.key === 'baseUrl'
        ? !protectedKey(row)
        : field.key !== 'authentication' ||
          (!protectedKey(row) && row.authentication === 'bearer')),
    overrides: () => {
      try {
        return {
          connections: object(serviceOptions.settings.storedValue()[config.settingsKey]).connections,
          $guard: rows().map((row) => config.controller().configurationState(String(row.id)).revision),
        };
      } catch {
        return undefined;
      }
    },
    createRow: (values) => config.createConnectionRow(values),
    prepareRow: (row, keys) => {
      try {
        if (keys.includes('preset')) {
          const explicit = keys.map((key) => [key, at(row, key.split('.'))] as const);
          const before = serviceOptions.settings.value[config.settingsKey]?.connections.find(
            (c) => c.id === row.id,
          );
          Object.assign(
            row,
            config.applyPreset(
              { ...row, preset: before?.preset ?? row.preset } as unknown as TConnection,
              String(row.preset),
            ),
          );
          for (const [key, value] of explicit) assign(row, key.split('.'), value);
        }
        Object.assign(
          row,
          config.controller().preparePublicConnection(
            row as unknown as TConnection,
            keys.includes('name'),
          ),
        );
      } catch {
        fail();
      }
    },
    plan: (connections, revision) => {
      serviceOptions.checkRevision(revision);
      const store = serviceOptions.settings;
      const before = config.parse(store.value[config.settingsKey]);
      let next: Settings;
      try {
        const prepared = config.controller().preparePublicConnections(connections);
        const draft = structuredClone(store.value);
        config.assignSettings(draft, prepared);
        next = serviceOptions.validate(draft);
      } catch (error) {
        if (error instanceof SettingsTargetError) throw error;
        return fail();
      }
      const nextValue = next[config.settingsKey]!;
      const changed = sameSetting(before, nextValue) ? [] : ['connections'];
      return {
        changed,
        before: { connections: before.connections },
        values: { connections: nextValue.connections },
        applies: Object.fromEntries(changed.map((key) => [key, config.appliesEvent])),
        commit: () => {
          serviceOptions.checkRevision(revision);
          config.controller().validatePublic(nextValue as unknown as TSettings);
          if (!changed.length) return;
          try {
            serviceOptions.save(next, store.revision, []);
          } catch (error) {
            rethrowSettingsSaveError(error);
          }
        },
      };
    },
  };
}

function aiConnectionFields(current: AiConnectionSettings, protectedKey: boolean): Field[] {
  const defaults = newAiConnection(current.id, current.preset);
  return [
    {
      key: 'adapter.config',
      propertyPath: ['adapter', 'config'],
      title: hostText('settings.generation.adapterConfig'),
      type: 'json',
      schema: { type: 'object', additionalProperties: true },
      resettable: false,
    },
    {
      key: 'name',
      title: hostText('settings.aiConnectionDialog.name'),
      type: 'string',
      default: defaults.name,
    },
    {
      key: 'preset',
      title: hostText('settings.aiConnectionDialog.kind'),
      type: 'select',
      options: generationPresetOptions(aiPresets, current.preset),
      default: defaults.preset,
    },
    {
      key: 'baseUrl',
      title: hostText('settings.aiConnectionDialog.url'),
      type: 'string',
      writable: !protectedKey,
      resettable: false,
    },
    {
      key: 'authentication',
      title: hostText('settings.aiConnectionDialog.auth'),
      type: 'select',
      options: [
        { value: 'none', label: hostText('settings.aiConnectionDialog.noAuth') },
        { value: 'bearer', label: hostText('settings.aiConnectionDialog.bearer') },
      ],
      default: 'none',
      writable: !protectedKey && current.authentication === 'bearer',
    },
    {
      key: 'defaultModel',
      title: hostText('settings.aiConnectionDialog.model'),
      type: 'string',
      default: '',
    },
    {
      key: 'instructionPrefix',
      title: hostText('settings.aiConnectionDialog.instructionPrefix'),
      type: 'string',
      default: '',
    },
    {
      key: 'emptyInputPrompt',
      title: hostText('settings.aiConnectionDialog.emptyInputPrompt'),
      type: 'string',
      default: '',
    },
    {
      key: 'alwaysPrompt',
      title: hostText('settings.aiConnectionDialog.alwaysPrompt'),
      type: 'string',
      default: '',
    },
    {
      key: 'defaultPrompt',
      title: hostText('settings.aiConnectionDialog.defaultPrompt'),
      type: 'string',
      default: '',
    },
    {
      key: 'defaultMaxOutputTokens',
      title: hostText('settings.aiConnectionDialog.maxTokens'),
      type: 'number',
      default: aiOutputTokenLimits.default,
      schema: {
        type: 'integer',
        minimum: aiOutputTokenLimits.minimum,
        maximum: aiOutputTokenLimits.maximum,
      },
    },
    {
      key: 'defaultTimeoutSeconds',
      title: hostText('settings.aiConnectionDialog.timeout'),
      type: 'number',
      default: aiTimeoutLimits.defaultSeconds,
      schema: {
        type: 'integer',
        minimum: aiTimeoutLimits.minimumSeconds,
        maximum: aiTimeoutLimits.maximumSeconds,
      },
    },
    {
      key: 'compatibility.tokenLimitField',
      title: hostText('settings.aiConnectionDialog.tokenFormat'),
      type: 'select',
      options: options(['max_tokens', 'max_completion_tokens']),
      default: defaults.compatibility.tokenLimitField,
    },
    {
      key: 'compatibility.temperature',
      title: hostText('settings.aiConnectionDialog.temperatureLabel'),
      type: 'number',
      minimum: 0,
      maximum: 2,
    },
    {
      key: 'compatibility.reasoningEffort',
      title: hostText('settings.aiConnectionDialog.reasoning'),
      type: 'string',
      schema: { type: 'string', pattern: '^[a-z0-9_-]{1,32}$' },
    },
    {
      key: 'compatibility.store',
      title: hostText('settings.aiConnectionDialog.store'),
      type: 'select',
      options: options(['omit', 'false']),
      default: defaults.compatibility.store,
    },
    {
      key: 'compatibility.extraBody',
      title: hostText('settings.aiConnectionDialog.extraBody'),
      type: 'json',
      schema: { type: 'object', additionalProperties: true },
    },
  ]
    .filter((field) => generationSettingSupported('text', current, field.key))
    .map((field) => ({ ...field, inherit: false }) as Field);
}

function imageAiConnectionFields(current: ImageAiConnection, protectedKey: boolean): Field[] {
  const defaults = newImageAiConnection(current.id);
  return [
    {
      key: 'adapter.config',
      propertyPath: ['adapter', 'config'],
      title: hostText('settings.generation.adapterConfig'),
      type: 'json',
      schema: { type: 'object', additionalProperties: true },
      resettable: false,
    },
    { key: 'name', title: hostText('settings.aiConnectionDialog.name'), type: 'string' },
    {
      key: 'preset',
      title: hostText('settings.ttsSettings.preset'),
      type: 'select',
      options: generationPresetOptions(imageAiPresets, current.preset ?? 'openai'),
      default: defaults.preset,
    },
    {
      key: 'protocol',
      title: hostText('settings.aiConnectionDialog.kind'),
      type: 'select',
      options: options(
        generationAdapterSchemas
          .filter((adapter) => adapter.kind === 'image')
          .map((adapter) => adapter.id),
      ),
      default: 'openai-images',
      writable: false,
      resettable: false,
    },
    {
      key: 'baseUrl',
      title: hostText('settings.aiConnectionDialog.url'),
      type: 'string',
      writable: !protectedKey,
      resettable: false,
    },
    {
      key: 'authentication',
      title: hostText('settings.aiConnectionDialog.auth'),
      type: 'select',
      options: options(['none', 'bearer']),
      writable: !protectedKey && current.authentication === 'bearer',
      resettable: false,
    },
    {
      key: 'defaultModel',
      title: hostText('settings.aiConnectionDialog.model'),
      type: 'string',
      default: '',
    },
    {
      key: 'timeoutSeconds',
      title: hostText('settings.generationTimeout.title'),
      type: 'number',
      default: defaults.timeoutSeconds,
      schema: {
        type: 'integer',
        minimum: 0,
        maximum: Math.floor(Number.MAX_SAFE_INTEGER / 1000),
      },
    },
    { key: 'defaults.size', title: hostText('imageAi.size'), type: 'string', default: 'auto' },
    {
      key: 'defaults.count',
      title: hostText('imageAi.count'),
      type: 'number',
      default: 1,
      schema: { type: 'integer', minimum: 1, maximum: 10 },
    },
    {
      key: 'defaults.format',
      title: hostText('imageAi.format'),
      type: 'select',
      options: options(['png', 'jpeg', 'webp']),
      default: 'png',
    },
    {
      key: 'defaults.providerOptions.quality',
      title: hostText('imageAi.quality'),
      type: 'select',
      options: options(['auto', 'low', 'medium', 'high', 'xhigh', 'max']),
      default: 'auto',
    },
    {
      key: 'defaults.providerOptions.moderation',
      title: hostText('imageAi.moderation'),
      type: 'select',
      options: options(['auto', 'low']),
      default: 'auto',
    },
    {
      key: 'defaults.providerOptions.background',
      title: hostText('imageAi.background'),
      type: 'select',
      options: options(['auto', 'opaque', 'transparent']),
      default: 'auto',
    },
    {
      key: 'defaults.providerOptions.compression',
      title: hostText('imageAi.compression'),
      type: 'number',
      schema: { type: 'integer', minimum: 0, maximum: 100 },
    },
  ]
    .filter((field) => generationSettingSupported('image', current, field.key))
    .map((field) => ({ ...field, inherit: false }) as Field);
}

function aiConfig(serviceOptions: ServiceTargetOptions) {
  return {
    kind: 'text' as const,
    settingsKey: 'ai' as const,
    targetIdPrefix: 'service.ai',
    category: 'ai' as const,
    appliesEvent: 'aiSettingsChanged' as const,
    listTitleKey: 'settings.aiSettings.connections' as const,
    readOnlyKeys: ['id'] as const,
    parse: parseAiSettings,
    assignSettings: (settings: Settings, next: ReturnType<typeof parseAiSettings>) => {
      settings.ai = next;
    },
    defaultFields: () => aiConnectionFields(newAiConnection('defaults'), false),
    connectionFields: aiConnectionFields,
    applyPreset: applyAiPreset,
    createConnectionRow: (values: RecordValue) => {
      const preset = values.preset ?? newAiConnection('defaults').preset;
      if (!aiPresets.some((p) => !p.hidden && p.id === preset)) fail();
      return newAiConnection(
        randomUUID(),
        preset as AiConnectionSettings['preset'],
      ) as unknown as RecordValue;
    },
    controller: () => serviceOptions.ai,
  };
}

function imageAiConfig(serviceOptions: ServiceTargetOptions) {
  return {
    kind: 'image' as const,
    settingsKey: 'imageAi' as const,
    targetIdPrefix: 'service.imageAi',
    category: 'image-ai' as const,
    appliesEvent: 'imageAiSettingsChanged' as const,
    listTitleKey: 'imageAi.connections' as const,
    readOnlyKeys: ['id', 'protocol'] as const,
    parse: parseImageAiSettings,
    assignSettings: (settings: Settings, next: ReturnType<typeof parseImageAiSettings>) => {
      settings.imageAi = next;
    },
    defaultFields: () => imageAiConnectionFields(newImageAiConnection('defaults'), false),
    connectionFields: imageAiConnectionFields,
    applyPreset: applyImageAiPreset,
    createConnectionRow: (values: RecordValue) => {
      const preset = values.preset ?? newImageAiConnection('defaults').preset;
      if (!imageAiPresets.some((p) => !p.hidden && p.id === preset)) fail();
      return newImageAiConnection(randomUUID(), String(preset)) as unknown as RecordValue;
    },
    controller: () => serviceOptions.imageAi!,
  };
}

export function buildAiGeneralTarget(serviceOptions: ServiceTargetOptions): Target {
  return buildGenerationGeneralTarget(serviceOptions, aiConfig(serviceOptions));
}

export function buildAiConnectionTarget(serviceOptions: ServiceTargetOptions, id: string): Target {
  return buildGenerationConnectionTarget(serviceOptions, aiConfig(serviceOptions), id);
}

export function buildAiConnectionsTarget(serviceOptions: ServiceTargetOptions): SettingsListTarget {
  return buildGenerationConnectionsListTarget(serviceOptions, aiConfig(serviceOptions));
}

export function buildImageAiGeneralTarget(serviceOptions: ServiceTargetOptions): Target {
  return buildGenerationGeneralTarget(serviceOptions, imageAiConfig(serviceOptions));
}

export function buildImageAiConnectionTarget(
  serviceOptions: ServiceTargetOptions,
  id: string,
): Target {
  return buildGenerationConnectionTarget(serviceOptions, imageAiConfig(serviceOptions), id);
}

export function buildImageAiConnectionsTarget(
  serviceOptions: ServiceTargetOptions,
): SettingsListTarget {
  return buildGenerationConnectionsListTarget(serviceOptions, imageAiConfig(serviceOptions));
}
