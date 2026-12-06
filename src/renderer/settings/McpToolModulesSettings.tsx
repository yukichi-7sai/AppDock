import type { AutomationState } from '../../shared/automation';
import { useHostTranslation } from '../HostTranslation';
import { SettingsSection } from '../settings-ui/SettingsSections';
import { McpToolModuleFields } from '../settings-ui/McpToolModuleFields';

export function McpToolModulesSettings({
  state,
  error: storageError,
  busy: hostBusy,
}: {
  state?: AutomationState;
  error?: string;
  busy: boolean;
}) {
  const { t } = useHostTranslation();
  return (
    <SettingsSection title={t('settings.mcpToolModules.title')}>
      <McpToolModuleFields
        modules={state?.modules ?? []}
        pageId="mcp-tools"
        error={storageError}
        busy={hostBusy || !state}
      />
    </SettingsSection>
  );
}
