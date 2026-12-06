import { hostText } from '../../../shared/i18n';
import {
  gallerySize,
  validGalleryWidth,
  type GalleryAnchor,
  type GalleryItem,
  type GalleryModel,
  type GallerySize,
} from '../../../shared/image-gallery';
export * from '../../../shared/image-gallery';
import { mountGalleryInteractions, type GalleryInteractions } from './interactions';
import { mountGalleryGroupHint } from './group-hint';
import { mountGalleryNavigation, type GalleryNavigationOptions } from './navigation';
import { VirtualGalleryGrid } from './virtual-grid';
import type { ItemActivationModifiers } from '../item-navigation/ItemNavigation';
import { createItemPointerSelection } from '../item-navigation/pointer';
import { mountPreviewNavigation } from '../media-preview/navigation';

export interface GalleryOptions {
  errorText?: string;
  /** Show the complete group list; the owning surface provides wrapping/scrolling. */
  expandLabels?: boolean;
  /** Fit a prefix into the card's label area and expose the remaining memberships together. */
  fitLabels?: boolean;
  groupHints?: boolean;
  selectGroup?(id: string): void;
  size?: GallerySize;
  /** Selection policy belongs to the owner; keyboard activation passes the same modifiers. */
  clickSelect?(id: string, event: ItemActivationModifiers): void;
  /** Mouse-down selects new files; selected files retain a possible multi-file drag. */
  frameSelection?: boolean;
  navigation?: GalleryNavigationOptions;
  context?(id: string, event: MouseEvent | KeyboardEvent, opener: HTMLElement): void;
  interactions?: GalleryInteractions;
  scrollElement: HTMLElement;
  /** Item anchoring is the default; file browsers can keep the viewport offset on reorder. */
  scrollAnchor?: 'item' | 'offset';
  /** Responsive, uniformly sized cards inside a scrolling viewport. */
  virtualGrid?: boolean;
  decorate?(node: HTMLElement, item: GalleryItem): void;
  image(assetId: string, edge: number): Promise<string>;
  /** Trusted icon template shown until the optional asset is ready, or if it cannot be read. */
  symbol?(item: GalleryItem): Element | undefined;
  select(id: string, selected: boolean): void;
  activate(id: string): void;
  action(id: string, actionId: string): void;
}
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};
type Card = {
  node: HTMLElement;
  button: HTMLButtonElement | HTMLDivElement;
  image: HTMLImageElement;
  symbol: HTMLElement;
  text: HTMLElement;
  check: HTMLInputElement;
  checkArea: HTMLLabelElement;
  title: HTMLElement;
  detail: HTMLElement;
  detailText: HTMLElement;
  cardSize: HTMLElement;
  metadata: HTMLElement;
  listText: HTMLElement;
  labels: HTMLElement;
  status: HTMLElement;
  actions: HTMLElement;
  item: GalleryItem;
  visible: boolean;
  edge: number;
  requested: number;
  generation: number;
  loading: boolean;
};
export function isOriginalImageUrl(source: string) {
  return /^appdock:\/\/host\/media-original\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(
    source,
  );
}
const safeImage = (source: string) =>
  /^(data:image\/(?:png|jpeg|webp);base64,|blob:|appdock:\/\/page-images\/)/.test(source) ||
  isOriginalImageUrl(source);
