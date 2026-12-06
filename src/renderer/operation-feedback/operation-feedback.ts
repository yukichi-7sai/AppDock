import { trackPopoverPosition } from '../ui/popover/position';
import type { OperationFeedback } from '../../shared/operation-feedback';
import './operation-feedback.css';

const dialogReturns = new WeakMap<HTMLElement, HTMLElement | null>();
/** Remember the opener before a modal makes its page inert. Weak ownership needs no timer. */
export function setOperationFeedbackReturnTarget(dialog: HTMLElement, target: HTMLElement | null) {
  dialogReturns.set(dialog, target);
}
export interface OperationFeedbackScope {
  element: HTMLElement;
  key: string | number;
}
export interface OperationFeedbackTarget {
  anchor?: HTMLElement | null;
  returnTarget?: HTMLElement | null;
}

/** A single passive top-layer result surface, usable from React and DOM-owned controls. */
export function createOperationFeedback(owner: () => OperationFeedbackScope | undefined) {
  const popup = document.createElement('div');
  popup.className = 'operation-feedback';
  popup.popover = 'manual';
  popup.setAttribute('role', 'status');
  popup.setAttribute('aria-live', 'polite');
  popup.setAttribute('aria-atomic', 'true');
  const mark = document.createElement('span');
  mark.className = 'operation-feedback-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = '✓';
  const text = document.createElement('span');
  text.className = 'operation-feedback-message';
  popup.append(mark, text);
  let cleanup: (() => void) | undefined;
  let frame: number | undefined;
  let disposed = false;
  const close = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    cleanup?.();
    cleanup = undefined;
    if (popup.isConnected && popup.matches(':popover-open')) popup.hidePopover();
    popup.remove();
  };
  const visible = (element: HTMLElement | null | undefined): element is HTMLElement =>
    !!element?.isConnected &&
    element.getClientRects().length > 0 &&
    !element.closest('[hidden], [inert]');
  const topDialog = () =>
    Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal')).at(-1);

  const capture = (target: OperationFeedbackTarget = {}) => {
    const scope = owner();
    const anchor =
      target.anchor === undefined
        ? document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
        : target.anchor;
    const dialog = anchor?.closest<HTMLDialogElement>('dialog[open]') ?? topDialog();
    const candidates: HTMLElement[] = [];
    if (anchor && anchor !== document.body && anchor !== document.documentElement)
      candidates.push(anchor);
    if (target.returnTarget) candidates.push(target.returnTarget);
    let current: HTMLElement | null | undefined = dialog;
    while (current) {
      const opener = dialogReturns.get(current);
      if (!opener || candidates.includes(opener)) break;
      candidates.push(opener);
      current = opener.closest('dialog[open]');
    }
    const live = () => {
      const next = owner();
      return (
        !disposed &&
        !!scope &&
        next?.element === scope.element &&
        next.key === scope.key &&
        visible(scope.element)
      );
    };
    return (feedback?: OperationFeedback) => {
      if (!feedback?.message || !live()) return;
      close();
      // Let the successful action close its dialog and restore its opener first.
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (!live()) return;
        const modal = topDialog();
        const matchesModal = (element: HTMLElement) =>
          (element.closest('dialog:modal') ?? undefined) === modal;
        let source = candidates.find((element) => visible(element) && matchesModal(element));
        if (!source && modal === dialog && visible(dialog)) source = dialog;
        if (!source && !modal && !candidates.length) source = scope!.element;
        if (!source) return; // An unrelated modal must not receive another operation's result.
        const boundary = modal ?? scope!.element;
        boundary.append(popup);
        text.textContent = feedback.message;
        popup.showPopover();
        const position = trackPopoverPosition(source, popup, {
          boundary,
          gap: 6,
          onUnavailable: close,
        });
        if (!position.active || !popup.isConnected) {
          position.dispose();
          return;
        }
        // Short receipts let the next click through. Only overflowing text needs a scroll target.
        const updateScrollable = () => {
          popup.dataset.scrollable = String(popup.scrollHeight > popup.clientHeight);
        };
        updateScrollable();
        const size = new ResizeObserver(updateScrollable);
        size.observe(popup);
        const outside = (event: Event) => {
          if (!popup.contains(event.target as Node)) close();
        };
        const key = (event: KeyboardEvent) => {
          if (
            !event.isComposing &&
            event.keyCode !== 229 &&
            !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)
          )
            close();
          // Do not consume Escape/Enter or alter the dialog's keyboard handling.
        };
        const observer = new MutationObserver(() => {
          if (!live() || !visible(source) || topDialog() !== modal) close();
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: [
            'open',
            'hidden',
            'inert',
            'data-operation-feedback-scope',
            'data-route',
          ],
        });
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', key, true);
        window.addEventListener('scroll', outside, true);
        window.addEventListener('blur', close);
        document.addEventListener('appdock:dialog-dismiss', close);
        cleanup = () => {
          observer.disconnect();
          size.disconnect();
          position.dispose();
          document.removeEventListener('pointerdown', outside, true);
          document.removeEventListener('keydown', key, true);
          window.removeEventListener('scroll', outside, true);
          window.removeEventListener('blur', close);
          document.removeEventListener('appdock:dialog-dismiss', close);
        };
      });
    };
  };
  return {
    capture,
    close,
    dispose() {
      disposed = true;
      close();
    },
  };
}
