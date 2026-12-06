import { hostText } from '../../shared/i18n';
import { Icon } from '../../shared/ui-icons';
import './dismiss.css';

export function NotificationDismissButton({
  title,
  disabled,
  acknowledge,
  onClick,
}: {
  title: string;
  disabled: boolean;
  acknowledge?: boolean;
  onClick(): void;
}) {
  const label = hostText(acknowledge ? 'notifications.acknowledgeTitle' : 'notifications.dismissTitle', { title });
  return (
    <button
      type="button"
      className="notification-dismiss"
      data-testid="notification-dismiss"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="close" size={18} />
    </button>
  );
}
