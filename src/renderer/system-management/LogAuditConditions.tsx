import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { trackPopoverPosition } from '../ui/popover/position';

export function LogAuditConditions({
  interactive,
  children,
}: {
  interactive: boolean;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const label = t('management.auditFilters');
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current!;
    const close = () => {
      if (panel.matches(':popover-open')) panel.hidePopover();
    };
    if (!interactive) {
      close();
      return;
    }
    const position = trackPopoverPosition(trigger.current!, panel, { onUnavailable: close });
    if (position.active) panel.querySelector('input')?.focus();
    return () => position.dispose();
  }, [open, interactive]);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Icon name="filter" size={15} />
        {label}
      </button>
      <div
        ref={popup}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229)
            return;
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.hidePopover();
          trigger.current?.focus({ preventScroll: true });
        }}
        className="log-audit-conditions"
        onToggle={(event) => setOpen(event.currentTarget.matches(':popover-open'))}
      >
        {children}
      </div>
    </>
  );
}
