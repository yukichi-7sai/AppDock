import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { useHostTranslation } from '../HostTranslation';
import { IconButton } from '../ui/controls/IconButton';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import './page-panes.css';

export interface PagePaneSlot {
  open: boolean;
  hidden?: boolean;
  title: string;
  width: number;
  minWidth: number;
  preserveWidth?: boolean;
  widthLabel: string;
  closable?: boolean;
  showHeader?: boolean;
  onWidth(width: number, commit: boolean): void;
  onResizing?(active: boolean): void;
  resizeScope?: string;
  onClose?(): void;
  children: ReactNode;
  bodyRef?: (body: HTMLDivElement | null) => void;
  element?: RefObject<HTMLElement | null>;
  className?: string;
}
const visibility = new Map<string, { left: boolean; right: boolean }>();

/** Presentation state lasts for this renderer session and belongs to a stable page key. */
export function usePagePaneVisibility(pageKey: string) {
  const initial = () => ({ pageKey, ...(visibility.get(pageKey) ?? { left: true, right: false }) });
  const [state, setState] = useState(initial);
  if (state.pageKey !== pageKey) setState(initial());
  const set = (side: 'left' | 'right', open: boolean) => {
    setState((current) => {
      const next = { ...(current.pageKey === pageKey ? current : initial()), [side]: open };
      visibility.set(pageKey, { left: next.left, right: next.right });
      return next;
    });
  };
  return { ...state, set };
}

/** Each row scrolls at its minimum width. An optional right overlay has its own width budget. */
export function PagePaneLayout({
  left,
  additionalLeft = [],
  right,
  additionalRight = [],
  rightGroup,
  children,
  element,
  mainMinWidth = 240,
  preserveLeftWidth = false,
}: {
  left?: PagePaneSlot;
  additionalLeft?: (PagePaneSlot & { id: string })[];
  right?: PagePaneSlot;
  additionalRight?: (PagePaneSlot & { id: string })[];
  rightGroup?: { overlay: boolean; render(panes: ReactNode): ReactNode };
  children: ReactNode;
  element: RefObject<HTMLDivElement | null>;
  mainMinWidth?: number;
  preserveLeftWidth?: boolean;
}) {
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const node = element.current!;
    const observer = new ResizeObserver(() => setAvailable(node.clientWidth));
    observer.observe(node);
    setAvailable(node.clientWidth);
    return () => observer.disconnect();
  }, []);
  const leftSlots: (PagePaneSlot | undefined)[] = [left, ...additionalLeft];
  const rightSlots = [...additionalRight, right];
  const overlay = rightGroup?.overlay;
  const row = measure(overlay ? leftSlots : [...leftSlots, ...rightSlots], mainMinWidth);
  const rightRow = overlay ? measure(rightSlots, 0) : row;
  const rightPanes = (
    <>
      {additionalRight.map((slot) => slot.open && rightRow.pane(slot, 'secondary-right', slot.id))}
      {right?.open && rightRow.pane(right, 'right')}
    </>
  );
  return (
    <div ref={element} className="page-pane-layout" data-page-pane-layout>
      <div
        className="page-pane-row"
        style={{ '--page-pane-row-min-width': `${row.minimum}px` } as CSSProperties}
      >
        {left?.open && row.pane(left, 'left')}
        {additionalLeft.map((slot) => slot.open && row.pane(slot, 'secondary-left', slot.id))}
        <div
          className="page-pane-main"
          style={{ '--page-pane-main-min-width': `${mainMinWidth}px` } as CSSProperties}
        >
          {children}
        </div>
        {rightGroup ? rightGroup.render(rightPanes) : rightPanes}
      </div>
    </div>
  );

  function measure(candidates: (PagePaneSlot | undefined)[], reserved: number) {
    const slots = candidates.filter((slot): slot is PagePaneSlot => !!slot?.open && !slot.hidden);
    const preferred = (slot: PagePaneSlot) => Math.max(slot.minWidth, slot.width);
    const separatorWidth = 7;
    const minimumFor = (slot: PagePaneSlot) =>
      slot.preserveWidth || (preserveLeftWidth && leftSlots.includes(slot))
        ? preferred(slot)
        : slot.minWidth;
    const minimum = slots.reduce((sum, slot) => sum + minimumFor(slot) + separatorWidth, reserved);
    const total = slots.reduce((sum, slot) => sum + preferred(slot) + separatorWidth, reserved);
    const spare = total - minimum;
    const ratio = spare ? Math.min(1, Math.max(0, available - minimum) / spare) : 1;
    const width = (slot: PagePaneSlot) =>
      minimumFor(slot) + (preferred(slot) - minimumFor(slot)) * ratio;
    const pane = (slot: PagePaneSlot, side: PaneSide, key: string = side) => (
      <PagePane
        key={key}
        slot={slot}
        side={side}
        width={width(slot)}
        maximum={Math.max(
          minimumFor(slot),
          available -
            reserved -
            separatorWidth -
            slots.reduce(
              (sum, other) =>
                other === slot || other.preserveWidth || (preserveLeftWidth && other === right)
                  ? sum
                  : sum + minimumFor(other) + separatorWidth,
              0,
            ),
        )}
      />
    );
    return { minimum, pane };
  }
}

