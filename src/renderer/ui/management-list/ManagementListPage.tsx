import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { moveOrderIds } from '../../../shared/order-list';
import { useHostTranslation } from '../../HostTranslation';
import { Icon } from '../../Icon';
import { PagePaneLayout } from '../../page-panes/PagePaneLayout';
import {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuProps,
} from '../context-menu/ContextMenu';
import { matchesMenuShortcut } from '../context-menu/shortcut';
import { DataGrid, type DataGridProps } from '../data-grid/DataGrid';
import { useItemNavigation } from '../item-navigation/useItemNavigation';
import { useManagementRowDrag } from './useManagementRowDrag';
import './management-list.css';

export function useManagementList<Row extends { id: string; name: string }>(options: {
  rows: Row[];
  selected?: string;
  select(row: Row): void;
  suspended?: boolean;
  busy?: boolean;
  filtered: boolean;
  contextMenu?: { title: string; items(row?: Row): ContextMenuItem[] };
  saveOrder?(next: string[], expected: readonly string[]): Promise<boolean>;
}) {
  const { t } = useHostTranslation();
  const [retained, retain] = useState<string>();
  const [menu, setMenu] = useState<Pick<ContextMenuProps, 'opener' | 'point'> & { id?: string }>();
  const [announcement, announce] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const focus = useRef<{ id: string; origin: Element | null }>(undefined);
  const nav = useItemNavigation({
    items: options.rows,
    selectedId: options.selected,
    onNavigate: options.select,
    onPointerSelect: options.select,
    onActivate: options.select,
    ensureRendered: (row) => retain(row.id),
    suspended: options.suspended,
  });
  const keys = options.rows.map((row) => row.id);
  const enabled =
    !!options.saveOrder &&
    !options.filtered &&
    !options.busy &&
    !options.suspended &&
    !saving &&
    keys.length > 1;
  const move = async (id: string, next: string[], expected: readonly string[]) => {
    const row = options.rows.find((item) => item.id === id);
    if (!row || !enabled || savingRef.current || !options.saveOrder) return;
    savingRef.current = true;
    setSaving(true);
    retain(id);
    focus.current = { id, origin: document.activeElement };
    announce('');
    try {
      if (await options.saveOrder(next, expected))
        announce(
          t('settings.settingsOrderDialog.moved', { title: row.name, value: next.indexOf(id) + 1 }),
        );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const drag = useManagementRowDrag(nav.rootProps.ref, keys, enabled, move);
  useLayoutEffect(() => {
    const target = focus.current;
    if (saving || !target) return;
    focus.current = undefined;
    if (document.activeElement !== target.origin && document.activeElement !== document.body)
      return;
    const button = nav.rootProps.ref.current?.querySelector<HTMLButtonElement>(
      `[data-management-row="${CSS.escape(target.id)}"] .management-order-handle`,
    );
    button?.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    button?.focus({ preventScroll: true });
  });
  const contextMenu = options.busy || options.suspended ? undefined : options.contextMenu;
  const menuRow = menu?.id ? options.rows.find((row) => row.id === menu.id) : undefined;
  const openMenu = (target: Element, viewport: HTMLElement, point?: ContextMenuProps['point']) => {
    const row = target.closest<HTMLElement>('[data-management-row]');
    if (
      !contextMenu?.items(options.rows.find((item) => item.id === row?.dataset.managementRow))
        .length
    )
      return;
    const opener = row ?? viewport;
    opener.focus({ preventScroll: true });
    setMenu({ opener, point, id: row?.dataset.managementRow });
  };
  const menuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.nativeEvent;
    const target = event.target;
    if (
      !options.contextMenu ||
      !(target instanceof Element) ||
      target.closest('thead,[role="menu"]') ||
      event.defaultPrevented ||
      key.isComposing ||
      key.keyCode === 229 ||
      !matchesMenuShortcut('ContextMenu / Shift+F10', key)
    )
      return false;
    event.preventDefault();
    event.stopPropagation();
    if (contextMenu && !key.repeat && (event.type === 'keyup') === (key.key === 'ContextMenu'))
      openMenu(target, event.currentTarget);
    return true;
  };
  return {
    viewport: {
      ...nav.rootProps,
      onContextMenu:
        options.contextMenu &&
        ((event: MouseEvent<HTMLDivElement>) => {
          const target = event.target;
          if (!(target instanceof Element) || target.closest('thead,[role="menu"]')) return;
          event.preventDefault();
          event.stopPropagation();
          if (contextMenu)
            openMenu(target, event.currentTarget, { x: event.clientX, y: event.clientY });
        }),
      onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
        if (!menuKey(event)) nav.rootProps.onKeyDown(event);
      },
      onKeyUp: options.contextMenu && menuKey,
    },
    menu:
      menu && contextMenu && (!menu.id || menuRow) ? (
        <ContextMenu
          title={menuRow?.name ?? contextMenu.title}
          opener={menu.opener}
          point={menu.point}
          items={contextMenu.items(menuRow)}
          close={() => setMenu(undefined)}
        />
      ) : null,
    announcement,
    grid: {
      viewport: nav.rootProps.ref,
      retainedKey: retained ?? options.selected,
      rowKeys: keys,
      rowProps(index: number) {
        const id = keys[index];
        return {
          ...nav.itemProps(id),
          'aria-selected': options.selected === id,
          'aria-haspopup': options.contextMenu ? ('menu' as const) : undefined,
          'data-management-row': id,
          'data-drop-position': drag.target?.id === id ? drag.target.edge : undefined,
        };
      },
      onReturnToRow() {
        if (nav.activeId) nav.focusItem(nav.activeId);
      },
    },
    handle(row: Row) {
      return (
        <button
          type="button"
          className="management-order-handle"
          aria-label={t('settings.settingsOrderDialog.drag', { title: row.name })}
          aria-disabled={!enabled}
          aria-keyshortcuts={enabled ? 'ArrowUp ArrowDown' : undefined}
          title={t(
            options.filtered ? 'management.orderFiltered' : 'settings.settingsOrderDialog.dragHint',
          )}
          onPointerDown={(event) => drag.start(event, row.id)}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.altKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.metaKey ||
              (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            if (!enabled) return;
            const after = event.key === 'ArrowDown';
            const neighbor = keys[keys.indexOf(row.id) + (after ? 1 : -1)];
            const next = neighbor && moveOrderIds(keys, row.id, neighbor, after);
            if (next) void move(row.id, next, keys);
          }}
        >
          <Icon name="grip-horizontal" size={14} />
        </button>
      );
    },
  };
}

type List = Pick<
  ReturnType<typeof useManagementList>,
  'viewport' | 'grid' | 'announcement' | 'menu'
>;

export function ManagementListPage<Column extends string>({
  list,
  grid,
  toolbar,
  viewportClass = '',
  ...panes
}: Omit<ComponentProps<typeof PagePaneLayout>, 'children'> & {
  list: List;
  grid: Omit<DataGridProps<Column>, keyof List['grid']>;
  toolbar: ReactNode;
  viewportClass?: string;
}) {
  return (
    <PagePaneLayout {...panes}>
      {toolbar}
      <div
        {...list.viewport}
        className={`management-grid-viewport management-list-grid ${viewportClass}`}
      >
        <DataGrid stacked="overflow" {...grid} {...list.grid} />
      </div>
      {list.menu}
      <span role="status" className="sr-only">
        {list.announcement}
      </span>
    </PagePaneLayout>
  );
}
