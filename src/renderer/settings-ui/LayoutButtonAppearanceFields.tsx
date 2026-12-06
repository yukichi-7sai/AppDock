import type { BarDisplayStyle } from '../../shared/bar-layout';
import type { ComponentProps, ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsField } from './SettingsSections';
import { SettingsInput } from './SettingsInput';
import { RibbonIconPicker } from './RibbonIconPicker';

export function LayoutButtonAppearanceFields<S extends BarDisplayStyle>({
  group = false,
  title,
  onTitle,
  placeholder,
  styles,
  displayStyle,
  onStyle,
  titleHint,
  children,
  picker,
  revision,
}: {
  group?: boolean;
  title: string;
  onTitle(value: string): void;
  placeholder?: string;
  styles: readonly S[];
  displayStyle: S;
  onStyle(value: S): void;
  titleHint?: string;
  children?: ReactNode;
  picker?: Omit<ComponentProps<typeof RibbonIconPicker>, 'label'>;
  revision?: number;
}) {
  const { t } = useHostTranslation();
  const name = t(
    group ? 'settings.ribbonSettings.groupName' : 'settings.ribbonSettings.buttonName',
  );
  return (
    <>
      <SettingsField settingKey="title" title={name} hint={titleHint}>
        <SettingsInput
          aria-label={name}
          data-initial-focus
          maxLength={80}
          value={title}
          placeholder={placeholder}
          onChange={(event) => onTitle(event.target.value)}
        />
      </SettingsField>
      {picker && (
        <RibbonIconPicker
          key={revision ?? 0}
          {...picker}
          label={t(
            group ? 'settings.ribbonSettings.groupIcon' : 'settings.ribbonSettings.buttonIcon',
          )}
        />
      )}
      {children}
      <SettingsField settingKey="displayStyle" title={t('settings.barLayout.displayStyle')}>
        <select
          aria-label={t('settings.barLayout.displayStyle')}
          value={displayStyle}
          onChange={(e) => {
            const choice = styles.find((style) => style === e.target.value);
            if (choice) onStyle(choice);
          }}
        >
          {styles.map((style) => (
            <option key={style} value={style}>
              {t(`settings.barLayout.style.${style}`)}
            </option>
          ))}
        </select>
      </SettingsField>
    </>
  );
}
