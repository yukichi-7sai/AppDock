const adjustedTop = new WeakMap<Element, number>();

function finishAdjustment(event: Event) {
  const target = event.currentTarget;
  const element = target instanceof Document ? target.scrollingElement : target;
  if (element instanceof Element) adjustedTop.delete(element);
}

/** Keep the originating layout write identifiable until its native scroll event is delivered. */
export function adjustScrollTop(element: Element, delta: number) {
  if (!delta) return;
  const before = element.scrollTop;
  element.scrollTop += delta;
  if (element.scrollTop === before) return;
  adjustedTop.set(element, element.scrollTop);
  const target =
    element === element.ownerDocument.scrollingElement ? element.ownerDocument : element;
  target.addEventListener('scroll', finishAdjustment, { once: true });
}

export function isLayoutScroll(element: Element) {
  return adjustedTop.get(element) === element.scrollTop;
}
