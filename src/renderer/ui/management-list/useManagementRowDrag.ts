import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { moveOrderIds } from '../../../shared/order-list';

type DropTarget = { id: string; edge: 'before' | 'after' };

/** Keep the list in place during a drag. Only the current insertion line changes. */
export function useManagementRowDrag(
  viewport: RefObject<HTMLDivElement | null>,
  keys: readonly string[],
  enabled: boolean,
  onMove: (source: string, next: string[], original: readonly string[]) => void,
) {
  const cancel = useRef<() => void>(undefined);
  const [target, setTarget] = useState<DropTarget>();
  const signature = JSON.stringify(keys);
  useLayoutEffect(() => {
    return () => cancel.current?.();
  }, [enabled, signature]);

  function start(event: PointerEvent<HTMLButtonElement>, source: string) {
    const list = viewport.current;
    if (!enabled || !list || cancel.current || !event.isPrimary || event.button !== 0) return;

    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    const pointer = event.pointerId;
    const document = list.ownerDocument;
    const initial = { x: event.clientX, y: event.clientY };
    let position = initial;
    let dragging = false;
    let previousFrame = 0;
    let frame = 0;
    let drop: DropTarget | undefined;

    // The viewport survives row virtualization, including when the source scrolls away.
    list.setPointerCapture(pointer);

    const measure = () => {
      const bounds = list.getBoundingClientRect();
      const top = Math.max(
        bounds.top,
        list.querySelector('thead')?.getBoundingClientRect().bottom ?? bounds.top,
      );
      const bottom = bounds.top + list.clientHeight;
      const inside =
        position.x >= bounds.left &&
        position.x < bounds.left + list.clientWidth &&
        position.y >= bounds.top &&
        position.y < bottom;
      drop = undefined;
      if (!inside || bottom <= top) return undefined;
      const y = Math.max(top, position.y);
      for (const row of list.querySelectorAll<HTMLTableRowElement>('tr[data-management-row]')) {
        const box = row.getBoundingClientRect();
        if (box.bottom <= top || box.top >= bottom) continue;
        const id = row.dataset.managementRow!;
        if (y < (box.top + box.bottom) / 2) {
          drop = { id, edge: 'before' };
          break;
        }
        drop = { id, edge: 'after' };
      }
      return { top, bottom };
    };

    const update = (now: number) => {
      const bounds = measure();
      const next = drop && keys.indexOf(drop.id) + (drop.edge === 'after' ? 1 : 0);
      const from = keys.indexOf(source);
      const marker = next === from || next === from + 1 ? undefined : drop;
      setTarget((previous) =>
        previous?.id === marker?.id && previous?.edge === marker?.edge ? previous : marker,
      );
      if (bounds && previousFrame) {
        const zone = Math.min(48, (bounds.bottom - bounds.top) / 3);
        const fromTop = Math.max(0, Math.min(1, (bounds.top + zone - position.y) / zone));
        const fromBottom = Math.max(0, (position.y - (bounds.bottom - zone)) / zone);
        const delta = (fromBottom - fromTop) * Math.min(now - previousFrame, 32);
        if (delta) list.scrollTop += Math.sign(delta) * Math.ceil(Math.abs(delta));
      }
      previousFrame = now;
      frame = requestAnimationFrame(update);
    };

    const cleanup = () => {
      cancel.current = undefined;
      cancelAnimationFrame(frame);
      setTarget(undefined);
      list.removeAttribute('data-reordering');
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerup', release);
      list.removeEventListener('pointercancel', lost);
      list.removeEventListener('lostpointercapture', lost);
      document.removeEventListener('keydown', escape, true);
      if (list.hasPointerCapture(pointer)) list.releasePointerCapture(pointer);
    };
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer) return;
      position = { x: event.clientX, y: event.clientY };
      if (dragging || Math.hypot(position.x - initial.x, position.y - initial.y) < 5) return;
      dragging = true;
      list.dataset.reordering = '';
      frame = requestAnimationFrame(update);
    };
    const release = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== pointer) return;
      position = { x: event.clientX, y: event.clientY };
      if (dragging) measure();
      const next = drop && moveOrderIds(keys, source, drop.id, drop.edge === 'after');
      cleanup();
      if (next) onMove(source, next, keys);
    };
    const lost = (event: globalThis.PointerEvent) => {
      if (event.pointerId === pointer) cleanup();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      cleanup();
    };
    cancel.current = cleanup;
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerup', release);
    list.addEventListener('pointercancel', lost);
    list.addEventListener('lostpointercapture', lost);
    document.addEventListener('keydown', escape, true);
  }

  return { target, start };
}
