import type { ItemActivationModifiers } from './ItemNavigation';

export const pointerControls =
  'input,label,textarea,select,button,a,summary,[contenteditable],[role="button"],[role="menu"],[role="separator"],[data-resize-handle="true"]';

export type ItemPointerEvent = ItemActivationModifiers &
  Pick<
    MouseEvent,
    'target' | 'currentTarget' | 'button' | 'detail' | 'defaultPrevented' | 'preventDefault'
  >;

/** Select on mouse-down once, while keeping activation and descendant controls independent. */
export function createItemPointerSelection<T>(options: {
  enabled(item: T): boolean;
  focus(item: T): void;
  select(item: T, event: ItemPointerEvent): void;
  /** A selected file may start a bulk drag; nonselectable headings also wait for a click. */
  defer?(item: T, event: ItemPointerEvent): boolean;
  /** Trees may treat successive pointer pairs as separate expansion requests. */
  acceptClick?(item: T, event: ItemPointerEvent): boolean;
}) {
  let selectedOnDown: T | undefined;
  const accepts = (item: T, event: ItemPointerEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      !options.enabled(item) ||
      !(event.currentTarget instanceof HTMLElement) ||
      !(event.target instanceof Element) ||
      event.currentTarget.closest('[inert]') ||
      event.currentTarget.matches(':disabled')
    )
      return false;
    const control = event.target.closest(pointerControls + ',[data-navigation-ignore]');
    return !control || control === event.currentTarget;
  };
  const acceptsClick = (item: T, event: ItemPointerEvent) =>
    options.acceptClick?.(item, event) ?? event.detail <= 1;
  return {
    onMouseDown(item: T, event: ItemPointerEvent, nativeDrag = false) {
      selectedOnDown = undefined;
      if (!accepts(item, event)) return;
      // A native drag needs the mouse-down default. Other views own their focus target.
      if (!nativeDrag) event.preventDefault();
      options.focus(item);
      if (!acceptsClick(item, event) || options.defer?.(item, event)) return;
      selectedOnDown = item;
      options.select(item, event);
    },
    onClick(item: T, event: ItemPointerEvent) {
      const alreadySelected = selectedOnDown === item && event.detail !== 0;
      selectedOnDown = undefined;
      if (!accepts(item, event)) return;
      event.preventDefault();
      if (alreadySelected || !acceptsClick(item, event)) return;
      options.focus(item);
      options.select(item, event);
    },
  };
}
