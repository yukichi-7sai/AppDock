import { useCallback, useLayoutEffect, useRef, type DragEvent } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { LayoutVisibilityCheck } from './LayoutVisibilityCheck';
import { ListIcon } from './SettingsListTable';

export interface LayoutListItem {
  id: string;
  title: string;
  detail?: string;
  visible: boolean;
  visibilityLocked?: boolean;
  separator?: boolean;
  children?: LayoutListItem[];
  edit(): void;
  setVisible(visible: boolean): void;
  removal?: { kind: 'delete' | 'remove' | 'ungroup'; run(): void };
}

type Move = (id: string, from: string, to: string, before?: string | null) => void;
type DropPosition = {
  edge: 'before' | 'after' | 'inside' | 'end';
  before: string | null;
};
type DragSource = {
  id: string;
  place: string;
  group: boolean;
  following: string | null;
};

export function useBarLayoutOrder(layout: unknown, disabled: boolean, move: Move) {
  const dragging = useRef<DragSource | null>(null);
  const marker = useRef<HTMLElement | null>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const restore = useRef<string | null>(null);
  const clearMarker = useCallback(() => {
    marker.current?.removeAttribute('data-bar-drop-position');
    marker.current = null;
  }, []);
  const endDrag = useCallback(() => {
    dragging.current = null;
    clearMarker();
  }, [clearMarker]);
  useLayoutEffect(() => endDrag, [disabled, endDrag]);
  useLayoutEffect(() => {
    if (disabled || !restore.current) return;
    const handle = handles.current.get(restore.current);
    restore.current = null;
    handle?.focus({ preventScroll: true });
    handle?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [layout, disabled]);
  const relocate: Move = (id, from, to, before) => {
    if (disabled || id === before) return;
    restore.current = id;
    move(id, from, to, before);
  };
  function dropZone(place: string, row?: { id: string; following: string | null }) {
    const inside = place.startsWith('group:');
    const destination = (
      source: DragSource,
      event: DragEvent<HTMLElement>,
    ): DropPosition | undefined => {
      if (disabled || (source.group && inside) || row?.id === source.id) return;
      const rect = row && event.currentTarget.getBoundingClientRect();
      const above = rect && event.clientY < rect.top + rect.height / 2;
      const before = row ? (above ? row.id : row.following) : null;
      if (source.place === place && (before === source.id || before === source.following)) return;
      return { edge: row ? (above ? 'before' : 'after') : inside ? 'inside' : 'end', before };
    };
    const preview = (event: DragEvent<HTMLElement>) => {
      const source = dragging.current;
      if (!source) return;
      event.stopPropagation();
      const target = destination(source, event);
      if (!target) {
        clearMarker();
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const element = event.currentTarget;
      if (marker.current === element && element.dataset.barDropPosition === target.edge) return;
      clearMarker();
      element.dataset.barDropPosition = target.edge;
      marker.current = element;
    };
    return {
      onDragEnter: preview,
      onDragOver: preview,
      onDragLeave(event: DragEvent<HTMLElement>) {
        const element = event.currentTarget;
        if (
          marker.current === element &&
          !(event.relatedTarget instanceof Node && element.contains(event.relatedTarget))
        )
          clearMarker();
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const source = dragging.current;
        if (!source) return;
        event.stopPropagation();
        event.preventDefault();
        const target = destination(source, event);
        endDrag();
        if (target) relocate(source.id, source.place, place, target.before);
      },
    };
  }
  return { dragging, endDrag, handles, relocate, dropZone, disabled };
}

type Option = { id: string; title: string };
export function BarLayoutList({
  items,
  place,
  sides,
  groups,
  bar,
  order,
}: {
  items: LayoutListItem[];
  place: string;
  sides: Option[];
  groups: Option[];
  bar: 'ribbon' | 'titlebar';
  order: ReturnType<typeof useBarLayoutOrder>;
}) {
  const { t } = useHostTranslation();
  const { disabled, relocate, dropZone } = order;
  function renderRows(rows: LayoutListItem[], placement: string) {
    return rows.map((item, index) => {
      const { id, title, removal } = item;
      const following = rows[index + 1]?.id ?? null;
      return (
        <div className="ribbon-setting-entry" key={id}>
          <div
            className={'ribbon-setting-row' + (item.separator ? ' separator-setting-row' : '')}
            data-ribbon-setting={bar === 'ribbon' ? id : undefined}
            data-titlebar-command={bar === 'titlebar' ? id : undefined}
            {...dropZone(placement, { id, following })}
            onDragStart={(event) => {
              if (disabled) {
                event.preventDefault();
                return;
              }
              order.dragging.current = { id, place: placement, group: !!item.children, following };
              event.dataTransfer.setData('text/plain', id);
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={order.endDrag}
          >
            <LayoutVisibilityCheck
              checked={item.visible}
              disabled={disabled || item.visibilityLocked}
              aria-label={t(
                bar === 'ribbon' ? 'settings.ribbonSettings.show' : 'titlebar.showItem',
                { title },
              )}
              onChange={(e) => item.setVisible(e.currentTarget.checked)}
            />
            <button
              type="button"
              className="drag-handle settings-list-icon"
              draggable={!disabled}
              disabled={disabled}
              aria-keyshortcuts="ArrowUp ArrowDown"
              aria-label={t('settings.settingsOrderDialog.drag', { title })}
              title={t('settings.settingsOrderDialog.dragHint')}
              ref={(el) => {
                if (el) order.handles.current.set(id, el);
                else order.handles.current.delete(id);
              }}
              onKeyDown={(event) => {
                if (
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229 ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey
                )
                  return;
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                if (event.key === 'ArrowUp' && index > 0)
                  relocate(id, placement, placement, rows[index - 1].id);
                if (event.key === 'ArrowDown' && following)
                  relocate(id, placement, placement, rows[index + 2]?.id ?? null);
              }}
            >
              ⠿
            </button>
            <span className="ribbon-setting-summary" draggable={!disabled}>
              <span className="ribbon-setting-name" title={title}>
                {title}
              </span>
              {item.detail && <small title={item.detail}>{item.detail}</small>}
            </span>
            <div className="ribbon-row-controls">
              <select
                aria-label={t(
                  bar === 'ribbon' ? 'settings.ribbonSettings.placement' : 'titlebar.placement',
                  { title },
                )}
                value={placement}
                disabled={disabled}
                onChange={(e) => relocate(id, placement, e.target.value)}
              >
                {(item.children ? sides : [...sides, ...groups]).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="settings-list-icon"
                disabled={disabled}
                title={t('settings.ribbonSettings.edit')}
                aria-label={t('settings.ribbonSettings.editLabel', { title })}
                onClick={item.edit}
              >
                <ListIcon kind="pencil" />
              </button>
              {removal ? (
                <button
                  type="button"
                  className="settings-list-icon settings-list-delete"
                  disabled={disabled}
                  title={t(`settings.ribbonSettings.${removal.kind}`)}
                  aria-label={t(`settings.ribbonSettings.${removal.kind}Label`, { title })}
                  onClick={removal.run}
                >
                  <ListIcon kind="delete" />
                </button>
              ) : (
                <span className="ribbon-action-placeholder" aria-hidden="true" />
              )}
            </div>
          </div>
          {item.children && (
            <div
              className="ribbon-setting-children"
              role="group"
              aria-label={t('settings.ribbonSettings.children', { title })}
              {...dropZone(id)}
            >
              {item.children.length ? (
                renderRows(item.children, id)
              ) : (
                <p className="muted">{t('settings.ribbonSettings.childrenHint')}</p>
              )}
            </div>
          )}
        </div>
      );
    });
  }
  return (
    <div className="ribbon-setting-list">
      {items.length ? (
        renderRows(items, place)
      ) : (
        <p className="empty">{t('settings.ribbonSettings.empty')}</p>
      )}
    </div>
  );
}
