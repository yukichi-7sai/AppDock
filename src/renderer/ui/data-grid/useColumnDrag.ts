import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

type Drop<Id> = { id: Id; edge: 'before' | 'after' };
type Drag<Id> = {
  id: Id;
  owner: HTMLButtonElement;
  pointer: number;
  start: number;
  x: number;
  moving: boolean;
  frame: number;
};

export function useColumnDrag<Id extends string>(
  header: RefObject<HTMLTableSectionElement | null>,
  viewport: RefObject<HTMLElement | null>,
  columns: readonly { id: Id }[],
  firstMovable: number,
  frozenFirst: boolean,
  move?: (id: Id, before?: Id) => void,
) {
  const [drop, setDrop] = useState<Drop<Id>>();
  const [dragging, setDragging] = useState(false);
  const active = useRef<Drag<Id>>(undefined);
  const suppressedClick = useRef<HTMLButtonElement>(undefined);
  const current = useRef({ columns, firstMovable, frozenFirst, move });
  current.current = { columns, firstMovable, frozenFirst, move };

  const finish = () => {
    const drag = active.current;
    if (!drag) return;
    active.current = undefined;
    cancelAnimationFrame(drag.frame);
    if (drag.owner.hasPointerCapture(drag.pointer)) drag.owner.releasePointerCapture(drag.pointer);
    setDrop(undefined);
    setDragging(false);
  };
  useLayoutEffect(() => {
    if (!move) finish();
  }, [!!move]);
  useLayoutEffect(
    () => () => {
      if (active.current) cancelAnimationFrame(active.current.frame);
    },
    [],
  );

  const target = ({ id, x }: Drag<Id>) => {
    const { columns, firstMovable } = current.current;
    const cells = header.current?.rows[0]?.cells;
    const index = columns.findIndex((column) => column.id === id);
    if (!cells || index < firstMovable) return;
    const before = columns.find((column, i) => {
      if (i < firstMovable || column.id === id) return false;
      const rect = cells[i]?.getBoundingClientRect();
      return rect && x < rect.left + rect.width / 2;
    })?.id;
    if (before === columns[index + 1]?.id) return;
    return before === undefined
      ? { id: columns.at(-1)!.id, edge: 'after' as const }
      : { id: before, edge: 'before' as const };
  };

  const update = () => {
    const drag = active.current;
    const scroller = viewport.current;
    if (!drag || !scroller) return;
    const rect = scroller.getBoundingClientRect();
    const frozen = current.current.frozenFirst ? header.current?.rows[0]?.cells[0] : undefined;
    const left = frozen?.getBoundingClientRect().right ?? rect.left + scroller.clientLeft;
    const right = rect.left + scroller.clientLeft + scroller.clientWidth;
    const edge = Math.max(0, Math.min(28, (right - left) / 3));
    if (drag.x < left + edge) scroller.scrollLeft -= Math.min(16, left + edge - drag.x);
    else if (drag.x > right - edge) scroller.scrollLeft += Math.min(16, drag.x - right + edge);
    const next = target(drag);
    setDrop((old) => (old?.id === next?.id && old?.edge === next?.edge ? old : next));
    drag.frame = requestAnimationFrame(update);
  };

  return {
    drop,
    dragging,
    cancel: () => {
      const drag = active.current;
      if (!drag) return false;
      suppressedClick.current = drag.owner;
      finish();
      return true;
    },
    headingProps: (id: Id) => ({
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || active.current) return;
        suppressedClick.current = undefined;
        const owner = event.currentTarget;
        owner.setPointerCapture(event.pointerId);
        active.current = {
          id,
          owner,
          pointer: event.pointerId,
          start: event.clientX,
          x: event.clientX,
          moving: false,
          frame: 0,
        };
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const drag = active.current;
        if (!drag || drag.pointer !== event.pointerId || drag.id !== id) return;
        drag.x = event.clientX;
        if (!drag.moving && Math.abs(drag.x - drag.start) >= 4) {
          suppressedClick.current = drag.owner;
          drag.moving = true;
          setDragging(true);
          update();
        }
      },
      onPointerUp(event: PointerEvent<HTMLButtonElement>) {
        const drag = active.current;
        if (!drag || drag.pointer !== event.pointerId || drag.id !== id) return;
        drag.x = event.clientX;
        // Pointer capture also sends releases outside the button here.
        const { left, right, top, bottom } = drag.owner.getBoundingClientRect();
        if (drag.x < left || drag.x >= right || event.clientY < top || event.clientY >= bottom)
          suppressedClick.current = drag.owner;
        const destination = drag.moving ? target(drag) : undefined;
        finish();
        if (destination)
          current.current.move?.(id, destination.edge === 'before' ? destination.id : undefined);
      },
      onLostPointerCapture(event: PointerEvent<HTMLButtonElement>) {
        if (active.current?.pointer === event.pointerId && active.current.id === id) finish();
      },
      onPointerCancel(event: PointerEvent<HTMLButtonElement>) {
        if (active.current?.pointer === event.pointerId && active.current.id === id) finish();
      },
      onClickCapture(event: React.MouseEvent<HTMLButtonElement>) {
        if (event.detail === 0 || suppressedClick.current !== event.currentTarget) return;
        suppressedClick.current = undefined;
        // Suppress the invoker's sort command after a pointer drag. Keyboard clicks still sort.
        event.preventDefault();
        event.stopPropagation();
      },
    }),
  };
}
