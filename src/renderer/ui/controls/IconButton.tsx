import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconName } from '../../Icon';
import './icon-button.css';

/** A quiet icon action with a subtle hover border and a keyboard focus outline. */
export function IconButton({
  icon,
  label,
  hint,
  showLabel = false,
  collapseLabel = true,
  labelPriority,
  trailing,
  disabled,
  className = '',
  onClick,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & {
  icon: IconName;
  label: string;
  hint?: string;
  showLabel?: boolean;
  collapseLabel?: boolean;
  labelPriority?: number;
  trailing?: ReactNode;
}) {
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      className={`appdock-icon-button${showLabel ? ' appdock-icon-button-labeled' : ''} ${className}`}
      aria-label={label}
      title={hint ?? label}
      aria-disabled={disabled || undefined}
      onClick={(event) => {
        if (disabled) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      <Icon name={icon} size={16} />
      {showLabel && (
        <span
          className={`appdock-button-label${collapseLabel ? ' adaptive-toolbar-label' : ''}`}
          data-label-priority={labelPriority}
        >
          {label}
        </span>
      )}
      {trailing}
    </button>
  );
}
