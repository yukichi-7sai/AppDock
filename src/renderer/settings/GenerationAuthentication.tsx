import { useId, type KeyboardEventHandler } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsField } from '../settings-ui/SettingsSections';
import { SettingsInput } from '../settings-ui/SettingsInput';

export function GenerationAuthentication({
  authentication,
  onAuthenticationChange,
  apiKey,
  onKeyChange,
  savedKey,
  copyKey,
  hint,
  onKeyDown,
}: {
  authentication: 'none' | 'bearer';
  onAuthenticationChange(value: 'none' | 'bearer'): void;
  apiKey?: string;
  onKeyChange(value: string | undefined): void;
  savedKey?: boolean;
  copyKey?: boolean;
  hint?: string;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}) {
  const { t } = useHostTranslation();
  const hintId = useId();
  return (
    <>
      <SettingsField
        className="server-editor-full"
        settingKey="authentication"
        title={t('settings.aiConnectionDialog.auth')}
      >
        <select
          aria-label={t('settings.aiConnectionDialog.authLabel')}
          value={authentication}
          onChange={(e) => onAuthenticationChange(e.target.value as 'none' | 'bearer')}
        >
          <option value="none">{t('settings.aiConnectionDialog.noAuth')}</option>
          <option value="bearer">{t('settings.aiConnectionDialog.bearer')}</option>
        </select>
      </SettingsField>
      {authentication === 'bearer' && (
        <SettingsField
          className="server-editor-full"
          settingKey="apiKey"
          title={t('settings.aiConnectionDialog.apiKey')}
          storageBadge="local"
        >
          <SettingsInput
            aria-label={t('settings.aiConnectionDialog.apiKey')}
            type="password"
            autoComplete="off"
            aria-describedby={hintId}
            value={apiKey ?? ''}
            placeholder={t(
              savedKey
                ? 'settings.aiConnectionDialog.storedKey'
                : 'settings.aiConnectionDialog.enterKey',
            )}
            onChange={(e) => onKeyChange(e.target.value || undefined)}
            onKeyDown={onKeyDown}
          />
          <small className="muted" id={hintId}>
            {copyKey && !apiKey
              ? t('settings.generation.copyKeyHint')
              : (hint ?? t('settings.generation.keyHint'))}
          </small>
        </SettingsField>
      )}
    </>
  );
}
