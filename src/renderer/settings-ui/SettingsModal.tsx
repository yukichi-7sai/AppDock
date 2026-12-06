import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { useHostTranslation } from '../HostTranslation';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { SettingsInputMode } from './SettingsInput';
import { SettingsHintIcon } from './SettingsHintIcon';
import { SettingsStatusProvider, SettingsStatusArea } from './SettingsStatus';
import { ActionButton } from '../ui/controls/ActionButton';
import { setOperationFeedbackReturnTarget } from '../operation-feedback/operation-feedback';
import { registerModalBackground } from './modal-background';
import { validateInputScope, presentInputIssue } from './input-validation';
import { OperationIssueError } from '../../shared/operation-issue';

/** Host pages can render a destination before the shell receives its navigation snapshot. */
export const DialogNavigationRequest = createContext<number | undefined>(undefined);

/** Shared settings modal: focus containment/return and IME-safe dismissal. */
export function SettingsModal({
  children,
  header,
  footer,
  error,
  errorTarget,
  message,
  errorAction,
  busy = false,
  bodyClassName = 'settings-dialog-body',
  className = '',
  labelledBy,
  onClose,
  onReady,
  onError,
  closeDisabled = false,
  closeOnBackdrop = false,
  initialFocus = '[data-initial-focus], .shortcut-capture',
  returnFocus: requestedReturnFocus,
  collapseStatusWhenEmpty = false,
  showMessages = false,
  statusDetailsAppearance,
  onKeyDown,
  resolveReturnFocus,
}: {
  children: ReactNode;
  header?: ReactNode;
  /** A renderer can place the shared status area beside its footer actions. */
  footer?: ReactNode | ((status: ReactNode) => ReactNode);
  error?: string;
  errorTarget?: string;
  message?: string;
  errorAction?: ReactNode;
  busy?: boolean;
  bodyClassName?: string;
  className?: string;
  labelledBy: string;
  onClose(): void;
  onReady?(ready: boolean): void;
  onError?(error: string): void;
  closeDisabled?: boolean;
  closeOnBackdrop?: boolean;
  initialFocus?: string;
  /** An opener captured before asynchronous preparation makes its page inert. */
  returnFocus?: HTMLElement | null;
  collapseStatusWhenEmpty?: boolean;
  showMessages?: boolean;
  statusDetailsAppearance?: 'text' | 'icon';
  onKeyDown?(event: KeyboardEvent<HTMLDialogElement>): void;
  /** Resolve a preview's latest item after dismissal has released its inert page. */
  resolveReturnFocus?(): HTMLElement | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const openingNavigation = useContext(DialogNavigationRequest);
  const composing = useRef<EventTarget | null>(null);
  const backdropPressed = useRef(false);
  const isBackdrop = (event: {
    target: EventTarget;
    currentTarget: HTMLDialogElement;
    clientX: number;
    clientY: number;
  }) => {
    if (event.target !== event.currentTarget) return false;
    const bounds = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < bounds.left ||
      event.clientX >= bounds.right ||
      event.clientY < bounds.top ||
      event.clientY >= bounds.bottom
    );
  };
  const callbacks = useRef({ onReady, onError, onClose, resolveReturnFocus, closeDisabled });
  callbacks.current = { onReady, onError, onClose, resolveReturnFocus, closeDisabled };
  const [returnFocus] = useState(() =>
    requestedReturnFocus !== undefined
      ? requestedReturnFocus
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null,
  );
  useLayoutEffect(() => {
    const element = dialog.current!;
    setOperationFeedbackReturnTarget(element, returnFocus);
    const page = document.querySelector('.shell > main');
    const ribbon = document.querySelector('.shell > .shell-ribbon-slot');
    const layout = () => {
      const rect = page?.getBoundingClientRect();
      const insets = rect
        ? [rect.top, window.innerWidth - rect.right, window.innerHeight - rect.bottom, rect.left]
        : [0, 0, 0, 0];
      for (const [i, side] of ['top', 'right', 'bottom', 'left'].entries())
        element.style.setProperty(`--dialog-page-${side}`, `${Math.max(0, insets[i])}px`);
      // The backdrop covers the host ribbon as well as the page.
      const backdropLeft =
        rect && ribbon ? Math.min(rect.left, ribbon.getBoundingClientRect().left) : insets[3];
      element.style.setProperty('--dialog-backdrop-left', `${Math.max(0, backdropLeft)}px`);
    };
    layout();
    const observer = new ResizeObserver(layout);
    if (page) observer.observe(page);
    if (ribbon) observer.observe(ribbon);
    window.addEventListener('resize', layout);
    const dismiss = (event: Event) => {
      if (
        openingNavigation !== undefined &&
        event instanceof CustomEvent &&
        typeof event.detail === 'number' &&
        event.detail <= openingNavigation
      ) return;
      if (!callbacks.current.closeDisabled) callbacks.current.onClose();
    };
    document.addEventListener('appdock:dialog-dismiss', dismiss);
    const initialControl = element.querySelector<HTMLElement>(initialFocus);
    if (initialControl) initialControl.autofocus = true;
    element.showModal();
    const releaseBackground = registerModalBackground(element);
    initialControl?.focus({ preventScroll: true });
    return () => {
      releaseBackground();
      observer.disconnect();
      window.removeEventListener('resize', layout);
      document.removeEventListener('appdock:dialog-dismiss', dismiss);
    };
  }, []);
  useEffect(() => {
    callbacks.current.onReady?.(true);
    return () => {
      callbacks.current.onReady?.(false);
      queueMicrotask(() => {
        const target = callbacks.current.resolveReturnFocus
          ? callbacks.current.resolveReturnFocus()
          : returnFocus;
        if (target?.isConnected) target.focus({ preventScroll: true });
        else
          document
            .querySelector<HTMLElement>('[data-dialog-focus-fallback]')
            ?.focus({ preventScroll: true });
      });
    };
  }, []);
  const status = (
    <SettingsStatusArea
      action={errorAction}
      collapseWhenEmpty={collapseStatusWhenEmpty}
      showMessages={showMessages}
      detailsAppearance={statusDetailsAppearance}
    />
  );
  return createPortal(
    <SettingsStatusProvider error={error} target={errorTarget} busy={busy} message={message}>
      <SettingsInputMode.Provider value="input">
        <dialog
          data-testid="settings-dialog"
          ref={dialog}
          className={`applet-shortcut-dialog settings-modal ${className}`}
          aria-labelledby={labelledBy}
          onPointerDown={(event) => {
            backdropPressed.current =
              closeOnBackdrop &&
              !closeDisabled &&
              event.isPrimary &&
              event.button === 0 &&
              isBackdrop(event);
          }}
          onPointerCancel={() => {
            backdropPressed.current = false;
          }}
          onClick={(event) => {
            const dismiss = backdropPressed.current && isBackdrop(event);
            backdropPressed.current = false;
            if (closeOnBackdrop && !closeDisabled && dismiss) onClose();
          }}
          onCancel={(event) => {
            event.preventDefault();
            if (!closeDisabled) onClose();
          }}
          onCompositionStartCapture={(event) => {
            composing.current = event.target;
          }}
          onCompositionEndCapture={() => {
            composing.current = null;
          }}
          onBlurCapture={(event) => {
            if (composing.current === event.target) composing.current = null;
          }}
          onKeyDownCapture={(event) => {
            if (
              event.defaultPrevented ||
              event.key !== 'Enter' ||
              !event.ctrlKey ||
              event.shiftKey ||
              event.altKey ||
              event.metaKey
            )
              return;
            const target = event.target;
            const modal = event.currentTarget;
            if (
              !(target instanceof HTMLElement) ||
              target.closest('dialog:modal') !== modal ||
              target.closest('[data-shortcut-recorder]')
            )
              return;
            const confirm = modal.querySelector<HTMLButtonElement>(
              'button[aria-keyshortcuts="Control+Enter"]',
            );
            if (!confirm) return;
            event.stopPropagation();
            if (
              composing.current === target ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            event.preventDefault();
            if (event.repeat || busy) return;
            // A pointer click commits blur-only inputs before the button's click handler runs.
            if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
              flushSync(() => target.blur());
              if (target.isConnected && modal.matches(':modal'))
                target.focus({ preventScroll: true });
            }
            if (document.activeElement?.closest('dialog:modal') === modal && !confirm.disabled)
              confirm.click();
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.defaultPrevented) return;
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
              if (event.key === 'Escape') event.preventDefault();
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              if (!closeDisabled) onClose();
            }
          }}
        >
          {header}
          <div className={bodyClassName} inert={busy || undefined} aria-busy={busy || undefined}>
            {children}
          </div>
          {typeof footer === 'function' ? (
            footer(status)
          ) : (
            <>
              {status}
              {footer}
            </>
          )}
        </dialog>
      </SettingsInputMode.Provider>
    </SettingsStatusProvider>,
    document.body,
  );
}

