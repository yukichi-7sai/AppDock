import { useHostTranslation } from '../HostTranslation';
import { hostSettingItem } from '../../shared/settings-catalog';
import { SettingsField } from './SettingsSections';
import { Toggle } from './Toggle';
import { settingAnchor } from './setting-anchor';

export function RemoteDesktopExclusionField({
  pageId,
  value,
  onChange,
}: {
  pageId: 'gestures' | 'touchpad-gestures';
  value: boolean;
  onChange(value: boolean): void | Promise<boolean>;
}) {
  const { t } = useHostTranslation();
  const title = hostSettingItem(pageId, 'excludeRemoteDesktop').title;
  return (
    <SettingsField
      title={title}
      hint={t('settings.gestureExclusions.remoteDesktopHint')}
      {...settingAnchor(pageId, 'excludeRemoteDesktop')}
    >
      <Toggle label={title} checked={value} onChange={onChange} />
    </SettingsField>
  );
}