/** Keyed DOM updates preserve focused controls, decoded images and the visible anchor. */
export function mountImageGallery(container: HTMLElement, options: GalleryOptions) {
  container.classList.add('ad-gallery');
  container.dataset.frameSelection = String(!!options.frameSelection);
  const cards = new Map<string, Card>();
  const virtual = options.virtualGrid
    ? new VirtualGalleryGrid(
        container,
        options.scrollElement,
        () => options.navigation?.viewport?.() ?? options.scrollElement.getBoundingClientRect(),
      )
    : undefined;
  if (virtual) container.dataset.virtualGrid = '';
  let model: GalleryModel = {
    items: [],
    cardWidth: gallerySize.initial,
    fit: 'contain',
    selection: 'none',
    empty: '',
  };
  let disposed = false,
    active = 0,
    frame = 0;
  const activateItem = (item: GalleryItem, modifiers: ItemActivationModifiers) => {
    if (item.navigationOnly) {
      options.activate(item.id);
      return;
    }
    if (item.selectable === false) return;
    if (options.clickSelect) {
      if (item.selected && !modifiers.ctrlKey && !modifiers.metaKey && !modifiers.shiftKey)
        options.activate(item.id);
      else options.clickSelect(item.id, modifiers);
    } else if (model.selection === 'single') options.select(item.id, true);
    else options.activate(item.id);
  };
  const navigation = options.navigation
    ? mountGalleryNavigation(
        container,
        options.scrollElement,
        cards,
        options.navigation,
        !!options.frameSelection,
        activateItem,
        virtual && {
          indexOf: virtual.indexOf,
          gridTarget: virtual.verticalTarget,
          reveal: (item) => virtual.reveal(item.id),
          ensureRendered: (item) => renderWindow(false, item.id),
        },
      )
    : undefined;
  const interactions = options.interactions
    ? mountGalleryInteractions(
        container,
        options.scrollElement,
        () =>
          virtual ? { ...model, items: Array.from(cards.values(), (card) => card.item) } : model,
        virtual
          ? {
              ...options.interactions,
              rangeItems: virtual.rangeItems,
              logicalScrollTop: virtual.logicalScrollTop,
            }
          : options.interactions,
        navigation?.focusBackground,
      )
    : undefined;
  const empty = element('p', 'ad-gallery-empty');
  const groupHint = options.groupHints
    ? mountGalleryGroupHint(
        container,
        (anchor) =>
          cards.get(anchor.closest<HTMLElement>('[data-image-id]')?.dataset.imageId ?? '')?.item
            .labels ?? [],
        () =>
          !disposed &&
          !container.closest('[inert]') &&
          (!options.interactions ||
            (options.interactions.enabled() &&
              !options.interactions.root.classList.contains('ad-gallery-gesturing'))),
        options.selectGroup
          ? (anchor, index) => {
              const item = cards.get(
                anchor.closest<HTMLElement>('[data-image-id]')?.dataset.imageId ?? '',
              )?.item;
              const id = item?.labelIds?.[index];
              if (id && item?.selectable !== false) options.selectGroup!(id);
            }
          : undefined,
      )
    : undefined;
  const wantedEdge = (card: Card) => {
    const width = card.button.getBoundingClientRect().width || model.cardWidth;
    const edges =
      options.size && options.size.min < 120 ? [64, 512, 1024, 2048] : [512, 1024, 2048];
    return edges.find((v) => v >= width * window.devicePixelRatio) ?? 2048;
  };
  const fitLabels = () => {
    if (!options.fitLabels || model.view === 'list') return;
    const pending: {
      area: HTMLElement;
      more: HTMLElement;
      tags: HTMLElement[];
      height: number;
      layout: string;
      count: number;
    }[] = [];
    const focused = document.activeElement;
    for (const card of cards.values()) {
      const area = card.labels;
      const more = area.querySelector<HTMLElement>('[data-group-more]');
      if (!more || !area.clientWidth || !area.getClientRects().length) continue;
      const bounds = area.getBoundingClientRect();
      const height = parseFloat(getComputedStyle(area).maxHeight);
      if (!Number.isFinite(height)) continue;
      const layout = JSON.stringify([bounds.width, height, area.dataset.signature]);
      if (area.dataset.fitLayout === layout) continue;
      const tags = [...area.children].filter((node) => node !== more) as HTMLElement[];
      pending.push({ area, more, tags, height, layout, count: tags.length });
    }
    // Batch each read/write phase across cards, rather than forcing layout per card.
    for (const { area, more, tags, layout } of pending) {
      area.dataset.fitLayout = layout;
      for (const tag of tags) tag.hidden = false;
      more.hidden = true;
    }
    // Setting scrollTop may also force pending layout; do it after all visibility writes.
    for (const { area } of pending) area.scrollTop = 0;
    for (const entry of pending) {
      const bottom = entry.area.getBoundingClientRect().top + entry.height;
      const count = entry.tags.findIndex(
        (tag) => tag.getBoundingClientRect().bottom > bottom + 0.5,
      );
      if (count !== -1) entry.count = count;
    }
    for (const { more, tags, count } of pending) {
      if (count < tags.length) {
        for (const tag of tags.slice(count)) tag.hidden = true;
        more.hidden = false;
        more.textContent = hostText('gallery.moreLabels', { count: tags.length - count });
      }
    }
    let candidates = pending.filter(({ more, count }) => !more.hidden && count > 0);
    while (candidates.length) {
      const overflow = candidates.filter(
        ({ area, more, height }) =>
          more.getBoundingClientRect().bottom > area.getBoundingClientRect().top + height + 0.5,
      );
      for (const entry of overflow) {
        entry.tags[--entry.count].hidden = true;
        entry.more.textContent = hostText('gallery.moreLabels', {
          count: entry.tags.length - entry.count,
        });
      }
      candidates = overflow.filter(({ count }) => count > 0);
    }
    for (const { area, more, tags } of pending) {
      if (focused instanceof HTMLElement && area.contains(focused) && focused.hidden) {
        (more.hidden ? tags.at(-1) : more)?.focus({ preventScroll: true });
        groupHint?.close();
      }
    }
    groupHint?.update();
  };
  const showCardMedia = (card: Card) => {
    const text = card.item.textPreview !== undefined;
    const placeholder = !!card.symbol.firstElementChild && !card.image.hasAttribute('src');
    card.symbol.hidden = text || !placeholder;
    card.image.hidden = text || placeholder;
  };
  const pump = () => {
    if (disposed) return;
    for (const card of cards.values()) {
      if (active >= 3) break;
      if (
        !card.visible ||
        card.loading ||
        card.item.state !== 'ready' ||
        !card.item.assetId ||
        card.item.textPreview !== undefined
      )
        continue;
      // Offscreen and non-image cards must not force preview layout on every completion.
      const edge = wantedEdge(card);
      if (card.edge >= edge || card.requested >= edge) continue;
      const generation = card.generation,
        assetId = card.item.assetId;
      card.loading = true;
      card.requested = edge;
      active++;
      card.status.textContent = card.edge || !card.symbol.hidden ? '' : hostText('gallery.loading');
      card.status.dataset.state = 'loading';
      void options
        .image(assetId, edge)
        .then(async (source) => {
          if (disposed || generation !== card.generation || !card.visible) return;
          // Only image URLs supplied by the adapter; never interpret markup.
          if (!safeImage(source)) throw Error(options.errorText ?? hostText('gallery.readFailed'));
          const decoded = new Image();
          decoded.src = source;
          await decoded.decode();
          if (disposed || generation !== card.generation || !card.visible) return;
          card.image.src = source;
          showCardMedia(card);
          card.edge = edge;
          card.status.textContent = '';
        })
        .catch(() => {
          if (!disposed && generation === card.generation) {
            card.status.textContent = card.edge || card.symbol.firstElementChild ? '' : options.errorText ?? hostText('gallery.readFailed');
            card.status.dataset.state = 'error';
          }
        })
        .finally(() => {
          active--;
          card.loading = false;
          if (generation !== card.generation) card.requested = 0;
          pump();
        });
    }
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const card = cards.get((entry.target as HTMLElement).dataset.imageId!);
        if (card?.node === entry.target) {
          card.visible = entry.isIntersecting;
          // Invalidate pending replies too: an image may leave before its first decode.
          if (!card.visible) {
            // The preview has a fixed aspect ratio/height. Keep card and label geometry
            // available for selection, navigation and group-label fitting.
            if (!virtual) card.button.dataset.deferred = 'true';
            card.image.removeAttribute('src');
            showCardMedia(card);
            card.edge = 0;
            card.requested = 0;
            card.generation++;
          }
        }
      }
      pump();
    },
    { root: options.scrollElement, rootMargin: '300px' },
  );
  const resize = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (virtual) renderWindow(true);
      fitLabels();
      pump();
    });
  });
  resize.observe(container);
  let scrollFrame = 0;
  const onScroll = () => {
    if (!scrollFrame)
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        renderWindow(false);
        interactions?.update();
      });
  };
  if (virtual) {
    resize.observe(options.scrollElement);
    options.scrollElement.addEventListener('scroll', onScroll, { passive: true });
  }
  const anchor = (): GalleryAnchor | undefined => {
    const top =
      options.interactions?.viewport().top ?? options.scrollElement.getBoundingClientRect().top;
    for (const child of container.children) {
      const card = cards.get((child as HTMLElement).dataset.imageId!);
      if (!card) continue;
      const r = card.node.getBoundingClientRect();
      if (r.bottom > top) return { id: card.item.id, offset: r.top - top };
    }
  };
  const restore = (value?: GalleryAnchor) => {
    if (!value) return;
    const card = cards.get(value.id);
    if (card)
      options.scrollElement.scrollTop +=
        card.node.getBoundingClientRect().top -
        (options.interactions?.viewport().top ??
          options.scrollElement.getBoundingClientRect().top) -
        value.offset;
  };
  const create = (item: GalleryItem) => {
    const node = element('article', 'ad-gallery-card');
    node.dataset.imageId = item.id;
    const button = element(options.frameSelection ? 'div' : 'button', 'ad-gallery-image');
    if (button instanceof HTMLButtonElement) button.type = 'button';
    const image = element('img', '');
    const symbol = element('span', 'ad-gallery-symbol');
    symbol.hidden = true;
    image.draggable = false;
    image.alt = '';
    image.decoding = 'async';
    const status = element('span', 'ad-gallery-status');
    const text = element('span', 'ad-gallery-text');
    text.hidden = true;
    button.append(image, symbol, text, status);
    const check = element('input', 'ad-gallery-check');
    check.type = 'checkbox';
    const checkArea = element('label', 'ad-gallery-check-area');
    checkArea.append(check);
    const body = element('div', 'ad-gallery-body');
    const title = element('h3', 'ad-gallery-title'),
      detail = element('p', 'ad-gallery-detail');
    const detailText = element('span', 'ad-gallery-detail-text'),
      cardSize = element('span', 'ad-gallery-card-size'),
      metadata = element('span', 'ad-gallery-metadata');
    detail.append(detailText, cardSize, metadata);
    const labels =
        options.groupHints && !options.selectGroup
          ? element('button', 'ad-gallery-labels ad-gallery-group-hint')
          : element('div', 'ad-gallery-labels'),
      actions = element('div', 'ad-gallery-actions');
    if (labels instanceof HTMLButtonElement) labels.type = 'button';
    const listText = element('p', 'ad-gallery-list-text');
    body.append(title, listText, detail, labels);
    node.append(
      ...(options.frameSelection ? [checkArea, button] : [button, checkArea]),
      body,
      actions,
    );
    const card: Card = {
      node,
      button,
      image,
      symbol,
      text,
      status,
      check,
      checkArea,
      title,
      detail,
      detailText,
      cardSize,
      metadata,
      listText,
      labels,
      actions,
      item,
      visible: false,
      edge: 0,
      requested: 0,
      generation: 0,
      loading: false,
    };
    if (!options.frameSelection) {
      const pointer = createItemPointerSelection<Card>({
        enabled: () =>
          !disposed && card.item.selectable !== false && options.navigation?.enabled?.() !== false,
        focus: () => button.focus({ preventScroll: true }),
        select: (_, event) =>
          options.clickSelect
            ? options.clickSelect(card.item.id, event)
            : options.select(card.item.id, true),
      });
      button.onmousedown = (event) => {
        if (options.clickSelect || model.selection === 'single') pointer.onMouseDown(card, event);
      };
      button.onclick = (event) => {
        if (options.clickSelect || model.selection === 'single') pointer.onClick(card, event);
        else options.activate(card.item.id);
      };
      if (options.clickSelect) button.ondblclick = () => options.activate(card.item.id);
    }
    const pointer = createItemPointerSelection<Card>({
      enabled: () =>
        !disposed &&
        !!options.clickSelect &&
        card.item.selectable !== false &&
        options.navigation?.enabled?.() !== false &&
        options.interactions?.enabled() !== false &&
        (!!options.frameSelection || model.view === 'list'),
      focus: () => {
        if (navigation) navigation.focusItem(card.item.id, false);
        else
          (options.frameSelection ? (model.selection === 'multiple' ? check : node) : button).focus(
            {
              preventScroll: true,
            },
          );
      },
      defer: (_, event) => !!options.frameSelection && !!card.item.selected && !event.shiftKey,
      select: (_, event) => options.clickSelect!(card.item.id, event),
    });
    node.addEventListener('mousedown', (event) => {
      if (
        card.item.navigationOnly &&
        event.button === 0 &&
        options.navigation?.enabled?.() !== false
      ) {
        navigation?.focusItem(card.item.id, false);
        options.clickSelect?.(card.item.id, event);
      }
      pointer.onMouseDown(card, event);
    });
    node.addEventListener('click', (event) => pointer.onClick(card, event));
    node.addEventListener('dblclick', (event) => {
      if (
        (options.frameSelection || model.view === 'list') &&
        options.clickSelect &&
        (card.item.selectable !== false || card.item.navigationOnly) &&
        !(event.target as Element).closest('button,input,label')
      )
        options.activate(card.item.id);
    });
    if (options.context) {
      node.oncontextmenu = (event) => {
        event.preventDefault();
        navigation?.focusItem(card.item.id, false);
        options.context!(card.item.id, event, options.frameSelection ? check : button);
      };
      node.onkeydown = (event) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          options.context!(card.item.id, event, document.activeElement as HTMLElement);
        }
      };
    }
    if (options.frameSelection && options.clickSelect) {
      check.onclick = (event) => {
        event.preventDefault();
        options.clickSelect!(card.item.id, event);
      };
      if (!navigation)
        check.onkeydown = (event) => {
          if (
            (event.key !== 'Enter' && event.key !== ' ') ||
            event.isComposing ||
            event.keyCode === 229 ||
            event.altKey
          )
            return;
          event.preventDefault();
          if (event.repeat) return;
          activateItem(card.item, event);
        };
    } else check.onchange = () => options.select(card.item.id, check.checked);
    return card;
  };
  const paint = (card: Card, item: GalleryItem) => {
    const next = model;
    if (card.item.assetId !== item.assetId) {
      card.generation++;
      card.image.removeAttribute('src');
      delete card.status.dataset.state;
      card.edge = 0;
      card.requested = 0;
    }
    card.item = item;
    const symbol = options.symbol?.(item);
    card.button.toggleAttribute('data-image-placeholder', !!symbol && !!item.assetId);
    // Retain the pointer target across selection updates so a double-click
    // on a folder symbol is delivered to the same DOM node.
    if (!card.symbol.firstElementChild?.isEqualNode(symbol ?? null))
      card.symbol.replaceChildren(...(symbol ? [symbol.cloneNode(true)] : []));
    showCardMedia(card);
    if (symbol) card.status.textContent = '';
    const isText = item.textPreview !== undefined;
    card.text.hidden = !isText || item.state !== 'ready';
    card.text.textContent = item.textPreview ?? '';
    card.node.dataset.text = String(isText);
    if (item.state !== 'ready') card.status.dataset.state = item.state;
    card.node.classList.toggle('ad-gallery-selected', !!item.selected);
    card.check.hidden = next.selection !== 'multiple' || !!item.navigationOnly;
    card.checkArea.hidden = next.selection !== 'multiple' || !!item.navigationOnly;
    card.check.checked = !!item.selected;
    card.check.disabled = item.selectable === false;
    card.check.setAttribute('aria-label', hostText('gallery.select', { title: item.title }));
    if (card.button instanceof HTMLButtonElement) {
      card.button.setAttribute(
        'aria-label',
        hostText(
          next.selection === 'single' || options.clickSelect ? 'gallery.select' : 'gallery.enlarge',
          { title: item.title },
        ),
      );
      if (next.selection === 'single' || options.clickSelect)
        card.button.setAttribute('aria-pressed', String(!!item.selected));
      else card.button.removeAttribute('aria-pressed');
      card.button.disabled =
        (item.selectable === false && !item.navigationOnly) ||
        (!options.clickSelect && next.selection !== 'single' && item.state !== 'ready');
    }
    card.node.title = item.description ?? item.title;
    if (navigation) card.node.setAttribute('aria-label', item.title);
    card.title.textContent = item.title;
    card.title.title = item.title;
    card.listText.textContent = item.textPreview?.replace(/\s+/g, ' ') ?? '';
    card.detailText.textContent = item.detail;
    card.detailText.title = item.detail;
    card.cardSize.textContent = item.cardSize ? ` · ${item.cardSize}` : '';
    card.detail.dataset.metadata = String(!!item.metadata);
    if (item.metadata) {
      const values = Object.entries(item.metadata);
      const signature = JSON.stringify(values);
      if (card.metadata.dataset.signature !== signature) {
        card.metadata.replaceChildren(
          ...values.map(([key, value]) => {
            const part = element('span', `ad-gallery-meta-${key}`, value);
            part.title = value;
            return part;
          }),
        );
        card.metadata.dataset.signature = signature;
      }
    } else {
      card.metadata.replaceChildren();
      delete card.metadata.dataset.signature;
    }
    const limit =
      next.view === 'list' ? 1 : options.expandLabels || options.fitLabels ? item.labels.length : 2;
    const fit = options.fitLabels && next.view !== 'list';
    const tags = item.labels.slice(0, limit);
    if (item.labels.length > limit || (fit && item.labels.length))
      tags.push(hostText('gallery.moreLabels', { count: item.labels.length - limit }));
    card.labels.title = options.groupHints ? '' : item.labels.join('\n');
    if (options.groupHints) {
      card.labels.setAttribute(
        'aria-label',
        hostText('gallery.groupsFor', { title: item.title, count: item.labels.length }),
      );
      if (card.labels instanceof HTMLButtonElement)
        card.labels.disabled = !item.labels.length || item.selectable === false;
      else card.labels.setAttribute('role', 'group');
    }
    const labelsSignature = JSON.stringify([tags, item.labels, item.labelIds, item.selectable]);
    if (card.labels.dataset.signature !== labelsSignature) {
      delete card.labels.dataset.fitLayout;
      card.labels.replaceChildren(
        ...tags.map((v, index) => {
          const label = options.selectGroup
            ? element('button', 'ad-gallery-tag ad-gallery-group-hint', v)
            : element('span', 'ad-gallery-tag', v);
          if (label instanceof HTMLButtonElement) {
            label.type = 'button';
            label.title = '';
            label.disabled = item.selectable === false;
            if (index < limit) label.dataset.groupIndex = String(index);
            else label.setAttribute('aria-haspopup', 'dialog');
          }
          if (!options.groupHints)
            label.title = index === limit ? item.labels.slice(limit).join('\n') : v;
          if (fit && index === limit) {
            label.dataset.groupMore = '';
            label.hidden = true;
          }
          return label;
        }),
      );
      card.labels.dataset.signature = labelsSignature;
    }
    if (item.state === 'error' || item.state === 'missing') {
      card.generation++;
      card.image.removeAttribute('src');
      showCardMedia(card);
      card.edge = 0;
      card.requested = 0;
    }
    if (item.state !== 'ready')
      card.status.textContent = {
        missing: hostText('gallery.missing'),
        error: options.errorText ?? hostText('gallery.readFailed'),
        loading: hostText('gallery.loading'),
      }[item.state];
    else if (card.edge || isText || symbol) card.status.textContent = '';
    else if (card.status.dataset.state === 'error')
      card.status.textContent = options.errorText ?? hostText('gallery.readFailed');
    else if (card.loading) card.status.textContent = hostText('gallery.loading');
    for (const old of [...card.actions.children])
      if (!item.actions.some((a) => a.id === (old as HTMLElement).dataset.action)) old.remove();
    item.actions.forEach((action) => {
      let control = [...card.actions.querySelectorAll('button')].find(
        (b) => b.dataset.action === action.id,
      );
      if (!control) {
        control = element('button', 'ad-gallery-action');
        control.type = 'button';
        control.dataset.action = action.id;
        control.onclick = () => options.action(card.item.id, action.id);
        card.actions.append(control);
      }
      control.textContent = action.title;
      control.setAttribute('aria-label', action.title);
      control.title = action.title;
      control.disabled = !!action.disabled;
    });
    options.decorate?.(card.node, item);
  };
  const reconcile = (items: GalleryItem[], refresh: boolean) => {
    const keep = new Set(items.map((item) => item.id));
    for (const [id, card] of cards) {
      if (keep.has(id)) continue;
      card.generation++;
      card.visible = false;
      observer.unobserve(card.node);
      resize.unobserve(card.node);
      card.image.removeAttribute('src');
      navigation?.register(id, null);
      card.node.remove();
      cards.delete(id);
    }
    items.forEach((item, index) => {
      const existing = cards.get(item.id);
      const card = existing ?? create(item);
      if (!existing) cards.set(item.id, card);
      if (!existing || refresh) paint(card, item);
      if (virtual) virtual.position(card.node, virtual.indexOf(item.id));
      if (container.children[index] !== card.node)
        container.insertBefore(card.node, container.children[index] ?? null);
      if (!existing) {
        navigation?.register(item.id, card.node);
        observer.observe(card.node);
      }
    });
  };
  let measured: HTMLElement | undefined;
  function renderWindow(measure: boolean, extra?: string, refresh = false) {
    if (!virtual || disposed) return;
    const first = model.items[0];
    let sample = first && cards.get(first.id);
    if (first && !sample) {
      sample = create(first);
      cards.set(first.id, sample);
      paint(sample, first);
      virtual.position(sample.node, 0);
      container.prepend(sample.node);
      navigation?.register(first.id, sample.node);
      observer.observe(sample.node);
    }
    if (measured !== sample?.node) {
      if (measured) resize.unobserve(measured);
      measured = sample?.node;
      if (measured) {
        virtual.position(measured, 0);
        resize.observe(measured);
      }
      measure = true;
    }
    if (measure) virtual.measure(measured);
    const focused = document.activeElement?.closest<HTMLElement>('[data-image-id]');
    reconcile(
      virtual.window([
        navigation?.activeId(),
        focused && container.contains(focused) ? focused.dataset.imageId : undefined,
        extra,
      ]),
      refresh,
    );
    navigation?.sync();
  }
  return {
    anchor,
    restore,
    refreshViewport: () => renderWindow(true),
    commandItem: () => navigation?.commandItem(),
    focusItem: (id: string, scroll = true) => navigation?.focusItem(id, scroll),
    setActiveItem: (id: string) => navigation?.setActiveItem(id),
    focusBackground: () => navigation?.focusBackground(),
    reveal(id: string) {
      if (virtual) {
        virtual.reveal(id);
        renderWindow(false, id);
      }
      const card = cards.get(id);
      if (!card) return;
      if (!virtual) {
        const bounds =
          options.interactions?.viewport() ?? options.scrollElement.getBoundingClientRect();
        const box = card.node.getBoundingClientRect();
        if (box.top < bounds.top || box.height > bounds.bottom - bounds.top)
          options.scrollElement.scrollTop += box.top - bounds.top;
        else if (box.bottom > bounds.bottom)
          options.scrollElement.scrollTop += box.bottom - bounds.bottom;
      }
      return options.frameSelection && model.selection === 'multiple' ? card.check : card.button;
    },
    cancelInteraction: () => interactions?.cancel(),
    setModel(next: GalleryModel) {
      if (disposed) return;
      if (next.view !== model.view || next.cardWidth !== model.cardWidth) groupHint?.close();
      const focused =
        document.activeElement instanceof HTMLElement && container.contains(document.activeElement)
          ? document.activeElement
          : undefined;
      const saved = options.scrollAnchor === 'offset' ? undefined : anchor();
      const offset = {
        top: options.scrollElement.scrollTop,
        left: options.scrollElement.scrollLeft,
      };
      const previousOrder = !saved
        ? []
        : [...container.children]
            .map((child) => (child as HTMLElement).dataset.imageId)
            .filter((id): id is string => !!id);
      model = next;
      container.style.setProperty(
        '--ad-gallery-width',
        `${validGalleryWidth(next.cardWidth, options.size) ? next.cardWidth : gallerySize.initial}px`,
      );
      container.dataset.fit = next.fit;
      container.dataset.view = next.view ?? 'cards';
      container.dataset.cardSize = String(next.cardWidth >= 240);
      container.dataset.compact = String(next.view !== 'list' && next.cardWidth < 180);
      container.dataset.icons = String(
        next.view !== 'list' && !!options.clickSelect && next.cardWidth < 120,
      );
      navigation?.prepare(next);
      if (virtual) {
        virtual.setItems(next.items);
        renderWindow(true, undefined, true);
      } else reconcile(next.items, true);
      empty.textContent = next.empty;
      if (!next.items.length && next.empty) container.append(empty);
      else empty.remove();
      fitLabels();
      if (saved && !cards.has(saved.id)) {
        const index = previousOrder.indexOf(saved.id);
        const replacement =
          previousOrder.slice(index + 1).find((id) => cards.has(id)) ??
          previousOrder
            .slice(0, index)
            .reverse()
            .find((id) => cards.has(id));
        if (replacement) saved.id = replacement;
      }
      if (options.scrollAnchor === 'offset') {
        options.scrollElement.scrollTop = offset.top;
        options.scrollElement.scrollLeft = offset.left;
      } else restore(saved);
      if (
        !navigation &&
        focused?.isConnected &&
        !focused.matches(':disabled') &&
        document.activeElement !== focused
      )
        focused.focus({ preventScroll: true });
      navigation?.update(next);
      interactions?.update();
      groupHint?.update();
      pump();
    },
    dispose() {
      disposed = true;
      navigation?.dispose();
      interactions?.dispose();
      groupHint?.dispose();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      options.scrollElement.removeEventListener('scroll', onScroll);
      if (virtual) {
        delete container.dataset.virtualGrid;
        container.style.removeProperty('height');
      }
      observer.disconnect();
      resize.disconnect();
      for (const card of cards.values()) card.generation++;
      cards.clear();
      container.replaceChildren();
      container.classList.remove('ad-gallery');
    },
  };
}
export function mountGallerySizeControl(
  container: HTMLElement,
  options: {
    label?: string;
    hideLabel?: boolean;
    range?: GallerySize;
    value: number;
    change(value: number): void;
    commit(value: number): void;
  },
) {
  const label = element('label', 'ad-gallery-size');
  const labelText = options.hideLabel
    ? undefined
    : document.createTextNode(options.label ?? hostText('gallery.size'));
  const small = element('span', '', hostText('gallery.small')),
    large = element('span', '', hostText('gallery.large'));
  const input = element('input', '');
  input.type = 'range';
  const range = options.range ?? gallerySize;
  input.min = String(range.min);
  input.max = String(range.max);
  input.step = String(range.step);
  input.setAttribute('aria-label', options.label ?? hostText('gallery.size'));
  let committed = options.value;
  const setValue = (value: number) => {
    input.value = String(value);
    input.setAttribute(
      'aria-valuetext',
      hostText(
        value === gallerySize.initial
          ? 'gallery.sizeDefault'
          : value < gallerySize.initial
            ? 'gallery.sizeSmaller'
            : 'gallery.sizeLarger',
        { value },
      ),
    );
  };
  const commit = () => {
    const value = Number(input.value);
    if (committed !== value) {
      committed = value;
      options.commit(value);
    }
  };
  input.oninput = () => {
    setValue(Number(input.value));
    options.change(Number(input.value));
  };
  input.onchange = () => {
    if (!dragging && !keyDown) commit();
  };
  let dragging = false,
    keyDown = false;
  input.onpointerdown = () => {
    dragging = true;
  };
  const pointerEnd = () => {
    if (dragging) {
      dragging = false;
      commit();
    }
  };
  window.addEventListener('pointerup', pointerEnd);
  window.addEventListener('pointercancel', pointerEnd);
  input.onkeydown = (e) => {
    if (
      [
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
        'PageUp',
        'PageDown',
      ].includes(e.key)
    )
      keyDown = true;
  };
  input.onkeyup = () => {
    keyDown = false;
    commit();
  };
  input.onblur = () => {
    dragging = false;
    keyDown = false;
    commit();
  };
  setValue(options.value);
  label.append(...(labelText ? [labelText] : []), small, input, large);
  container.append(label);
  return {
    setValue(value: number) {
      if (labelText) labelText.textContent = options.label ?? hostText('gallery.size');
      small.textContent = hostText('gallery.small');
      large.textContent = hostText('gallery.large');
      input.setAttribute('aria-label', options.label ?? hostText('gallery.size'));
      if (!dragging && !keyDown) {
        committed = value;
        setValue(value);
      } else setValue(Number(input.value));
    },
    dispose() {
      window.removeEventListener('pointerup', pointerEnd);
      window.removeEventListener('pointercancel', pointerEnd);
      label.remove();
    },
  };
}

