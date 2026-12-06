import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  minimizedScrollEdges,
  scrollEdges,
  scrollGroups,
  type SectionBoundary,
} from '../../../shared/section-scroll-layout';
import { Icon } from '../../../shared/ui-icons';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
} from '../item-navigation/background';
import type { SplitScrollPane } from './SplitScrollContainer';
import { CollapseButton } from './CollapseButton';
import { ColumnSplitButton } from './ColumnSplitButton';

export interface ScrollSection extends SplitScrollPane {
  id: string;
  /** The first section may already have a heading in its content. */
  hideToolbar?: boolean;
  /** Show the collapse button even when this toolbar has no split actions. */
  collapsible?: boolean;
  onViewportChange?(viewport: HTMLElement): void;
}
export type SectionScrollPositions = Map<string, { left?: number; top?: number }>;
export interface SectionScrollProps {
  sections: ScrollSection[];
  boundaries: Readonly<Partial<Record<string, SectionBoundary>>>;
  /** Paired content panes remember the share of space below their toolbars. */
  ratioBasis?: 'column' | 'body';
  /** Reserve visible body space in following groups when fitting content automatically. */
  keepNaturalBodiesVisible?: boolean;
  onBoundaryChange(id: string, boundary: SectionBoundary): void;
  labels: { split: string; merge: string; resize(section: string): string };
  toolbarClassName?: string;
  scrollPositions?: SectionScrollPositions;
  collapse?: { minimized: ReadonlySet<string>; toggle(id: string): void };
  column?: {
    direction: 'left' | 'right';
    starts: readonly string[];
    outlets: Readonly<Partial<Record<string, HTMLElement | null>>>;
    splitLabel: string;
    joinLabel: string;
    toggle(id: string): void;
  };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function revealPinnedToolbar(event: FocusEvent<HTMLDivElement>) {
  if (!event.target.matches(':focus-visible')) return;
  const view = event.currentTarget.nextElementSibling as HTMLElement;
  if (!view.scrollTop || view.inert) return;
  const target = event.target.getBoundingClientRect();
  for (const heading of view.querySelectorAll('.section-scroll-head')) {
    const rect = heading.getBoundingClientRect();
    if (rect.top < target.bottom && rect.bottom > target.top) {
      view.scrollTop = 0;
      return;
    }
  }
}

/** A boundary belongs to the toolbar below it. Unpinned sections scroll together. */
export function SectionScroll({
  sections,
  column,
  scrollPositions,
  collapse,
  ...props
}: SectionScrollProps) {
  const localPositions = useRef<SectionScrollPositions>(new Map());
  const positions = scrollPositions ?? localPositions.current;
  const idPrefix = useId();
  const [localMinimized, setLocalMinimized] = useState<ReadonlySet<string>>(() => new Set());
  const minimized = collapse?.minimized ?? localMinimized;
  const bodies = useRef(new Map<string, HTMLDivElement>());
  const columnFocus = useRef<string | undefined>(undefined);
  const columnButtons = useRef(new Map<string, HTMLButtonElement>());
  const columns = scrollGroups(sections, (id) => !!column?.starts.includes(id));
  useLayoutEffect(() => {
    const button = columnFocus.current && columnButtons.current.get(columnFocus.current);
    if (button && button.isConnected) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      columnFocus.current = undefined;
    }
  }, [column?.starts, column?.outlets]);
  for (const section of sections) {
    if (!bodies.current.has(section.id)) {
      const node = document.createElement('div');
      node.className = 'section-scroll-body';
      bodies.current.set(section.id, node);
    }
  }
  const bodySlot = ({ id, onViewportChange }: ScrollSection) => (
    <div
      id={`${idPrefix}-${id}`}
      className="section-scroll-slot"
      data-section-horizontal={id}
      hidden={minimized.has(id)}
      onScroll={(event) => {
        if (!minimized.has(id))
          positions.set(id, { ...positions.get(id), left: event.currentTarget.scrollLeft });
      }}
      ref={(slot) => {
        const node = bodies.current.get(id)!;
        if (slot && node.parentElement !== slot) {
          slot.append(node);
          const viewport = slot.closest<HTMLElement>('[data-section-viewport]');
          if (viewport) onViewportChange?.(viewport);
        }
      }}
    />
  );
  const columnAction = (id: string) => {
    if (!column || id === sections[0].id) return null;
    const startsColumn = column.starts.includes(id);
    const label = startsColumn ? column.joinLabel : column.splitLabel;
    return (
      <ColumnSplitButton
        direction={column.direction}
        separated={startsColumn}
        label={label}
        data-column-start={id}
        ref={(button) => {
          if (button) columnButtons.current.set(id, button);
          else columnButtons.current.delete(id);
        }}
        onClick={() => {
          columnFocus.current = id;
          column.toggle(id);
        }}
      />
    );
  };
  const board = (items: ScrollSection[]) => (
    <ScrollBoard
      {...props}
      sections={items}
      positions={positions}
      bodySlot={bodySlot}
      columnAction={columnAction}
      columnFirst={column?.direction === 'left'}
      idPrefix={idPrefix}
      minimized={minimized}
      toggleMinimized={
        collapse?.toggle ??
        ((id) =>
          setLocalMinimized((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
          }))
      }
    />
  );
  return (
    <>
      {columns[0] && board(columns[0])}
      {columns.slice(1).map((items) => {
        const id = items[0].id;
        const outlet = column?.outlets[id];
        return outlet && createPortal(board(items), outlet, id);
      })}
      {sections.map((section) =>
        createPortal(section.children, bodies.current.get(section.id)!, section.id),
      )}
    </>
  );
}

