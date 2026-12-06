import type { ComponentProps } from 'react';
import { Icon, type IconName } from '../../Icon';
import { ActionButton } from '../controls/ActionButton';
import { AdaptiveToolbar, AdaptiveToolbarLabel } from './AdaptiveToolbar';

export function DetailToolbar(props: ComponentProps<typeof AdaptiveToolbar>) {
  return <AdaptiveToolbar role="toolbar" className="detail-toolbar" {...props} />;
}

export function DetailAction({
  icon,
  label,
  priority = 1,
  ...props
}: Omit<ComponentProps<typeof ActionButton>, 'icon' | 'children'> & {
  icon: IconName;
  label: string;
  priority?: number;
}) {
  return (
    <ActionButton icon aria-label={label} title={label} {...props}>
      <Icon name={icon} size={16} />
      <AdaptiveToolbarLabel priority={priority}>{label}</AdaptiveToolbarLabel>
    </ActionButton>
  );
}
