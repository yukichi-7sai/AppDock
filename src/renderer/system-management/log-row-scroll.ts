/** Reveal a clipped row within its own grid, taking sticky headings into account. */
export function revealLogRow(row: HTMLElement, viewport: HTMLElement, visibleTop: () => number) {
  const rect = row.getBoundingClientRect();
  const bottom = viewport.getBoundingClientRect().bottom;
  if (rect.top >= visibleTop() - 0.5 && rect.bottom <= bottom + 0.5) return;
  const options: ScrollIntoViewOptions & { container: 'nearest' } = {
    block: 'nearest',
    inline: 'nearest',
    container: 'nearest',
  };
  row.scrollIntoView(options);
  // The stacked filter bar takes up space even when the grid has no scroll padding.
  const top = visibleTop();
  const revealed = row.getBoundingClientRect();
  if (revealed.top < top - 0.5 && revealed.height <= bottom - top)
    viewport.scrollTop -= top - revealed.top;
}
