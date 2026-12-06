import type { GalleryItem, GalleryModel } from '../../../shared/image-gallery';
import { ItemNavigation, type ItemActivationModifiers } from '../item-navigation/ItemNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
  registerNavigationRegion,
} from '../item-navigation/background';

export interface GalleryNavigationOptions {
  enabled?(): boolean;
  filterMatch?(item: GalleryItem): boolean;
  /** Explicit non-item surfaces whose background returns focus without changing selection. */
  backgroundSurfaces?: readonly HTMLElement[];
  viewport?(): { top: number; bottom: number };
  more?(): void;
  onNavigate?(item: GalleryItem, modifiers: ItemActivationModifiers, from?: GalleryItem): void;
}

type Card = {
  node: HTMLElement;
  button: HTMLButtonElement | HTMLDivElement;
  check: HTMLInputElement;
};

/** Share primary activation, keep descendant actions native, and limit Tab to the current item. */
export function mountGalleryNavigation(
  container: HTMLElement,
  scroll: HTMLElement,
  cards: ReadonlyMap<string, Card>,
  options: GalleryNavigationOptions,
  frameSelection: boolean,
  activate: (item: GalleryItem, modifiers: ItemActivationModifiers) => void,
  virtual?: {
    ensureRendered(item: GalleryItem): void;
    indexOf(id: string): number;
    gridTarget(index: number, direction: -1 | 1, page: boolean): number;
    reveal(item: GalleryItem): void;
  },
) {
  let model: GalleryModel = {
    items: [],
    cardWidth: 0,
    fit: 'contain',
    selection: 'none',
    empty: '',
  };
  let selectedId: string | undefined;
  const previousTabIndex = container.getAttribute('tabindex');
  const enabled = () => !container.closest('[inert]') && options.enabled?.() !== false;
  const primary = (card: Card) =>
    frameSelection
      ? model.selection === 'multiple' && !card.check.disabled
        ? card.check
        : card.node
      : !card.button.matches(':disabled')
        ? card.button
        : card.node;
  const sync = () => {
    const available = enabled();
    container.tabIndex = available && !cards.size ? 0 : -1;
    for (const [id, card] of cards) {
      const active = available && id === navigation.activeId;
      card.node.tabIndex = active && primary(card) === card.node ? 0 : -1;
      for (const control of card.node.querySelectorAll<HTMLElement>('button,input'))
        control.tabIndex = active && !control.matches(':disabled') ? 0 : -1;
    }
  };
  const navigation = new ItemNavigation<GalleryItem>(() => container, sync);
  const unregister = registerNavigationRegion(container, {
    focusBackground: () => focusBackground(),
  });
  const viewport = () => options.viewport?.() ?? scroll.getBoundingClientRect();
  const onFocus = (event: FocusEvent) => {
    if (!enabled()) return;
    refresh();
    navigation.onFocus(event.target);
  };
  const onBlur = (event: FocusEvent) => {
    if (enabled()) navigation.onBlur(event.relatedTarget);
  };
  const onKey = (event: KeyboardEvent) => {
    if (enabled()) {
      refresh();
      navigation.onKeyDown(event, event.isComposing || event.keyCode === 229);
    }
  };
  let pointerOrigin: EventTarget | undefined;
  const rememberOrigin = (event: PointerEvent) => {
    pointerOrigin = event.target ?? undefined;
    if (enabled()) {
      refresh();
      navigationBackgroundPointerDown(event);
    }
  };
  const backgroundClick = (event: MouseEvent) => {
    // A drag from a search/control can produce a click on its non-interactive ancestor.
    if (enabled()) {
      refresh();
      navigationBackgroundClick(event, event.detail === 0 ? undefined : pointerOrigin);
    }
    pointerOrigin = undefined;
  };
  const focusItem = (id: string, scroll = true) => {
    // A model update during a gesture can leave navigation suspended after pointer-up.
    refresh();
    navigation.focusItem(id, scroll);
  };
  const focusBackground = () => {
    refresh();
    navigation.focusBackground();
  };
  const backgroundDown = (event: PointerEvent) => {
    if (enabled()) navigationBackgroundPointerDown(event, focusBackground);
  };
  container.addEventListener('focusin', onFocus);
  container.addEventListener('focusout', onBlur);
  container.addEventListener('keydown', onKey);
  scroll.addEventListener('pointerdown', rememberOrigin, true);
  scroll.addEventListener('click', backgroundClick);
  for (const surface of options.backgroundSurfaces ?? [])
    surface.addEventListener('pointerdown', backgroundDown);
  const refresh = () => {
    navigation.update({
      items: model.items,
      selectedId,
      suspended: !enabled(),
      layout: model.view === 'list' ? 'list' : 'grid',
      focusTarget: (item) => {
        const card = cards.get(item.id);
        return card ? primary(card) : container;
      },
      onActivate: activate,
      onNavigate: options.onNavigate,
      filterMatch: options.filterMatch,
      viewport,
      reveal: (_item, row) => {
        const box = row.getBoundingClientRect(),
          bounds = viewport();
        if (box.top < bounds.top || box.height > bounds.bottom - bounds.top)
          scroll.scrollTop += box.top - bounds.top;
        else if (box.bottom > bounds.bottom) scroll.scrollTop += box.bottom - bounds.bottom;
      },
      onForwardBoundary: options.more,
      ...virtual,
    });
    sync();
  };
  return {
    activeId: () => navigation.activeId,
    sync,
    commandItem: () => navigation.commandItem,
    focusItem,
    setActiveItem: (id: string) => navigation.setActiveItem(id, false),
    focusBackground,
    register(id: string, node: HTMLElement | null) {
      if (node) node.dataset.navigationItem = id;
      navigation.setElement(id, node);
    },
    prepare(next: GalleryModel) {
      model = next;
      selectedId = next.items.find((item) => item.selected)?.id;
    },
    update(next: GalleryModel) {
      model = next;
      selectedId = next.items.find((item) => item.selected)?.id;
      refresh();
    },
    dispose() {
      unregister();
      for (const surface of options.backgroundSurfaces ?? [])
        surface.removeEventListener('pointerdown', backgroundDown);
      scroll.removeEventListener('pointerdown', rememberOrigin, true);
      scroll.removeEventListener('click', backgroundClick);
      container.removeEventListener('focusin', onFocus);
      container.removeEventListener('focusout', onBlur);
      container.removeEventListener('keydown', onKey);
      if (previousTabIndex === null) container.removeAttribute('tabindex');
      else container.setAttribute('tabindex', previousTabIndex);
    },
  };
}
