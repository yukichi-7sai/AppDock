import geometry from '../../shared/gesture-stroke-icon.json';
import type { IndicatorDirection } from '../../shared/gesture-indicator';
import type { TriggerStack } from '../../shared/trigger-stacks';
import { Icon } from '../../shared/ui-icons';
import { GestureActionIcon } from './GestureActionIcon';

const { directions, size, strokeWidth, startRadius } = geometry;
const isDirection = (value: string | undefined): value is IndicatorDirection =>
  value !== undefined && directions.includes(value);

/** A dot marks the start. Opposite directions use two lanes so the return stroke stays visible. */
function Movement({ first, second }: { first: IndicatorDirection; second?: IndicatorDirection }) {
  const heading = directions.indexOf(first);
  const turn = second ? (directions.indexOf(second) - heading + 4) % 4 : 0;
  const variant = geometry.turns[turn];
  const { start, path } = geometry.shapes[variant.shape];
  const center = size / 2;
  return (
    <svg
      width="26"
      height="26"
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <g transform={`rotate(${heading * 90} ${center} ${center})`}>
        <g transform={variant.transform || undefined}>
          <circle cx={start[0]} cy={start[1]} r={startRadius} fill="currentColor" stroke="none" />
          <path d={path} />
        </g>
      </g>
    </svg>
  );
}

export function GestureStrokeIcon({ kind, input }: Pick<TriggerStack, 'kind' | 'input'>) {
  if (kind === 'shortcuts' || input.startsWith('key:')) return <Icon name="keyboard" />;
  const touchpad = kind === 'touchpad-gestures';
  const [action, second] = (
    touchpad ? (input.split('.')[1] ?? '') : input.replace(/^move-/, '')
  ).split('-');
  if (isDirection(action))
    return <Movement first={action} second={isDirection(second) ? second : undefined} />;
  if (input === 'click-left' || input === 'click-middle')
    return <GestureActionIcon action={input} />;
  if (action === 'wheel') return <GestureActionIcon action={second === 'up' ? 'up' : 'down'} />;
  if (action === 'tap' || action === 'click') return <GestureActionIcon action={action} />;
  return <Icon name={touchpad ? 'touchpad' : 'mouse'} />;
}
