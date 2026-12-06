export interface NavigationItem {
  id: string;
  /** Optional ancestor used when a visible descendant disappears. */
  parentId?: string;
}

export type ItemActivationModifiers = Pick<
  KeyboardEvent,
  'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'
>;

export interface ItemNavigationOptions<T extends NavigationItem> {
  items: readonly T[];
  selectedId?: string;
  enabled?: boolean;
  /** Temporarily block interaction while a modal/busy owner retains the return target. */
  suspended?: boolean;
  layout?: 'list' | 'grid';
  onActivate?(item: T, modifiers: ItemActivationModifiers): void;
  /** Only keyboard navigation follows selection; Tab, restoration and activation stay separate. */
  onNavigate?(item: T, modifiers: ItemActivationModifiers & { key?: string }, from?: T): void;
  onHorizontalMove?(item: T, direction: 'left' | 'right'): string | undefined;
  /** Keep a native primary control, such as a checkbox, as the focus target. */
  focusTarget?(item: T, row: HTMLElement): HTMLElement;
  /** While filtering, park focus on the region if its row disappears. Enter results on a matching row. */
  filterMatch?(item: T): boolean;
  viewport?(): { top: number; bottom: number };
  reveal?(item: T, row: HTMLElement): void;
  /** Mount a logical item before focusing it in a virtualized view. */
  ensureRendered?(item: T): void;
  indexOf?(id: string): number;
  gridTarget?(index: number, direction: -1 | 1, page: boolean): number;
  pageTarget?(item: T, direction: -1 | 1): string | undefined;
  /** The owner may request another page; loading never moves focus by itself. */
  onForwardBoundary?(): void;
}

type KeyEvent = Pick<
  KeyboardEvent,
  | 'key'
  | 'keyCode'
  | 'target'
  | 'defaultPrevented'
  | 'repeat'
  | 'altKey'
  | 'ctrlKey'
  | 'metaKey'
  | 'shiftKey'
  | 'preventDefault'
  | 'stopPropagation'
>;

function pageHeight(row: HTMLElement) {
  for (let parent = row.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent.clientHeight;
  }
  return document.documentElement.clientHeight;
}

/** Rendering-independent focus/navigation shared by React and directly mounted DOM views. */
export class ItemNavigation<T extends NavigationItem> {
  private options: ItemNavigationOptions<T> = { items: [] };
  private rows = new Map<string, HTMLElement>();
  private cachedItemsRef?: readonly T[];
  private cachedIds = new Set<string>();
  private focusedId?: string;
  private lastFocused: HTMLElement | null = null;
  private focusWithin = false;
  private current = false;
  private pendingMove?: { id: string; focus: boolean; scroll: boolean; origin: Element | null };

  private getItemIds(items: readonly T[]): ReadonlySet<string> {
    if (items !== this.cachedItemsRef) {
      this.cachedItemsRef = items;
      this.cachedIds = new Set(items.map((item) => item.id));
    }
    return this.cachedIds;
  }

  get commandItem(): T | undefined {
    return this.current && this.focusedId !== undefined
      ? this.options.items[this.indexOf(this.focusedId)]
      : undefined;
  }
  private indexOf(id: string) {
    return this.options.indexOf?.(id) ?? this.options.items.findIndex((item) => item.id === id);
  }
  focusBackground = () => {
    if (this.options.enabled === false || this.options.suspended) return;
    const previous = this.commandItem;
    const item = previous ?? this.options.items[0];
    if (item) {
      // Re-enter the item without activating it or following keyboard selection.
      this.focusItem(item.id, previous === undefined);
      return;
    }
    this.current = false;
    this.lastFocused = this.root();
    this.focusWithin = true;
    this.root()?.focus({ preventScroll: true });
    this.changed();
  };

  constructor(
    private root: () => HTMLElement | null,
    private changed: () => void,
  ) {}
  get activeId() {
    return this.focusedId;
  }

