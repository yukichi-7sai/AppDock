import { readCommandTarget, type CommandTarget, type TriggerContext } from './command-conditions';
import type { GestureContext } from './gestures';
import { touchpadGestureTypes, type TouchpadGestureId } from './touchpad-gestures';

export interface TouchpadIndicatorItem {
  session: number;
  gesture: TouchpadGestureId;
  phase: 'tracking' | 'ready' | 'neutral';
  window: string;
  context: string;
  target: CommandTarget;
  placement: { origin: Point; windowCenter: Point; monitorCenter: Point };
}
interface Point {
  x: number;
  y: number;
}
export interface TouchpadIndicatorSnapshot {
  revision: number;
  sequence: number;
  items: TouchpadIndicatorItem[];
}

export function readTouchpadIndicatorSnapshot(raw: unknown): TouchpadIndicatorSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return;
  const value = raw as TouchpadIndicatorSnapshot;
  if (
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !Number.isSafeInteger(value.sequence) ||
    value.sequence < 1 ||
    !Array.isArray(value.items)
  )
    return;
  const point = (p: Point | undefined) =>
    p && [p.x, p.y].every((n) => Number.isInteger(n) && Math.abs(n) <= 2147483647);
  const items: TouchpadIndicatorItem[] = [];
  const sessions = new Set<number>();
  for (const item of value.items) {
    if (
      !item ||
      typeof item !== 'object' ||
      !Number.isSafeInteger(item.session) ||
      item.session < 1 ||
      sessions.has(item.session) ||
      !touchpadGestureTypes.some(
        ([id]) => id === item.gesture && !id.endsWith('.tap') && !id.endsWith('.click'),
      ) ||
      !['tracking', 'ready', 'neutral'].includes(item.phase) ||
      typeof item.window !== 'string' ||
      !/^\d{1,20}$/.test(item.window) ||
      typeof item.context !== 'string' ||
      !point(item.placement?.origin) ||
      !point(item.placement?.windowCenter) ||
      !point(item.placement?.monitorCenter)
    )
      return;
    const target = readCommandTarget(item.target);
    if (!target || target.window !== item.window) return;
    sessions.add(item.session);
    items.push({
      session: item.session,
      gesture: item.gesture,
      phase: item.phase,
      window: item.window,
      context: item.context,
      target,
      placement: structuredClone(item.placement),
    });
  }
  return { revision: value.revision, sequence: value.sequence, items };
}

/** Preview and execution share the exact captured host/foreground context contract. */
export function touchpadTriggerContext(
  press: { window: string; context: string; target?: CommandTarget },
  current: GestureContext,
): TriggerContext {
  const matches = press.window === current.window && press.context === JSON.stringify(current);
  return {
    host: matches
      ? {
          focused: current.appFocused,
          appletId: current.appletId,
          pageId: current.pageId,
          ...(current.subpageId && { subpageId: current.subpageId }),
        }
      : { focused: false },
    target: press.target,
  };
}
