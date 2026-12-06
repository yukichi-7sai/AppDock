import { useHostTranslation } from '../HostTranslation';
import { useSettingsDefaults } from './settings-defaults-context';
import {
  defaultTouchpadRecognition,
  type TouchpadGestureSettings,
  type TouchpadSnapshot,
} from '../../shared/touchpad-gestures';
import { SettingsSection, SettingsField } from '../settings-ui/SettingsSections';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { TouchpadConnections } from './TouchpadConnections';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { CommandExecutionModeField } from '../settings-ui/CommandExecutionModeField';
import { TriggerExcludedProcessesField } from '../settings-ui/TriggerExcludedProcessesField';
import { GestureIndicatorOptions } from './GestureIndicatorOptions';
import { GesturePracticePanel } from './GesturePracticePanel';
import { RemoteDesktopExclusionField } from '../settings-ui/RemoteDesktopExclusionField';

export interface TouchpadEditorStatus {
  snapshot?: TouchpadSnapshot;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}
export function TouchpadOptions({
  value,
  change,
  snapshot,
  invoke,
}: TouchpadEditorStatus & {
  value: TouchpadGestureSettings;
  change(patch: Partial<TouchpadGestureSettings>): void | Promise<boolean>;
}) {
  const { t } = useHostTranslation();
  const defaults = useSettingsDefaults().touchpadGestures;
  const recognitionDefaults = defaults?.recognition ?? defaultTouchpadRecognition();
  return (
    <>
      <SettingsSection
        title={t('settings.gestureOptions.behavior')}
        data-testid="touchpad-gesture-enablement"
      >
        <TouchpadConnections value={value} change={change} snapshot={snapshot} invoke={invoke} />
        <CommandExecutionModeField
          pageId="touchpad-gestures"
          value={value.executionMode}
          onChange={(executionMode) => change({ executionMode })}
        />
        <RemoteDesktopExclusionField
          pageId="touchpad-gestures"
          value={value.excludeRemoteDesktop ?? true}
          onChange={(excludeRemoteDesktop) => change({ excludeRemoteDesktop })}
        />
        <TriggerExcludedProcessesField
          pageId="touchpad-gestures"
          values={value.excludedProcesses ?? []}
          defaultValues={defaults?.excludedProcesses}
          onChange={(excludedProcesses) => change({ excludedProcesses })}
        />
      </SettingsSection>
      <SettingsSection title={t('settings.gestureOptions.feel')}>
        <SettingsField
          title={t('settings.touchpadRaw.swipeTiming')}
          hint={t('settings.touchpadRaw.swipeTimingHint')}
          {...settingAnchor('touchpad-gestures', 'recognition.swipeTiming')}
        >
          <select
            aria-label={t('settings.touchpadRaw.swipeTiming')}
            value={value.recognition.swipeTiming}
            onChange={(event) =>
              change({
                recognition: {
                  ...value.recognition,
                  swipeTiming: event.target.value as 'immediate' | 'release',
                },
              })
            }
          >
            <option value="immediate">{t('settings.touchpadRaw.swipeImmediate')}</option>
            <option value="release">{t('settings.touchpadRaw.swipeRelease')}</option>
          </select>
        </SettingsField>
        {(['moveMm', 'tapMs', 'preMoveMm'] as const).map((key) => (
          <SettingsField
            key={key}
            title={t(`settings.touchpadRaw.${key}`)}
            resettable={{
              value: value.recognition[key],
              defaultValue: recognitionDefaults[key],
              onReset: () =>
                change({
                  recognition: { ...value.recognition, [key]: recognitionDefaults[key] },
                }),
            }}
            hint={t(`settings.touchpadRaw.${key}Hint`)}
            {...settingAnchor('touchpad-gestures', 'recognition.' + key)}
          >
            <SettingsInput
              type="number"
              step={key === 'tapMs' ? '10' : '0.1'}
              aria-label={t(`settings.touchpadRaw.${key}`)}
              value={value.recognition[key]}
              onChange={(event) =>
                change({
                  recognition: { ...value.recognition, [key]: numberInput(event.target.value) },
                })
              }
            />
          </SettingsField>
        ))}
        <GesturePracticePanel
          kind="touchpad"
          threshold={value.recognition.moveMm}
          inactive={
            !snapshot ? 'unavailable'
              : !snapshot.statuses.some((input) => input.state === 'connected') ? 'connection'
              : snapshot.receiver?.devices === 0 ? 'device'
              : undefined
          }
        />
      </SettingsSection>
      <GestureIndicatorOptions pageId="touchpad-gestures" value={value} change={change} />
    </>
  );
}
