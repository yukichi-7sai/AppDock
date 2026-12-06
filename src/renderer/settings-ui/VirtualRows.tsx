import {
  cloneElement,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { TableRowHeights } from './table-row-heights';
import {
  initialVirtualRange,
  pruneRowHeights,
  syncObservedElements,
  virtualAnchorAdjustment,
  type VirtualAnchor,
} from './virtual-rows-state';
import { adjustScrollTop, isLayoutScroll } from '../ui/scroll-adjustment';

export type { VirtualAnchor } from './virtual-rows-state';

const focusable =
  'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]';
function scrollParent(element: HTMLElement) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (
      /(auto|scroll)/.test(getComputedStyle(parent).overflowY) &&
      parent.scrollHeight > parent.clientHeight
    )
      return parent;
  }
  return document.scrollingElement as HTMLElement;
}

export interface VirtualRowsProps {
  as?: 'tbody' | 'div';
  count: number;
  rowKeys?: readonly string[];
  /** Keep the scroll offset when keys reorder instead of following the first visible item. */
  preserveScrollOffset?: boolean;
  columns?: number;
  enabled: boolean;
  empty?: ReactNode;
  retainedKey?: string;
  /** Keep native text-selection endpoints mounted when the window moves. */
  preserveTextSelection?: boolean;
  /** Rows with keyboard controls, in document order, for sparse read-only tables. */
  tabRows?: readonly number[];
  initialAnchor?: VirtualAnchor;
  scrollContainer?: RefObject<HTMLElement | null>;
  stickyHeader?: RefObject<HTMLElement | null>;
  /** Re-anchor when surrounding layout changes, such as hiding a sticky header. */
  layoutKey?: unknown;
  onEndReached?(): void;
  onViewportChange?(): void;
  /** Composite widgets manage Tab as one stop, rather than traversing each row. */
  tabNavigation?: boolean;
  estimatedRowHeight?: number;
  children(index: number): ReactElement;
}

