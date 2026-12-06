import { SettingsActions } from './SettingsSections';

/** Status labels share the first input row's height, including when they wrap. */
export function SettingsStatusLabels({ labels }: { labels: string[] }) {
  return (
    <SettingsActions>
      {labels.map((label, index) => (
        <span className="settings-status-label" key={index}>
          <span className="settings-badge">{label}</span>
        </span>
      ))}
    </SettingsActions>
  );
}
