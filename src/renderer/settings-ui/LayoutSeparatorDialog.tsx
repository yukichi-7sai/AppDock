import { useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from './SettingsModal';
import { SettingsInput } from './SettingsInput';
import { SettingsField } from './SettingsSections';

export function LayoutSeparatorDialog({
  initial,
  busy,
  close,
  save,
}: {
  initial: string;
  busy: boolean;
  close(): void;
  save(title: string): Promise<void>;
}) {
  const { t } = useHostTranslation();
  const [title, setTitle] = useState(initial);
  const label = t('settings.ribbonSettings.name');
  return (
    <SettingsDialog
      title={t('settings.ribbonSettings.editSeparator')}
      applyLabel={t('settings.ribbonSettings.apply')}
      externalPending={busy}
      valid={title.trim().length <= 80}
      onClose={close}
      onApply={() => save(title.trim())}
    >
      <SettingsField settingKey="title" title={label}>
        <SettingsInput
          aria-label={label}
          data-initial-focus
          maxLength={80}
          value={title}
          placeholder={t('settings.ribbonSettings.nameHint')}
          onChange={(e) => setTitle(e.target.value)}
        />
      </SettingsField>
    </SettingsDialog>
  );
}
