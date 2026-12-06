import type { ComponentProps } from 'react';
import { Icon } from '../../../shared/ui-icons';

export function ColumnSplitButton({
  direction,
  separated,
  label,
  ...props
}: ComponentProps<'button'> & {
  direction: 'left' | 'right';
  separated: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      className="split-scroll-mode-toggle"
      aria-label={label}
      title={label}
      aria-pressed={separated}
      {...props}
    >
      <Icon name={direction === 'left' ? 'panel-right' : 'panel-left'} size={15} />
    </button>
  );
}
