/** Find the logical line at a vertical offset, including its wrapped continuations. */
export function lineAtOffset(count: number, top: (index: number) => number, offset: number) {
  let low = 0;
  let high = count;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (top(mid) <= offset) low = mid;
    else high = mid;
  }
  return low;
}
