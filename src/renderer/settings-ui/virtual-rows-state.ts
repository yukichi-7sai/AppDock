export type VirtualAnchor =
  | { key: string; delta: number }
  | { key: string; align: 'start' | 'center' };

/** Start the virtual window around an initial target row to avoid measuring unrelated top rows first. */
export function initialVirtualRange(
  count: number,
  anchorIndex: number | undefined,
  windowSize = 40,
): { start: number; end: number } {
  if (anchorIndex === undefined || anchorIndex < 0 || anchorIndex >= count) {
    return { start: 0, end: windowSize };
  }
  const start = Math.max(0, anchorIndex - Math.floor(windowSize * 0.375));
  return { start, end: Math.min(count, start + windowSize) };
}

/** Compute the scrollTop delta needed to position an anchored row, accounting for sticky headers. */
export function virtualAnchorAdjustment({
  anchor,
  viewportTop,
  viewportHeight,
  stickyInset,
  rowTop,
  rowHeight,
  estimatedTop,
}: {
  anchor: VirtualAnchor;
  viewportTop: number;
  viewportHeight: number;
  stickyInset: number;
  rowTop?: number;
  rowHeight: number;
  estimatedTop: number;
}): number {
  const visibleHeight = Math.max(0, viewportHeight - stickyInset);
  const desiredTop =
    'delta' in anchor
      ? viewportTop - anchor.delta
      : anchor.align === 'center'
        ? viewportTop + stickyInset + Math.max(0, (visibleHeight - rowHeight) / 2)
        : viewportTop + stickyInset;
  return (rowTop ?? estimatedTop) - desiredTop;
}

/** Remove cached heights for keys no longer present in the current row set. */
export function pruneRowHeights(
  heights: Map<string, number>,
  positions: ReadonlyMap<string, number>,
): number {
  let removed = 0;
  for (const key of heights.keys()) {
    if (!positions.has(key)) {
      heights.delete(key);
      removed++;
    }
  }
  return removed;
}

/** Incrementally diff observed row elements instead of disconnecting and re-observing all rows. */
export function syncObservedElements<T>(
  observed: Set<T>,
  current: Iterable<T>,
  observer: { observe(element: T): void; unobserve(element: T): void },
): { added: number; removed: number } {
  const live = new Set(current);
  let removed = 0;
  let added = 0;
  for (const element of observed) {
    if (!live.has(element)) {
      observer.unobserve(element);
      observed.delete(element);
      removed++;
    }
  }
  for (const element of live) {
    if (!observed.has(element)) {
      observer.observe(element);
      observed.add(element);
      added++;
    }
  }
  return { added, removed };
}
