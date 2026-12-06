import { useHostTranslation } from '../HostTranslation';
import { SettingsChoice } from './SettingsSections';
import { SettingsHintIcon } from './SettingsHintIcon';
import { SettingsMcpLock } from './SettingsMcpAccess';

export function KeyTriggerBlockField({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange(value: boolean): void;
}) {
  const { t } = useHostTranslation();
  const title = t('settings.appletShortcutDialog.blockOriginal');
  return (
    <div className="settings-inline-choices">
      <SettingsChoice label={title} checked={checked} onChange={onChange} />
      <SettingsHintIcon title={title} hint={t('settings.appletShortcutDialog.blockHint')} />
      <SettingsMcpLock title={title} settingKey="inputBlockOriginalInput" />
    </div>
  );
}
