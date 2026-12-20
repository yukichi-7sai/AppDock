import type { GalleryItem, GalleryModel } from '../../../shared/image-gallery';
import { hostText } from '../../../shared/i18n';
import { createGalleryDragCard } from './drag-card';

export interface GalleryDropTarget {
  element: HTMLElement;
  id: string;
  description?(count: number): string;
  hover?(): void;
  canDrop?: boolean;
  accepts?(element: Element): boolean;
}
export interface GalleryInteractions {
  root: HTMLElement;
  /** Additional backgrounds inside the scroll area that may start a marquee, such as filters. */
  marqueeSurfaces?: readonly HTMLElement[];
  /** Parts of an item where a left drag starts a marquee and a click still belongs to the item. */
  marqueeFromItem?(target: Element): boolean;
  /** Surrounding page that can scroll this list during an active marquee. */
  marqueeScrollArea?: HTMLElement;
  viewport(): { top: number; bottom: number; left: number; right: number };
  enabled(): boolean;
  canReorder(): boolean;
  beginDrag(imageId: string): Promise<{ token: string; count: number }>;
  /** An OS transfer owns its own pointer loop; marquee selection remains shared. */
  nativeDrag?(imageId: string, button: 1 | 2): void;
  dragging?(count: number | undefined): void;
  drop(token: string, groupId: string, copy?: boolean): void;
  reorder(token: string, imageId: string, after: boolean): void;
  focusedId(): string | undefined;
  clickBackground(focusedId?: string): void;
  selectRange(imageIds: string[], additive: boolean): void;
  targets(copy?: boolean): GalleryDropTarget[];
  scrollTargets(): HTMLElement[];
  horizontalScroll?(): HTMLElement;
  more(): void;
  logicalScrollTop?(): number;
  /** Virtualized owners can hit-test logical rows that have no mounted node. */
  rangeItems?(bounds: { left: number; right: number; top: number; bottom: number }): string[];
}

