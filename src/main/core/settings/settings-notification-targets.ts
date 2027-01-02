import type { Settings } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import { replaceNotificationPreference } from '../../../shared/notification-preference-edit';
import {
  notificationSettingKey,
  notificationTypeKey,
  resolveNotificationPolicy,
  resolveNotificationSpeech,
  type NotificationPreference,
  type NotificationTypeEntry,
} from '../../../shared/notification-types';
import { settingsUiFields, settingsUiGroup } from '../../../shared/settings-mcp-access';
import {
  object,
  project,
  updateRecord,
  type Field,
  type RecordValue,
  type ServiceTargetOptions,
  type Target,
} from './settings-service-target-helpers';

export function buildNotificationSoundTarget(serviceOptions: ServiceTargetOptions): Target {
  const fields: Field[] = [
    {
      key: 'file',
      title: hostText('settings.notificationSettings.sound'),
      type: 'string',
      default: '',
    },
    {
      key: 'name',
      title: hostText('settings.notificationSettings.soundName'),
      type: 'string',
      default: '',
      maxLength: 200,
    },
  ];
  return {
    id: 'service.notifications.sound',
    rewriteScope: () => serviceOptions.settings.settingScope(['notificationPreferences']),
    ui: settingsUiGroup('notifications', 'sound'),
    title: hostText('settings.notificationSettings.sound'),
    category: 'notifications',
    fields,
    values: (settings) => settings.notificationPreferences?.sound ?? { file: '', name: '' },
    overrides: (raw) => project(object(raw.notificationPreferences).sound, fields),
    replace: (settings, changes, reset) => {
      const sound = { ...settings.notificationPreferences?.sound };
      updateRecord(sound, changes, reset, fields);
      settings.notificationPreferences = {
        ...settings.notificationPreferences,
        overrides: settings.notificationPreferences?.overrides ?? [],
        sound: !sound.file && !sound.name ? undefined : (sound as { file: string; name: string }),
      };
      return settings;
    },
  };
}

export function buildNotificationSpeechTarget(serviceOptions: ServiceTargetOptions): Target {
  const fields: Field[] = [
    {
      key: 'connectionId',
      title: hostText('settings.notificationSettings.connection'),
      type: 'select',
      resetWhenDefault: false,
      options: (serviceOptions.settings.value.tts?.connections ?? []).map(({ id, name }) => ({
        value: id,
        label: name,
      })),
      default: serviceOptions.settings.value.tts?.defaultConnectionId,
    },
    {
      key: 'instructions',
      title: hostText('settings.notificationSettings.instructions'),
      type: 'string',
      default: '',
    },
  ];
  return {
    id: 'service.notifications.speech',
    rewriteScope: () => serviceOptions.settings.settingScope(['notificationPreferences']),
    ui: settingsUiFields('notifications', (field) => 'speech.' + field.key),
    title: hostText('settings.notificationSettings.speechSettings'),
    category: 'notifications',
    fields,
    values: (settings) => resolveNotificationSpeech(settings),
    hasDependentChanges: (before, after, key) =>
      key === 'connectionId' &&
      before.notificationPreferences?.speech?.connectionId !==
        after.notificationPreferences?.speech?.connectionId,
    overrides: (raw) => project(object(raw.notificationPreferences).speech, fields),
    replace: (settings, changes, reset) => {
      const speech = { ...settings.notificationPreferences?.speech };
      updateRecord(speech, changes, reset, fields);
      settings.notificationPreferences = {
        ...settings.notificationPreferences,
        overrides: settings.notificationPreferences?.overrides ?? [],
        ...(Object.keys(speech).length ? { speech } : { speech: undefined }),
      };
      return settings;
    },
  };
}

export function buildNotificationPolicyTarget(
  serviceOptions: ServiceTargetOptions,
  type: NotificationTypeEntry,
): Target {
  const key = notificationTypeKey(type);
  const identity = { ownerKind: type.ownerKind, ownerId: type.ownerId, typeId: type.typeId };
  const row = (settings: Settings) =>
    settings.notificationPreferences?.overrides.find((entry) => notificationTypeKey(entry) === key);
  const defaults = resolveNotificationPolicy(type, {
    ...serviceOptions.settings.value,
    notificationPreferences: { overrides: [] },
  });
  const fields: Field[] = [
    {
      key: 'targets',
      title: hostText('settings.notificationSettings.targets'),
      type: 'string-list',
      default: defaults.selectedTargets,
      schema: {
        type: 'array',
        maxItems: 3,
        uniqueItems: true,
        items: { type: 'string', enum: type.allowedTargets },
        allOf: type.requiredTargets.map((value) => ({ contains: { const: value } })),
      },
    },
    {
      key: 'durationSeconds',
      title: hostText('settings.notificationSettings.durationTitle'),
      type: 'number',
      default: defaults.durationSeconds,
      writable: type.lifetimePolicy === 'userDuration',
      schema: { type: ['integer', 'null'], minimum: 1, maximum: 86400 },
    },
    {
      key: 'speak',
      title: hostText('settings.notificationSettings.speech'),
      type: 'boolean',
      default: false,
    },
    {
      key: 'sound',
      title: hostText('settings.notificationSettings.sound'),
      type: 'boolean',
      default: false,
    },
  ];
  return {
    id: 'service.notification.' + Buffer.from(key).toString('base64url'),
    rewriteScope: () => serviceOptions.settings.settingScope(['notificationPreferences']),
    ui: settingsUiGroup('notifications', notificationSettingKey(type)),
    ownerId: type.ownerKind === 'host' ? 'appdock' : type.ownerId,
    title: type.ownerTitle + ' / ' + type.title,
    category: 'notifications',
    fields,
    values: (settings) => {
      const policy = resolveNotificationPolicy(type, settings);
      const current = row(settings);
      return {
        targets: policy.selectedTargets,
        durationSeconds: policy.durationSeconds,
        speak: current?.speak ?? false,
        sound: current?.sound ?? false,
      };
    },
    overrides: (raw) =>
      project(
        (object(raw.notificationPreferences).overrides as unknown[] | undefined)?.find(
          (value) => notificationTypeKey(value as NotificationPreference) === key,
        ),
        fields,
      ),
    replace: (settings, changes, reset) => {
      const current = row(settings);
      const draft = { ...identity, ...current, ...changes };
      for (const field of reset) delete (draft as RecordValue)[field];
      return replaceNotificationPreference(
        settings,
        serviceOptions.notifications(),
        type,
        current ?? null,
        draft,
      );
    },
    context: [
      type.allowedTargets,
      type.defaultTargets,
      type.requiredTargets,
      type.lifetimePolicy,
      type.defaultDurationSeconds,
      type.history,
    ],
  };
}
