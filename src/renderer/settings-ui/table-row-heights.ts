/** Estimated heights plus measured deltas; no scan through all rows while scrolling. */
export class TableRowHeights {
  private tree: Float64Array;
  private measured = new Map<number, number>();
  count: number;
  estimate: number;
  constructor(count: number, estimate = 64) {
    this.count = count;
    this.estimate = estimate;
    this.tree = new Float64Array(count + 1);
  }
  offset(end: number) {
    let result = end * this.estimate;
    for (let i = end; i > 0; i -= i & -i) result += this.tree[i];
    return result;
  }
  measure(index: number, height: number) {
    if (index < 0 || index >= this.count || !Number.isFinite(height) || height <= 0) return false;
    const previous = this.measured.get(index) ?? this.estimate;
    if (Math.abs(previous - height) < 0.5) return false;
    this.measured.set(index, height);
    for (let i = index + 1; i <= this.count; i += i & -i) this.tree[i] += height - previous;
    return true;
  }
  rowAt(offset: number) {
    let low = 0,
      high = this.count;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.offset(middle + 1) <= offset) low = middle + 1;
      else high = middle;
    }
    return Math.min(low, Math.max(0, this.count - 1));
  }
}
