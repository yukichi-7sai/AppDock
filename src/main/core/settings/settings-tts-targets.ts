import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import { generationSettingSupported } from '../../../shared/generation-adapter-settings';
import { generationPresetOptions } from '../../../shared/generation-presets';
import { sameSetting } from '../../../shared/settings-defaults';
import { settingInputSchema } from '../../../shared/settings-commands';
import { settingsUiFields, settingsUiGroup } from '../../../shared/settings-mcp-access';
import {
  applyTtsPreset,
  applyTtsServerPreset,
  assertTtsServerNameChanges,
  defaultTtsSettings,
  parseTtsConfiguration,
  parseTtsServer,
  parseTtsSettings,
  selectedTtsServer,
  ttsPresetIds,
  ttsPresets,
  ttsServerSpeech,
  type TtsServer,
  type TtsSettings,
} from '../../../shared/tts';
import type { SettingsListTarget } from './settings-target-types';
import {
  fail,
  object,
  options,
  project,
  updateRecord,
  type Field,
  type FieldTargetFactory,
  type RecordValue,
  type ServiceTargetOptions,
  type Target,
} from './settings-service-target-helpers';

function ttsSpeechFields(
  defaults: TtsSettings,
  currentPreset?: string,
  baseUrlWritable?: boolean,
): Field[] {
  return [
    {
      key: 'preset',
      title: hostText('settings.ttsSettings.preset'),
      type: 'select',
      options: generationPresetOptions(ttsPresets, currentPreset),
      default: defaults.preset,
    },
    {
      key: 'speechPath',
      title: hostText('settings.ttsSettings.speechPath'),
      type: 'string',
      default: defaults.speechPath,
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
    {
      key: 'alwaysInstructions',
      title: hostText('settings.ttsSettings.alwaysInstructions'),
      type: 'string',
      default: defaults.alwaysInstructions,
    },
    {
      key: 'defaultInstructions',
      title: hostText('settings.ttsSettings.defaultInstructions'),
      type: 'string',
      default: defaults.defaultInstructions,
    },
    {
      key: 'instructionsMode',
      title: hostText('settings.ttsSettings.instructionsMode'),
      type: 'select',
      options: options(['none', 'json']),
      default: defaults.instructionsMode,
    },
    {
      key: 'instructionsParameter',
      title: hostText('settings.ttsSettings.instructionsParameter'),
      type: 'string',
      default: defaults.instructionsParameter,
    },
    {
      key: 'extraBody',
      title: hostText('settings.ttsSettings.extraBody'),
      type: 'json',
      schema: { type: 'object', additionalProperties: true },
      default: defaults.extraBody,
    },
    {
      key: 'baseUrl',
      title: hostText('settings.ttsSettings.url'),
      type: 'string',
      default: defaults.baseUrl,
      ...(baseUrlWritable === undefined ? {} : { writable: baseUrlWritable }),
    },
    {
      key: 'model',
      title: hostText('settings.ttsSettings.model'),
      type: 'string',
      default: defaults.model,
    },
    {
      key: 'defaultVoice',
      title: hostText('settings.ttsSettings.defaultVoice'),
      type: 'string',
      default: defaults.defaultVoice,
    },
    {
      key: 'voicesSource',
      title: hostText('settings.ttsSettings.voiceMode'),
      type: 'select',
      options: options(['endpoint', 'manual']),
      default: defaults.voicesSource,
    },
    {
      key: 'voicesPath',
      title: hostText('settings.ttsSettings.voicePath'),
      type: 'string',
      default: defaults.voicesPath,
    },
  ];
}

export function buildTtsTarget(serviceOptions: ServiceTargetOptions): Target {
  const defaults = defaultTtsSettings();
  const protectedKey = serviceOptions.tts.configurationState(
    serviceOptions.settings.value.tts?.defaultConnectionId ?? '',
  ).protected;
  const parsedConfig = parseTtsConfiguration(serviceOptions.settings.value.tts);
  const fields: Field[] = [
    {
      key: 'defaultConnectionId',
      title: hostText('settings.ttsServers.defaultServer'),
      type: 'select',
      options: parsedConfig.connections.map((c) => ({
        value: c.id,
        label: c.name,
      })),
    },
    ...ttsSpeechFields(defaults, selectedTtsServer(parsedConfig)?.preset, !protectedKey),
  ];
  return {
    id: 'service.tts',
    hasDependentChanges: (before, after, key) =>
      key === 'preset' && !sameSetting(before.tts, after.tts),
    ui: settingsUiFields('tts'),
    title: hostText('settings.ttsSettings.title'),
    category: 'tts',
    fields: fields
      .filter((field) =>
        generationSettingSupported(
          'speech',
          selectedTtsServer(serviceOptions.settings.value.tts) ?? {},
          field.key,
        ),
      )
      .map((field) => ({ ...field, inherit: field.key === 'defaultConnectionId' })),
    values: (settings) =>
      project(
        {
          ...ttsServerSpeech(selectedTtsServer(settings.tts)),
          defaultConnectionId: settings.tts?.defaultConnectionId,
        },
        fields,
      ),
    overrides: (raw) =>
      project(
        {
          ...selectedTtsServer(parseTtsConfiguration(raw.tts)),
          defaultConnectionId: object(raw.tts).defaultConnectionId,
        },
        fields,
      ),
    replace: (settings, changes, reset) => {
      const config = parseTtsConfiguration(settings.tts);
      const { defaultConnectionId, ...speechChanges } = changes;
      if (Object.hasOwn(changes, 'defaultConnectionId'))
        config.defaultConnectionId = defaultConnectionId as string;
      if (reset.includes('defaultConnectionId')) delete config.defaultConnectionId;
      const selected =
        selectedTtsServer(config) ??
        (reset.includes('defaultConnectionId') ? selectedTtsServer(settings.tts) : undefined);
      if (!selected && Object.keys(speechChanges).length) fail('NOT_FOUND');
      let tts = ttsServerSpeech(selected);
      if (
        typeof changes.preset === 'string' &&
        ttsPresetIds.includes(changes.preset as typeof tts.preset)
      )
        tts = applyTtsPreset(tts, changes.preset as typeof tts.preset);
      updateRecord(
        tts as unknown as RecordValue,
        speechChanges,
        reset.filter((k) => k !== 'defaultConnectionId'),
        fields,
      );
      settings.tts = parseTtsConfiguration({
        ...config,
        connections: config.connections.map((c) =>
          c.id === selected?.id ? { ...c, ...parseTtsSettings(tts) } : c,
        ),
      });
      return settings;
    },
    guard: (next) => {
      for (const before of serviceOptions.settings.value.tts?.connections ?? []) {
        const after = selectedTtsServer(next.tts, before.id);
        if (
          after?.baseUrl !== before.baseUrl &&
          serviceOptions.tts.configurationState(before.id).protected
        )
          fail('LOCAL_ACTION_REQUIRED');
      }
    },
    guardRevision: () =>
      JSON.stringify([
        serviceOptions.settings.value.tts?.defaultConnectionId,
        serviceOptions.tts.configurationState(
          serviceOptions.settings.value.tts?.defaultConnectionId ?? '',
        ).revision,
      ]),
  };
}

export function buildTtsConnectionsTarget(
  serviceOptions: ServiceTargetOptions,
  createFieldTarget: FieldTargetFactory,
): SettingsListTarget {
  const defaults = defaultTtsSettings();
  const fields: Field[] = [
    { key: 'id', title: hostText('settings.aiSettings.connectionId'), type: 'string' },
    {
      key: 'name',
      title: hostText('settings.ttsServers.name'),
      type: 'string',
      minLength: 1,
    },
    {
      key: 'authentication',
      title: hostText('settings.aiConnectionDialog.auth'),
      type: 'select',
      options: options(['none', 'bearer']),
      default: 'none',
    },
    ...ttsSpeechFields(defaults),
    {
      key: 'manualVoices',
      title: hostText('settings.ttsSettings.manualList'),
      type: 'json',
      default: [],
      schema: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id'],
          additionalProperties: false,
          properties: {
            id: { type: 'string', minLength: 1 },
            name: { type: 'string' },
          },
        },
      },
    },
  ];
  const definition: Field = {
    key: 'connections',
    title: hostText('settings.ttsServers.registered'),
    type: 'object-list',
    fields,
    default: [],
    list: {
      idKey: 'id',
      titleKey: 'name',
      columns: ['name', 'baseUrl', 'model', 'defaultVoice'],
    },
  };
  const protectedKey = (row: RecordValue) =>
    serviceOptions.tts.configurationState(String(row.id)).protected;
  const owner = createFieldTarget({
    id: 'service.tts.connections',
    title: definition.title,
    category: 'tts',
    fields: [definition],
    values: (settings) => ({ connections: parseTtsConfiguration(settings.tts).connections }),
    overrides: (raw) => project(raw.tts, [definition]),
    replace: (settings, changes) => {
      const current = parseTtsConfiguration(settings.tts);
      const connections = ((changes.connections as unknown[]) ?? []).map(parseTtsServer);
      assertTtsServerNameChanges(current.connections, connections);
      settings.tts = parseTtsConfiguration({
        connections,
        defaultConnectionId: connections.some((c) => c.id === current.defaultConnectionId)
          ? current.defaultConnectionId
          : !current.connections.length
            ? connections[0]?.id
            : undefined,
      });
      return settings;
    },
    guard: (next) => {
      const before = parseTtsConfiguration(serviceOptions.settings.value.tts);
      const after = parseTtsConfiguration(next.tts);
      const byId = new Map(after.connections.map((c) => [c.id, c]));
      for (const c of before.connections) {
        const changed = byId.get(c.id);
        if (
          (!changed ||
            changed.baseUrl !== c.baseUrl ||
            changed.authentication !== c.authentication) &&
          serviceOptions.tts.configurationState(c.id).protected
        )
          fail('LOCAL_ACTION_REQUIRED');
      }
      for (const c of after.connections) {
        if (!c.baseUrl) fail();
        if (
          !before.connections.some((old) => old.id === c.id) &&
          serviceOptions.tts.configurationState(c.id).protected
        )
          fail('LOCAL_ACTION_REQUIRED');
      }
    },
    guardRevision: () =>
      JSON.stringify(
        parseTtsConfiguration(serviceOptions.settings.value.tts).connections.map((c) => [
          c.id,
          serviceOptions.tts.configurationState(c.id).revision,
        ]),
      ),
  });
  return {
    kind: 'list',
    targetId: owner.targetId,
    ui: (field) => [
      ...settingsUiGroup('tts', 'connections')(field),
      ...settingsUiFields('tts')(field),
    ],
    ownerId: owner.ownerId,
    title: owner.title,
    category: owner.category,
    available: true,
    fields,
    definition,
    rows: () =>
      parseTtsConfiguration(serviceOptions.settings.value.tts)
        .connections as unknown as RecordValue[],
    inputSchema: (field) => (field as Field).schema ?? settingInputSchema(field),
    writable: (field) => field.key !== 'id',
    itemWritable: (row, field) =>
      generationSettingSupported('speech', row, field.key) &&
      field.key !== 'id' &&
      (!['baseUrl', 'authentication'].includes(field.key) || !protectedKey(row)),
    removable: (row) => !protectedKey(row),
    createRow: () => ({ ...defaultTtsSettings(), authentication: 'none', id: randomUUID() }),
    prepareRow: (row, keys) => {
      if (!keys.includes('preset')) return;
      const explicit = Object.fromEntries(keys.map((key) => [key, row[key]]));
      const before = serviceOptions.settings.value.tts?.connections.find((c) => c.id === row.id);
      Object.assign(
        row,
        applyTtsServerPreset(
          { ...row, preset: before?.preset ?? row.preset } as unknown as TtsServer,
          String(row.preset),
        ),
        explicit,
      );
    },
    overrides: owner.overrides,
    applies: owner.applies,
    plan: (rows, revision) => owner.plan({ connections: rows }, [], revision),
  };
}

