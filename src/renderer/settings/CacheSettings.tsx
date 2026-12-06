import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../../shared/contracts';
import { fileSize } from '../../shared/file-metadata';
import { inputValidationMessage } from '../../shared/input-validation';
import { useHostTranslation } from '../HostTranslation';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { SettingsSection } from '../settings-ui/SettingsSections';
import { Toggle } from '../settings-ui/Toggle';
import { SettingRow } from './SettingRow';

export function CacheSettings({
  settings,
  edit,
  busy,
  invoke,
}: {
  settings: Settings;
  edit(value: Settings): unknown;
  busy: boolean;
  invoke(name: string): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const [size, setSize] = useState<number | null>();
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    const bytes = await invoke('cacheSize').catch(() => null);
    if (request === revision.current) setSize(typeof bytes === 'number' ? bytes : null);
  }, [invoke]);
  useEffect(() => {
    void refresh();
    return () => {
      revision.current++;
    };
  }, [refresh]);
  async function clear() {
    setClearing(true);
    setClearError('');
    try {
      await invoke('clearCache');
    } catch {
      setClearError(t('cache.clearFailed'));
    } finally {
      await refresh();
      setClearing(false);
    }
  }
  return (
    <SettingsSection title={t('cache.section')} error={clearError}>
      <SettingRow pageId="general" itemKey="cacheEnabled">
        <Toggle
          label={t('cache.enabled')}
          checked={settings.host.cacheEnabled}
          disabled={busy}
          onChange={(cacheEnabled) =>
            edit({ ...settings, host: { ...settings.host, cacheEnabled } })
          }
        />
      </SettingRow>
      <SettingRow pageId="general" itemKey="cacheRetentionDays">
        <SettingsInput
          type="number"
          aria-label={t('cache.retention')}
          min={1}
          step={1}
          disabled={busy || !settings.host.cacheEnabled}
          validation={{
            check: (raw) =>
              raw === ''
                ? undefined
                : inputValidationMessage(raw, {
                    number: true,
                    integer: true,
                    minimum: 1,
                    maximum: Number.MAX_SAFE_INTEGER,
                  }),
          }}
          value={settings.host.cacheRetentionDays || ''}
          onChange={(event) =>
            edit({
              ...settings,
              host: { ...settings.host, cacheRetentionDays: Number(event.currentTarget.value) },
            })
          }
        />
      </SettingRow>
      <SettingRow
        pageId="general"
        itemKey="cacheSize"
        refreshable={{ onRefresh: refresh, disabled: clearing }}
      >
        <output>
          {size === undefined ? '…' : size === null ? t('cache.unavailable') : fileSize(size)}
        </output>
      </SettingRow>
      <SettingRow pageId="general" itemKey="clearCache">
        <button type="button" disabled={busy || clearing} onClick={() => void clear()}>
          {t('cache.clear')}
        </button>
      </SettingRow>
    </SettingsSection>
  );
}
