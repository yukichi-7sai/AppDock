import { useHostTranslation } from '../HostTranslation';
import { useSettingsDefaults } from './settings-defaults-context';
import { hostSettingItem } from '../../shared/settings-catalog';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { Toggle } from '../settings-ui/Toggle';
import { SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import type { GestureSettings } from '../../shared/gestures';
import { defaultGestures } from '../../shared/gestures';
import { CommandExecutionModeField } from '../settings-ui/CommandExecutionModeField';
import { GestureIndicatorOptions } from './GestureIndicatorOptions';
import { GesturePracticePanel } from './GesturePracticePanel';
import { TriggerExcludedProcessesField } from '../settings-ui/TriggerExcludedProcessesField';
import { RemoteDesktopExclusionField } from '../settings-ui/RemoteDesktopExclusionField';
export function GestureOptions({
  gestures,
  change,
}: {
  gestures: GestureSettings;
  change(patch: Partial<GestureSettings>): void | Promise<boolean>;
}) {
  const { t: translate } = useHostTranslation();
  const defaults = useSettingsDefaults().gestures ?? defaultGestures();
  return (
    <>
      <SettingsSection
        title={translate('settings.gestureOptions.behavior')}
        data-testid="mouse-gesture-enablement"
      >
        <CommandExecutionModeField
          pageId="gestures"
          value={gestures.executionMode}
          onChange={(executionMode) => change({ executionMode })}
        />
        <SettingsField
          title={hostSettingItem('gestures', 'activateOnStart').title}
          hint={translate('settings.gestureOptions.activateHint')}
          {...settingAnchor('gestures', 'activateOnStart')}
        >
          <Toggle
            label={hostSettingItem('gestures', 'activateOnStart').title}
            checked={gestures.activateOnStart ?? false}
            onChange={(activateOnStart) => change({ activateOnStart })}
          />
        </SettingsField>
        <SettingsField
          title={hostSettingItem('gestures', 'excludeExplorerItems').title}
          hint={translate('settings.gestureExclusions.explorerItemsHint')}
          {...settingAnchor('gestures', 'excludeExplorerItems')}
        >
          <Toggle
            label={hostSettingItem('gestures', 'excludeExplorerItems').title}
            checked={gestures.excludeExplorerItems ?? true}
            onChange={(excludeExplorerItems) => change({ excludeExplorerItems })}
          />
        </SettingsField>
        <RemoteDesktopExclusionField
          pageId="gestures"
          value={gestures.excludeRemoteDesktop ?? true}
          onChange={(excludeRemoteDesktop) => change({ excludeRemoteDesktop })}
        />
        <TriggerExcludedProcessesField
          pageId="gestures"
          values={gestures.excludedProcesses}
          defaultValues={defaults.excludedProcesses}
          onChange={(excludedProcesses) => change({ excludedProcesses })}
        />
      </SettingsSection>
      <SettingsSection title={translate('settings.gestureOptions.feel')}>
        <SettingsField
          title={hostSettingItem('gestures', 'distance').title}
          resettable={{
            value: gestures.distance,
            defaultValue: defaults.distance,
            onReset: () => change({ distance: defaults.distance }),
          }}
          {...settingAnchor('gestures', 'distance')}
        >
          <SettingsInput
            aria-label={hostSettingItem('gestures', 'distance').title}
            type="number"
            min="5"
            max="500"
            value={gestures.distance}
            onChange={(e) => change({ distance: numberInput(e.target.value) })}
          />
        </SettingsField>
        <SettingsField
          title={hostSettingItem('gestures', 'wheelDelayMs').title}
          resettable={{
            value: gestures.wheelDelayMs,
            defaultValue: defaults.wheelDelayMs,
            onReset: () => change({ wheelDelayMs: defaults.wheelDelayMs }),
          }}
          {...settingAnchor('gestures', 'wheelDelayMs')}
        >
          <SettingsInput
            aria-label={hostSettingItem('gestures', 'wheelDelayMs').title}
            type="number"
            min="0"
            max="5000"
            value={gestures.wheelDelayMs}
            onChange={(e) => change({ wheelDelayMs: numberInput(e.target.value) })}
          />
        </SettingsField>
        <GesturePracticePanel kind="mouse" threshold={gestures.distance} />
      </SettingsSection>
      <GestureIndicatorOptions pageId="gestures" value={gestures} change={change} />
    </>
  );
}
