import './position.css';

let nextAnchor = 0;

export interface PopoverPositionOptions {
  /** Defaults to the enclosing dialog or host body. Null uses the viewport. */
  boundary?: HTMLElement | null;
  point?: { x: number; y: number };
  gap?: number;
  minWidth?: number;
  maxHeight?: number;
  matchAnchorWidth?: boolean;
  /** Keep explanatory content beside its trigger instead of covering it. */
  constrainToSide?: boolean;
  onUnavailable(): void;
}

/** Geometry only: callers retain popover, focus, keyboard and dismissal ownership. */
export function trackPopoverPosition(
  anchor: HTMLElement,
  popup: HTMLElement,
  options: PopoverPositionOptions,
) {
  const view = anchor.ownerDocument.defaultView!;
  const container =
    options.boundary === undefined
      ? anchor.closest<HTMLElement>('dialog[open], .shell > main')
      : options.boundary;
  // Host dialogs are portalled outside main; its size can move a centered dialog
  // without resizing the dialog itself (for example when toggling the status bar).
  const hostBody =
    options.boundary === undefined && container?.matches('dialog[open]')
      ? anchor.ownerDocument.querySelector<HTMLElement>('.shell > main')
      : null;
  const original = {
    left: popup.style.left,
    top: popup.style.top,
    width: popup.style.width,
    minWidth: popup.style.minWidth,
    maxWidth: popup.style.maxWidth,
    maxHeight: popup.style.maxHeight,
  };
  const native =
    view.CSS.supports('anchor-name: --appdock-anchor') &&
    view.CSS.supports('top: anchor(bottom)') &&
    view.CSS.supports('position-try-fallbacks: --appdock-above');
  const anchorName = `--appdock-popup-${++nextAnchor}`;
  const properties = new Map<string, { value: string; priority: string }>();
  const set = (name: string, value: string) => {
    if (!properties.has(name))
      properties.set(name, {
        value: popup.style.getPropertyValue(name),
        priority: popup.style.getPropertyPriority(name),
      });
    popup.style.setProperty(name, value);
  };
  if (native) {
    const names = anchor.style.getPropertyValue('anchor-name');
    anchor.style.setProperty(
      'anchor-name',
      `${names && names !== 'none' ? `${names}, ` : ''}${anchorName}`,
    );
    set('position-anchor', anchorName);
    set('--ad-popup-x', options.point ? `${options.point.x}px` : 'anchor(left)');
    set(
      '--ad-popup-below',
      options.point ? `${options.point.y}px` : `calc(anchor(bottom) + ${options.gap ?? 4}px)`,
    );
    popup.classList.add('ad-positioned-popover');
  }
  const restoreStyles = () => {
    Object.assign(popup.style, original);
    if (native) {
      popup.classList.remove('ad-positioned-popover');
      for (const [name, { value, priority }] of properties)
        if (value) popup.style.setProperty(name, value, priority);
        else popup.style.removeProperty(name);
      const remaining = anchor.style
        .getPropertyValue('anchor-name')
        .split(',')
        .map((name) => name.trim())
        .filter((name) => name && name !== anchorName);
      if (remaining.length) anchor.style.setProperty('anchor-name', remaining.join(', '));
      else anchor.style.removeProperty('anchor-name');
    }
  };
  const update = (): boolean => {
    if (!anchor.isConnected || !popup.isConnected || (container && !container.isConnected)) {
      return false;
    }
    const rect = container?.getBoundingClientRect();
    const body = hostBody?.getBoundingClientRect();
    const left = Math.max(0, rect?.left ?? 0, body?.left ?? 0);
    const top = Math.max(0, rect?.top ?? 0, body?.top ?? 0);
    const right = Math.min(
      view.innerWidth,
      rect?.right ?? view.innerWidth,
      body?.right ?? view.innerWidth,
    );
    const bottom = Math.min(
      view.innerHeight,
      rect?.bottom ?? view.innerHeight,
      body?.bottom ?? view.innerHeight,
    );
    if (right <= left || bottom <= top) {
      return false;
    }
    const margin = Math.min(8, (right - left) / 2, (bottom - top) / 2);
    const bounds = {
      left: left + margin,
      top: top + margin,
      right: right - margin,
      bottom: bottom - margin,
    };
    const width = bounds.right - bounds.left;
    const height = Math.min(options.maxHeight ?? Infinity, bounds.bottom - bounds.top);
    const target = anchor.getBoundingClientRect();
    // Retain each surface's CSS width preference while intersecting it with the safe area.
    popup.style.maxWidth = original.maxWidth;
    const preferredWidth = view.getComputedStyle(popup).maxWidth;
    popup.style.maxWidth =
      preferredWidth === 'none' ? `${width}px` : `min(${preferredWidth}, ${width}px)`;
    if (options.minWidth !== undefined)
      popup.style.minWidth = `${Math.min(options.minWidth, width)}px`;
    if (options.matchAnchorWidth) popup.style.width = `${Math.min(target.width, width)}px`;
    popup.style.maxHeight = `${height}px`;
    const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
    const gap = options.gap ?? 4;
    const below = clamp(options.point?.y ?? target.bottom + gap, bounds.top, bounds.bottom);
    const above = clamp(options.point?.y ?? target.top - gap, bounds.top, bounds.bottom);
    const belowSpace = bounds.bottom - below;
    const aboveSpace = above - bounds.top;
    if (native) {
      // In a bottom inset, anchor(top) already measures from the viewport bottom.
      set(
        '--ad-popup-above',
        options.point ? `${view.innerHeight - options.point.y}px` : `calc(anchor(top) + ${gap}px)`,
      );
      set('--ad-popup-left', `${bounds.left}px`);
      set('--ad-popup-right', `${view.innerWidth - bounds.right}px`);
      set('--ad-popup-top', `${bounds.top}px`);
      set('--ad-popup-bottom', `${view.innerHeight - bounds.bottom}px`);
      const upward = options.constrainToSide && aboveSpace > belowSpace;
      set('--ad-popup-scroll-top', `${options.constrainToSide && !upward ? below : bounds.top}px`);
      set('--ad-popup-scroll-bottom', `${view.innerHeight - (upward ? above : bounds.bottom)}px`);
      set(
        '--ad-popup-scroll-height',
        `${options.constrainToSide ? Math.min(height, upward ? aboveSpace : belowSpace) : height}px`,
      );
      set('--ad-popup-scroll-align', upward || !options.constrainToSide ? 'end' : 'start');
      return true;
    }
    let size = popup.getBoundingClientRect();
    let y: number;
    if (size.height <= belowSpace) y = below;
    else if (size.height <= aboveSpace) y = above - size.height;
    else if (options.constrainToSide) {
      const upward = aboveSpace > belowSpace;
      popup.style.maxHeight = `${Math.min(height, upward ? aboveSpace : belowSpace)}px`;
      size = popup.getBoundingClientRect();
      y = upward ? above - size.height : below;
    } else y = clamp(below, bounds.top, bounds.bottom - size.height);
    popup.style.left = `${clamp(options.point?.x ?? target.left, bounds.left, bounds.right - size.width)}px`;
    popup.style.top = `${y}px`;
    return true;
  };
  if (!update()) {
    restoreStyles();
    options.onUnavailable();
    return {
      active: false,
      update() {},
      dispose() {},
    };
  }
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    view.removeEventListener('resize', handleUpdate);
    restoreStyles();
  };
  const handleUpdate = () => {
    if (disposed) return;
    if (!update()) {
      dispose();
      options.onUnavailable();
    }
  };
  const observer = new ResizeObserver(handleUpdate);
  observer.observe(anchor);
  observer.observe(popup);
  if (container) observer.observe(container);
  if (hostBody) observer.observe(hostBody);
  view.addEventListener('resize', handleUpdate);
  return {
    active: true,
    update: handleUpdate,
    dispose,
  };
}