/** Measures wrapping rows without adding a scroll container or changing their layout. */
export function VirtualRows({
  as = 'div',
  count,
  rowKeys,
  preserveScrollOffset = false,
  columns,
  enabled,
  empty,
  retainedKey,
  preserveTextSelection,
  tabRows,
  initialAnchor,
  scrollContainer,
  stickyHeader,
  layoutKey,
  onEndReached,
  onViewportChange,
  tabNavigation = true,
  estimatedRowHeight,
  children,
}: VirtualRowsProps) {
  const body = useRef<HTMLElement>(null);
  const keys = useMemo(
    () => rowKeys ?? Array.from({ length: count }, (_, index) => String(index)),
    [rowKeys, count],
  );
  const positions = useMemo(() => new Map(keys.map((key, index) => [key, index])), [keys]);
  const heights = useMemo(() => new Map<string, number>(), [estimatedRowHeight]);
  const model = useMemo(() => {
    pruneRowHeights(heights, positions);
    const next = new TableRowHeights(count, estimatedRowHeight);
    keys.forEach((key, index) => {
      const height = heights.get(key);
      if (height !== undefined) next.measure(index, height);
    });
    return next;
  }, [count, keys, positions, estimatedRowHeight, heights]);
  const anchor = useRef<VirtualAnchor | undefined>(initialAnchor);
  const restoring = useRef<VirtualAnchor | undefined>(initialAnchor);
  const restoreSignature = useRef<string | undefined>(undefined);
  const [range, setRange] = useState(() =>
    initialVirtualRange(count, initialAnchor ? positions.get(initialAnchor.key) : undefined),
  );
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const [pinned, setPinned] = useState<string>();
  const [selectionKeys, setSelectionKeys] = useState<string[]>([]);
  const pendingFocus = useRef<{ key: string; backwards: boolean } | undefined>(undefined);
  const observer = useRef<ResizeObserver | undefined>(undefined);
  const observedRows = useRef<Set<Element>>(new Set());
  const preserveOffset = useRef(preserveScrollOffset);
  preserveOffset.current = preserveScrollOffset;
  const reached = useRef(onEndReached);
  reached.current = onEndReached;
  const viewport = useRef(onViewportChange);
  viewport.current = onViewportChange;
  const [renderTick, redraw] = useState(0);
  const alignRestoringRef = useRef<() => boolean>(() => false);
  const syncObserved = useCallback(() => {
    if (!enabled || !body.current || !observer.current) return;
    syncObservedElements(
      observedRows.current,
      body.current.querySelectorAll('[data-virtual-row]'),
      observer.current,
    );
  }, [enabled]);
  const update = useCallback(() => {
    if (!enabled || !body.current || !count) return;
    const parent = scrollContainer?.current ?? scrollParent(body.current);
    const top = parent === document.scrollingElement ? 0 : parent.getBoundingClientRect().top;
    const relative = top - body.current.getBoundingClientRect().top;
    const height = parent === document.scrollingElement ? innerHeight : parent.clientHeight;
    const inset = Math.max(0, (stickyHeader?.current?.getBoundingClientRect().bottom ?? top) - top);
    const index = model.rowAt(Math.max(0, relative + inset));
    if (!restoring.current)
      anchor.current = { key: keys[index], delta: relative - model.offset(index) };
    const start = model.rowAt(Math.max(0, relative - 640));
    const end = Math.min(count, model.rowAt(Math.max(0, relative + height + 640)) + 1);
    const next = { start, end };
    if (rangeRef.current.start !== start || rangeRef.current.end !== end) {
      if (preserveTextSelection) {
        const selection = body.current.ownerDocument.getSelection();
        const endpoints = [selection?.anchorNode, selection?.focusNode].flatMap((node) => {
          const element = node instanceof HTMLElement ? node : node?.parentElement;
          const row = element?.closest<HTMLElement>('[data-virtual-row]');
          return row && row.parentElement === body.current
            ? [keys[Number(row.dataset.virtualRow)]]
            : [];
        });
        setSelectionKeys(endpoints);
      }
      rangeRef.current = next;
      setRange(next);
    }
    if (model.offset(count) - relative - height < 640) reached.current?.();
    viewport.current?.();
  }, [count, enabled, keys, model, scrollContainer, stickyHeader, preserveTextSelection]);
  useLayoutEffect(() => {
    if (!enabled || !body.current) return;
    if (restoring.current) {
      const targetIndex = positions.get(restoring.current.key);
      if (targetIndex !== undefined) {
        const signature = `${count}:${keys[0] ?? ''}:${targetIndex}`;
        if (restoreSignature.current === undefined) restoreSignature.current = signature;
        else if (signature !== restoreSignature.current) restoring.current = undefined;
      } else if (restoreSignature.current !== undefined) {
        restoring.current = undefined;
      }
    }
    const element = body.current;
    const parent = scrollContainer?.current ?? scrollParent(element);
    const target = parent === document.scrollingElement ? window : parent;
    const resolveAdjustment = (saved: VirtualAnchor, index: number) => {
      const top = parent === document.scrollingElement ? 0 : parent.getBoundingClientRect().top;
      const height = parent === document.scrollingElement ? innerHeight : parent.clientHeight;
      const inset = Math.max(
        0,
        (stickyHeader?.current?.getBoundingClientRect().bottom ?? top) - top,
      );
      const row = element.querySelector<HTMLElement>(`[data-virtual-row="${index}"]`);
      const rowRect = row?.getBoundingClientRect();
      return virtualAnchorAdjustment({
        anchor: saved,
        viewportTop: top,
        viewportHeight: height,
        stickyInset: inset,
        rowTop: rowRect && rowRect.height > 0 ? rowRect.top : undefined,
        rowHeight:
          rowRect && rowRect.height > 0
            ? rowRect.height
            : model.offset(index + 1) - model.offset(index),
        estimatedTop: element.getBoundingClientRect().top + model.offset(index),
      });
    };
    const alignRestoring = () => {
      const restoreTarget = restoring.current;
      const restoreIndex = restoreTarget ? positions.get(restoreTarget.key) : undefined;
      if (!restoreTarget || restoreIndex === undefined) return false;
      const diff = resolveAdjustment(restoreTarget, restoreIndex);
      if (Math.abs(diff) >= 0.5) adjustScrollTop(parent, diff);
      return true;
    };
    alignRestoringRef.current = alignRestoring;
    const onUserScroll = () => {
      restoring.current = undefined;
    };
    const onScroll = () => {
      if (restoring.current && !isLayoutScroll(parent)) restoring.current = undefined;
      update();
    };
    target.addEventListener('scroll', onScroll, { passive: true });
    parent.addEventListener('wheel', onUserScroll, { passive: true });
    parent.addEventListener('pointerdown', onUserScroll, { passive: true });
    parent.addEventListener('keydown', onUserScroll, { passive: true });
    window.addEventListener('resize', update);
    const saved = restoring.current ?? anchor.current;
    const index = saved && positions.get(saved.key);
    if ((!preserveOffset.current || restoring.current) && index !== undefined && saved) {
      const diff = resolveAdjustment(saved, index);
      if (Math.abs(diff) >= 0.5) adjustScrollTop(parent, diff);
    }
    observedRows.current.clear();
    observer.current = new ResizeObserver((records) => {
      const top = parent === document.scrollingElement ? 0 : parent.getBoundingClientRect().top;
      const restoreTarget = restoring.current;
      const restoreIndex = restoreTarget ? positions.get(restoreTarget.key) : undefined;
      const currentAnchor =
        restoreIndex ??
        model.rowAt(
          Math.max(
            0,
            Math.max(top, stickyHeader?.current?.getBoundingClientRect().bottom ?? top) -
              element.getBoundingClientRect().top,
          ),
        );
      const before = model.offset(currentAnchor);
      let changed = false;
      for (const record of records) {
        const index = Number((record.target as HTMLElement).dataset.virtualRow);
        const height = record.target.getBoundingClientRect().height;
        if (height > 0 && keys[index] !== undefined) heights.set(keys[index], height);
        changed = model.measure(index, height) || changed;
      }
      if (alignRestoring()) {
        if (changed) redraw((value) => value + 1);
        update();
      } else if (changed) {
        adjustScrollTop(parent, model.offset(currentAnchor) - before);
        redraw((value) => value + 1);
        update();
      }
    });
    const resized = new ResizeObserver(() => {
      alignRestoring();
      update();
    });
    resized.observe(parent);
    syncObserved();
    update();
    return () => {
      target.removeEventListener('scroll', onScroll);
      parent.removeEventListener('wheel', onUserScroll);
      parent.removeEventListener('pointerdown', onUserScroll);
      parent.removeEventListener('keydown', onUserScroll);
      window.removeEventListener('resize', update);
      observer.current?.disconnect();
      observer.current = undefined;
      observedRows.current.clear();
      resized.disconnect();
      alignRestoringRef.current = () => false;
    };
  }, [
    count,
    enabled,
    model,
    positions,
    keys,
    layoutKey,
    update,
    heights,
    scrollContainer,
    stickyHeader,
    syncObserved,
  ]);
  const indices = enabled
    ? Array.from(
        { length: Math.max(0, Math.min(count, range.end) - range.start) },
        (_, i) => range.start + i,
      )
    : Array.from({ length: count }, (_, i) => i);
  const tabEdges = tabRows?.length ? [keys[tabRows[0]], keys[tabRows[tabRows.length - 1]]] : [];
  for (const key of [pinned, retainedKey, restoring.current?.key, ...selectionKeys, ...tabEdges]) {
    const index = key === undefined ? undefined : positions.get(key);
    if (enabled && index !== undefined && !indices.includes(index)) indices.push(index);
  }
  indices.sort((a, b) => a - b);
  const renderedWindowKey = enabled ? indices.join(',') : '';
  useLayoutEffect(() => {
    if (!enabled || !body.current) return;
    syncObserved();
    alignRestoringRef.current();
    const pending = pendingFocus.current;
    const index = pending && positions.get(pending.key);
    if (pending && index !== undefined) {
      const row = body.current.querySelector<HTMLElement>(`[data-virtual-row="${index}"]`);
      const controls =
        row &&
        [...row.querySelectorAll<HTMLElement>(focusable)].filter(
          (item) => item.tabIndex >= 0 && item.getClientRects().length,
        );
      if (controls?.length) {
        pendingFocus.current = undefined;
        controls[pending.backwards ? controls.length - 1 : 0].focus({ preventScroll: true });
        row!.scrollIntoView({ block: 'nearest' });
      }
    }
    // The committed rows are now available to the page. Their ResizeObserver and the
    // scroll listener update the range after layout, including native table spacer changes.
    viewport.current?.();
  }, [enabled, renderedWindowKey, renderTick, keys, positions, pinned, syncObserved]);
  const rows: ReactNode[] = [];
  let previous = 0;
  const spacer = (start: number, end: number) => {
    if (start >= end) return;
    rows.push(
      as === 'tbody' ? (
        <tr
          key={`gap-${start}`}
          aria-hidden="true"
          data-virtual-start={preserveTextSelection ? start : undefined}
          data-virtual-end={preserveTextSelection ? end : undefined}
        >
          <td
            colSpan={columns}
            style={{ height: model.offset(end) - model.offset(start), padding: 0, border: 0 }}
          />
        </tr>
      ) : (
        <div
          key={`gap-${start}`}
          aria-hidden="true"
          style={{ height: model.offset(end) - model.offset(start) }}
        />
      ),
    );
  };
  for (const index of indices) {
    if (enabled) spacer(previous, index);
    const row = children(index);
    rows.push(
      enabled
        ? cloneElement(row as ReactElement<Record<string, unknown>>, {
            key: keys[index],
            'data-virtual-row': index,
            'aria-rowindex': index + 2,
          })
        : row,
    );
    previous = index + 1;
  }
  if (enabled) spacer(previous, count);
  const Element = as;
  return (
    <Element
      ref={body as React.Ref<HTMLTableSectionElement & HTMLDivElement>}
      role={as === 'div' ? 'rowgroup' : undefined}
      style={enabled ? { overflowAnchor: 'none' } : undefined}
      onFocusCapture={
        enabled
          ? (event) => {
              const row = (event.target as HTMLElement).closest<HTMLElement>('[data-virtual-row]');
              if (row) setPinned(keys[Number(row.dataset.virtualRow)]);
            }
          : undefined
      }
      onBlurCapture={
        enabled
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setPinned(undefined);
            }
          : undefined
      }
      onKeyDownCapture={
        enabled && tabNavigation
          ? (event) => {
              if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
              const row = (event.target as HTMLElement).closest<HTMLElement>('[data-virtual-row]');
              if (!row) return;
              const controls = [...row.querySelectorAll<HTMLElement>(focusable)].filter(
                (item) => item.tabIndex >= 0 && item.getClientRects().length,
              );
              if (event.target !== controls[event.shiftKey ? 0 : controls.length - 1]) return;
              const index = Number(row.dataset.virtualRow);
              const step = event.shiftKey ? -1 : 1;
              const next = tabRows ? tabRows[tabRows.indexOf(index) + step] : index + step;
              if (next === undefined || next < 0 || next >= count) return;
              event.preventDefault();
              pendingFocus.current = { key: keys[next], backwards: event.shiftKey };
              setPinned(keys[next]);
            }
          : undefined
      }
    >
      {count ? rows : empty}
    </Element>
  );
}
