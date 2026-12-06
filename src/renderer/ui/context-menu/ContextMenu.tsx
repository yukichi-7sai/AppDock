import { useLayoutEffect, useRef } from 'react';
import { dismissOnPopoverScroll } from '../popover/popover-scroll';
import { trackPopoverPosition } from '../popover/position';
import { matchesMenuShortcut } from './shortcut';
import { Icon, type IconName } from '../../Icon';
import './context-menu.css';

export interface ContextMenuItem {
  label: string;
  icon?: IconName;
  checked?: boolean;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  /** Keep an asynchronously updated label on one line, with its full tooltip. */
  truncate?: boolean;
  run(): void;
}

interface ContextMenuRadioGroup {
  label: string;
  description?: string;
  items: readonly (ContextMenuItem & { checked: boolean })[];
}

export type ContextMenuProps = {
  id?: string;
  title: string;
  opener: HTMLElement;
  /** Client coordinates for pointer invocation; omit to anchor to the opener. */
  point?: { x: number; y: number };
  /** Defaults to the enclosing dialog or host body. Null uses the viewport. */
  boundary?: HTMLElement | null;
  /** Preserve the initial width while asynchronous item labels change. */
  stableWidth?: boolean;
  close(): void;
} & (
  | { items: readonly ContextMenuItem[]; radioGroups?: never }
  | { items?: never; radioGroups: readonly ContextMenuRadioGroup[] }
);

