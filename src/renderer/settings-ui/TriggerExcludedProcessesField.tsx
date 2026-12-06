import { useHostTranslation } from '../HostTranslation';
import { hostSettingItem } from '../../shared/settings-catalog';
import { defaultKeybindingOptions } from '../../shared/keybindings';
import { defaultGestures } from '../../shared/gestures';
import { defaultTouchpadGestures } from '../../shared/touchpad-gestures';
import { SettingsField } from './SettingsSections';
import { SettingsInput } from './SettingsInput';
import { settingAnchor } from './setting-anchor';

/** Trigger-wide exclusions share the same input and commit behavior. */
export function TriggerExcludedProcessesField({
  pageId,
  values,
  defaultValues,
  onChange,
}: {
  pageId: 'shortcuts' | 'gestures' | 'touchpad-gestures';
  values: readonly string[];
  defaultValues?: readonly string[];
  onChange(values: string[]): void | Promise<boolean>;
}) {
  const { t } = useHostTranslation();
  const title = hostSettingItem(pageId, 'excludedProcesses').title;
  const defaults =
    defaultValues ??
    {
      shortcuts: defaultKeybindingOptions,
      gestures: defaultGestures,
      'touchpad-gestures': defaultTouchpadGestures,
    }[pageId]().excludedProcesses ??
    [];
  return (
    <SettingsField
      title={title}
      hint={t('settings.triggerExcludedProcesses.hint')}
      resettable={{
        value: values,
        defaultValue: defaults,
        onReset: () => onChange([...defaults]),
      }}
      {...settingAnchor(pageId, 'excludedProcesses')}
    >
      <SettingsInput
        data-testid="trigger-excluded-processes"
        aria-label={title}
        value={values.join(', ')}
        placeholder="notepad, explorer"
        onChange={(event) =>
          onChange(
            event.target.value
              .split(/[,\n]/)
              .map((entry) => entry.trim())
              .filter(Boolean),
          )
        }
      />
    </SettingsField>
  );
}