export interface GalleryPreviewModel {
  assetId: string;
  title: string;
  detail: string;
  labels: string[];
  state: GalleryItem['state'];
  navigation?: Pick<
    import('../media-preview/navigation').MediaPreviewNavigation,
    'index' | 'total'
  >;
}
/** Preview content only: the adapter owns the dialog, source authorization and focus. */
export function mountGalleryPreview(
  container: HTMLElement,
  options: { image(assetId: string): Promise<string>; navigate?(direction: -1 | 1): void },
) {
  container.classList.add('ad-gallery-preview');
  const stage = element('div', 'ad-gallery-preview-stage');
  const picture = element('img', '');
  picture.draggable = false;
  const status = element('p', 'ad-gallery-preview-status');
  status.setAttribute('role', 'status');
  const detail = element('p', 'ad-gallery-preview-detail');
  const labels = element('p', 'ad-gallery-preview-labels');
  stage.append(picture, status);
  const controls = mountPreviewNavigation(stage, (direction) => options.navigate?.(direction));
  container.append(stage, detail, labels);
  let sequence = 0,
    previous = '',
    disposed = false;
  let statusKey: 'gallery.empty' | 'gallery.readFailed' | 'gallery.loading' | undefined;
  return {
    setModel(model: GalleryPreviewModel) {
      controls.update(model.navigation);
      picture.alt = model.title;
      detail.textContent = model.detail;
      labels.textContent = model.labels.join(' / ');
      if (statusKey) status.textContent = hostText(statusKey);
      const key = `${model.assetId}:${model.state}`;
      if (key === previous || disposed) return;
      previous = key;
      const current = ++sequence;
      picture.removeAttribute('src');
      statusKey =
        model.state === 'missing'
          ? 'gallery.empty'
          : model.state === 'error'
            ? 'gallery.readFailed'
            : 'gallery.loading';
      status.textContent = hostText(statusKey);
      if (model.state !== 'ready') return;
      void options
        .image(model.assetId)
        .then(async (source) => {
          if (!safeImage(source)) throw Error('Unsupported image URL');
          const decoded = new Image();
          decoded.src = source;
          await decoded.decode();
          if (disposed || current !== sequence) return;
          picture.src = source;
          statusKey = undefined;
          status.textContent = '';
        })
        .catch(() => {
          if (!disposed && current === sequence) {
            statusKey = 'gallery.readFailed';
            status.textContent = hostText(statusKey);
          }
        });
    },
    dispose() {
      disposed = true;
      sequence++;
      controls.dispose();
      picture.removeAttribute('src');
      container.replaceChildren();
      container.classList.remove('ad-gallery-preview');
    },
  };
}
