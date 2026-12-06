import { createPortal } from 'react-dom';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ProviderAction, ProviderToolbarWarning } from '../../shared/providers';
import { Icon } from '../Icon';
import { trackPopoverPosition } from '../ui/popover/position';
import { AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import './provider-warning.css';

export function ProviderWarningButton({
  adaptive,
  item,
  disabled,
  run,
}: {
  adaptive: boolean;
  item: ProviderToolbarWarning;
  disabled: boolean;
  run(action: ProviderAction): void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current!;
    const position = trackPopoverPosition(trigger.current!, panel, {
      constrainToSide: true,
      onUnavailable: () => {
        if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
      },
    });
    return () => position.dispose();
  }, [open]);
  useLayoutEffect(() => {
    const button = trigger.current!;
    const panel = popup.current!;
    const page = button.closest('.settings-page-layout');
    return () => {
      // Retrying can remove the warning itself. Keep keyboard navigation on this tab.
      if (document.activeElement !== button && !panel.contains(document.activeElement)) return;
      queueMicrotask(() => {
        if (document.activeElement === document.body)
          page
            ?.querySelector<HTMLElement>('.settings-page-tools button[aria-pressed="true"]')
            ?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="settings-file-button provider-warning-trigger"
        aria-label={item.title}
        title={item.title}
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Icon name="warning" size={16} />
        {adaptive ? (
          <AdaptiveToolbarLabel priority={2}>{item.title}</AdaptiveToolbarLabel>
        ) : (
          item.title
        )}
      </button>
      <span className="sr-only" role="alert">
        {item.title}
      </span>
      {/* Focusing a control in the popup must not scroll the adaptive toolbar underneath it. */}
      {createPortal(
        <span
          ref={popup}
          id={id}
          popover="auto"
          role="dialog"
          aria-label={item.title}
          aria-describedby={id + '-detail'}
          tabIndex={-1}
          data-button-group-ignore
          className="provider-warning-popover"
          onToggle={(event) => {
            const visible = event.currentTarget.matches(':popover-open');
            setOpen(visible);
            if (visible) event.currentTarget.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <span id={id + '-detail'}>{item.warning}</span>
          <button
            type="button"
            className="settings-file-button"
            disabled={disabled || item.action.disabled}
            onClick={() => {
              popup.current?.focus({ preventScroll: true });
              run(item.action);
            }}
          >
            {item.action.title}
          </button>
        </span>,
        document.body,
      )}
    </>
  );
}