  /** Pure projection for a React render before its DOM commit. */
  resolveActiveId(next: ItemNavigationOptions<T>): string | undefined {
    if (this.focusedId !== undefined && next.indexOf && next.indexOf(this.focusedId) >= 0)
      return this.focusedId;
    const ids = this.getItemIds(next.items);
    let id = this.focusedId;
    if (id !== undefined && ids.has(id)) return id;
    if (id !== undefined) {
      const old = new Map(this.options.items.map((item) => [item.id, item]));
      while (id !== undefined && !ids.has(id)) id = old.get(id)?.parentId;
    }
    const index =
      this.focusedId !== undefined
        ? this.options.items.findIndex((item) => item.id === this.focusedId)
        : -1;
    return (
      id ??
      (index >= 0 ? next.items[Math.min(index, next.items.length - 1)]?.id : undefined) ??
      (next.selectedId !== undefined && ids.has(next.selectedId)
        ? next.selectedId
        : next.items[0]?.id)
    );
  }

  setElement(id: string, element: HTMLElement | null) {
    if (element) this.rows.set(id, element);
    else this.rows.delete(id);
    const pending = this.pendingMove;
    if (element && pending?.id === id) {
      this.pendingMove = undefined;
      if (document.activeElement === pending.origin || document.activeElement === document.body)
        this.moveTo(id, pending.focus, pending.scroll);
    }
  }
  private setActive(id: string | undefined) {
    if (id === this.focusedId) return;
    this.focusedId = id;
    this.changed();
  }
  update(options: ItemNavigationOptions<T>, resolvedActiveId?: string) {
    const filtering = options.filterMatch || this.options.filterMatch;
    const id = resolvedActiveId !== undefined ? resolvedActiveId : this.resolveActiveId(options);
    if (id !== this.focusedId) this.current = false;
    this.options = options;
    if (this.pendingMove && !this.getItemIds(options.items).has(this.pendingMove.id))
      this.pendingMove = undefined;
    this.setActive(id);
    if (options.enabled === false) {
      this.focusWithin = false;
      this.lastFocused = null;
      this.current = false;
    } else if (options.suspended) {
      return;
    } else if (this.focusWithin && this.lastFocused && document.activeElement === document.body) {
      // DOM moves can blur a retained control; removal falls back to a surviving item.
      // Never reclaim focus held by a menu, dialog, input or another pane.
      if (
        this.lastFocused.isConnected &&
        !this.lastFocused.matches(':disabled') &&
        this.lastFocused.getClientRects().length
      )
        this.lastFocused.focus({ preventScroll: true });
      else if (id !== undefined && !filtering) this.focusItem(id);
      else this.root()?.focus({ preventScroll: true });
    }
  }
  private moveTo(id: string, focus: boolean, scroll: boolean) {
    if (this.options.enabled === false || this.options.suspended) return;
    const item = this.options.items[this.indexOf(id)];
    if (!item) return;
    this.setActive(id);
    const row = this.rows.get(id);
    if (!row) {
      if (this.options.ensureRendered) {
        this.pendingMove = { id, focus, scroll, origin: document.activeElement };
        this.options.ensureRendered(item);
      }
      return;
    }
    this.pendingMove = undefined;
    if (focus) (this.options.focusTarget?.(item, row) ?? row).focus({ preventScroll: true });
    if (scroll) {
      if (this.options.reveal) this.options.reveal(item, row);
      else row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  focusItem = (id: string, scroll = true) => this.moveTo(id, true, scroll);
  setActiveItem = (id: string, scroll = true) => this.moveTo(id, false, scroll);

  /** Editable comboboxes keep DOM focus in the input while moving their active descendant. */
  moveActiveItem = (id: string, direction: -1 | 1, page: boolean): T | undefined => {
    if (this.options.enabled === false || this.options.suspended) return;
    const index = this.indexOf(id);
    if (index < 0) return;
    const item = this.options.items[this.verticalIndex(index, direction, page)];
    this.setActiveItem(item.id);
    return item;
  };

  private rowFor(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return;
    const row = target.closest<HTMLElement>('[data-navigation-item]');
    const id = row?.dataset.navigationItem;
    return row && id !== undefined && this.rows.get(id) === row && this.root()?.contains(row)
      ? row
      : undefined;
  }
  onFocus = (target: EventTarget | null) => {
    if (
      this.options.enabled === false ||
      this.options.suspended ||
      !(target instanceof HTMLElement)
    )
      return;
    const row = this.rowFor(target);
    if (!row && target !== this.root()) return;
    this.focusWithin = true;
    this.lastFocused = target;
    if (row) {
      const changed = !this.current;
      this.current = true;
      this.setActive(row.dataset.navigationItem);
      if (changed) this.changed();
    }
  };
  onBlur = (relatedTarget: EventTarget | null) => {
    if (this.options.suspended) return;
    if (relatedTarget instanceof Node && !this.root()?.contains(relatedTarget))
      this.focusWithin = false;
  };
  onKeyDown = (event: KeyEvent, composing = false) => {
    const options = this.options;
    if (
      options.enabled === false ||
      options.suspended ||
      event.defaultPrevented ||
      composing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.metaKey
    )
      return;
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      target.closest(
        'input:not([type="checkbox"]),textarea,select,[contenteditable="true"],[role="menu"]',
      )
    )
      return;
    const row = this.rowFor(target);
    if (!row) {
      if (
        target !== this.root() ||
        ![
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Home',
          'End',
          'PageUp',
          'PageDown',
        ].includes(event.key)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const last = event.key === 'End' || (!!options.filterMatch && event.key === 'ArrowUp');
      let index = last ? options.items.length - 1 : 0;
      while (options.items[index] && options.filterMatch && !options.filterMatch(options.items[index]))
        index += last ? -1 : 1;
      const item = options.items[index];
      if (item) {
        this.focusItem(item.id);
        if (!event.ctrlKey || event.shiftKey) options.onNavigate?.(item, event);
      }
      return;
    }
    const index = this.indexOf(row.dataset.navigationItem!);
    if (index < 0) return;
    const item = options.items[index];
    const grid = options.layout === 'grid';
    let next = index;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        next = this.verticalIndex(index, direction, false);
        break;
      }
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = options.items.length - 1;
        break;
      case 'PageDown':
      case 'PageUp': {
        const direction = event.key === 'PageDown' ? 1 : -1;
        next = this.verticalIndex(index, direction, true);
        break;
      }
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (grid)
          next = Math.max(
            0,
            Math.min(options.items.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)),
          );
        else {
          if (!options.onHorizontalMove) return;
          const id = options.onHorizontalMove(item, event.key === 'ArrowLeft' ? 'left' : 'right');
          const destination = options.items.findIndex((entry) => entry.id === id);
          if (destination >= 0) next = destination;
        }
        break;
      }
      case 'Enter':
      case ' ':
        // Only the item or its primary control activates it. Descendant actions stay native.
        if (
          !options.onActivate ||
          target.matches(':disabled') ||
          (target !== row && target !== options.focusTarget?.(item, row))
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) options.onActivate(item, event);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next !== index) this.focusItem(options.items[next].id);
    else if (
      ['ArrowDown', 'PageDown', 'End'].includes(event.key) ||
      (grid && event.key === 'ArrowRight')
    )
      options.onForwardBoundary?.();
    if (!event.ctrlKey || event.shiftKey) options.onNavigate?.(options.items[next], event, item);
  };
  private verticalIndex(index: number, direction: -1 | 1, page: boolean) {
    const { items, layout, viewport } = this.options;
    if (!page && layout !== 'grid')
      return Math.max(0, Math.min(items.length - 1, index + direction));
    const target = page ? this.options.pageTarget?.(items[index], direction) : undefined;
    if (target !== undefined) return Math.max(0, this.indexOf(target));
    if (this.options.gridTarget) return this.options.gridTarget(index, direction, page);
    const origin = this.rows.get(items[index].id);
    if (!origin) return index;
    const rect = origin.getBoundingClientRect();
    const bounds = viewport?.();
    const height = bounds ? bounds.bottom - bounds.top : pageHeight(origin);
    const destination =
      rect.top + (page ? direction * Math.max(rect.height, height - rect.height) : 0);
    let next = index,
      distance = Infinity,
      columnDistance = Infinity;
    for (let i = index + direction; i >= 0 && i < items.length; i += direction) {
      const candidate = this.rows.get(items[i].id);
      if (!candidate?.getClientRects().length) continue;
      const box = candidate.getBoundingClientRect();
      if (layout === 'grid' && direction * (box.top - rect.top) < 1) continue;
      const delta = Math.abs(box.top - destination);
      const x = Math.abs(box.left + box.width / 2 - rect.left - rect.width / 2);
      if (
        delta < distance - 0.5 ||
        (layout === 'grid' && Math.abs(delta - distance) <= 0.5 && x < columnDistance)
      ) {
        distance = delta;
        columnDistance = x;
        next = i;
      }
    }
    return next;
  }
}
