import { pointerControls } from './pointer';

const regions = new WeakMap<HTMLElement, () => void>();
const origins = new WeakMap<EventTarget, EventTarget | null>();
const controls = pointerControls + ',[data-navigation-ignore]';

export function registerNavigationRegion(
  root: HTMLElement,
  navigation: { focusBackground(): void },
) {
  root.dataset.navigationRoot = '';
  regions.set(root, navigation.focusBackground);
  return () => {
    regions.delete(root);
    delete root.dataset.navigationRoot;
  };
}

type BackgroundEvent = Pick<
  MouseEvent,
  'target' | 'currentTarget' | 'button' | 'clientX' | 'clientY' | 'defaultPrevented'
>;

function backgroundFocus(
  event: BackgroundEvent,
  origin: EventTarget | null = event.target,
  explicitFocus?: () => void,
) {
  const target = event.target,
    surface = event.currentTarget;
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    !(target instanceof HTMLElement) ||
    !(surface instanceof HTMLElement) ||
    target.closest((explicitFocus ? pointerControls : controls) + ',[data-navigation-item]') ||
    (origin instanceof Element &&
      origin.closest((explicitFocus ? pointerControls : controls) + ',[data-navigation-item]'))
  )
    return;
  for (
    let node: HTMLElement | null = target;
    node && surface.contains(node);
    node = node.parentElement
  ) {
    const rect = node.getBoundingClientRect();
    if (
      (node.scrollHeight > node.clientHeight && event.clientX >= rect.left + node.clientWidth) ||
      (node.scrollWidth > node.clientWidth && event.clientY >= rect.top + node.clientHeight)
    )
      return;
  }
  if (explicitFocus) return explicitFocus;
  const inside = target.closest<HTMLElement>('[data-navigation-root]');
  const scope = target.closest<HTMLElement>('[data-navigation-scope]');
  const owner = scope && surface.contains(scope) ? scope : surface;
  const candidates =
    inside && surface.contains(inside)
      ? [inside]
      : [...owner.querySelectorAll<HTMLElement>('[data-navigation-root]')];
  if (surface.matches('[data-navigation-root]')) candidates.unshift(surface);
  const visible = candidates.filter(
    (node) => !node.closest('[inert]') && node.getClientRects().length && regions.has(node),
  );
  const region =
    visible.find((node) => node.getBoundingClientRect().bottom >= event.clientY) ?? visible.at(-1);
  return region ? regions.get(region) : undefined;
}

/** Own blank space before the browser focuses an ancestor (or another pane). */
export function navigationBackgroundPointerDown(
  event: BackgroundEvent & Pick<PointerEvent, 'pointerType' | 'isPrimary' | 'preventDefault'>,
  explicitFocus?: () => void,
) {
  if (event.currentTarget) origins.set(event.currentTarget, event.target);
  if (event.pointerType !== 'mouse' || !event.isPrimary) return;
  const focus = backgroundFocus(event, event.target, explicitFocus);
  if (!focus) return;
  event.preventDefault();
  focus();
}

/** Click fallback also supports assistive/programmatic clicks without a preceding press. */
export function navigationBackgroundClick(
  event: BackgroundEvent & Pick<MouseEvent, 'detail'>,
  origin = event.detail === 0 ? event.target : (origins.get(event.currentTarget!) ?? event.target),
) {
  backgroundFocus(event, origin)?.();
  if (event.currentTarget) origins.delete(event.currentTarget);
}