function ScrollBoard({
  sections,
  boundaries,
  ratioBasis = 'column',
  keepNaturalBodiesVisible = false,
  onBoundaryChange,
  labels,
  toolbarClassName = '',
  positions,
  bodySlot,
  columnAction,
  columnFirst,
  idPrefix,
  minimized,
  toggleMinimized,
}: Omit<SectionScrollProps, 'column' | 'scrollPositions' | 'collapse'> & {
  positions: SectionScrollPositions;
  bodySlot(section: ScrollSection): ReactNode;
  columnAction(id: string): ReactNode;
  columnFirst: boolean;
  idPrefix: string;
  minimized: ReadonlySet<string>;
  toggleMinimized(id: string): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Section bodies are portaled across boards. Route background input by its actual scroll owner.
    const board = root.current!;
    board.addEventListener('pointerdown', navigationBackgroundPointerDown, true);
    board.addEventListener('click', navigationBackgroundClick);
    return () => {
      board.removeEventListener('pointerdown', navigationBackgroundPointerDown, true);
      board.removeEventListener('click', navigationBackgroundClick);
    };
  }, []);
  const focusToggle = useRef<string | undefined>(undefined);
  const expanded = useRef(new Map<string, number>());
  const openScroll = useRef(new Map<string, { owner: string; top: number }>());
  const scrollRestore = useRef<{
    viewport: HTMLElement;
    bodyId: string;
    sectionId: string;
    top?: number;
  }>(undefined);
  const [sizes, setSizes] = useState<{
    height: number;
    minimums: number[];
    minimizedMinimums: number[];
    content: number[];
  }>({
    height: 0,
    minimums: [],
    minimizedMinimums: [],
    content: [],
  });
  const [preview, setPreview] = useState<{ id: string; ratio: number }>();
  const drag = useRef<
    | {
        id: string;
        pointer: number;
        top: number;
        start: number;
        ratio: number;
        handle: HTMLElement;
      }
    | undefined
  >(undefined);
  const groups = scrollGroups(sections, (id) => boundaries[id]?.pinned === true);
  const signature = JSON.stringify(groups.map((group) => group.map((section) => section.id)));
  const minimizedGroups = groups.map((group) => group.every(({ id }) => minimized.has(id)));
  useLayoutEffect(() => {
    const board = root.current!;
    const measure = () => {
      const measurements = Array.from(
        board.querySelectorAll<HTMLElement>('[data-scroll-group]'),
        (group) => {
          const heights = Array.from(
            group.querySelectorAll<HTMLElement>('.section-scroll-head'),
            (heading) => heading.offsetHeight,
          );
          group.style.setProperty('--section-scroll-heading-height', `${heights[0]}px`);
          group.style.setProperty('--section-scroll-focus-inset', `${Math.max(...heights)}px`);
          const footer = group.querySelector<HTMLElement>(':scope > .split-scroll-footer');
          return {
            normal: heights[0] + (footer?.offsetHeight ?? 0),
            minimized: heights.reduce((sum, n) => sum + n, 0),
          };
        },
      );
      const height = board.clientHeight;
      const minimums = measurements.map(({ normal }) => normal);
      const minimizedMinimums = measurements.map(({ minimized }) => minimized);
      const content = Array.from(
        board.querySelectorAll<HTMLElement>('.section-scroll-content'),
        (body) => body.getBoundingClientRect().height,
      );
      setSizes((old) =>
        old.height === height &&
        old.minimums.join() === minimums.join() &&
        old.minimizedMinimums.join() === minimizedMinimums.join() &&
        old.content.join() === content.join()
          ? old
          : { height, minimums, minimizedMinimums, content },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    for (const el of board.querySelectorAll(
      '.section-scroll-head,.split-scroll-footer,.section-scroll-content',
    ))
      observer.observe(el);
    for (const view of board.querySelectorAll<HTMLElement>('[data-section-viewport]')) {
      view.scrollTop = positions.get(view.dataset.sectionViewport!)?.top ?? 0;
    }
    for (const view of board.querySelectorAll<HTMLElement>('[data-section-horizontal]')) {
      view.scrollLeft = positions.get(view.dataset.sectionHorizontal!)?.left ?? 0;
    }
    const button = Array.from(board.querySelectorAll<HTMLButtonElement>('[data-pin]')).find(
      (el) => el.dataset.pin === focusToggle.current,
    );
    button?.focus({ preventScroll: true });
    focusToggle.current = undefined;
    measure();
    return () => observer.disconnect();
  }, [signature, positions]);
  useLayoutEffect(() => {
    const restore = scrollRestore.current;
    scrollRestore.current = undefined;
    if (!restore) return;
    if (restore.top !== undefined) restore.viewport.scrollTop = restore.top;
    const body = document.getElementById(restore.bodyId);
    if (body) body.scrollLeft = positions.get(restore.sectionId)?.left ?? 0;
  }, [minimized, positions]);
  const minimums = groups.map(
    (_, i) => (minimizedGroups[i] ? sizes.minimizedMinimums[i] : sizes.minimums[i]) ?? 32,
  );
  const total = minimums.reduce((a, b) => a + b, 0);
  const height = Math.max(total, sizes.height);
  const bodySpace = height - total;
  const reservedBefore = (i: number) => minimums.slice(0, i).reduce((sum, n) => sum + n, 0);
  const savedRatio = (i: number, edge: number) =>
    ratioBasis === 'body'
      ? clamp((edge - reservedBefore(i)) / Math.max(1, bodySpace), 0, 1)
      : edge / height;
  const ratios = groups.slice(1).map(([section], index) => {
    if (preview?.id === section.id) return preview.ratio;
    const ratio = boundaries[section.id]?.ratio;
    return ratioBasis === 'body' && ratio !== undefined && height > 0
      ? (reservedBefore(index + 1) + ratio * bodySpace) / height
      : ratio;
  });
  const naturalHeights = minimums.map((minimum, i) => minimum + (sizes.content[i] ?? 0));
  const naturalBodyMinimums = keepNaturalBodiesVisible
    ? minimums.map((minimum, i) =>
        minimizedGroups[i] ? 0 : Math.min(minimum * 2, bodySpace / groups.length),
      )
    : undefined;
  const openEdges = scrollEdges(height, minimums, ratios, naturalHeights, naturalBodyMinimums);
  const edges = minimizedScrollEdges(openEdges, minimums, minimizedGroups);
  const shift = (i: number) => edges[i] - openEdges[i];
  const limits = (i: number) => [edges[i - 1] + minimums[i - 1], edges[i + 1] - minimums[i]];
  const resetDrag = () => {
    const current = drag.current;
    drag.current = undefined;
    if (current?.handle.hasPointerCapture(current.pointer))
      current.handle.releasePointerCapture(current.pointer);
    setPreview(undefined);
  };
  useLayoutEffect(() => {
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (drag.current && event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.stopPropagation();
        resetDrag();
      }
    };
    document.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', resetDrag);
    return () => {
      document.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', resetDrag);
    };
  }, []);
  const pinnedPositions = JSON.stringify(boundaries);
  useLayoutEffect(() => {
    resetDrag();
  }, [signature, pinnedPositions, minimized]);
  const move = (event: PointerEvent<HTMLElement>, i: number) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const [min, max] = limits(i);
    const next = clamp(current.top + event.clientY - current.start, min, max);
    current.ratio = (next - shift(i)) / height;
    setPreview({ id: current.id, ratio: current.ratio });
  };
  const keyResize = (event: KeyboardEvent, i: number, id: string) => {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    )
      return;
    const [min, max] = limits(i);
    const step = (max - min) * 0.05;
    const lastOpen = expanded.current.get(id);
    const restore = lastOpen === undefined ? (min + max) / 2 : lastOpen * height + shift(i);
    const actions: Record<string, number> = {
      ArrowUp: edges[i] - step,
      ArrowDown: edges[i] + step,
      Home: min,
      End: max,
      Enter: edges[i] <= min + 0.5 ? restore : min,
    };
    if (!(event.key in actions)) return;
    event.preventDefault();
    event.stopPropagation();
    if (edges[i] > min + 0.5) expanded.current.set(id, openEdges[i] / height);
    onBoundaryChange(id, {
      pinned: true,
      ratio: savedRatio(i, clamp(actions[event.key], min, max) - shift(i)),
    });
  };
  const toolbar = (section: ScrollSection, i: number, pinned: boolean) => {
    const first = section.id === sections[0].id;
    const fixed = !first && pinned;
    const pinLabel = fixed ? labels.merge : labels.split;
    const [min, max] = fixed ? limits(i) : [0, height];
    const id = section.id;
    const columnButton = columnAction(id);
    const isMinimized = minimized.has(id);
    const resizeLocked = minimizedGroups[i] || minimizedGroups[i - 1];
    return (
      <div
        className={`split-scroll-toolbar section-scroll-head ${toolbarClassName}`}
        hidden={first && section.hideToolbar}
        data-navigation-ignore=""
        onFocus={pinned ? revealPinnedToolbar : undefined}
      >
        {fixed && !resizeLocked ? (
          <div
            className="split-scroll-handle"
            role="separator"
            tabIndex={0}
            aria-orientation="horizontal"
            aria-label={labels.resize(section.label)}
            aria-valuemin={Math.round(min)}
            aria-valuemax={Math.round(max)}
            aria-valuenow={Math.round(edges[i])}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.focus();
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                id,
                pointer: event.pointerId,
                handle: event.currentTarget,
                top: edges[i],
                start: event.clientY,
                ratio: edges[i] / height,
              };
            }}
            onPointerMove={(e) => move(e, i)}
            onPointerUp={(e) => {
              const current = drag.current;
              if (!current || current.pointer !== e.pointerId) return;
              resetDrag();
              if (current.start !== e.clientY)
                onBoundaryChange(id, {
                  pinned: true,
                  ratio: savedRatio(
                    i,
                    clamp(current.top + e.clientY - current.start, min, max) - shift(i),
                  ),
                });
            }}
            onPointerCancel={resetDrag}
            onLostPointerCapture={resetDrag}
            onKeyDown={(event) => keyResize(event, i, id)}
            onDoubleClick={() => {
              expanded.current.delete(id);
              onBoundaryChange(id, { pinned: true });
            }}
          >
            <Icon name="grip-horizontal" size={12} />
            <strong>{section.label}</strong>
          </div>
        ) : (
          <strong>{section.label}</strong>
        )}
        {section.actions}
        {columnFirst && columnButton}
        {!first && (
          <button
            type="button"
            data-pin={id}
            className="split-scroll-mode-toggle"
            aria-label={pinLabel}
            title={pinLabel}
            aria-pressed={fixed}
            onClick={(event) => {
              focusToggle.current = id;
              const saved = boundaries[id];
              if (saved) onBoundaryChange(id, { ...saved, pinned: !fixed });
              else {
                const board = root.current!;
                const top =
                  event.currentTarget.parentElement!.getBoundingClientRect().top -
                  board.getBoundingClientRect().top +
                  board.scrollTop;
                onBoundaryChange(id, { pinned: true, ratio: clamp(top / height, 0, 1) });
              }
            }}
          >
            <Icon name="split-horizontal" size={15} />
          </button>
        )}
        {!columnFirst && columnButton}
        {(section.collapsible || !first || columnButton) && (
          <CollapseButton
            label={section.label}
            bodyId={`${idPrefix}-${id}`}
            minimized={isMinimized}
            onClick={({ currentTarget }) => {
              const owner = groups[i][0].id;
              const viewport = root.current!.querySelector<HTMLElement>(
                `[data-section-viewport="${CSS.escape(owner)}"]`,
              )!;
              const saved = openScroll.current.get(id);
              if (isMinimized)
                scrollRestore.current = {
                  viewport,
                  sectionId: id,
                  bodyId: `${idPrefix}-${id}`,
                  top: saved?.owner === owner ? saved.top : positions.get(owner)?.top,
                };
              if (!isMinimized) openScroll.current.set(id, { owner, top: viewport.scrollTop });
              currentTarget.focus({ preventScroll: true });
              toggleMinimized(id);
            }}
          />
        )}
      </div>
    );
  };
  return (
    <div
      ref={root}
      className="section-scroll-board"
      data-split-scroll-viewport={sizes.height < total}
      style={{ gridTemplateRows: groups.map((_, i) => `${edges[i + 1] - edges[i]}px`).join(' ') }}
    >
      {groups.map((group, i) => {
        const [first, ...rest] = group;
        const collapsed =
          edges[i + 1] - edges[i] <= minimums[i] + 0.5 && !(minimizedGroups[i] && rest.length);
        return (
          <section key={first.id} data-scroll-group={first.id} aria-label={first.label}>
            {toolbar(first, i, true)}
            <div
              className="section-scroll-viewport"
              data-section-viewport={first.id}
              data-sticky-headings={rest.length > 0 || undefined}
              data-split-scroll-viewport={!collapsed && !minimizedGroups[i]}
              inert={collapsed}
              onScroll={(event) => {
                if (!collapsed && !minimizedGroups[i])
                  positions.set(first.id, {
                    ...positions.get(first.id),
                    top: event.currentTarget.scrollTop,
                  });
              }}
            >
              <div className="section-scroll-content">
                {bodySlot(first)}
                {rest.map((section) => (
                  <div key={section.id}>
                    {toolbar(section, i, false)}
                    {bodySlot(section)}
                    {section.footer && (
                      <div hidden={minimized.has(section.id)}>{section.footer}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
            {first.footer && (
              <div className="split-scroll-footer" hidden={minimized.has(first.id)}>
                {first.footer}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
