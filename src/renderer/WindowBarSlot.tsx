import { useLayoutEffect, useRef } from 'react';
import { useHostTranslation } from './HostTranslation';
import { WindowBar } from './workspace/bars';
import type { WindowBarRegion } from '../shared/window-bars';

/** Renders a host bar and reports its occupied area to the main process. */
export function WindowBarSlot({ region }: { region: WindowBarRegion }) {
  const { t } = useHostTranslation();
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = slot.current!;
    let last = '';
    const update = () => {
      const r = element.getBoundingClientRect();
      const bounds = { x: r.x, y: r.y, width: r.width, height: r.height };
      const signature = JSON.stringify(bounds);
      if (signature === last) return;
      last = signature;
      void window.dock.barViewport(region, bounds);
    };
    const observer = new ResizeObserver(update);
    observer.observe(document.documentElement);
    observer.observe(element);
    window.addEventListener('resize', update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      void window.dock.barViewport(region, null);
    };
  }, [region]);
  return (
    <div
      ref={slot}
      className="shell-bar-slot"
      data-region={region}
      tabIndex={region === 'statusbar' ? 0 : undefined}
      aria-label={
        region === 'titlebar' ? t('workspace.focusTitlebar') : t('workspace.focusStatusbar')
      }
    >
      <WindowBar region={region} />
    </div>
  );
}
