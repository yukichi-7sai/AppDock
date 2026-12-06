import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { localizedMetadata } from '../../shared/translation-metadata';
import { hostText } from '../../shared/i18n';
import { hasAcknowledgementAction } from '../../shared/notifications';
import type { HostPageModel } from '../../shared/host-pages';
import type {
  NotificationCenterModel,
  NotificationCenterOperation,
  NotificationCenterFilters,
  NotificationCenterItem,
} from '../../shared/notification-center';
import {
  notificationColumnMinimumWidths,
  type NotificationCenterLayout,
  type NotificationColumn,
} from '../../shared/notification-center-layout';
import { DataGrid } from '../ui/data-grid/DataGrid';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { ManagementVisits } from '../../shared/management-visits';
import {
  ManagementNavigation,
  type CenterListPositions,
  useCenterListScroll,
  useManagementCenter,
} from './ManagementCenterNavigation';
import { TreeView, TreeViewCount } from '../ui/tree-view/TreeView';
import { ContextMenu, type ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
} from '../ui/item-navigation/background';
import { ActionButton } from '../ui/controls/ActionButton';
import type { DataGridFilter } from '../ui/data-grid/DataGridFilterButton';
import '../ui/navigation-pane/navigation-pane.css';
import './notification-center.css';

const api = window.dock.pages;
const visits = new ManagementVisits<{ selected?: string; scroll: CenterListPositions }>();
const states = localizedMetadata(() => ({
  active: hostText('notifications.active'),
  resolved: hostText('notifications.resolved'),
  dismissed: hostText('notifications.dismissed'),
  acknowledged: hostText('notifications.acknowledged'),
  expired: hostText('notifications.expired'),
  withdrawn: hostText('notifications.withdrawn'),
}));
const reasons = localizedMetadata<Record<string, string>>(() => ({
  'source-stopped': hostText('notifications.sourceStopped'),
  'type-disabled': hostText('notifications.typeDisabled'),
  'applet-disabled': hostText('notifications.appletDisabled'),
  'type-removed': hostText('notifications.typeRemoved'),
  'type-definition-changed': hostText('notifications.typeChanged'),
  'no-available-targets': hostText('notifications.noTargets'),
}));
const levels = localizedMetadata(() => ({
  info: hostText('notifications.info'),
  warning: hostText('notifications.warning'),
  error: hostText('notifications.error'),
}));

