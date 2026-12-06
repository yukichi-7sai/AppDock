import type { ComponentPropsWithRef } from 'react';
import './action-button.css';

/** Keep the action label and width stable while work is pending. */
export function ActionButton({
  pending,
  pendingIndicator,
  disabled,
  children,
  icon = false,
  appearance,
  className = '',
  ...props
}: ComponentPropsWithRef<'button'> & {
  pending?: boolean;
  pendingIndicator?: 'center';
  icon?: boolean;
  appearance?: 'standard' | 'filled' | 'destructive';
}) {
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      className={`ui-action-button ${className}`}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      data-pending-indicator={pendingIndicator}
      data-icon={icon}
      data-appearance={appearance}
    >
      <span className="ui-action-button-spinner" aria-hidden="true" data-pending={!!pending} />
      <span className="ui-action-button-label">{children}</span>
    </button>
  );
}
