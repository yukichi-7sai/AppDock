import { useHostTranslation } from '../HostTranslation';
import { SettingsActionButton, type SettingsActionResult } from './SettingsActionButton';

export type SettingsFieldCopy = {
  onCopy(): SettingsActionResult;
  disabled?: boolean;
  label?: string;
  showLabel?: boolean;
  toolbar?: boolean;
  collapseLabel?: boolean;
  /** Changes invalidate feedback for the previously copied value. Never displayed or logged. */
  feedbackKey?: string;
};

export function SettingsCopyButton({ onCopy, label, ...props }: SettingsFieldCopy) {
  const { t } = useHostTranslation();
  return (
    <SettingsActionButton
      {...props}
      icon="copy"
      label={label ?? t('settings.field.copy')}
      action={onCopy}
      successMessage={t('settings.field.copied')}
      data-settings-copy="true"
    />
  );
}
