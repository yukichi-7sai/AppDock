// Accumulate small precision-wheel deltas, with one image at most per input event.
export function imageWheel(element: HTMLElement, move: (direction: -1 | 1) => void) {
  let accumulated = 0;
  const handle = (event: WheelEvent) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      event.buttons ||
      !event.deltaY ||
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.deltaY;
    if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
    const threshold = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 40 : 1;
    accumulated += delta;
    if (Math.abs(accumulated) >= threshold) {
      accumulated = 0;
      move(delta < 0 ? -1 : 1);
    }
  };
  element.addEventListener('wheel', handle, { passive: false });
  return () => element.removeEventListener('wheel', handle);
}
