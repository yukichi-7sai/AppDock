import type { GalleryItem } from '../../../shared/image-gallery';

type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** Uniform cards. CSS owns the responsive column tracks and the first card measures a row. */
export class VirtualGalleryGrid {
  private items: GalleryItem[] = [];
  private indices = new Map<string, number>();
  private columns: { left: number; right: number }[] = [];
  private rowHeight = 0;
  private stride = 1;
  private excessHeight = 0;
  private shift = 0;

  constructor(
    private container: HTMLElement,
    private scroll: HTMLElement,
    private viewport: () => Pick<DOMRect, 'top' | 'bottom'>,
  ) {}

  setItems(items: GalleryItem[]) {
    if (items === this.items) return;
    this.items = items;
    this.indices.clear();
    items.forEach((item, index) => this.indices.set(item.id, index));
  }

  indexOf = (id: string) => this.indices.get(id) ?? -1;

  measure(first?: HTMLElement) {
    if (!first) {
      this.container.style.removeProperty('height');
      this.columns = [];
      this.excessHeight = 0;
      this.shift = 0;
      return;
    }
    const style = getComputedStyle(this.container);
    const widths = style.gridTemplateColumns.split(' ').map(parseFloat);
    const height = parseFloat(getComputedStyle(first).height);
    if (!height || !widths.every((width) => width > 0)) {
      this.columns = [];
      return;
    }
    let left = 0;
    const gap = parseFloat(style.columnGap) || 0;
    this.columns = widths.map((width) => {
      const column = { left, right: left + width };
      left = column.right + gap;
      return column;
    });
    this.rowHeight = height;
    this.stride = height + (parseFloat(style.rowGap) || 0);
    const rows = Math.ceil(this.items.length / this.columns.length);
    const logicalHeight = (rows - 1) * this.stride + height;
    this.container.style.height = `${logicalHeight}px`;
    // Chromium clamps very tall layout boxes. Map the native scrollbar onto the full file list.
    const difference = logicalHeight - this.container.getBoundingClientRect().height;
    this.excessHeight = difference > 1 ? difference : 0;
  }

  private extraPerPixel() {
    if (!this.excessHeight) return 0;
    return this.excessHeight / Math.max(1, this.scroll.scrollHeight - this.scroll.clientHeight);
  }

  logicalScrollTop = () => this.scroll.scrollTop * (1 + this.extraPerPixel());

  reveal = (id: string) => {
    const index = this.indexOf(id);
    if (index < 0 || !this.columns.length) return;
    const scale = this.extraPerPixel();
    const viewport = this.viewport();
    const top =
      this.container.getBoundingClientRect().top +
      Math.floor(index / this.columns.length) * this.stride -
      this.scroll.scrollTop * scale;
    const bottom = top + this.rowHeight;
    if (top < viewport.top || this.rowHeight > viewport.bottom - viewport.top)
      this.scroll.scrollTop += (top - viewport.top) / (1 + scale);
    else if (bottom > viewport.bottom)
      this.scroll.scrollTop += (bottom - viewport.bottom) / (1 + scale);
  };

  position(node: HTMLElement, index: number) {
    const count = this.columns.length || 1;
    const column = (index % count) + 1;
    node.style.gridColumn = `${column} / ${column + 1}`;
    node.style.top = `${Math.floor(index / count) * this.stride - this.shift}px`;
  }

  window(pinned: (string | undefined)[]): GalleryItem[] {
    if (!this.items.length) return [];
    // Keep the measuring card and focus targets even across a scrollbar jump.
    const indices = new Set([0]);
    for (const id of pinned) {
      const index = id === undefined ? undefined : this.indices.get(id);
      if (index !== undefined) indices.add(index);
    }
    this.shift = this.scroll.scrollTop * this.extraPerPixel();
    const top = this.container.getBoundingClientRect().top - this.shift;
    const viewport = this.viewport();
    const count = this.columns.length;
    const start = Math.max(0, Math.floor((viewport.top - top) / this.stride) - 1) * count;
    const end = Math.min(
      this.items.length,
      (Math.ceil((viewport.bottom - top) / this.stride) + 1) * count,
    );
    for (let index = start; index < end; index++) indices.add(index);
    return [...indices].sort((a, b) => a - b).map((index) => this.items[index]);
  }

  verticalTarget = (index: number, direction: -1 | 1, page: boolean) => {
    const count = this.columns.length || 1;
    const viewport = this.viewport();
    const rows = page
      ? Math.max(1, Math.round((viewport.bottom - viewport.top - this.rowHeight) / this.stride))
      : 1;
    const last = this.items.length - 1;
    const row = Math.max(
      0,
      Math.min(Math.floor(last / count), Math.floor(index / count) + direction * rows),
    );
    return Math.min(last, row * count + (index % count));
  };

  rangeItems = (bounds: Bounds) => {
    if (!this.columns.length) return [];
    const origin = this.container.getBoundingClientRect();
    const top = origin.top - this.scroll.scrollTop * this.extraPerPixel();
    const first = Math.max(0, Math.floor((bounds.top - top - this.rowHeight) / this.stride) + 1);
    const end = Math.min(
      Math.ceil(this.items.length / this.columns.length),
      Math.ceil((bounds.bottom - top) / this.stride),
    );
    const columns = this.columns.flatMap((column, index) =>
      origin.left + column.right > bounds.left && origin.left + column.left < bounds.right
        ? [index]
        : [],
    );
    const keys: string[] = [];
    if (!columns.length) return keys;
    for (let row = first; row < end; row++) {
      for (const column of columns) {
        const item = this.items[row * this.columns.length + column];
        if (item && item.selectable !== false) keys.push(item.id);
      }
    }
    return keys;
  };
}
