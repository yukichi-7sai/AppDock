import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Icon, type IconName } from '../Icon';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';

export function SpacePaneToolbar({
  label,
  showHeading = false,
  children,
}: {
  label: string;
  showHeading?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="space-pane-toolbar navigation-heading media-section-heading"
      role="toolbar"
      aria-label={label}
      {...buttonGroupProps(showHeading ? 'grid' : 'horizontal')}
    >
      {showHeading && <strong>{label}</strong>}
      {children}
    </div>
  );
}

export function SpacePaneToolbarButton({
  icon,
  label,
  ...props
}: Pick<ComponentPropsWithoutRef<'button'>,
  'aria-disabled' | 'aria-keyshortcuts' | 'aria-pressed' | 'disabled' | 'onClick'> & {
  icon: IconName;
  label: string;
}) {
  return (
    <button type="button" className="media-icon-button" title={label} aria-label={label} {...props}>
      <Icon name={icon} size={16} />
    </button>
  );
}
