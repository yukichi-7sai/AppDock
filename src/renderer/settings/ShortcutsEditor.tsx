import type { Settings } from '../../shared/contracts';
import { getKeybindingOptions } from '../../shared/keybindings';
import { SettingsSection } from '../settings-ui/SettingsSections';
import { useHostTranslation } from '../HostTranslation';
import { CommandExecutionModeField } from '../settings-ui/CommandExecutionModeField';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { TriggerExcludedProcessesField } from '../settings-ui/TriggerExcludedProcessesField';
import { useSettingsDefaults } from './settings-defaults-context';

export function ShortcutsEditor({
  settings,
  onChange,
}: {
  settings: Settings;
  onChange(value: Settings): void | Promise<boolean>;
}) {
  const options = getKeybindingOptions(settings);
  const defaultExcludedProcesses = useSettingsDefaults().keybindingOptions?.excludedProcesses;
  const { t } = useHostTranslation();
  return (
    <SettingsSection
      title={t('settings.gestureOptions.behavior')}
      data-testid="key-gesture-options"
      {...settingAnchor('shortcuts', 'options')}
    >
      <CommandExecutionModeField
        pageId="shortcuts"
        value={getKeybindingOptions(settings).executionMode}
        onChange={(executionMode) =>
          onChange({
            ...settings,
            keybindingOptions: {
              ...settings.keybindingOptions,
              excludedProcesses: options.excludedProcesses,
              inputExecutionModes: options.inputExecutionModes,
              executionMode,
            },
          })
        }
      />
      <TriggerExcludedProcessesField
        pageId="shortcuts"
        values={options.excludedProcesses}
        defaultValues={defaultExcludedProcesses}
        onChange={(excludedProcesses) =>
          onChange({
            ...settings,
            keybindingOptions: {
              ...settings.keybindingOptions,
              executionMode: options.executionMode,
              inputExecutionModes: options.inputExecutionModes,
              excludedProcesses,
            },
          })
        }
      />
    </SettingsSection>
  );
}
