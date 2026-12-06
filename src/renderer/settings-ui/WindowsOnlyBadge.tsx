import { platformRestriction, type DesktopPlatform } from '../../shared/platform-support';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDescriptionIcon } from './SettingsHintIcon';
import './windows-only-badge.css';

export function WindowsOnlyBadge({ platforms }: { platforms?: readonly DesktopPlatform[] }) {
  const { t } = useHostTranslation();
  if (platforms?.length !== 1 || platforms[0] !== 'win32') return null;
  const label = platformRestriction(platforms, t);
  return (
    <span className="status-help-icon windows-only-badge">
      <SettingsDescriptionIcon title={label} description={label} textMode="literal" icon="windows" />
    </span>
  );
}
