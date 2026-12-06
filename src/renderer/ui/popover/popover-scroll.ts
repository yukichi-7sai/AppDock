import { isLayoutScroll } from '../scroll-adjustment';

const position = (el: Element) => ({
  top: el.scrollTop,
  left: el.scrollLeft,
  maxTop: el.scrollHeight - el.clientHeight,
});

/** Ignore scroll events already queued by focusing an offscreen trigger. */
export function dismissOnPopoverScroll(
  anchor: HTMLElement,
  popup: HTMLElement,
  dismiss: () => void,
  reposition?: () => void,
) {
  const positions = new Map<Element, ReturnType<typeof position>>();
  for (let element: Element | null = anchor.parentElement; element; element = element.parentElement)
    positions.set(element, position(element));
  return (event: Event) => {
    if (popup.contains(event.target as Node)) return;
    const element =
      event.target instanceof Document
        ? event.target.scrollingElement
        : event.target instanceof Element
          ? event.target
          : null;
    const before = element && positions.get(element);
    if (element && before && element.scrollLeft === before.left) {
      const now = position(element);
      if (now.top === before.top) return;
      // A shorter virtual table can clamp the native offset to its new end before measurement finishes.
      const clamped =
        now.maxTop < before.maxTop &&
        before.top >= now.maxTop - 1 &&
        Math.abs(now.maxTop - now.top) <= 1;
      if (reposition && (isLayoutScroll(element) || clamped)) {
        positions.set(element, now);
        reposition();
        return;
      }
    }
    dismiss();
  };
}
