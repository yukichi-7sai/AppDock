import { useId, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from '../controls/IconButton';
import { ActionButton } from '../controls/ActionButton';
import { openHintPopover } from '../popover/hint-popover';
import { useHostTranslation } from '../../HostTranslation';
import './page-notice.css';

export type PageNoticeRequest = { message: string; anchor: HTMLElement | null };

/** A reserved toolbar slot keeps persistent problems discoverable without moving content. */
export function PageNotice({
  request,
  status,
  refresh,
  busy,
  label,
  refreshLabel,
  messageId,
}: {
  request?: PageNoticeRequest;
  status: string;
  refresh?(): void;
  busy: boolean;
  label: string;
  refreshLabel: string;
  messageId?: string;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const trigger = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [operation, setOperation] = useState(false);
  const message = operation ? request?.message : status || request?.message;
  useLayoutEffect(() => {
    setOperation(!!request);
    setOpen(!!request);
  }, [request]);
  useLayoutEffect(() => {
    if (!message) setOpen(false);
  }, [message]);
  useLayoutEffect(() => {
    const element = popup.current;
    const button = trigger.current?.querySelector('button');
    if (!open || !message || !element || !button) return;
    const source = operation && request?.anchor?.isConnected ? request.anchor : button;
    return openHintPopover(
      source,
      element,
      () => setOpen(false),
      () => source.focus({ preventScroll: true }),
    );
  }, [open, message, request, operation]);
  return (
    <span ref={trigger} className="page-notice-slot" data-active={!!(status || request)}>
      <IconButton
        icon="info"
        label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOperation(false);
          setOpen(!open);
        }}
      />
      <div
        ref={popup}
        id={id}
        popover="manual"
        className="page-notice-popover"
        role="region"
        aria-label={label}
      >
        <div id={messageId} className="page-notice-message" role="status">
          {message}
        </div>
        <div className="page-notice-actions">
          {!operation && !!status && refresh && (
            <ActionButton disabled={busy} onClick={refresh}>
              {refreshLabel}
            </ActionButton>
          )}
          <IconButton
            icon="close"
            label={t('common.close')}
            onClick={() => {
              const restore = popup.current?.contains(document.activeElement);
              setOpen(false);
              if (restore)
                (operation && request?.anchor?.isConnected
                  ? request.anchor
                  : trigger.current?.querySelector('button')
                )?.focus({ preventScroll: true });
            }}
          />
        </div>
      </div>
    </span>
  );
}