export function PagePaneHeading({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose?(): void;
  children?: ReactNode;
}) {
  const { t } = useHostTranslation();
  return (
    <header className="page-pane-heading" {...buttonGroupProps()}>
      <h2>{title}</h2>
      {children}
      {onClose && <IconButton icon="close" label={t('common.close')} onClick={onClose} />}
    </header>
  );
}

type PaneSide = 'left' | 'secondary-left' | 'right' | 'secondary-right';

function PagePane({
  slot,
  side,
  width,
  maximum,
}: {
  slot: PagePaneSlot;
  side: PaneSide;
  width: number;
  maximum: number;
}) {
  const onRight = side === 'right' || side === 'secondary-right';
  const current = useRef(slot);
  current.current = slot;
  const dragging = useRef<
    { x: number; width: number; original: number; value: number; resizeScope?: string } | undefined
  >(undefined);
  const divider = useRef<HTMLDivElement>(null);
  const cancel = () => {
    if (!dragging.current) return;
    const original = dragging.current.original;
    dragging.current = undefined;
    current.current.onWidth(original, false);
    current.current.onResizing?.(false);
  };
  useLayoutEffect(() => {
    if (dragging.current && (dragging.current.resizeScope !== slot.resizeScope || slot.hidden)) {
      // The previous divider and its draft belong to a different saved layout.
      dragging.current = undefined;
      slot.onResizing?.(false);
    }
  }, [slot.resizeScope, slot.hidden]);
  useLayoutEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
    };
  }, []);
  const clamp = (value: number) => Math.max(slot.minWidth, Math.min(maximum, Math.round(value)));
  const splitter = (
    <div
      ref={divider}
      className="page-pane-splitter"
      role="separator"
      tabIndex={0}
      aria-label={slot.widthLabel}
      aria-orientation="vertical"
      aria-valuemin={slot.minWidth}
      aria-valuemax={maximum}
      aria-valuenow={Math.round(width)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        slot.onResizing?.(true);
        dragging.current = {
          x: e.clientX, width, original: slot.width, value: slot.width, resizeScope: slot.resizeScope,
        };
      }}
      onPointerMove={(e) => {
        const drag = dragging.current;
        if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        drag.value = clamp(drag.width + (e.clientX - drag.x) * (onRight ? -1 : 1));
        slot.onWidth(drag.value, false);
      }}
      onPointerUp={(e) => {
        const drag = dragging.current;
        if (!drag) return;
        dragging.current = undefined;
        slot.onResizing?.(false);
        e.currentTarget.releasePointerCapture(e.pointerId);
        slot.onWidth(drag.value, true);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        if (e.key === 'Escape' && dragging.current) {
          e.preventDefault();
          e.stopPropagation();
          cancel();
          return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const sign = onRight ? -1 : 1;
        const values: Record<string, number> = {
          ArrowLeft: width - 8 * sign,
          ArrowRight: width + 8 * sign,
          Home: slot.minWidth,
          End: maximum,
        };
        if (values[e.key] === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        slot.onWidth(clamp(values[e.key]), true);
      }}
    />
  );
  return (
    <>
      {onRight && !slot.hidden && splitter}
      <aside
        ref={slot.element}
        className={`page-pane ${slot.className ?? ''}`}
        data-page-pane={side}
        aria-label={slot.title}
        hidden={slot.hidden}
        style={{ '--page-pane-width': `${width}px` } as CSSProperties}
      >
        {slot.showHeader !== false && (
          <PagePaneHeading
            title={slot.title}
            onClose={slot.closable === false ? undefined : slot.onClose}
          />
        )}
        <div className="page-pane-body" ref={slot.bodyRef}>
          {slot.children}
        </div>
      </aside>
      {!onRight && !slot.hidden && splitter}
    </>
  );
}
