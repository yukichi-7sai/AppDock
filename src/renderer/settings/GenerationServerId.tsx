import { useHostTranslation } from '../HostTranslation';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { SettingsField } from '../settings-ui/SettingsSections';

export function GenerationServerId({
  id,
  invoke,
}: {
  id: string;
  invoke(name: string, args: unknown[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const title = t('settings.generation.serverId');
  return (
    <SettingsField
      settingKey="id"
      title={title}
      copyable={{ onCopy: () => invoke('generationCopyServerId', [id]), feedbackKey: id }}
    >
      <SettingsInput aria-label={title} value={id} readOnly spellCheck={false} />
    </SettingsField>
  );
}
