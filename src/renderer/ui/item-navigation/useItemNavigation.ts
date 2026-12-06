import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { ItemNavigation, type ItemNavigationOptions, type NavigationItem } from './ItemNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
  registerNavigationRegion,
} from './background';
import { createItemPointerSelection, type ItemPointerEvent } from './pointer';
export type { NavigationItem } from './ItemNavigation';

/** React adapter; rendering, semantics and selection remain owned by the caller. */
export function useItemNavigation<T extends NavigationItem>(
  options: ItemNavigationOptions<T> & {
    onPointerSelect?(item: T, event: ItemPointerEvent): void;
    deferPointerSelection?(item: T, event: ItemPointerEvent): boolean;
    acceptPointerClick?(item: T, event: ItemPointerEvent): boolean;
  },
) {
  const root = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const instance = useRef<ItemNavigation<T> | null>(null);
  if (!instance.current)
    instance.current = new ItemNavigation(
      () => root.current,
      () => redraw((n) => n + 1),
    );
  const navigation = instance.current;
  const current = useRef(options);
  current.current = options;
  const pointer = useRef<ReturnType<typeof createItemPointerSelection<string>> | null>(null);
  if (!pointer.current)
    pointer.current = createItemPointerSelection<string>({
      enabled: () =>
        current.current.enabled !== false &&
        !current.current.suspended &&
        !!current.current.onPointerSelect,
      focus: (id) => navigation.focusItem(id, false),
      select: (id, event) => {
        const item = current.current.items.find((item) => item.id === id);
        if (item) current.current.onPointerSelect?.(item, event);
      },
      defer: (id, event) => {
        const item = current.current.items.find((item) => item.id === id);
        return !!item && !!current.current.deferPointerSelection?.(item, event);
      },
      acceptClick: (id, event) => {
        const item = current.current.items.find((item) => item.id === id);
        return !!item && (current.current.acceptPointerClick?.(item, event) ?? event.detail <= 1);
      },
    });
  const activeId = navigation.resolveActiveId(options);
  useLayoutEffect(() => navigation.update(options, activeId));
  const registeredRoot = useRef<HTMLDivElement | null>(null);
  const unregisterRegion = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    const node = root.current;
    if (registeredRoot.current === node) return;
    unregisterRegion.current?.();
    registeredRoot.current = node;
    unregisterRegion.current = node ? registerNavigationRegion(node, navigation) : undefined;
  });
  useLayoutEffect(
    () => () => {
      unregisterRegion.current?.();
      unregisterRegion.current = undefined;
      registeredRoot.current = null;
    },
    [],
  );
  return {
    activeId,
    focusItem: navigation.focusItem,
    setActiveItem: navigation.setActiveItem,
    moveActiveItem: navigation.moveActiveItem,
    commandItem: () => navigation.commandItem,
    focusBackground: navigation.focusBackground,
    itemProps: (id: string, { nativeDrag = false } = {}) => ({
      ref: (element: HTMLElement | null) => navigation.setElement(id, element),
      'data-navigation-item': id,
      tabIndex: options.enabled !== false && id === activeId ? 0 : -1,
      onMouseDown: (event: MouseEvent<HTMLElement>) =>
        pointer.current!.onMouseDown(id, event, nativeDrag),
      onClick: (event: MouseEvent<HTMLElement>) => pointer.current!.onClick(id, event),
    }),
    rootProps: {
      ref: root,
      onClick: navigationBackgroundClick,
      onPointerDownCapture: navigationBackgroundPointerDown,
      tabIndex: options.enabled !== false && !options.items.length ? 0 : -1,
      onFocusCapture: (event: FocusEvent<HTMLDivElement>) => navigation.onFocus(event.target),
      onBlurCapture: (event: FocusEvent<HTMLDivElement>) => navigation.onBlur(event.relatedTarget),
      onKeyDown: (event: KeyboardEvent<HTMLDivElement>) =>
        navigation.onKeyDown(event, event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229),
    },
  };
}
