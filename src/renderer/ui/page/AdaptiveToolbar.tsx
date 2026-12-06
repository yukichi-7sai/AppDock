import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { buttonGroupProps, onButtonGroupKeyDown } from '../item-navigation/ButtonGroupNavigation';
import { useAdaptiveToolbarLabels } from './useAdaptiveToolbarLabels';
import './adaptive-toolbar.css';

/** One width budget for both sides; preserve the host's native Tab and arrow-key contracts. */
export function AdaptiveToolbar({
  children,
  end,
  className = '',
  onKeyDown,
  ...props
}: ComponentPropsWithoutRef<'div'> & { end?: ReactNode }) {
  const adaptive = useAdaptiveToolbarLabels();
  return (
    <div
      {...props}
      {...adaptive}
      {...buttonGroupProps('horizontal')}
      role={props.role ?? 'group'}
      className={`adaptive-toolbar ${className}`}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        onButtonGroupKeyDown(event);
      }}
    >
      <div className="adaptive-toolbar-track">
        <div className="adaptive-toolbar-side">{children}</div>
        {end != null && <div className="adaptive-toolbar-side adaptive-toolbar-end">{end}</div>}
      </div>
    </div>
  );
}

export function AdaptiveToolbarGroup({
  className = '',
  labelPriority,
  ...props
}: ComponentPropsWithoutRef<'div'> & { labelPriority?: number }) {
  return (
    <div
      {...props}
      role="group"
      data-label-priority={labelPriority}
      className={`adaptive-toolbar-group ${className}`}
    />
  );
}

/** Only this text collapses; icons, badges and accessible button names remain available. */
export function AdaptiveToolbarLabel({
  children,
  priority,
}: {
  children: ReactNode;
  priority?: number;
}) {
  return (
    <span className="adaptive-toolbar-label" data-label-priority={priority}>
      {children}
    </span>
  );
}
