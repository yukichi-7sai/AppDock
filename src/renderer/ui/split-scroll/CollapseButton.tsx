import type { MouseEventHandler } from 'react';
import { Icon } from '../../../shared/ui-icons';
import { useHostTranslation } from '../../HostTranslation';

export function CollapseButton({
  label,
  bodyId,
  minimized,
  disabled,
  onClick,
}: {
  label: string;
  bodyId: string;
  minimized: boolean;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  const { t } = useHostTranslation();
  const action = t(minimized ? 'navigation.expandBody' : 'navigation.collapseBody', {
    section: label,
  });
  return (
    <button
      type="button"
      className="split-scroll-mode-toggle split-scroll-collapse-toggle"
      aria-label={action}
      aria-expanded={!minimized}
      aria-controls={bodyId}
      title={action}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name="minus" size={15} />
    </button>
  );
}
