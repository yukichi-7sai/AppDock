import type React from 'react';
import { useHostTranslation } from '../HostTranslation';
import { hostSettingItem } from '../../shared/settings-catalog';
import { settingAnchor } from '../settings-ui/setting-anchor';
import {
  SettingsField,
  type SettingsFieldReset,
  type SettingsFieldRefresh,
} from '../settings-ui/SettingsSections';
import type { SettingsFieldCopy } from '../settings-ui/SettingsCopyButton';

export function SettingRow({
  pageId,
  itemKey,
  description,
  information,
  warning,
  error,
  resettable,
  copyable,
  refreshable,
  children,
}: {
  pageId: string;
  itemKey: string;
  description?: React.ReactNode;
  information?: React.ReactNode;
  warning?: string;
  error?: string;
  resettable?: SettingsFieldReset;
  copyable?: SettingsFieldCopy;
  refreshable?: SettingsFieldRefresh;
  children: React.ReactNode;
}) {
  const { language } = useHostTranslation();
  const item = hostSettingItem(pageId, itemKey, language);
  const requiredDescription =
    pageId === 'about' &&
    ['startAtLogon', 'runAsAdministrator', 'hardwareAcceleration', 'graphicsBackend'].includes(
      itemKey,
    );
  return (
    <SettingsField
      title={item.title}
      titleContent={
        information ? (
          <>
            <strong>{item.title}</strong>
            {information}
          </>
        ) : undefined
      }
      warning={warning}
      error={error}
      resettable={resettable}
      copyable={copyable}
      refreshable={refreshable}
      hint={description === undefined && !requiredDescription && !information ? item.description : undefined}
      description={description ?? (requiredDescription ? item.description : undefined)}
      {...settingAnchor(pageId, itemKey)}
    >
      {children}
    </SettingsField>
  );
}