/** Controlled, host-local menu. Callers own the items, actions and open state. */
export function ContextMenu({
  id,
  title,
  opener,
  point,
  items,
  radioGroups,
  boundary,
  stableWidth,
  close,
}: ContextMenuProps) {
  const menuItems = radioGroups ? radioGroups.flatMap((group) => group.items) : items;
  const hasCheckboxes = !radioGroups && menuItems.some((item) => item.checked !== undefined);
  const hasIcons = menuItems.some((item) => item.checked !== undefined || item.icon);
  const popup = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  const activate = (item: ContextMenuItem, keepOpen = false) => {
    if (!keepOpen) {
      close();
      opener.focus({ preventScroll: true });
    }
    item.run();
  };
  useLayoutEffect(() => {
    const menu = popup.current!;
    const document = opener.ownerDocument;
    const view = document.defaultView!;
    const dismiss = () => closeRef.current();
    menu.showPopover();
    const position = trackPopoverPosition(opener, menu, {
      boundary,
      point,
      minWidth: 200,
      onUnavailable: dismiss,
    });
    if (!position.active) {
      if (menu.isConnected && menu.matches(':popover-open')) menu.hidePopover();
      return;
    }
    if (stableWidth) menu.style.width = `${menu.getBoundingClientRect().width}px`;
    const initialFocus =
      menu.querySelector<HTMLElement>(
        '[role="menuitemradio"][aria-checked="true"]:not(:disabled)',
      ) ??
      menu.querySelector<HTMLElement>('button:not(:disabled)') ??
      menu;
    initialFocus.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node) && !opener.contains(event.target as Node)) dismiss();
    };
    const dismissAfterScroll = dismissOnPopoverScroll(
      opener,
      menu,
      dismiss,
      opener.closest('[data-virtual-row]') ? position.update : undefined,
    );
    const scroll = (event: Event) => {
      // A text field can reset its internal scroll after blur, without moving the opener.
      // Applying a view option can also scroll the content below its toolbar.
      const scroller = event.target;
      if (
        scroller instanceof Element &&
        !scroller.contains(opener) &&
        (hasCheckboxes || scroller.matches('input, textarea'))
      )
        return;
      dismissAfterScroll(event);
    };
    document.addEventListener('pointerdown', outside);
    view.addEventListener('scroll', scroll, true);
    view.addEventListener('blur', dismiss);
    return () => {
      position.dispose();
      if (menu.isConnected && menu.matches(':popover-open')) menu.hidePopover();
      document.removeEventListener('pointerdown', outside);
      view.removeEventListener('scroll', scroll, true);
      view.removeEventListener('blur', dismiss);
    };
  }, [opener, point, boundary, stableWidth, hasCheckboxes]);
  const renderItems = (entries: readonly ContextMenuItem[], radio = false) =>
    entries.map((item, index) => {
      const checkbox = !radio && item.checked !== undefined;
      const icon = item.checked === undefined ? item.icon : item.checked ? 'check' : undefined;
      return (
        <button
          key={index}
          type="button"
          role={radio ? 'menuitemradio' : checkbox ? 'menuitemcheckbox' : 'menuitem'}
          aria-label={item.label}
          aria-checked={item.checked}
          disabled={item.disabled}
          data-danger={item.danger}
          data-separator={item.separator}
          data-truncate={item.truncate}
          title={item.truncate ? item.label : undefined}
          onKeyDown={(event) => {
            if (
              !checkbox ||
              event.key !== ' ' ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            event.preventDefault();
            if (!event.repeat) activate(item, true);
          }}
          onClick={(event) => activate(item, checkbox && event.detail > 0)}
        >
          {hasIcons && (
            <span className="ad-context-menu-icon" aria-hidden="true">
              {icon && <Icon name={icon} size={16} />}
            </span>
          )}
          <span className="ad-context-menu-label">{item.label}</span>
          {item.shortcut && <kbd className="ad-context-menu-shortcut">{item.shortcut}</kbd>}
        </button>
      );
    });
  return (
    <div
      id={id}
      ref={popup}
      popover="manual"
      role="menu"
      tabIndex={-1}
      aria-label={title}
      className="ad-context-menu"
      data-icons={hasIcons}
      onBlur={(event) => {
        if (!event.relatedTarget || !event.currentTarget.contains(event.relatedTarget as Node))
          close();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
          opener.focus({ preventScroll: true });
          return;
        }
        if (event.key === 'Tab') {
          event.stopPropagation();
          close();
          opener.focus({ preventScroll: true });
          return;
        }
        if (!event.altKey && !event.ctrlKey && !event.metaKey) {
          if (event.key === 'Enter' || event.key === ' ') {
            // Keep native button activation (Space on keyup) for the focused item.
            event.stopPropagation();
            if (event.repeat) event.preventDefault();
            return;
          }
          if (
            ['Home', 'End', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)
          ) {
            event.preventDefault();
            event.stopPropagation();
            const buttons = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
            ];
            if (!buttons.length) return;
            const current = buttons.indexOf(
              opener.ownerDocument.activeElement as HTMLButtonElement,
            );
            const index =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : event.key === 'ArrowDown'
                    ? current < 0
                      ? 0
                      : (current + 1) % buttons.length
                    : event.key === 'ArrowUp'
                      ? current < 0
                        ? buttons.length - 1
                        : (current + buttons.length - 1) % buttons.length
                      : -1;
            buttons[index]?.focus();
            return;
          }
        }
        const matching = menuItems.filter(
          (item) => item.shortcut && matchesMenuShortcut(item.shortcut, event.nativeEvent),
        );
        if (matching.length) {
          event.preventDefault();
          event.stopPropagation();
          const item = matching.find((item) => !item.disabled);
          if (item && !event.repeat) activate(item);
        }
      }}
    >
      <div className="ad-context-menu-title">{title}</div>
      {radioGroups
        ? radioGroups.map((group) => (
            <div
              className="ad-context-menu-group"
              key={group.label}
              role="group"
              aria-label={group.label}
              aria-description={group.description}
              title={group.description}
            >
              {radioGroups.length > 1 && (
                <div className="ad-context-menu-title" aria-hidden="true">
                  {group.label}
                </div>
              )}
              {renderItems(group.items, true)}
            </div>
          ))
        : renderItems(menuItems)}
    </div>
  );
}
