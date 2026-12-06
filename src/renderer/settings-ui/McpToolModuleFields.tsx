import { useRef, useState } from 'react';
import type { McpToolModuleState } from '../../shared/mcp-tool-modules';
import { useSettingsControls } from './api';
import { useSettingsFeedback } from './SettingsStatus';
import { SettingsField } from './SettingsSections';
import { settingAnchor } from './setting-anchor';
import { Toggle } from './Toggle';
import { useHostTranslation } from '../HostTranslation';
import { DescriptionText } from './DescriptionText';
import type { HostTextKey } from '../../shared/i18n';
import { PageNavigationLink } from './PageNavigationLink';
import { PublishedToolsPopover } from './PublishedToolsPopover';

export function McpToolModuleFields({
  modules,
  pageId,
  error: storageError,
  busy: hostBusy = false,
  notice,
  openIntegration,
}: {
  modules: McpToolModuleState[];
  pageId: string;
  error?: string;
  busy?: boolean;
  notice?: HostTextKey;
  openIntegration?(): Promise<unknown>;
}) {
  const controls = useSettingsControls();
  const { t } = useHostTranslation();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const disabled = hostBusy || busy || !!storageError || !!notice;
  async function save(moduleId: string, enabled: boolean) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await controls.automation({ kind: 'setModule', moduleId, enabled });
      return true;
    } catch (error) {
      setError(String(error));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  useSettingsFeedback({ busy, error: error || storageError || '' });
  return (
    <>
      {modules.map((module) => (
        <SettingsField
          key={module.id}
          {...settingAnchor(pageId, pageId === 'mcp-tools' ? module.id : `mcp-module:${module.id}`)}
          title={module.title}
          titleContent={notice ? undefined : <PublishedToolsPopover module={module} error={storageError} />}
          description={
            <DescriptionText
              text={[module.description, notice
                ? t(notice)
                : module.enableBlocked && !module.enabled
                  ? t('settings.mcpToolModules.dependenciesRequired')
                  : !module.available
                    ? module.unavailableReason ?? t('settings.mcpToolModules.providerUnavailable')
                    : undefined,
              ].filter(Boolean).join('\n')}
            />
          }
          resettable={false}
        >
          {notice && openIntegration && (
            <PageNavigationLink kind="page" label={t('settings.mcpIntegration.manage')} onOpen={openIntegration} />
          )}
          <Toggle
            label={module.title}
            checked={module.enabled}
            disabled={disabled || (!!module.enableBlocked && !module.enabled)}
            onChange={(enabled) => void save(module.id, enabled)}
          />
        </SettingsField>
      ))}
    </>
  );
}