export function buildTtsVoicesTarget(
  serviceOptions: ServiceTargetOptions,
  createFieldTarget: FieldTargetFactory,
): SettingsListTarget {
  const fields: Field[] = [
    {
      key: 'id',
      title: hostText('settings.ttsSettings.voiceId'),
      type: 'string',
      minLength: 1,
    },
    {
      key: 'name',
      title: hostText('settings.ttsSettings.voiceName'),
      type: 'string',
    },
  ];
  const definition: Field = {
    key: 'manualVoices',
    title: hostText('settings.ttsSettings.manualList'),
    type: 'object-list',
    default: [],
    fields,
    list: { titleKey: 'name', columns: ['id', 'name'] },
  };
  const owner = createFieldTarget({
    id: 'service.tts.manual-voices',
    title: definition.title,
    category: 'tts',
    fields: [definition],
    values: (settings) => ({
      manualVoices: ttsServerSpeech(selectedTtsServer(settings.tts)).manualVoices,
    }),
    overrides: (raw) => project(selectedTtsServer(parseTtsConfiguration(raw.tts)), [definition]),
    replace: (settings, changes) => {
      const config = parseTtsConfiguration(settings.tts);
      const selected = selectedTtsServer(config);
      if (!selected) return fail('NOT_FOUND');
      settings.tts = parseTtsConfiguration({
        ...config,
        connections: config.connections.map((c) =>
          c.id === selected.id ? { ...c, manualVoices: changes.manualVoices ?? [] } : c,
        ),
      });
      return settings;
    },
  });
  return {
    kind: 'list',
    targetId: owner.targetId,
    ui: settingsUiGroup('tts', 'manualVoices'),
    ownerId: owner.ownerId,
    title: owner.title,
    category: owner.category,
    available: true,
    fields,
    definition,
    rows: () =>
      ttsServerSpeech(selectedTtsServer(serviceOptions.settings.value.tts))
        .manualVoices as unknown as RecordValue[],
    // Voice IDs identify the server's voices and are edited explicitly, never generated.
    createRow: (values) => (values.name === undefined ? { name: values.id } : {}),
    overrides: owner.overrides,
    applies: owner.applies,
    plan: (rows, revision) => owner.plan({ manualVoices: rows }, [], revision),
  };
}
