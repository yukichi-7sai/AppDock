import { useHostTranslation } from '../HostTranslation';
import type { SettingsStorageBadgeScope } from '../../shared/settings-page';

const labels = {
  shared: 'settings.storage.shared',
  device: 'settings.storage.deviceOnly',
  local: 'settings.storage.localAppData',
} as const;

export function SettingsStorageBadge({
  scope,
  testId,
}: {
  scope: SettingsStorageBadgeScope;
  testId?: string;
}) {
  const { t } = useHostTranslation();
  return (
    <span className="settings-badge settings-storage-badge" data-testid={testId}>
      {t(labels[scope])}
    </span>
  );
}
