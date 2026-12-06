import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject,
} from 'react';
import type { UiCommand } from '../../shared/commands';
import { syncObservedElements } from '../settings-ui/virtual-rows-state';

/** Variable-height rows retain the selected/focused option and search the complete catalogue. */
export function useVirtualCommands(
  commands: UiCommand[],
  selected: number,
  layoutKey: unknown,
  list: RefObject<HTMLDivElement | null>,
) {
  const heights = useRef(new Map<string, number>());
  const precedingAdjustment = useRef(0);
  const measuredChange = useRef(false);
  const revealId = useRef<string | undefined>(undefined);
  const [measurement, setMeasurement] = useState(0);
  const [viewport, setViewport] = useState({ top: 0, height: 400, width: 0 });
  const [focusedId, setFocusedId] = useState<string>();
  const [focusRequest, setFocusRequest] = useState<{ id: string; edge: 'first' | 'last' }>();
  const indices = useMemo(() => new Map(commands.map((c, i) => [c.id, i])), [commands]);
  const offsets = useMemo(() => {
    const values = [0];
    for (const command of commands)
      values.push(values.at(-1)! + (heights.current.get(command.id) ?? 64));
    return values;
  }, [commands, measurement]);
  const readViewport = () => {
    const el = list.current;
    if (!el) return;
    const next = { top: el.scrollTop, height: el.clientHeight, width: el.clientWidth };
    setViewport((previous) =>
      previous.top === next.top && previous.height === next.height && previous.width === next.width
        ? previous
        : next,
    );
  };
  useLayoutEffect(() => {
    heights.current.clear();
    setMeasurement((n) => n + 1);
  }, [layoutKey, viewport.width]);
  useLayoutEffect(() => {
    readViewport();
    const observer = new ResizeObserver(readViewport);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  const indexAt = useCallback(
    (position: number) => {
      let low = 0,
        high = commands.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (offsets[middle + 1] <= position) low = middle + 1;
        else high = middle;
      }
      return low;
    },
    [commands.length, offsets],
  );
  const rows = useMemo(() => {
    const start = indexAt(Math.max(0, viewport.top - viewport.height));
    const end = Math.min(commands.length, indexAt(viewport.top + viewport.height * 2) + 1);
    const visible = new Set<number>();
    for (let index = start; index < end; index++) visible.add(index);
    if (selected >= 0 && selected < commands.length) visible.add(selected);
    const focused = focusedId === undefined ? undefined : indices.get(focusedId);
    if (focused !== undefined) visible.add(focused);
    return [...visible].sort((a, b) => a - b).map((index) => ({ index, top: offsets[index] }));
  }, [commands, offsets, indexAt, viewport, selected, focusedId, indices]);
  useLayoutEffect(() => {
    if (list.current && precedingAdjustment.current) {
      // Apply after the new total height reaches the DOM so the browser cannot clamp it to old bounds.
      list.current.scrollTop += precedingAdjustment.current;
      precedingAdjustment.current = 0;
      readViewport();
    }
  }, [offsets]);
  const latest = useRef({ commands, offsets });
  latest.current = { commands, offsets };
  const rowObserver = useRef<ResizeObserver | null>(null);
  const observedRows = useRef(new Set<Element>());
  const measureRows = () => {
    const el = list.current;
    if (!el) return;
    const { commands: currentCommands, offsets: currentOffsets } = latest.current;
    let changed = false,
      precedingDelta = 0;
    for (const row of el.querySelectorAll<HTMLElement>('[data-palette-index]')) {
      const index = Number(row.dataset.paletteIndex),
        id = currentCommands[index]?.id;
      if (!id) continue;
      const height =
        row.getBoundingClientRect().height +
        parseFloat(getComputedStyle(row).marginBottom || '0');
      const previous = heights.current.get(id) ?? 64;
      if (Math.abs(height - previous) < 0.1 && heights.current.has(id)) continue;
      heights.current.set(id, height);
      if (currentOffsets[index + 1] <= el.scrollTop) precedingDelta += height - previous;
      changed = true;
    }
    if (changed) {
      // Keep the visible rows anchored as previously unseen descriptions are measured.
      precedingAdjustment.current += precedingDelta;
      measuredChange.current = true;
      setMeasurement((n) => n + 1);
    }
  };
  useEffect(
    () => () => {
      rowObserver.current?.disconnect();
      rowObserver.current = null;
      observedRows.current.clear();
    },
    [],
  );
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    measuredChange.current = false;
    measureRows();
    if (!rowObserver.current) rowObserver.current = new ResizeObserver(measureRows);
    syncObservedElements(
      observedRows.current,
      el.querySelectorAll('[data-palette-index]'),
      rowObserver.current,
    );
  }, [rows, commands, layoutKey, viewport.width]);
  useLayoutEffect(() => {
    revealId.current = commands[selected]?.id;
  }, [selected, commands, viewport.height, viewport.width]);
  useLayoutEffect(() => {
    if (!focusRequest) return;
    const index = indices.get(focusRequest.id);
    const row = list.current?.querySelector<HTMLElement>(`[data-palette-index="${index}"]`);
    const buttons = row?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
    const target = focusRequest.edge === 'last' ? buttons?.[buttons.length - 1] : buttons?.[0];
    if (target) {
      target.focus({ preventScroll: true });
      revealId.current = focusRequest.id;
    }
    setFocusRequest(undefined);
  }, [focusRequest, indices]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !revealId.current) return;
    const index = indices.get(revealId.current);
    const row = el.querySelector<HTMLElement>(`[data-palette-index="${index}"]`);
    row?.scrollIntoView({ block: 'nearest' });
    // A distant selection can expose unmeasured rows. Follow it until geometry settles,
    // then release it so normal scrolling can move away from the selected option.
    const settled = !measuredChange.current && el.scrollTop === viewport.top;
    readViewport();
    if (settled) revealId.current = undefined;
  }, [rows, offsets, viewport.top, indices, commands]);
  return {
    retain: setFocusedId,
    pageTarget(item: UiCommand, direction: -1 | 1) {
      const index = indices.get(item.id)!;
      const target = indexAt(offsets[index] + direction * viewport.height);
      const next = direction > 0 ? Math.max(index + 1, target) : Math.min(index - 1, target);
      return commands[Math.max(0, Math.min(commands.length - 1, next))].id;
    },
    rows,
    totalHeight: offsets.at(-1)!,
    onScroll: readViewport,
    focus(index: number, edge: 'first' | 'last') {
      const id = commands[index]?.id;
      if (id) {
        setFocusedId(id);
        setFocusRequest({ id, edge });
      }
    },
    trackFocus(target: EventTarget) {
      setFocusedId(
        (target as Element).closest<HTMLElement>('[data-command-id]')?.dataset.commandId,
      );
    },
  };
}