export function NotificationsView({ initialModel }: { initialModel: NotificationCenterModel }) {
  const { t } = useHostTranslation();
  const [model, setModel] = useState(initialModel);
  const [filters, setFilters] = useState(initialModel.content.filters);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const pendingOperation = useRef(false);
  const latest = useRef(initialModel);
  const filterRequests = useRef(0);
  const [layout, setLayout] = useState(initialModel.content.layout);
  const layoutRef = useRef(layout);
  const layoutRequests = useRef(0);
  const resizing = useRef(false);
  const [layoutError, setLayoutError] = useState('');
  const element = useRef<HTMLDivElement>(null);
  const management = useManagementCenter(
    'notifications',
    initialModel.id,
    initialModel.content.management,
  );
  const [visit] = useState(() =>
    visits.open(initialModel.content.management.history, (last) =>
      initialModel.content.management.target
        ? { selected: initialModel.content.targetId, scroll: new Map() }
        : { selected: last?.selected, scroll: new Map(last?.scroll) },
    ),
  );
  const [selectedId, setSelectedId] = useState(visit?.selected);
  useLayoutEffect(() => {
    if (visit) visit.selected = selectedId;
  }, [visit, selectedId]);
  const [menu, setMenu] = useState<{
    id: string;
    revision: number;
    more?: boolean;
    opener: HTMLElement;
    point?: { x: number; y: number };
  }>();
  const acceptModel = useRef<(next: HostPageModel) => void>(() => {});
  acceptModel.current = (next) => {
    if (
      next.kind !== 'notifications' ||
      next.id !== latest.current.id ||
      next.revision < latest.current.revision
    )
      return;
    latest.current = next;
    setModel(next);
    if (!filterRequests.current) setFilters(next.content.filters);
    if (!layoutRequests.current && !resizing.current) {
      layoutRef.current = next.content.layout;
      setLayout(next.content.layout);
    }
  };
  useEffect(() => {
    acceptModel.current(initialModel);
  }, [initialModel]);
  const refresh = async (id: string) => {
    const next = await api.get(id);
    if (next) acceptModel.current(next);
  };
  const act = async (action: NotificationCenterOperation) => {
    if (pendingOperation.current) return;
    const current = latest.current;
    pendingOperation.current = true;
    setPending(true);
    setError('');
    try {
      await api.act({ id: current.id, type: 'notifications', action });
    } catch (e) {
      setError(String(e));
    } finally {
      // An action can finish before the aggregated model update is delivered.
      await refresh(current.id).catch((e) => setError(String(e)));
      pendingOperation.current = false;
      setPending(false);
    }
  };
  const change = (next: NotificationCenterFilters) => {
    setFilters(next);
    setMenu(undefined);
    setError('');
    const id = latest.current.id;
    filterRequests.current++;
    void api
      .act({ id, type: 'notifications', action: { type: 'filters', filters: next } })
      .catch((e) => setError(String(e)))
      .finally(async () => {
        filterRequests.current--;
        if (!filterRequests.current) await refresh(id).catch((e) => setError(String(e)));
      });
  };
  const saveLayout = (next: NotificationCenterLayout) => {
    layoutRef.current = next;
    setLayout(next);
    setLayoutError('');
    const id = latest.current.id;
    layoutRequests.current++;
    void api
      .act({ id, type: 'notifications', action: { type: 'layout', layout: next } })
      .catch(() => setLayoutError(t('notifications.layoutError')))
      .finally(async () => {
        layoutRequests.current--;
        if (!layoutRequests.current)
          await refresh(id).catch(() => setLayoutError(t('notifications.layoutError')));
      });
  };
  const width = (key: 'sidebarWidth' | 'detailWidth', value: number, commit: boolean) => {
    const next = { ...layoutRef.current, [key]: value };
    layoutRef.current = next;
    setLayout(next);
    if (commit) saveLayout(next);
  };
  const c = model.content;
  const history = filters.tab === 'history';
  const statusFilter: DataGridFilter = {
    label: t('notifications.state'),
    value: filters.status,
    options: [
      { value: 'all', label: t('notifications.allStates') },
      ...Object.entries(states)
        .filter(([id]) => id !== 'active')
        .map(([value, label]) => ({ value, label })),
    ],
    onChange: (status) =>
      change({ ...filters, status: status as NotificationCenterFilters['status'] }),
  };
  const filterPending = JSON.stringify(filters) !== JSON.stringify(c.filters);
  const selected = filterPending ? undefined : c.items.find((item) => item.id === selectedId);
  const selectedAcknowledges = selected && hasAcknowledgementAction(selected);
  const hasActions = (item: NotificationCenterItem) =>
    item.status === 'active' && (item.dismissible || item.actions.length > 0);
  const menuItem =
    !filterPending &&
    c.items.find(
      (item) => item.id === menu?.id && item.revision === menu.revision && hasActions(item),
    );
  useEffect(() => {
    if (menu && !menuItem) setMenu(undefined);
  }, [menu, menuItem]);
  const select = (id: string) => {
    if (filterPending) return;
    setSelectedId(id);
  };
  const rowKeys = useMemo(() => c.items.map((item) => item.id), [c.items]);
  const [requestedRow, setRequestedRow] = useState<string>();
  const navigation = useItemNavigation({
    items: c.items,
    ensureRendered: (item) => setRequestedRow(item.id),
    selectedId,
    suspended: filterPending || !!menu,
    onActivate: (item) => select(item.id),
    onPointerSelect: (item) => select(item.id),
    onNavigate: (item) => select(item.id),
  });
  const listViewport = navigation.rootProps.ref;
  const scroll = useCenterListScroll(
    'notifications',
    listViewport,
    JSON.stringify([
      c.filters.tab,
      c.filters.level,
      c.filters.source,
      c.filters.status,
      c.filters.text,
      c.offset,
    ]),
    rowKeys,
    visit?.scroll,
  );
  useLayoutEffect(() => {
    const target = initialModel.content.targetId;
    if (target && management.interactive) {
      navigation.focusItem(target);
    }
  }, [initialModel.id, management.interactive]);
  const openMenu = (
    item: NotificationCenterItem,
    opener: HTMLElement,
    point?: { x: number; y: number },
  ) => {
    if (filterPending || !hasActions(item)) return;
    setSelectedId(item.id);
    setMenu({ id: item.id, revision: item.revision, opener, point });
  };
  const invoke = (item: NotificationCenterItem, actionId?: string) =>
    void act({
      type: 'act',
      request: {
        notificationId: item.id,
        revision: item.revision,
        requestId: crypto.randomUUID(),
        type: actionId ? 'invoke' : 'dismiss',
        ...(actionId ? { actionId } : {}),
      },
    });
  const primaryAction = (item: NotificationCenterItem) =>
    item.actions.find((action) => action.primary) ?? item.actions[0];
  const primary = selected && primaryAction(selected);
  const menuItems = (item: NotificationCenterItem, more = false): ContextMenuItem[] => [
    ...item.actions
      .filter((action) => !more || action.id !== primaryAction(item)?.id)
      .map((action) => ({
        label: action.label,
        icon: action.opensPage ? ('external-link' as const) : ('play' as const),
        disabled: action.disabled || item.busy || pending,
        run: () => invoke(item, action.id),
      })),
    ...(!more && item.dismissible
      ? [
          {
            label: t(hasAcknowledgementAction(item) ? 'notifications.acknowledge' : 'notifications.dismiss'),
            icon: hasAcknowledgementAction(item) ? 'check' as const : 'close' as const,
            separator: item.actions.length > 0,
            disabled: item.busy || pending,
            run: () => invoke(item),
          },
        ]
      : []),
  ];
  const endReason = (item: NotificationCenterItem) =>
    item.endReason ? (reasons[item.endReason] ?? t('notifications.policyChanged')) : '';
  return (
    <section
      className="notification-center navigation-page"
      data-testid="notification-center"
      aria-label={t('notifications.title')}
    >
      {management.error && (
        <p className="notification-error" role="alert">
          {t(management.error)}
        </p>
      )}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        preserveLeftWidth
        element={element}
        left={{
          open: true,
          title: t('notifications.navigation'),
          ...management.primaryWidth,
          closable: false,
          showHeader: false,
          onResizing: (value) => {
            resizing.current = value;
          },
          className: 'notification-navigation',
          children: (
            <ManagementNavigation
              management={management}
              toolbarClassName="navigation-heading"
              first={{
                label: t('notifications.display'),
                children: (
                  <TreeView
                    label={t('notifications.display')}
                    onExpandedChange={() => {}}
                    expansionLabel={(item) => item.label}
                    selectedId={filters.tab}
                    items={[
                      {
                        id: 'active',
                        label: states.active,
                        icon: <Icon name="bell" />,
                        status: <TreeViewCount>{c.activeCount}</TreeViewCount>,
                      },
                      {
                        id: 'history',
                        label: t('notifications.history'),
                        icon: <Icon name="clock" />,
                        status: <TreeViewCount>{c.historyCount}</TreeViewCount>,
                      },
                    ]}
                    onSelect={(id) =>
                      change({ ...filters, tab: id as NotificationCenterFilters['tab'] })
                    }
                  />
                ),
              }}
              second={{
                label: t('notifications.source'),
                children: (
                  <TreeView
                    label={t('notifications.source')}
                    onExpandedChange={() => {}}
                    expansionLabel={(item) => item.label}
                    selectedId={filters.source ? `source:${filters.source}` : 'all'}
                    items={[
                      {
                        id: 'all',
                        label: t('notifications.allSources'),
                        icon: <Icon name="list" />,
                      },
                      ...c.sources.map((source) => ({
                        id: `source:${source.id}`,
                        label: source.title,
                        icon: <Icon name={source.id === 'host' ? 'home' : 'extensions'} />,
                      })),
                    ]}
                    onSelect={(id) =>
                      change({ ...filters, source: id === 'all' ? '' : id.slice(7) })
                    }
                  />
                ),
              }}
            />
          ),
        }}
        right={{
          open: !!selected,
          className: 'management-detail-pane',
          showHeader: false,
          closable: false,
          title: t('notifications.details'),
          width: layout.detailWidth,
          minWidth: 280,
          widthLabel: t('pagePanels.rightWidth'),
          onResizing: (value) => {
            resizing.current = value;
          },
          onWidth: (value, commit) => width('detailWidth', value, commit),
          children: selected && (
            <div
              className={`management-detail-layout level-${selected.level}`}
              data-testid="notification-detail"
              data-notification-id={selected.id}
            >
              {hasActions(selected) && (
                <DetailToolbar
                  aria-label={t('notifications.actions')}
                  end={
                    selected.dismissible && (
                      <DetailAction
                        icon={selectedAcknowledges ? 'check' : 'close'}
                        appearance={selectedAcknowledges ? undefined : 'destructive'}
                        label={t(selectedAcknowledges ? 'notifications.acknowledge' : 'notifications.dismiss')}
                        aria-label={t(selectedAcknowledges ? 'notifications.acknowledgeTitle' : 'notifications.dismissTitle', {
                          title: selected.title,
                        })}
                        priority={3}
                        disabled={selected.busy || pending}
                        onClick={() => invoke(selected)}
                      />
                    )
                  }
                >
                  {primary && (
                    <DetailAction
                      icon={primary.opensPage ? 'external-link' : 'play'}
                      label={primary.label}
                      appearance={primary.opensPage || primary.primary ? 'filled' : undefined}
                      disabled={primary.disabled || selected.busy || pending}
                      onClick={() => invoke(selected, primary.id)}
                    />
                  )}
                  {selected.actions.length > 1 && (
                    <DetailAction
                      icon="more"
                      label={t('notifications.moreActions')}
                      priority={2}
                      aria-haspopup="menu"
                      aria-expanded={!!menu?.more && menu.id === selected.id}
                      disabled={selected.busy || pending}
                      onClick={(event) =>
                        setMenu({
                          id: selected.id,
                          revision: selected.revision,
                          opener: event.currentTarget,
                          more: true,
                        })
                      }
                    />
                  )}
                </DetailToolbar>
              )}
              <article className="notification-detail management-detail-scroll">
                <h2>{selected.title}</h2>
                <div className="notification-detail-status">
                  <span className="notification-level">
                    <Icon name="info" size={15} />
                    {levels[selected.level]}
                  </span>
                  <span>{states[selected.status]}</span>
                </div>
                <p className="notification-body">{selected.body}</p>
                <dl className="notification-metadata">
                  <dt>{t('notifications.source')}</dt>
                  <dd>{selected.ownerTitle}</dd>
                  <dt>{t('notifications.type')}</dt>
                  <dd>{selected.typeTitle}</dd>
                  <dt>{t('notifications.createdAt')}</dt>
                  <dd>{new Date(selected.createdAt).toLocaleString()}</dd>
                  {selected.endedAt !== undefined && (
                    <>
                      <dt>{t('notifications.endedAt')}</dt>
                      <dd>{new Date(selected.endedAt).toLocaleString()}</dd>
                    </>
                  )}
                  {selected.endReason && (
                    <>
                      <dt>{t('notifications.endReason')}</dt>
                      <dd>{endReason(selected)}</dd>
                    </>
                  )}
                </dl>
              </article>
            </div>
          ),
        }}
      >
        <div
          className="notification-main"
          onClick={navigationBackgroundClick}
          onPointerDownCapture={navigationBackgroundPointerDown}
        >
          <ManagementFilterBar
            management={management}
            pageKey="notifications"
            search={{
              value: filters.text,
              onSearch: (text) => change({ ...filters, text }),
              label: t('notifications.search'),
              placeholder: t('notifications.searchPlaceholder'),
              maxLength: 1000,
            }}
            filtersActive={
              !!filters.source || filters.level !== 'all' || (history && filters.status !== 'all')
            }
            visible={filterPending ? undefined : c.total}
            total={history ? c.historyCount : c.activeCount}
            countScope={filters.tab}
            onClear={() =>
              change({ tab: filters.tab, text: '', level: 'all', source: '', status: 'all' })
            }
          />
          {error && (
            <p className="notification-error" role="alert">
              {error}
              <ActionButton disabled={pending} onClick={() => void act({ type: 'refresh' })}>
                <Icon name="refresh" size={15} />
                {t('notifications.refresh')}
              </ActionButton>
            </p>
          )}
          {(layoutError || c.layoutUnavailable) && (
            <p className="notification-error" role="alert">
              {layoutError || t('notifications.layoutError')}
            </p>
          )}
          <div
            {...navigation.rootProps}
            tabIndex={-1}
            onFocusCapture={(event) => {
              navigation.rootProps.onFocusCapture(event);
              if (requestedRow) setRequestedRow(undefined);
            }}
            className="management-grid-viewport notification-list"
          >
            <DataGrid<NotificationColumn>
              label={history ? t('notifications.historyList') : t('notifications.activeList')}
              viewport={listViewport}
              busy={filterPending}
              stacked="auto"
              columns={[
                {
                  id: 'title',
                  label: t('notifications.column.title'),
                  width: 176,
                  minWidth: notificationColumnMinimumWidths.title,
                  grow: 3,
                  rowHeader: true,
                },
                {
                  id: 'source',
                  label: t('notifications.source'),
                  filters: [
                    {
                      label: t('notifications.source'),
                      value: filters.source,
                      allValue: '',
                      options: [
                        { value: '', label: t('notifications.allSources') },
                        ...c.sources.map(({ id, title }) => ({ value: id, label: title })),
                      ],
                      onChange: (source) => change({ ...filters, source }),
                    },
                  ],
                  width: 108,
                  minWidth: notificationColumnMinimumWidths.source,
                  grow: 1,
                },
                {
                  id: 'level',
                  label: t('notifications.level'),
                  width: 104,
                  minWidth: notificationColumnMinimumWidths.level,
                  filters: [
                    {
                      label: t('notifications.level'),
                      value: filters.level,
                      options: [
                        { value: 'all', label: t('notifications.allLevels') },
                        ...Object.entries(levels).map(([value, label]) => ({ value, label })),
                      ],
                      onChange: (level) =>
                        change({ ...filters, level: level as NotificationCenterFilters['level'] }),
                    },
                    ...(history ? [statusFilter] : []),
                  ],
                },
                {
                  id: 'time',
                  label: history ? t('notifications.endedAt') : t('notifications.createdAt'),
                  width: 136,
                  minWidth: notificationColumnMinimumWidths.time,
                },
              ]}
              {...dataGridLayoutProps<NotificationColumn>(layout, (update) =>
                saveLayout({ ...layoutRef.current, ...update(layoutRef.current) }),
              )}
              onReturnToRow={() => {
                if (navigation.activeId) navigation.focusItem(navigation.activeId);
                else listViewport.current?.querySelector('table')?.focus();
              }}
              rowKeys={rowKeys}
              retainedKey={requestedRow ?? navigation.activeId}
              {...scroll}
              estimatedRowHeight={management.layout.compact ? 42 : 50}
              rowProps={(index) => {
                const item = c.items[index];
                return {
                  ...navigation.itemProps(item.id),
                  'aria-selected': selected?.id === item.id,
                  className: `notification-row level-${item.level}`,
                  'data-testid': 'notification-row',
                  'data-notification-id': item.id,
                  onContextMenu: (event) => {
                    event.preventDefault();
                    openMenu(item, event.currentTarget, { x: event.clientX, y: event.clientY });
                  },
                  onKeyDown: (event) => {
                    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                      event.preventDefault();
                      event.stopPropagation();
                      openMenu(item, event.currentTarget);
                    }
                  },
                };
              }}
              renderCell={(index, column) => {
                const item = c.items[index];
                switch (column) {
                  case 'title':
                    return (
                      <>
                        <strong>{item.title}</strong>
                        <span className="notification-preview">{item.body}</span>
                      </>
                    );
                  case 'source':
                    return <span className="notification-source">{item.ownerTitle}</span>;
                  case 'level':
                    return (
                      <>
                        <span className="notification-level">
                          <Icon name="info" size={15} />
                          {levels[item.level]}
                        </span>
                        {item.status !== 'active' && (
                          <span className="notification-end-state">{states[item.status]}</span>
                        )}
                      </>
                    );
                  case 'time': {
                    const time = new Date(item.endedAt ?? item.createdAt);
                    return <time dateTime={time.toISOString()}>{time.toLocaleString()}</time>;
                  }
                }
              }}
              empty={<span className="notification-empty">{t('notifications.empty')}</span>}
            />
          </div>
          {history && (
            <footer className="notification-pagination">
              <span className="notification-session">{t('notifications.sessionShort')}</span>
              <span>
                {t('notifications.pageRange', {
                  start: c.total ? c.offset + 1 : 0,
                  end: Math.min(c.offset + c.items.length, c.total),
                  count: c.total,
                })}
              </span>
              <ActionButton
                disabled={pending || filterPending || !c.offset}
                onClick={() => void act({ type: 'refresh' })}
              >
                <Icon name="chevron-left" size={15} />
                {t('notifications.first')}
              </ActionButton>
              <ActionButton
                disabled={pending || filterPending || !c.nextCursor}
                onClick={() => void act({ type: 'page', cursor: c.nextCursor! })}
              >
                {t('notifications.next')}
                <Icon name="chevron" size={15} />
              </ActionButton>
            </footer>
          )}
        </div>
      </PagePaneLayout>
      {menu && menuItem && (
        <ContextMenu
          title={menuItem.title}
          opener={menu.opener}
          point={menu.point}
          items={menuItems(menuItem, menu.more)}
          close={() => setMenu(undefined)}
        />
      )}
    </section>
  );
}
