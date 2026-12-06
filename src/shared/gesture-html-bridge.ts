/** Serialized into the isolated display document. Never expose host APIs in this frame. */
export function gestureHtmlBridge() {
  const send = (type: string, value: object = {}) => parent.postMessage({ type, ...value }, '*');
  let current: unknown;
  const listeners = new Set<(model: unknown) => void>();
  Object.defineProperty(window, 'appdockIndicator', {
    value: Object.freeze({
      get current() {
        return current;
      },
      onChanged(callback: (model: unknown) => void) {
        listeners.add(callback);
        if (current) callback(current);
        return () => listeners.delete(callback);
      },
    }),
  });
  const fail = () => send('gesture-html:error');
  addEventListener('error', fail);
  addEventListener('unhandledrejection', fail);
  let sequence = 0;
  let pending = false;
  const measure = () => {
    if (!current || pending) return;
    pending = true;
    // Initial sizing must also run while the display frame is not visible.
    queueMicrotask(async () => {
      await document.fonts.ready;
      pending = false;
      const root = document.querySelector('[data-gesture-root]') ?? document.body;
      const bounds = root.getBoundingClientRect();
      const width = Math.ceil(Math.max(bounds.right, root.scrollWidth));
      const height = Math.ceil(Math.max(bounds.bottom, root.scrollHeight));
      if (width > 0 && height > 0)
        send('gesture-html:size', {
          sequence,
          width,
          height,
          fitted: innerWidth >= width && innerHeight >= height,
          previewScale: Number(root.getAttribute('data-gesture-preview-scale')) || undefined,
        });
      // A hidden native window can briefly have no layout. ResizeObserver will
      // measure again when it becomes visible; this is not a document failure.
    });
  };
  addEventListener('resize', measure);
  addEventListener('message', (event) => {
    if (event.source !== parent) return;
    if (event.data?.type === 'gesture-html:viewport') {
      measure();
      return;
    }
    if (event.data?.type !== 'gesture-html:model') return;
    const { model, theme, css, sequence: nextSequence } = event.data;
    sequence = nextSequence;
    current = model;
    document.documentElement.style.cssText = css;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.setProperty('--gesture-opacity', String(model.opacity));
    document.documentElement.dataset.phase = model.phase ?? '';
    const arrows: Record<string, string> = { up: '↑', down: '↓', left: '←', right: '→' };
    for (const element of document.querySelectorAll('[data-gesture]')) {
      const key = element.getAttribute('data-gesture');
      if (key === 'directions')
        element.textContent = model.directions.map((d: string) => arrows[d]).join(' ');
      if (key === 'status') element.textContent = model.status ?? '';
      if (key === 'process') element.textContent = model.process;
      if (key === 'captions') {
        element.replaceChildren(
          ...model.captions.map((caption: string) => {
            const row = document.createElement('div');
            row.textContent = caption;
            return row;
          }),
        );
      }
    }
    for (const listener of listeners) {
      try {
        listener(model);
      } catch {
        fail();
      }
    }
    measure();
  });
  addEventListener('DOMContentLoaded', async () => {
    if (document.readyState !== 'complete') {
      await new Promise<void>((resolve) =>
        addEventListener('load', () => resolve(), { once: true }),
      );
    }
    await Promise.all([
      document.fonts.ready,
      ...Array.from(document.images, (image) => image.decode().catch(() => {})),
    ]);
    const observer = new ResizeObserver(measure);
    observer.observe(document.querySelector('[data-gesture-root]') ?? document.body);
    send('gesture-html:ready');
  });
}