/** Async grouped changes remain local until the primary action succeeds. */
export function SettingsDialog({
  title,
  inline = false,
  externalPending = false,
  description,
  hint,
  children,
  onClose,
  onApply,
  applyLabel = 'OK',
  applyAppearance = 'primary',
  focusCancel = applyAppearance === 'destructive',
  valid = true,
  className = '',
  errorTarget,
  error: externalError,
  message,
  errorAction,
  cancelWhilePending = false,
  closeAfterApply = true,
  resetAction,
  secondaryAction,
  footerContent,
  collapseStatusWhenEmpty,
  returnFocus,
  resolveReturnFocus,
}: {
  title: string;
  inline?: boolean;
  externalPending?: boolean;
  description?: ReactNode;
  hint?: string;
  children:
    | ReactNode
    | ((
        ready: boolean,
        setError: (error: string) => void,
        state: { error: string; pending: boolean },
      ) => ReactNode);
  onClose(): void;
  onApply(): Promise<unknown>;
  applyLabel?: string;
  applyAppearance?: 'primary' | 'destructive';
  focusCancel?: boolean;
  valid?: boolean;
  className?: string;
  errorTarget?: string;
  error?: string;
  message?: string;
  errorAction?: ReactNode;
  cancelWhilePending?: boolean;
  closeAfterApply?: boolean;
  resetAction?: { label: string; onClick(): void };
  returnFocus?: HTMLElement | null;
  resolveReturnFocus?(): HTMLElement | null;
  secondaryAction?: {
    label: string;
    onClick(): void;
    disabled?: boolean;
    pending?: boolean;
  };
  footerContent?: ReactNode;
  collapseStatusWhenEmpty?: boolean;
}) {
  const { t } = useHostTranslation();
  const [id] = useState(() => `dialog-${crypto.randomUUID()}`);
  const [ready, setReady] = useState(inline),
    [applying, setPending] = useState(false),
    [error, setError] = useState('');
  const pending = applying || externalPending;
  const running = useRef(false);
  const mounted = useRef(true);
  const closed = useRef(false);
  const fields = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    mounted.current = true;
    closed.current = false;
    return () => {
      mounted.current = false;
      closed.current = true;
    };
  }, []);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  };
  const apply = async () => {
    if (running.current || closed.current || pending || !ready || !valid) return;
    if (!validateInputScope(fields.current)) return;
    running.current = true;
    setPending(true);
    setError('');
    try {
      await onApply();
      if (closeAfterApply && mounted.current && !closed.current) close();
    } catch (e) {
      if (!mounted.current || closed.current) return;
      // Release the pending fieldset/inert body before returning focus to a field.
      if (e instanceof OperationIssueError) flushSync(() => setPending(false));
      if (!(e instanceof OperationIssueError && presentInputIssue(fields.current, e.issue)))
        setError(e instanceof Error ? e.message : t('common.saveFailed'));
    } finally {
      running.current = false;
      if (mounted.current) setPending(false);
    }
  };
  const form = (
    <fieldset ref={fields} className="settings-dialog-fields" disabled={pending}>
      {typeof children === 'function' ? children(ready, setError, { error, pending }) : children}
    </fieldset>
  );
  useLayoutEffect(() => {
    if (inline)
      fields.current
        ?.querySelector<HTMLElement>('[data-initial-focus]')
        ?.focus({ preventScroll: true });
  }, [inline]);
  if (inline)
    return (
      <SettingsStatusProvider
        error={[error, externalError].filter(Boolean).join('\n')}
        target={title}
        busy={pending}
      >
        <SettingsInputMode.Provider value="input">
          <section
            className={'settings-inline-editor ' + className}
            data-testid="custom-command-panel"
            aria-label={title}
            onKeyDown={(event) => {
              if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229)
                return;
              if (event.ctrlKey && event.key === 'Enter') {
                event.preventDefault();
                const target = event.target;
                if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
                  flushSync(() => target.blur());
                void apply();
              } else if (event.key === 'Escape' && !pending) {
                event.preventDefault();
                event.stopPropagation();
                close();
              }
            }}
          >
            <DetailToolbar aria-label={title}>
              <DetailAction
                icon="check"
                label={applyLabel}
                appearance="filled"
                data-testid="settings-dialog-confirm"
                aria-keyshortcuts="Control+Enter"
                disabled={!valid}
                pending={pending}
                onClick={() => void apply()}
              />
              <DetailAction
                icon="close"
                label={t('common.cancel')}
                priority={2}
                data-testid="settings-dialog-cancel"
                disabled={pending}
                onClick={close}
              />
            </DetailToolbar>
            <SettingsStatusArea collapseWhenEmpty showMessages />
            {form}
          </section>
        </SettingsInputMode.Provider>
      </SettingsStatusProvider>
    );
  return (
    <SettingsModal
      returnFocus={returnFocus}
      resolveReturnFocus={resolveReturnFocus}
      collapseStatusWhenEmpty={collapseStatusWhenEmpty}
      className={`settings-group-dialog ${className}`}
      labelledBy={id}
      onClose={close}
      onReady={setReady}
      onError={setError}
      closeDisabled={pending && !cancelWhilePending}
      error={[error, externalError].filter(Boolean).join('\n')}
      errorTarget={errorTarget}
      message={message}
      errorAction={errorAction}
      busy={pending}
      header={
        <header>
          <div>
            <div className="settings-title-with-hint">
              <h2 id={id}>{title}</h2>
              <SettingsHintIcon title={title} hint={hint} />
            </div>
            {description && <p>{description}</p>}
          </div>
          <button
            className="shortcut-dialog-close"
            aria-label={t('common.closeDialog')}
            disabled={pending && !cancelWhilePending}
            onClick={close}
          >
            ×
          </button>
        </header>
      }
      footer={
        <footer {...buttonGroupProps()}>
          {footerContent}
          {secondaryAction && (
            <ActionButton
              data-testid="settings-dialog-secondary"
              disabled={!ready || pending || secondaryAction.disabled}
              pending={secondaryAction.pending}
              onClick={secondaryAction.onClick}
            >
              {secondaryAction.label}
            </ActionButton>
          )}
          {resetAction && (
            <ActionButton
              data-testid="settings-dialog-reset"
              disabled={!ready || pending}
              onClick={resetAction.onClick}
            >
              {resetAction.label}
            </ActionButton>
          )}
          <div>
            <ActionButton
              data-testid="settings-dialog-cancel"
              pendingIndicator="center"
              data-initial-focus={focusCancel || undefined}
              disabled={pending && !cancelWhilePending}
              onClick={close}
            >
              {t('common.cancel')}
            </ActionButton>
            <ActionButton
              data-testid="settings-dialog-confirm"
              aria-keyshortcuts="Control+Enter"
              className={applyAppearance === 'primary' ? 'primary' : undefined}
              appearance={applyAppearance === 'destructive' ? 'destructive' : undefined}
              disabled={!ready || !valid}
              pending={pending}
              onClick={() => void apply()}
            >
              {applyLabel}
            </ActionButton>
          </div>
        </footer>
      }
    >
      {form}
    </SettingsModal>
  );
}
