import { dismissOnPopoverScroll } from './popover-scroll';
import { trackPopoverPosition } from './position';

/** Shared placement and dismissal for React hints and DOM-owned gallery labels. */
export function openHintPopover(
  anchor: HTMLElement,
  popup: HTMLElement,
  close: () => void,
  restoreFocus: () => void = () => anchor.focus({ preventScroll: true }),
) {
  popup.showPopover();
  const position = trackPopoverPosition(anchor, popup, {
    gap: 6,
    constrainToSide: true,
    onUnavailable: close,
  });
  if (!position.active) {
    if (popup.isConnected && popup.matches(':popover-open')) popup.hidePopover();
    return () => {};
  }
  const outside = (event: PointerEvent) => {
    if (!anchor.contains(event.target as Node) && !popup.contains(event.target as Node)) close();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    const restore = popup.contains(document.activeElement);
    close();
    if (restore) restoreFocus();
  };
  const scroll = dismissOnPopoverScroll(anchor, popup, close);
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape, true);
  window.addEventListener('scroll', scroll, true);
  window.addEventListener('resize', close);
  return () => {
    position.dispose();
    if (popup.isConnected && popup.matches(':popover-open')) popup.hidePopover();
    document.removeEventListener('pointerdown', outside);
    document.removeEventListener('keydown', escape, true);
    window.removeEventListener('scroll', scroll, true);
    window.removeEventListener('resize', close);
  };
}