/** Pointer gestures only describe intent; the owner validates and saves operations. */
export function mountGalleryInteractions(
  container: HTMLElement,
  scroll: HTMLElement,
  model: () => GalleryModel,
  options: GalleryInteractions,
  focusBackground?: () => void,
) {
  type Gesture = {
    pointerId: number;
    button: 1 | 2;
    startX: number;
    startY: number;
    contentY: number;
    selectionY: number;
    x: number;
    y: number;
    additive: boolean;
    copy: boolean;
    imageId?: string;
    focusedId?: string;
    active: boolean;
    selection: string[];
    preserveSelection: boolean;
    transfer?: Promise<{ token: string; count: number }>;
    target?: GalleryDropTarget;
    count?: number;
    hoverAt?: number;
    insertion?: { imageId: string; after: boolean };
  };
  let gesture: Gesture | undefined;
  let frame = 0,
    lastTime = 0,
    suppressClick = false;
  let cachedItemsRef: readonly GalleryItem[] | undefined;
  let cachedItemsMap = new Map<string, GalleryItem>();
  const getItemsMap = (items: readonly GalleryItem[]) => {
    if (items !== cachedItemsRef) {
      cachedItemsRef = items;
      cachedItemsMap = new Map(items.map((item) => [item.id, item]));
    }
    return cachedItemsMap;
  };
  const rectangle = document.createElement('div');
  rectangle.className = 'ad-gallery-marquee';
  rectangle.dataset.testid = 'gallery-selection-area';
  const dragCard = createGalleryDragCard();
  const badge = dragCard.element;
  const insertion = document.createElement('div');
  insertion.className = 'ad-gallery-insertion';
  insertion.dataset.testid = 'gallery-insertion';
  const resetVisuals = () => {
    if (gesture?.imageId && gesture.active) options.dragging?.(undefined);
    rectangle.remove();
    dragCard.dispose();
    insertion.remove();
    gesture?.target?.element.removeAttribute('data-gallery-drop');
    options.root.classList.remove('ad-gallery-gesturing');
    const selected = new Set(
      model()
        .items.filter((item) => item.selected)
        .map((item) => item.id),
    );
    for (const node of container.querySelectorAll<HTMLElement>('[data-image-id]'))
      node.classList.toggle('ad-gallery-selected', selected.has(node.dataset.imageId!));
  };
  const cancel = () => {
    if (!gesture) return;
    options.marqueeScrollArea?.removeEventListener('wheel', marqueeWheel, true);
    const wasActive = gesture.active;
    if (wasActive) {
      suppressClick = true;
      resetVisuals();
    }
    gesture = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const marqueeWheel = (event: WheelEvent) => {
    if (!gesture?.active || gesture.imageId || !options.enabled()) return;
    const mode = event.deltaMode;
    const delta = event.deltaY;
    if (!delta) return;
    const unit =
      mode === WheelEvent.DOM_DELTA_PAGE
        ? scroll.clientHeight
        : mode === WheelEvent.DOM_DELTA_LINE
          ? parseFloat(getComputedStyle(scroll).lineHeight) || 16
          : 1;
    event.preventDefault();
    event.stopPropagation();
    scroll.scrollTop += delta * unit;
  };
  const draw = () => {
    const g = gesture;
    if (!g?.active) return;
    if (g.imageId) {
      badge.style.left = `${g.x + 200 > window.innerWidth ? g.x - 194 : g.x + 14}px`;
      badge.style.top = `${g.y + 190 > window.innerHeight ? g.y - 184 : g.y + 14}px`;
      const hit = document.elementFromPoint(g.x, g.y);
      const target = options
        .targets(g.copy)
        .find(
          (candidate) =>
            !candidate.element.matches(':disabled') &&
            !!hit &&
            candidate.element.contains(hit) &&
            (candidate.accepts?.(hit) ?? true),
        );
      if (target?.element !== g.target?.element) {
        g.target?.element.removeAttribute('data-gallery-drop');
        target?.element.setAttribute('data-gallery-drop', 'true');
        g.hoverAt = target?.hover ? performance.now() + 600 : undefined;
      }
      // Modifier changes can change permissions without changing the element under the pointer.
      g.target = target;
      if (g.hoverAt !== undefined && performance.now() >= g.hoverAt) {
        g.hoverAt = undefined;
        g.target?.hover?.();
      }
      g.insertion = undefined;
      insertion.remove();
      const card = hit?.closest<HTMLElement>('[data-image-id]');
      const currentModel = model();
      const itemMap = getItemsMap(currentModel.items);
      const dragged = itemMap.get(g.imageId);
      const item = card?.dataset.imageId ? itemMap.get(card.dataset.imageId) : undefined;
      const viewport = options.viewport();
      if (
        !target &&
        !g.copy &&
        options.canReorder() &&
        card &&
        container.contains(card) &&
        item &&
        item.id !== g.imageId &&
        !(dragged?.selected && item.selected) &&
        g.y >= viewport.top &&
        g.y <= viewport.bottom
      ) {
        const r = card.getBoundingClientRect();
        const list = currentModel.view === 'list';
        const after = list ? g.y >= r.top + r.height / 2 : g.x >= r.left + r.width / 2;
        g.insertion = { imageId: item.id, after };
        Object.assign(insertion.style, {
          left: `${list ? r.left : (after ? r.right : r.left) - 2}px`,
          top: `${list ? (after ? r.bottom : r.top) - 2 : Math.max(r.top, viewport.top)}px`,
          width: `${list ? r.width : 4}px`,
          height: `${list ? 4 : Math.min(r.bottom, viewport.bottom) - Math.max(r.top, viewport.top)}px`,
        });
        document.body.append(insertion);
      }
      dragCard.update({
        text:
          g.count === undefined
            ? '…'
            : (target?.description?.(g.count) ??
              hostText('gallery.imageCount', { count: g.count })),
        multiple: (g.count ?? 0) > 1,
        copy: g.copy,
        valid: (!!target && target.canDrop !== false) || !!g.insertion,
      });
      return;
    }
    const viewport = options.viewport();
    const topInContent =
      scroll.getBoundingClientRect().top - (options.logicalScrollTop?.() ?? scroll.scrollTop);
    const originY = topInContent + g.contentY;
    const selectionY = topInContent + g.selectionY;
    const endY = Math.max(viewport.top, Math.min(g.y, viewport.bottom));
    const x = Math.max(viewport.left, Math.min(g.x, viewport.right));
    const y = Math.max(viewport.top, Math.min(g.y, viewport.bottom));
    const left = Math.min(g.startX, x),
      right = Math.max(g.startX, x);
    const top = Math.min(originY, y),
      bottom = Math.max(originY, y);
    const selectionTop = Math.min(selectionY, endY);
    const selectionBottom = Math.max(selectionY, endY);
    const items = getItemsMap(model().items);
    const nodes = container.querySelectorAll<HTMLElement>('[data-image-id]');
    g.selection =
      options.rangeItems?.({
        left,
        right,
        top: selectionTop,
        bottom: selectionBottom,
      }) ?? [];
    const logicalSelection = options.rangeItems ? new Set(g.selection) : undefined;
    // Batch layout reads before style/class writes to prevent per-card reflow thrashing.
    const updates: { node: HTMLElement; selected: boolean }[] = [];
    for (const node of nodes) {
      const item = items.get(node.dataset.imageId!);
      if (!item) continue;
      let hit: boolean;
      if (logicalSelection) {
        hit = logicalSelection.has(item.id);
      } else {
        const r = node.getBoundingClientRect();
        hit =
          item.selectable !== false &&
          r.right > left &&
          r.left < right &&
          r.bottom > selectionTop &&
          r.top < selectionBottom;
        if (hit) g.selection.push(item.id);
      }
      updates.push({ node, selected: hit || (g.additive && !!item.selected) });
    }
    Object.assign(rectangle.style, {
      left: `${left}px`,
      top: `${Math.max(top, viewport.top)}px`,
      width: `${right - left}px`,
      height: `${Math.max(0, Math.min(bottom, viewport.bottom) - Math.max(top, viewport.top))}px`,
    });
    for (const entry of updates)
      entry.node.classList.toggle('ad-gallery-selected', entry.selected);
  };
  const tick = (time: number) => {
    const g = gesture;
    if (!g?.active) return;
    if (!options.enabled()) {
      cancel();
      return;
    }
    const elapsed = Math.min(32, time - (lastTime || time));
    lastTime = time;
    for (const scroller of g.imageId ? options.scrollTargets() : [scroll]) {
      const r = scroller === scroll ? options.viewport() : scroller.getBoundingClientRect();
      const margin = scroller.dataset.splitScrollViewport === 'true' ? 0 : 32;
      const area =
        !g.imageId && options.marqueeScrollArea
          ? options.marqueeScrollArea.getBoundingClientRect()
          : { left: r.left, right: r.right, top: r.top - margin, bottom: r.bottom + margin };
      if (g.x < area.left || g.x > area.right || g.y < area.top || g.y > area.bottom) continue;
      const speed =
        g.y < r.top + 48
          ? -Math.min(1, (r.top + 48 - g.y) / 48)
          : g.y > r.bottom - 48
            ? Math.min(1, (g.y - r.bottom + 48) / 48)
            : 0;
      scroller.scrollTop += speed * elapsed * 0.8;
      if (
        scroller === scroll &&
        speed > 0 &&
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 64
      )
        options.more();
    }
    const horizontal = g.imageId && options.horizontalScroll?.();
    if (horizontal) {
      const r = horizontal.getBoundingClientRect();
      if (g.y >= r.top && g.y <= r.bottom && g.x >= r.left && g.x <= r.right) {
        const speed =
          g.x < r.left + 40
            ? -(r.left + 40 - g.x) / 40
            : g.x > r.right - 40
              ? (g.x - r.right + 40) / 40
              : 0;
        horizontal.scrollLeft += speed * elapsed * 0.8;
      }
    }
    draw();
    frame = requestAnimationFrame(tick);
  };
  const down = (e: PointerEvent) => {
    suppressClick = false;
    if (
      (e.button !== 0 && !(e.button === 2 && options.nativeDrag)) ||
      !e.isPrimary ||
      !options.enabled() ||
      model().selection !== 'multiple'
    )
      return;
    const target = e.target instanceof Element ? e.target : undefined;
    if (!target || !options.root.contains(target)) return;
    if (!scroll.contains(target)) return;
    const extraSurface =
      options.marqueeSurfaces?.some((surface) => surface.contains(target)) ?? false;
    const viewport = options.viewport();
    if (
      e.clientX < viewport.left ||
      e.clientX > viewport.right ||
      (!extraSurface && e.clientY < viewport.top) ||
      e.clientY > viewport.bottom
    )
      return;
    if (
      target.closest(
        'input, label, select, textarea, a, summary, [contenteditable], [role="menu"], [role="separator"], [data-resize-handle="true"], [role="tree"], button:not(.ad-gallery-image)',
      )
    )
      return;
    const bounds = scroll.getBoundingClientRect();
    for (const scroller of [scroll, ...options.scrollTargets()]) {
      const r = scroller.getBoundingClientRect();
      if (
        scroller.contains(target) &&
        (e.clientX >= r.left + scroller.clientWidth || e.clientY >= r.top + scroller.clientHeight)
      )
        return;
    }
    const card = target.closest<HTMLElement>('[data-image-id]');
    const item = model().items.find((item) => item.id === card?.dataset.imageId);
    const itemMarquee = !!card && options.marqueeFromItem?.(target) === true;
    if (e.button === 2 && (!item || itemMarquee)) return;
    if (card && (!item || (item.selectable === false && !itemMarquee))) return;
    // Returning focus to the list may fall back to its first row. Remember the prior item.
    const focusedId = !card ? options.focusedId() : undefined;
    // Do not start native text selection or move focus to an ancestor while dragging blank space.
    if (!card) {
      focusBackground?.();
      e.preventDefault();
    }
    cancel();
    const scrollTop = options.logicalScrollTop?.() ?? scroll.scrollTop;
    gesture = {
      pointerId: e.pointerId,
      button: e.button === 2 ? 2 : 1,
      startX: e.clientX,
      startY: e.clientY,
      contentY: e.clientY - bounds.top + scrollTop,
      selectionY: Math.max(e.clientY, options.viewport().top) - bounds.top + scrollTop,
      x: e.clientX,
      y: e.clientY,
      additive: e.ctrlKey || e.metaKey,
      copy: e.ctrlKey,
      imageId: itemMarquee ? undefined : item?.id,
      focusedId,
      active: false,
      selection: [],
      preserveSelection: extraSurface || itemMarquee,
    };
  };
  const move = (e: PointerEvent) => {
    const g = gesture;
    if (!g || g.pointerId !== e.pointerId) return;
    if (!options.enabled() || !(e.buttons & g.button)) {
      cancel();
      return;
    }
    g.x = e.clientX;
    g.y = e.clientY;
    g.copy = e.ctrlKey;
    if (!g.active && Math.hypot(g.x - g.startX, g.y - g.startY) < 6) return;
    e.preventDefault();
    if (!g.active && g.imageId && options.nativeDrag) {
      const id = g.imageId,
        button = g.button;
      cancel();
      suppressClick = true;
      options.nativeDrag(id, button);
      return;
    }
    if (!g.active) {
      g.active = true;
      options.root.classList.add('ad-gallery-gesturing');
      window.getSelection()?.removeAllRanges();
      if (g.imageId) {
        const card = [...container.querySelectorAll<HTMLElement>('[data-image-id]')].find(
          (node) => node.dataset.imageId === g.imageId,
        );
        const source = card?.querySelector<HTMLImageElement>('img');
        dragCard.preview(source ?? undefined);
        document.body.append(badge);
        g.transfer = options.beginDrag(g.imageId);
        void g.transfer
          .then((result) => {
            if (gesture === g) {
              g.count = result.count;
              options.dragging?.(result.count);
              draw();
            }
          })
          .catch(() => {
            if (gesture === g) cancel();
          });
      } else {
        document.body.append(rectangle);
        options.marqueeScrollArea?.addEventListener('wheel', marqueeWheel, {
          capture: true,
          passive: false,
        });
      }
      lastTime = 0;
      frame = requestAnimationFrame(tick);
    }
    draw();
  };
  const up = (e: PointerEvent) => {
    const g = gesture;
    if (!g || g.pointerId !== e.pointerId) return;
    g.x = e.clientX;
    g.y = e.clientY;
    g.copy = e.ctrlKey;
    draw();
    const target = g.target;
    const destination = g.insertion;
    const enabled = options.enabled();
    cancel();
    if (!enabled) return;
    if (!g.active) {
      if (!g.imageId && !g.additive && !g.preserveSelection) options.clickBackground(g.focusedId);
      return;
    }
    e.preventDefault();
    if (g.transfer && target && target.canDrop !== false)
      void g.transfer
        .then(({ token }) => {
          if (options.enabled()) options.drop(token, target.id, g.copy);
        })
        .catch(() => {});
    else if (g.transfer && destination)
      void g.transfer
        .then(({ token }) => {
          if (options.enabled()) options.reorder(token, destination.imageId, destination.after);
        })
        .catch(() => {});
    else if (!g.imageId) options.selectRange(g.selection, g.additive);
  };
  const click = (e: MouseEvent) => {
    if (!suppressClick || e.detail === 0) return;
    suppressClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const key = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (gesture?.imageId && gesture.active && gesture.copy !== e.ctrlKey) {
      gesture.copy = e.ctrlKey;
      draw();
    }
    if (e.key === 'Escape' && gesture) {
      cancel();
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const nativeDrag = (e: DragEvent) => {
    if (gesture) e.preventDefault();
  };
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('click', click, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('keyup', key, true);
  scroll.addEventListener('dragstart', nativeDrag);
  return {
    cancel,
    update: draw,
    dispose() {
      cancel();
      dragCard.dispose();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('click', click, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      scroll.removeEventListener('dragstart', nativeDrag);
    },
  };
}
