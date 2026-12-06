import { useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import type { Settings } from '../../shared/contracts';
import type {
  NotificationPreference,
  NotificationTypeEntry,
} from '../../shared/notification-types';
import { resolveNotificationPolicy } from '../../shared/notification-types';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField, SettingsChoice } from '../settings-ui/SettingsSections';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { PageNavigationLink } from '../settings-ui/PageNavigationLink';

/** A notification's related delivery choices are committed together. */
export function NotificationTypeDialog({
  type,
  original,
  settings,
  speechConfigured,
  invoke,
  onClose,
  select,
}: {
  type: NotificationTypeEntry;
  original: NotificationPreference | null;
  settings: Settings;
  speechConfigured: boolean;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  onClose(): void;
  select(id: string): void;
}) {
  const { t: translate } = useHostTranslation();
  const targetTitles = {
    banner: translate('settings.notificationSettings.banner'),
    desktop: translate('settings.notificationSettings.desktop'),
    windows: translate('settings.notificationSettings.windows'),
  };
  const [row, setRow] = useState<NotificationPreference>(() =>
    structuredClone(
      original ?? {
        ownerKind: type.ownerKind,
        ownerId: type.ownerId,
        typeId: type.typeId,
      },
    ),
  );
  const change = (patch: Partial<NotificationPreference>) =>
    setRow((current) => {
      const next = { ...current, ...patch };
      if (next.targets) next.targets = [...new Set([...next.targets, ...type.requiredTargets])];
      return next;
    });
  const policy = resolveNotificationPolicy(type, {
    ...settings,
    notificationPreferences: {
      ...settings.notificationPreferences,
      overrides: [row],
    },
  });
  const speaking = row.speak === true;
  const sounding = row.sound === true;
  const firstEditableTarget = type.allowedTargets.find(
    (target) => !type.requiredTargets.includes(target),
  );
  return (
    <SettingsDialog
      title={type.title}
      description={type.ownerTitle}
      hint={type.description}
      onClose={onClose}
      onApply={() => invoke('notificationSavePreference', [type, original, row])}
    >
      <SettingsField
        settingKey="targets"
        title={translate('settings.notificationSettings.targets')}
        className="settings-field-wide"
      >
        <div className="settings-choice-grid">
          {type.allowedTargets.map((target) => (
            <SettingsChoice
              key={target}
              label={targetTitles[target]}
              ariaLabel={translate('settings.notificationSettings.targetLabel', {
                title: type.title,
                target: targetTitles[target],
              })}
              checked={policy.selectedTargets.includes(target)}
              disabled={type.requiredTargets.includes(target)}
              initialFocus={target === firstEditableTarget}
              description={
                type.requiredTargets.includes(target)
                  ? translate('settings.notificationSettings.required')
                  : undefined
              }
              onChange={(on) =>
                change({
                  targets: on
                    ? [...policy.selectedTargets, target]
                    : policy.selectedTargets.filter((t) => t !== target),
                })
              }
            />
          ))}
          <SettingsChoice
            label={translate('settings.notificationSettings.sound')}
            description={
              sounding && !settings.notificationPreferences?.sound
                ? translate('settings.notificationSettings.soundUnset')
                : undefined
            }
            ariaLabel={translate('settings.notificationSettings.soundLabel', { title: type.title })}
            checked={sounding}
            initialFocus={firstEditableTarget === undefined}
            onChange={(sound) => change({ sound })}
          />
          <SettingsChoice
            label={translate('settings.notificationSettings.speech')}
            description={translate('settings.notificationSettings.speechDescription')}
            ariaLabel={translate('settings.notificationSettings.speechLabel', {
              title: type.title,
            })}
            checked={speaking}
            onChange={(speak) => change({ speak })}
          />
        </div>
        <SettingsChoice
          label={translate('settings.notificationSettings.centerOnly')}
          ariaLabel={translate('settings.notificationSettings.centerLabel', {
            title: type.title,
          })}
          checked={!policy.selectedTargets.length && !speaking && !sounding}
          disabled={!!type.requiredTargets.length}
          onChange={(on) => {
            if (on) change({ targets: [], sound: false, speak: false });
          }}
        />
      </SettingsField>
      {speaking && !speechConfigured && (
        <SettingsField
          settingKey="speak"
          title={translate('settings.notificationSettings.speechSettings')}
          description={translate('settings.notificationSettings.speechSettingsRequirements')}
        >
          <PageNavigationLink
            kind="setting"
            label={translate('settings.notificationSettings.openSpeech')}
            onOpen={() => {
              onClose();
              select('tts');
            }}
          />
        </SettingsField>
      )}
      {type.lifetimePolicy === 'userDuration' ? (
        <SettingsField
          settingKey="durationSeconds"
          title={translate('settings.notificationSettings.durationSeconds')}
          resettable={{
            value: row.durationSeconds,
            defaultValue: undefined,
            defaultLabel:
              type.defaultDurationSeconds == null
                ? translate('settings.notificationSettings.untilClosed')
                : translate('settings.notificationSettings.durationValue', {
                    durationSeconds: type.defaultDurationSeconds,
                  }),
            onReset: () => change({ durationSeconds: undefined }),
          }}
          hint={translate('settings.notificationSettings.durationHint')}
        >
          <SettingsInput
            type="text"
            inputMode="numeric"
            aria-label={translate('settings.notificationSettings.durationLabel', {
              title: type.title,
            })}
            placeholder={translate('settings.notificationSettings.untilClosed')}
            value={
              row?.durationSeconds === undefined
                ? (type.defaultDurationSeconds ?? '')
                : (row.durationSeconds ?? '')
            }
            onChange={(e) => {
              const value = e.target.value;
              change({
                durationSeconds: (value === ''
                  ? null
                  : /^\d+$/.test(value)
                    ? Number(value)
                    : value) as number | null,
              });
            }}
          />
        </SettingsField>
      ) : (
        <SettingsField
          settingKey="durationSeconds"
          title={translate('settings.notificationSettings.durationTitle')}
          description={
            type.lifetimePolicy === 'condition'
              ? translate('settings.notificationSettings.unresolvedHint')
              : translate('settings.notificationSettings.closedHint')
          }
        />
      )}
    </SettingsDialog>
  );
}
