export type ButtonGroupLayout = 'horizontal' | 'vertical' | 'grid';

type GroupKeyEvent = Pick<
  KeyboardEvent,
  | 'key'
  | 'target'
  | 'currentTarget'
  | 'defaultPrevented'
  | 'ctrlKey'
  | 'shiftKey'
  | 'altKey'
  | 'metaKey'
  | 'preventDefault'
  | 'stopPropagation'
> & { nativeEvent?: KeyboardEvent; isComposing?: boolean; keyCode?: number };

const groupSelector = '[data-button-group]';
const ownedKeys =
  'input,textarea,select,[contenteditable]:not([contenteditable="false"]),' +
  '[role="menu"],[role="menubar"],[role="tablist"],[role="tree"],' +
  '[role="listbox"],[role="grid"],[role="radio"],[role="slider"],[role="spinbutton"],' +
  '[role="combobox"],[data-shortcut-recorder],[data-button-group-ignore]';

/** Read live controls so filtering, disabled fieldsets and nested groups keep their ownership. */
function controls(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('button,a[href]')].filter(
    (element) =>
      element.closest(groupSelector) === root &&
      !element.closest(ownedKeys) &&
      !element.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"]') &&
      !element.matches(':disabled') &&
      element.tabIndex >= 0 &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === 'visible',
  );
}

function adjacentRow(items: HTMLElement[], index: number, direction: number) {
  const origin = items[index].getBoundingClientRect();
  const centerX = origin.left + origin.width / 2;
  const centerY = origin.top + origin.height / 2;
  let next = index;
  let rowDistance = Infinity;
  let columnDistance = Infinity;
  for (let i = 0; i < items.length; i++) {
    const rect = items[i].getBoundingClientRect();
    // Different-height buttons on the same row still overlap vertically.
    if (Math.min(origin.bottom, rect.bottom) > Math.max(origin.top, rect.top)) continue;
    const y = direction * (rect.top + rect.height / 2 - centerY);
    if (y <= 0) continue;
    const x = Math.abs(rect.left + rect.width / 2 - centerX);
    if (y < rowDistance - 0.5 || (Math.abs(y - rowDistance) <= 0.5 && x < columnDistance)) {
      next = i;
      rowDistance = y;
      columnDistance = x;
    }
  }
  return next;
}

/** Augment native Tab/click/activation without changing tabindex, roles or selection. */
export function onButtonGroupKeyDown(event: GroupKeyEvent, groupRoot?: EventTarget | null) {
  const native = event.nativeEvent ?? event;
  if (
    event.defaultPrevented ||
    native.isComposing ||
    native.keyCode === 229 ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.metaKey
  )
    return;
  const root = groupRoot ?? event.currentTarget;
  const target = event.target;
  if (
    !(root instanceof HTMLElement) ||
    !(target instanceof Element) ||
    target.closest(groupSelector) !== root ||
    target.closest(ownedKeys)
  )
    return;
  const layout = root.dataset.buttonGroup as ButtonGroupLayout;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
    return;
  const items = controls(root);
  const index = items.indexOf(target.closest<HTMLElement>('button,a[href]')!);
  if (index < 0) return;
  let next = index;
  if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (layout === 'vertical') return;
    const direction =
      (event.key === 'ArrowRight' ? 1 : -1) * (getComputedStyle(root).direction === 'rtl' ? -1 : 1);
    next = Math.max(0, Math.min(items.length - 1, index + direction));
  } else {
    if (layout === 'horizontal') return;
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    next =
      layout === 'vertical'
        ? Math.max(0, Math.min(items.length - 1, index + direction))
        : adjacentRow(items, index, direction);
  }
  event.preventDefault();
  event.stopPropagation();
  if (next !== index) {
    items[next].focus({ preventScroll: true });
    items[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

/** Spread onto the existing group container; no wrapper, tab stop or ARIA role is added. */
export function buttonGroupProps(layout: ButtonGroupLayout = 'grid') {
  return { 'data-button-group': layout, onKeyDown: onButtonGroupKeyDown };
}
