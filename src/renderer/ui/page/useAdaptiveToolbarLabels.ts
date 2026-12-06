import { useLayoutEffect, useRef, useState } from 'react';

/** Measure two layouts in batches, then collapse equal-priority buttons together. */
export function useAdaptiveToolbarLabels() {
  const ref = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!bar.getClientRects().length || bar.clientWidth === 0) return;
      const full = bar.cloneNode(true) as HTMLDivElement;
      full.removeAttribute('id');
      full.removeAttribute('hidden');
      full.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      full.inert = true;
      full.setAttribute('aria-hidden', 'true');
      const labels = (root: HTMLElement) =>
        [...root.querySelectorAll<HTMLElement>('.adaptive-toolbar-label')].filter(
          (label) => label.closest('.adaptive-toolbar') === root,
        );
      const originals = labels(bar);
      const measured = labels(full);
      for (const label of measured) label.removeAttribute('data-label-collapsed');
      Object.assign(full.style, {
        position: 'fixed',
        visibility: 'hidden',
        pointerEvents: 'none',
        width: 'max-content',
        maxWidth: 'none',
        minWidth: '0',
        blockSize: 'auto',
        overflowX: 'hidden',
      });
      bar.after(full);
      const required = full.getBoundingClientRect().width;
      // Measure the whole button, including padding/gaps. Several labels on one
      // button count once and use its highest retention priority (smallest number).
      const controls = new Map<
        HTMLElement,
        { priority: number; width: number; labels: number[] }
      >();
      measured.forEach((label, index) => {
        const control = label.closest('button') ?? label;
        const value = Number(
          label.closest('[data-label-priority]')?.getAttribute('data-label-priority') ?? 1,
        );
        const priority = Number.isFinite(value) ? value : 1;
        const previous = controls.get(control);
        if (previous) {
          previous.priority = Math.min(previous.priority, priority);
          previous.labels.push(index);
        } else {
          controls.set(control, {
            priority,
            width: control.getBoundingClientRect().width,
            labels: [index],
          });
        }
      });
      for (const label of measured) label.dataset.labelCollapsed = 'true';
      const savings = new Map<number, number>();
      for (const [control, item] of controls) {
        savings.set(
          item.priority,
          (savings.get(item.priority) ?? 0) +
            Math.max(0, item.width - control.getBoundingClientRect().width),
        );
      }
      full.remove();
      // A flex item in a section heading must keep its expanded basis after labels collapse.
      bar.style.setProperty('--adaptive-toolbar-expanded-width', `${required}px`);
      const available = bar.getBoundingClientRect().width;
      let remaining = required;
      const collapsed = new Set<number>();
      for (const priority of [...savings.keys()].sort((a, b) => b - a)) {
        if (remaining <= available) break;
        collapsed.add(priority);
        remaining -= savings.get(priority)!;
      }
      // This hook owns this presentation-only attribute; React owns label content
      // and priority. Write only the final result, without recreating live buttons.
      for (const item of controls.values()) {
        for (const index of item.labels) {
          const label = originals[index];
          if (collapsed.has(item.priority)) label.dataset.labelCollapsed = 'true';
          else label.removeAttribute('data-label-collapsed');
        }
      }
      setCompact(collapsed.size > 0);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(bar);
      for (const child of bar.querySelectorAll('.adaptive-toolbar-side > *')) resize.observe(child);
    };
    observeChildren();
    const mutation = new MutationObserver(() => {
      observeChildren();
      // New actions must fit on their first paint, including selections changed inside a frame.
      cancelAnimationFrame(frame);
      measure();
    });
    mutation.observe(bar, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'class', 'aria-label', 'data-label-priority'],
    });
    document.fonts.addEventListener('loadingdone', schedule);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      document.fonts.removeEventListener('loadingdone', schedule);
    };
  }, []);
  return {
    ref,
    'data-compact-labels': compact,
  };
}
