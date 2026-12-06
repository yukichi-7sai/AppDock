import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { OverlayAction, TitlebarMenuModel } from '../../shared/overlays';
import { TitlebarButtonContent } from './TitlebarButtonContent';
import type { TitlebarApi } from '../../shared/window-bars';
import './titlebar-menu.css';

export function TitlebarMenuPanel({
  model,
  act,
  asset,
}: {
  asset: TitlebarApi['asset'];
  model: TitlebarMenuModel;
  act(action: OverlayAction): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const { anchor, entry, title, items } = model.content;
  const groupId = anchor.id;
  useLayoutEffect(() => {
    const panel = menu.current!;
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button')];
    const initial = entry === 'first' ? buttons[0] : entry === 'last' ? buttons.at(-1) : panel;
    panel.scrollTop = 0;
    initial?.focus();
  }, [groupId, entry]);

  return (
    <div
      className="titlebar-menu-surface"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) act({ id: model.id, type: 'dismiss' });
      }}
    >
      <div
        ref={menu}
        className="titlebar-menu-panel"
        data-workspace-theme="titlebar"
        style={{ '--titlebar-menu-anchor': `${anchor.x}px` } as CSSProperties}
        role="menu"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          const { key } = event;
          if (key === 'Escape' || key === 'Tab') {
            event.preventDefault();
            act({
              id: model.id,
              groupId,
              type: 'titlebarClose',
              exit: key === 'Escape' ? 'opener' : event.shiftKey ? 'previous' : 'next',
            });
          } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
            event.preventDefault();
            act({
              id: model.id,
              groupId,
              type: 'titlebarMove',
              direction: key === 'ArrowLeft' ? -1 : 1,
            });
          } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const step = key === 'ArrowDown' ? 1 : -1;
            const next =
              key === 'Home' || (key === 'ArrowDown' && index === -1)
                ? buttons[0]
                : key === 'End' || index === -1
                  ? buttons.at(-1)
                  : buttons[(index + step + buttons.length) % buttons.length];
            next?.focus();
          }
        }}
      >
        {items.map((item) =>
          'separator' in item ? (
            <hr key={item.id} role="separator" aria-label={item.title} />
          ) : (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-disabled={!item.actionId}
              aria-label={item.title}
              title={item.title}
              onClick={() => {
                if (item.actionId)
                  act({
                    id: model.id,
                    groupId,
                    type: 'titlebarChoose',
                    requestId: crypto.randomUUID(),
                    actionId: item.actionId,
                  });
              }}
            >
              <TitlebarButtonContent item={item} fallback="extensions" asset={asset} />
            </button>
          ),
        )}
      </div>
    </div>
  );
}
