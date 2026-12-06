import type { ComponentProps } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { CommandSelectButton } from './CommandSelectButton';
import { SettingsActions, SettingsSection } from './SettingsSections';
import './settings-list.css';

export function CommandLayoutSection({
  title,
  onAddCommand,
  onAddGroup,
  onAddSeparator,
  disabled,
  commandLimitReached,
  children,
  ...sectionProps
}: Omit<ComponentProps<typeof SettingsSection>, 'className' | 'title'> & {
  title: string;
  onAddCommand(): void;
  onAddGroup(): void;
  onAddSeparator(): void;
  disabled?: boolean;
  commandLimitReached?: boolean;
}) {
  const { t } = useHostTranslation();
  return (
    <SettingsSection {...sectionProps} title={title} className="settings-section-list">
      <SettingsActions
        className="settings-table-toolbar command-layout-toolbar"
        role="toolbar"
        aria-label={title}
      >
        <CommandSelectButton
          add
          onClick={onAddCommand}
          disabled={disabled || commandLimitReached}
        />
        <button
          type="button"
          className="secondary accent-action"
          disabled={disabled}
          onClick={onAddGroup}
        >
          {t('settings.traySettings.addGroup')}
        </button>
        <button
          type="button"
          className="secondary accent-action"
          disabled={disabled}
          onClick={onAddSeparator}
        >
          {t('settings.traySettings.addSeparator')}
        </button>
      </SettingsActions>
      <div className="command-layout-content">{children}</div>
    </SettingsSection>
  );
}
