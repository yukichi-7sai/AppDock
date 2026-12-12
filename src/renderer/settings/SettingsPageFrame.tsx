import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type {
  SettingsIndexModel,
  SettingsPageOperation,
  SettingsPageRequest,
} from '../../shared/settings-page';
import { useHostTranslation } from '../HostTranslation';
import { SettingsIndex } from './SettingsIndex';

/** Keep the same index and body bounds while the page connection is being prepared. */
export function SettingsPageFrame({
  surface,
  context,
  connectionId,
  index,
  sidebarWidth,
  pending,
  act,
  resize,
  children,
}: {
  surface: RefObject<HTMLDivElement | null>;
  context: SettingsPageRequest['context'];
  connectionId?: string;
  index?: SettingsIndexModel;
  sidebarWidth: number;
  pending: boolean;
  act(operation: SettingsPageOperation): void;
  resize(width: number): void;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const [compact, setCompact] = useState(() => window.innerWidth <= 760);
  useLayoutEffect(() => {
    const update = () => setCompact(window.innerWidth <= 760);
    window.addEventListener('resize', update);
    update();
    return () => window.removeEventListener('resize', update);
  }, []);
  const [preview, setPreview] = useState<number>();
  const drag = useRef<{ id: number; x: number; width: number; next?: number } | null>(null);
  const finish = (id: number, commit: boolean) => {
    const active = drag.current;
    if (!active || active.id !== id) return;
    drag.current = null;
    setPreview(undefined);
    if (commit && active.next !== undefined && active.next !== sidebarWidth) resize(active.next);
  };
  return (
    <div
      ref={surface}
      data-settings-connection={connectionId}
      className={`settings-surface ${context}`}
      data-compact={compact}
    >
      {context === 'full' && (
        <aside
          className="sidebar settings-categories"
          data-testid="settings-index"
          style={{ width: preview ?? sidebarWidth }}
          aria-label={t('settings.index')}
        >
          {index && <SettingsIndex content={index} act={act} pending={pending} />}
          <div
            className="sidebar-resizer"
            role="separator"
            tabIndex={pending ? -1 : 0}
            aria-disabled={pending}
            aria-label={t('settings.resizeIndex')}
            aria-orientation="vertical"
            aria-valuemin={220}
            aria-valuemax={480}
            aria-valuenow={preview ?? sidebarWidth}
            onPointerDown={(event) => {
              if (pending || drag.current || event.button !== 0) return;
              event.preventDefault();
              drag.current = {
                id: event.pointerId,
                x: event.clientX,
                width: event.currentTarget.parentElement!.getBoundingClientRect().width,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const active = drag.current;
              if (!active || active.id !== event.pointerId) return;
              const value = Math.round(Math.max(220, Math.min(480, active.width + event.clientX - active.x)));
              if (active.next === value) return;
              active.next = value;
              setPreview(value);
            }}
            onPointerUp={(event) => {
              finish(event.pointerId, true);
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={(event) => finish(event.pointerId, false)}
            onLostPointerCapture={(event) => finish(event.pointerId, true)}
            onKeyDown={(event) => {
              if (pending || drag.current) return;
              const width = {
                ArrowLeft: sidebarWidth - 10,
                ArrowRight: sidebarWidth + 10,
                Home: 220,
                End: 480,
              }[event.key];
              if (width !== undefined) {
                event.preventDefault();
                resize(width);
              }
            }}
          />
        </aside>
      )}
      {children}
    </div>
  );
}
