import { useEffect } from 'react';
import type { ExtensionSnapshot, SpaceDropZone } from '../../../shared/space-extensions';
import type { MountedModule } from './types';

export function SelectionObserver({ mounted }: { mounted: MountedModule }) {
  const { selection } = mounted.ctx;
  const identity = JSON.stringify([
    selection.folder,
    selection.entries.map((e) => [e.key, e.generation]),
    selection.primary?.key,
  ]);
  useEffect(() => {
    const controller = new AbortController();
    mounted.ui.selectionChanged?.(mounted.ctx, controller.signal);
    return () => controller.abort();
  }, [identity, mounted.ctx.module.lease]);
  return null;
}
export function visibleExtensionTargets(
  root: HTMLElement,
  modules: readonly ExtensionSnapshot[],
): SpaceDropZone[] {
  const result: SpaceDropZone[] = [];
  for (const element of root.querySelectorAll<HTMLElement>('[data-space-drop-target]')) {
    const owner = element.closest<HTMLElement>('[data-space-module]')?.dataset.spaceModule;
    const target = modules
      .find((m) => m.enabled && m.id === owner)
      ?.targets.find((t) => t.id === element.dataset.spaceDropTarget);
    if (!target || element.closest('[inert]') || !element.getClientRects().length) continue;
    const rect = element.getBoundingClientRect();
    let left = Math.max(rect.left, 0),
      top = Math.max(rect.top, 0),
      right = Math.min(rect.right, window.innerWidth),
      bottom = Math.min(rect.bottom, window.innerHeight);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const css = getComputedStyle(parent);
      if (css.overflowX === 'visible' && css.overflowY === 'visible') continue;
      const bounds = parent.getBoundingClientRect();
      if (css.overflowX !== 'visible') {
        left = Math.max(left, bounds.left + parent.clientLeft);
        right = Math.min(right, bounds.left + parent.clientLeft + parent.clientWidth);
      }
      if (css.overflowY !== 'visible') {
        top = Math.max(top, bounds.top + parent.clientTop);
        bottom = Math.min(bottom, bounds.top + parent.clientTop + parent.clientHeight);
      }
    }
    const toolbar = element.closest('.split-scroll-pane')?.querySelector('.split-scroll-toolbar');
    if (toolbar) top = Math.max(top, toolbar.getBoundingClientRect().bottom);
    if (right > left && bottom > top)
      result.push({
        token: target.token,
        bounds: { x: left, y: top, width: right - left, height: bottom - top },
      });
  }
  return result;
}
