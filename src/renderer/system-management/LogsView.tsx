/// <reference lib="esnext.temporal" />
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useHostTranslation } from '../HostTranslation';
import type {
  LogFilters,
  HostPageAction,
  LogPageModel,
  LogFileCommand,
} from '../../shared/host-pages';
import {
  logColumnMinimumWidths,
  sameLogCountFilters,
  sessionLogName,
  type LogColumn,
  type LogFileEntry,
  type LogLayout,
  type RelatedLogColumn,
} from '../../shared/log-view';
import type { HostTextKey } from '../../shared/i18n';
import { Icon } from '../../shared/ui-icons';
import { FilterSelect } from '../ui/controls/FilterSelect';
import { ActionButton } from '../ui/controls/ActionButton';
import { DataGrid } from '../ui/data-grid/DataGrid';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { LogDetail } from './LogDetail';
import { LogLevel } from './LogLevel';
import { revealLogRow } from './log-row-scroll';
import { auditEntityText, speechSourceText } from '../../shared/audit-log';
import {
  CenterNavigation,
  treeFilterOptions,
  useManagementCenter,
} from './ManagementCenterNavigation';
import type { DataGridFilter } from '../ui/data-grid/DataGridFilterButton';
import { CenterPageHeader, LogHeaderActions } from './CenterPageHeader';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import { LogAuditConditions } from './LogAuditConditions';
import { PageSearchField } from '../ui/page/PageSearchField';
import { TreeView, TreeViewCount, type TreeViewItem } from '../ui/tree-view/TreeView';
import { ContextMenu, type ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import { createOperationFeedback } from '../operation-feedback/operation-feedback';
import {
  NavigationLayout,
  NavigationPane,
  NavigationSplitter,
  useNavigationPane,
} from '../ui/navigation-pane/NavigationPane';
import './logs.css';
import './log-browser.css';

const fileTimeFormat = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'UTC',
});

function logFileLabel(name: string) {
  const parts = sessionLogName.exec(name);
  if (!parts) return name;
  const [, date, hour, minute, second] = parts;
  try {
    // The name records the writer's wall clock. The same zone on both sides preserves it on other PCs.
    const clock = Temporal.PlainDateTime.from(`${date}T${hour}:${minute}:${second}`);
    return fileTimeFormat.format(clock.toZonedDateTime('UTC').epochMilliseconds);
  } catch (error) {
    if (error instanceof RangeError) return name;
    throw error;
  }
}

interface LogMenu {
  pageId: string;
  fileId: string;
  title: string;
  directory: boolean;
  opener: HTMLElement;
  point?: { x: number; y: number };
}

interface LogRowMenu {
  entry: LogFileEntry;
  fileId: string;
  view: number;
  opener: HTMLElement;
  point?: { x: number; y: number };
}

function visibleRowsTop(
  viewport: HTMLElement | null,
  viewportTop = viewport?.getBoundingClientRect().top ?? 0,
) {
  const header = viewport?.querySelector('.data-grid-stacked-filters, .log-head');
  return Math.max(viewportTop, header?.getBoundingClientRect().bottom ?? viewportTop);
}

function sameLogFilters(a: LogFilters, b: LogFilters): boolean {
  return (
    (a.source ?? '') === (b.source ?? '') &&
    (a.sourceGroup ?? 'all') === (b.sourceGroup ?? 'all') &&
    sameLogCountFilters(a, b)
  );
}

export function LogsView({ initialModel: model }: { initialModel: LogPageModel }) {
  const { t } = useHostTranslation();
  const c = model.content;
  const switchingFile = !!c.pendingFileId;
  const management = useManagementCenter('logs', model.id, c.management);
  const pane = useRef<HTMLDivElement>(null);
  const detailKey = c.detailTarget && `${c.detailTarget.fileId}:${c.detailTarget.offset}`;
  const detailReturnKey = useRef<string | undefined>(undefined);
  const [virtualKey, setVirtualKey] = useState<string>();
  const selecting = useRef<string | undefined>(undefined);
  const readingMore = useRef(false);
  const rowKeys = useMemo(
    () => c.entries.map((row) => `${c.fileId}:${row.offset}`),
    [c.entries, c.fileId],
  );
  const root = useRef<HTMLElement>(null),
    sidebar = useRef<HTMLElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null),
    dragging = useRef(false),
    pending = useRef(0),
    filtersSyncNeeded = useRef(false),
    live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const current = useRef({ content: c, id: model.id });
  current.current = { content: c, id: model.id };
  const scrollFrame = useRef<number | undefined>(undefined);
  const lastReportedScroll = useRef('');
  const reportScroll = useCallback(() => {
    if (scrollFrame.current !== undefined) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = undefined;
      const { content, id } = current.current;
      const table = scroll.current;
      if (!table || !content.active || content.loading) return;
      const bounds = table.getBoundingClientRect();
      const top = visibleRowsTop(table, bounds.top);
      const row = [...table.querySelectorAll<HTMLElement>('.log-row')].find((row) => {
        const rect = row.getBoundingClientRect();
        return rect.bottom > top && rect.top < bounds.bottom;
      });
      if (!row) return; // The new virtual window has not been rendered yet.
      const index = Number(row.dataset.virtualRow);
      const offset = Number(row.dataset.logOffset);
      const delta = bounds.top - row.getBoundingClientRect().top;
      const signature = `${id}:${content.view}:${content.fileId}:${Math.round(table.scrollTop)}:${index}:${offset}:${Math.round(delta * 10)}`;
      if (signature === lastReportedScroll.current) return;
      lastReportedScroll.current = signature;
      void window.dock.pages
        .act({
          id,
          type: 'log-scroll',
          view: content.view,
          top: table.scrollTop,
          anchor: {
            index,
            offset,
            delta,
          },
        })
        .catch(() => {});
    });
  }, []);
  useEffect(
    () => () => {
      if (scrollFrame.current !== undefined) cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<LogMenu | null>(null);
  const [pendingMenu, setPendingMenu] = useState<LogMenu | null>(null);
  const [rowMenu, setRowMenu] = useState<LogRowMenu>();
  const [filters, setFilters] = useState(c.filters);
  const [layout, setLayout] = useState(c.layout);
  const [relatedOutlet, setRelatedOutlet] = useState<HTMLDivElement | null>(null);
  const relatedInColumn = !!(layout.relatedInColumn && (c.detail ?? c.detailPreview)?.entry.audit);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const navigation = useNavigationPane(root, sidebar, button);
  const feedback = useRef<ReturnType<typeof createOperationFeedback> | null>(null);
  useEffect(() => {
    const instance = createOperationFeedback(() => {
      const { content, id } = current.current;
      return root.current && content.active
        ? { element: root.current, key: `${id}:${content.view}:${content.fileId}` }
        : undefined;
    });
    feedback.current = instance;
    return () => {
      instance.dispose();
      feedback.current = null;
    };
  }, []);
  useEffect(() => {
    const target = current.current.content.detailTarget;
    if (!target) detailReturnKey.current = undefined;
    setVirtualKey(undefined);
    setRowMenu(undefined);
    selecting.current = undefined;
    lastReportedScroll.current = '';
  }, [model.id, c.view, c.fileId, c.active]);
  useEffect(() => {
    if (
      rowMenu &&
      (!c.active ||
        switchingFile ||
        rowMenu.fileId !== c.fileId ||
        rowMenu.view !== c.view ||
        !c.entries.some((entry) => entry.offset === rowMenu.entry.offset))
    )
      setRowMenu(undefined);
  }, [rowMenu, c.active, c.fileId, c.view, c.entries, switchingFile]);
  useEffect(() => {
    if (
      menu &&
      (!c.active || menu.pageId !== model.id || !c.files.some((f) => f.id === menu.fileId))
    )
      setMenu(null);
  }, [c.active, c.files, model.id, menu]);
  useEffect(() => {
    if (pending.current) {
      filtersSyncNeeded.current = true;
    } else {
      filtersSyncNeeded.current = false;
      setFilters(c.filters);
    }
  }, [c.filters]);
  useEffect(() => {
    if (!dragging.current) setLayout(c.layout);
  }, [c.layout]);
  useLayoutEffect(() => {
    if (scroll.current && c.active && !c.loading && !c.scrollAnchor)
      scroll.current.scrollTop = c.scrollTop;
  }, [c.active, c.loading, c.fileId, c.view]);
  useEffect(() => {
    if (!pendingMenu) return;
    const { opener } = pendingMenu;
    const document = opener.ownerDocument;
    const view = document.defaultView!;
    if (
      !c.active ||
      pendingMenu.pageId !== model.id ||
      !opener.isConnected ||
      !opener.contains(document.activeElement) ||
      !c.files.some((f) => f.id === pendingMenu.fileId)
    ) {
      setPendingMenu(null);
      return;
    }
    const cancel = () => setPendingMenu(null);
    const outside = (event: Event) => {
      if (!opener.contains(event.target as Node)) cancel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) cancel();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    view.addEventListener('blur', cancel);
    // Finish the selected file's scroll restoration before the menu starts observing scrolls.
    const frame =
      pendingMenu.directory || (c.fileId === pendingMenu.fileId && !c.loading)
        ? view.requestAnimationFrame(() => {
            setPendingMenu(null);
            setMenu(pendingMenu);
          })
        : undefined;
    return () => {
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
      view.removeEventListener('blur', cancel);
    };
  }, [pendingMenu, c.active, c.fileId, c.files, c.loading, model.id]);
  const act = (action: HostPageAction) => {
    setError('');
    return window.dock.pages.act(action).catch((e) => setError(String(e)));
  };
  const selectEntry = (entry: LogFileEntry) => {
    if (switchingFile) return;
    const selected = c.detailPreview ?? c.detail;
    const rowKey = `${c.fileId}:${entry.offset}`;
    const selection = `${model.id}:${c.view}:${rowKey}:${entry.audit?.eventId ?? ''}`;
    if (
      selecting.current === selection ||
      (!selecting.current &&
        // A completed request can precede its renderer snapshot during fast key navigation.
        (!detailReturnKey.current || detailReturnKey.current === rowKey) &&
        selected?.fileId === c.fileId &&
        selected.entry.offset === entry.offset &&
        c.detailTarget?.fileId === c.fileId &&
        c.detailTarget.offset === entry.offset)
    )
      return;
    selecting.current = selection;
    setVirtualKey(undefined);
    detailReturnKey.current = rowKey;
    void act({
      id: model.id,
      type: 'log-detail',
      fileId: c.fileId,
      offset: entry.offset,
      eventId: entry.audit?.eventId,
    }).finally(() => {
      if (selecting.current === selection) selecting.current = undefined;
    });
  };
  const rowItems = useMemo(
    () => c.entries.map((entry, index) => ({ id: rowKeys[index], entry })),
    [c.entries, rowKeys],
  );
  const rowNavigation = useItemNavigation({
    items: rowItems,
    selectedId: detailKey,
    enabled: c.active && !switchingFile,
    suspended: !!menu || !!rowMenu || !sameLogFilters(filters, c.filters),
    ensureRendered: (item) => setVirtualKey(item.id),
    onActivate: (item) => selectEntry(item.entry),
    onPointerSelect: (item) => selectEntry(item.entry),
    onNavigate: (item) => selectEntry(item.entry),
    reveal: (_, row) => {
      const viewport = scroll.current;
      if (viewport) revealLogRow(row, viewport, () => visibleRowsTop(viewport));
    },
    viewport: () => ({
      top: visibleRowsTop(scroll.current),
      bottom: scroll.current?.getBoundingClientRect().bottom ?? 0,
    }),
  });
  const syncMainRow = rowNavigation.setActiveItem;
  useLayoutEffect(() => {
    if (!c.detailFromRelated || !c.active || switchingFile) return;
    detailReturnKey.current = detailKey;
    if (!detailKey) return;
    const frame = requestAnimationFrame(() => syncMainRow(detailKey));
    return () => cancelAnimationFrame(frame);
  }, [c.detailFromRelated, c.active, switchingFile, detailKey, syncMainRow]);
  const openRowMenu = (
    entry: LogFileEntry,
    opener: HTMLElement,
    point?: { x: number; y: number },
  ) => {
    if (switchingFile) return;
    setMenu(null);
    setPendingMenu(null);
    selectEntry(entry);
    rowNavigation.focusItem(`${c.fileId}:${entry.offset}`, false);
    setRowMenu({ entry, fileId: c.fileId, view: c.view, opener, point });
  };
  const copyRow = (target: LogRowMenu, includeDetails: boolean) => {
    const report = feedback.current?.capture({ anchor: target.opener });
    setError('');
    void window.dock.pages
      .act({
        id: model.id,
        type: 'log-copy',
        view: target.view,
        fileId: target.fileId,
        offset: target.entry.offset,
        eventId: target.entry.audit?.eventId,
        includeDetails,
      })
      .then(() => report?.({ message: t('settings.field.copied') }))
      .catch((error) => setError(String(error)));
  };
  const change = (next: LogFilters) => {
    setFilters(next);
    pending.current++;
    let failed = false;
    setError('');
    void window.dock.pages
      .act({ id: model.id, type: 'filters', filters: next })
      .catch((e) => {
        failed = true;
        if (live.current) setError(String(e));
      })
      .finally(() => {
        pending.current = Math.max(0, pending.current - 1);
        if (!pending.current && live.current && (failed || filtersSyncNeeded.current)) {
          filtersSyncNeeded.current = false;
          setFilters(current.current.content.filters);
        }
      });
  };
  const saveLayout = (next: LogLayout) => {
    layoutRef.current = next;
    setLayout(next);
    void act({ id: model.id, type: 'log-layout', layout: next });
  };
  const resizePane = (key: 'detailWidth' | 'relatedWidth', width: number, commit: boolean) => {
    const next = { ...layoutRef.current, [key]: width };
    if (commit) saveLayout(next);
    else {
      layoutRef.current = next;
      setLayout(next);
    }
  };
  const expanded = (id: string) => !layout.collapsed.includes(id);
  const expand = (id: string, value: boolean) =>
    saveLayout({
      ...layoutRef.current,
      collapsed: value
        ? layoutRef.current.collapsed.filter((key) => key !== id)
        : [...new Set([...layoutRef.current.collapsed, id])],
    });
  const devices = [...new Set(c.files.map((file) => file.device))];
  const showMenu = (target: Omit<LogMenu, 'pageId'>) => {
    if (!c.active) return;
    const next = { ...target, pageId: model.id };
    setRowMenu(undefined);
    setMenu(null);
    setPendingMenu(next);
    if (!target.directory && target.fileId !== c.fileId)
      void window.dock.pages
        .act({ id: model.id, type: 'log-file', fileId: target.fileId })
        .catch((e) => {
          setError(String(e));
          setPendingMenu((pending) => (pending === next ? null : pending));
        });
  };
  const files: TreeViewItem[] = devices.map((device) => {
    const id = `device:${device}`;
    const deviceFiles = c.files.filter((file) => file.device === device);
    return {
      id,
      label: device,
      selectable: false,
      expanded: expanded(id),
      icon: <Icon name="folder" size={15} />,
      contextMenu: (opener, point) =>
        showMenu({ fileId: deviceFiles[0].id, title: device, directory: true, opener, point }),
      children: deviceFiles.map((file): TreeViewItem => ({
        id: `file:${file.id}`,
        label: logFileLabel(file.name),
        title: file.name,
        icon: <Icon name="file" size={15} />,
        onDoubleClick: () =>
          void act({ id: model.id, type: 'log-file-command', fileId: file.id, command: 'open' }),
        contextMenu: (opener, point) =>
          showMenu({ fileId: file.id, title: file.name, directory: false, opener, point }),
      })),
    };
  });
  const groupIds = ['applets', 'internal', 'other'] as const;
  const sourceCounts =
    c.sourceCounts && sameLogCountFilters(filters, c.filters) ? new Map(c.sourceCounts) : undefined;
  const groupCounts = { appdock: 0, applets: 0, internal: 0, other: 0 };
  let total = 0;
  let matchingCount = 0;
  if (sourceCounts) {
    const groupBySource = new Map(c.sources.map(({ id, group }) => [id, group]));
    for (const [id, count] of sourceCounts) {
      const group = groupBySource.get(id) ?? 'other';
      total += count;
      groupCounts[group] += count;
      if ((!filters.source || filters.source === id) &&
          (!filters.sourceGroup || filters.sourceGroup === 'all' || filters.sourceGroup === group)) {
        matchingCount += count;
      }
    }
  }
  const countStatus = (count: number) => sourceCounts && <TreeViewCount>{count}</TreeViewCount>;
  const sourceItems: TreeViewItem[] = [
    { id: 'group:all', label: t('logs.allSources'), status: countStatus(total) },
    {
      id: 'source:host',
      label: t('logs.group.appdock'),
      status: countStatus(sourceCounts?.get('host') ?? 0),
    },
    ...groupIds.map((group): TreeViewItem => ({
      id: `group:${group}`,
      label: t(`logs.group.${group}`),
      expanded: expanded(`group:${group}`),
      status: countStatus(groupCounts[group]),
      children: c.sources
        .filter((source) => source.group === group)
        .map((source) => ({
          id: `source:${source.id}`,
          label: source.title,
          status: countStatus(sourceCounts?.get(source.id) ?? 0),
        })),
    })),
  ];
  const countReady = !switchingFile && !c.loading && sameLogFilters(filters, c.filters);
  const selected = c.files.find((file) => file.id === c.fileId);
  const clear = () =>
    change({
      source: c.scope.type === 'all' ? '' : filters.source,
      sourceGroup: c.scope.type === 'all' ? 'all' : filters.sourceGroup,
      level: 'all',
      category: 'all',
      text: '',
    });
  const isFiltered =
    (c.scope.type === 'all' && !!filters.source) ||
    (c.scope.type === 'all' && !!filters.sourceGroup && filters.sourceGroup !== 'all') ||
    filters.level !== 'all' ||
    filters.category !== 'all' ||
    !!filters.text ||
    !!filters.actor ||
    !!filters.operation ||
    !!filters.target ||
    !!filters.status ||
    !!filters.traceId;
  const selectedSourceId = filters.source
    ? `source:${filters.source}`
    : `group:${filters.sourceGroup ?? 'all'}`;
  const selectSource = (id: string) => {
    if (id === selectedSourceId) return;
    change({
      ...filters,
      source: id.startsWith('source:') ? id.slice(7) : '',
      sourceGroup: id.startsWith('group:') ? (id.slice(6) as LogFilters['sourceGroup']) : 'all',
    });
  };
  const auditStatusFilter: DataGridFilter = {
    label: t('logs.auditStatus'),
    value: filters.status ?? '',
    allValue: '',
    options: [
      { value: '', label: t('logs.auditAllStatus') },
      ...(
        ['started', 'accepted', 'succeeded', 'denied', 'failed', 'cancelled', 'unknown'] as const
      ).map((value) => ({ value, label: t(`logs.auditStatus.${value}`) })),
    ],
    onChange: (status) => change({ ...filters, status }),
  };
  const auditFields = (['actor', 'operation', 'target', 'traceId'] as const).map((key) => (
    <PageSearchField
      key={key}
      value={filters[key] ?? ''}
      label={t(`logs.auditFilter.${key}`)}
      onSearch={(value) => change({ ...filters, [key]: value })}
    />
  ));
  const menuItem = (label: HostTextKey, command: LogFileCommand): ContextMenuItem => ({
    label: t(label),
    icon: command.startsWith('copy') ? 'link' : 'external-link',
    run: () => {
      if (menu) void act({ id: model.id, type: 'log-file-command', fileId: menu.fileId, command });
    },
  });
  const menuItems = menu?.directory
    ? [
        menuItem('logs.openFolder', 'open-directory'),
        menuItem('logs.copyPath', 'copy-directory-path'),
      ]
    : [
        menuItem('logs.openFile', 'open'),
        menuItem('logs.showInFolder', 'show-in-folder'),
        menuItem('logs.copyPath', 'copy-path'),
      ];
  const trees = (
    <CenterNavigation
      management={management}
      mode={layout.navigationMode}
      onModeChange={(navigationMode) => saveLayout({ ...layoutRef.current, navigationMode })}
      modeLabels={{ split: t('navigation.split'), unified: t('navigation.unified') }}
      ratio={layout.navigationRatio}
      onRatioChange={(navigationRatio) => saveLayout({ ...layoutRef.current, navigationRatio })}
      disabled={!c.active}
      resizeLabel={t('navigation.ratio')}
      resizeHint={t('navigation.resizeHint')}
      toolbarClassName="navigation-heading"
      first={{
        label: t('logs.files'),
        children: (
          <TreeView
            label={t('logs.files')}
            items={files}
            disabled={!c.active}
            selectedId={`file:${c.pendingFileId ?? c.fileId}`}
            onSelect={(id) => {
              void act({ id: model.id, type: 'log-file', fileId: id.slice(5) });
            }}
            onExpandedChange={expand}
            expansionLabel={(item, open) =>
              t(open ? 'navigation.collapseItem' : 'navigation.expandItem', {
                name: item.label,
              })
            }
          />
        ),
      }}
      second={{
        label: t('logs.source'),
        children: (
          <TreeView
            label={t('logs.source')}
            items={sourceItems}
            disabled={c.scope.type !== 'all' || !c.active}
            selectedId={selectedSourceId}
            onSelect={(id) => {
              navigation.close();
              selectSource(id);
            }}
            onExpandedChange={expand}
            expansionLabel={(item, open) =>
              t(open ? 'navigation.collapseItem' : 'navigation.expandItem', {
                name: item.label,
              })
            }
          />
        ),
      }}
    />
  );
  const drawer = !management.active && navigation.narrow;
  return (
    <>
      <section
        className="logs-page navigation-page"
        data-embedded={c.scope.type !== 'all'}
        data-narrow={drawer}
        data-log-active={c.active}
        ref={root}
        style={{ '--navigation-sidebar-width': `${layout.sidebarWidth}px` } as CSSProperties}
      >
        {!management.active && (
          <CenterPageHeader view="logs">
            <LogHeaderActions model={model} onError={setError} />
          </CenterPageHeader>
        )}
        {management.error && <p role="alert">{t(management.error)}</p>}
        <PagePaneLayout
          additionalLeft={management.additionalPanes}
          element={pane}
          preserveLeftWidth={management.active}
          left={
            management.active
              ? {
                  open: true,
                  closable: false,
                  showHeader: false,
                  title: t('logs.navigation'),
                  ...management.primaryWidth,
                  className: 'log-management-navigation',
                  children: trees,
                }
              : undefined
          }
          mainMinWidth={
            !management.active && (c.detail || c.detailLoading) && !drawer
              ? layout.sidebarWidth + 480
              : 400
          }
          additionalRight={
            relatedInColumn
              ? [{
                  id: 'log-related',
                  open: true,
                  title: t('logs.auditRelated'),
                  width: layout.relatedWidth ?? 360,
                  minWidth: 280,
                  preserveWidth: true,
                  widthLabel: t('logs.relatedWidth'),
                  className: 'management-detail-pane log-detail-pane',
                  showHeader: false,
                  bodyRef: setRelatedOutlet,
                  onResizing: (active) => { dragging.current = active; },
                  onWidth: (width, commit) => resizePane('relatedWidth', width, commit),
                  children: null,
                }]
              : []
          }
          right={{
            open: !!c.detail || !!c.detailLoading,
            title: t('logs.detail'),
            width: layout.detailWidth ?? 420,
            minWidth: 280,
            preserveWidth: relatedInColumn,
            widthLabel: t('logs.detailWidth'),
            className: 'management-detail-pane log-detail-pane',
            closable: false,
            showHeader: false,
            onResizing: (active) => { dragging.current = active; },
            onWidth: (width, commit) => resizePane('detailWidth', width, commit),
            children: (
              <LogDetail
                model={model}
                act={act}
                layout={layout}
                relatedOutlet={relatedOutlet}
                collapse={
                  management.active
                    ? {
                        minimized: management.collapsedSections,
                        toggle: () => management.changeSectionCollapse('log-related'),
                      }
                    : undefined
                }
                onLayoutChange={(change) => saveLayout({ ...layoutRef.current, ...change })}
                relatedGrid={dataGridLayoutProps<RelatedLogColumn>(
                  {
                    columnWidths: layout.relatedColumnWidths,
                    hiddenColumns: layout.relatedHiddenColumns,
                    forceStacked: layout.relatedForceStacked,
                  },
                  (update) => {
                    const current = layoutRef.current;
                    const next = update({
                      columnWidths: current.relatedColumnWidths,
                      hiddenColumns: current.relatedHiddenColumns,
                      forceStacked: current.relatedForceStacked,
                    });
                    saveLayout({
                      ...current,
                      relatedColumnWidths: next.columnWidths,
                      relatedHiddenColumns: next.hiddenColumns,
                      relatedForceStacked: next.forceStacked,
                    });
                  },
                )}
              />
            ),
          }}
        >
          <NavigationLayout>
            {!management.active && (
              <>
                <NavigationPane
                  ref={sidebar}
                  {...navigation.sidebarProps}
                  aria-label={t('logs.navigation')}
                >
                  {trees}
                </NavigationPane>
                <NavigationSplitter
                  layout={layoutRef}
                  sidebar={sidebar}
                  narrow={navigation.narrow}
                  dragging={dragging}
                  label={t('navigation.sidebarWidth')}
                  onChange={(next) => {
                    layoutRef.current = next;
                    setLayout(next);
                  }}
                  onCommit={saveLayout}
                />
              </>
            )}
            <section className="navigation-content" aria-label={t('logs.table')}>
              {!management.active && (
                <div className="log-file-heading">
                  {drawer && (
                    <button
                      ref={button}
                      aria-expanded={navigation.drawer}
                      onClick={() => navigation.setDrawer(!navigation.drawer)}
                    >
                      {t('logs.navigation')}
                    </button>
                  )}
                  <strong>
                    {selected ? `${selected.device} / ${selected.name}` : t('logs.files')}
                  </strong>
                  {selected && (
                    <span>
                      {t('logs.modified', { time: new Date(selected.modified).toLocaleString() })}
                    </span>
                  )}
                </div>
              )}
              <ManagementFilterBar
                management={management}
                pageKey="logs"
                search={{
                  value: filters.text,
                  onSearch: (text) => change({ ...filters, text }),
                  label: t('logs.search'),
                  placeholder: t('logs.searchPlaceholder'),
                }}
                filtersActive={!!isFiltered}
                visible={sourceCounts && countReady ? matchingCount : undefined}
                total={c.fileEntryCount}
                countScope={c.fileId}
                countUnavailable={countReady && !sourceCounts && !!c.error}
                onClear={clear}
                advanced={filters.category !== 'normal' && (
                  <LogAuditConditions interactive={management.interactive}>{auditFields}</LogAuditConditions>
                )}
                summary={<span>{t('logs.count', { count: c.entries.length })}</span>}
                activeLabels={[
                  ...(filters.category === 'all'
                    ? []
                    : [t(filters.category === 'normal' ? 'logs.normal' : 'logs.audit')]),
                  ...(filters.level === 'all'
                    ? []
                    : [filters.level === 'standard' ? t('logs.standard') : filters.level]),
                  ...(filters.sourceGroup && filters.sourceGroup !== 'all'
                    ? [t(`logs.group.${filters.sourceGroup}`)]
                    : []),
                  ...(filters.source
                    ? [
                        c.sources.find((source) => source.id === filters.source)?.title ??
                          filters.source,
                      ]
                    : []),
                ]}
              >
                <ActionButton onClick={clear} disabled={!isFiltered}>
                  <Icon name="eraser" size={15} />
                  {t('logs.clearFilters')}
                </ActionButton>
                {filters.category !== 'normal' && (
                  <>
                    {auditFields}
                    {!management.active && (
                      <FilterSelect
                        aria-label={auditStatusFilter.label}
                        value={auditStatusFilter.value}
                        onChange={(e) => auditStatusFilter.onChange(e.target.value)}
                      >
                        {auditStatusFilter.options.map(({ value, label }) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </FilterSelect>
                    )}
                  </>
                )}
                {filters.source && c.scope.type === 'all' && (
                  <ActionButton
                    aria-label={t('logs.clearSource')}
                    onClick={() => change({ ...filters, source: '', sourceGroup: 'all' })}
                  >
                    {c.sources.find((source) => source.id === filters.source)?.title ??
                      filters.source}{' '}
                    ×
                  </ActionButton>
                )}
              </ManagementFilterBar>
              {(error || c.error) && <p role="alert">{error || c.error}</p>}
              {!!c.invalidLines && (
                <p role="alert">{t('logs.invalidLines', { count: c.invalidLines })}</p>
              )}
              {c.storage?.mode === 'failed' && <p role="alert">{t('logs.storageFailed')}</p>}
              {c.storage?.cleanupFailed && <p role="alert">{t('logs.cleanupFailed')}</p>}
              {!!c.storage?.auditWriteFailures && (
                <p role="alert">
                  {t('logs.auditWriteFailures', { count: c.storage.auditWriteFailures })}
                </p>
              )}
              <div
                {...rowNavigation.rootProps}
                tabIndex={c.entries.length ? undefined : -1}
                className="management-grid-viewport log-table"
                ref={(node) => {
                  scroll.current = node;
                  rowNavigation.rootProps.ref.current = node;
                }}
                onScroll={reportScroll}
              >
                <DataGrid<LogColumn>
                  estimatedRowHeight={management.layout.compact ? 35 : undefined}
                  key={`${model.id}:${c.view}`}
                  className="log-grid"
                  headerClassName="log-head"
                  viewport={scroll}
                  label={t('logs.table')}
                  busy={c.loading || c.loadingMore}
                  disabled={!c.active}
                  stacked={navigation.narrow || 'auto'}
                  columns={[
                    {
                      id: 'date',
                      label: t('logs.column.date'),
                      width: 110,
                      minWidth: logColumnMinimumWidths.date,
                    },
                    {
                      id: 'timeOfDay',
                      label: t('logs.time'),
                      width: 116,
                      minWidth: logColumnMinimumWidths.timeOfDay,
                    },
                    {
                      id: 'level',
                      label: t('logs.column.level'),
                      width: 92,
                      minWidth: logColumnMinimumWidths.level,
                      filters: [
                        {
                          label: t('logs.level'),
                          value: filters.level,
                          options: [
                            { value: 'all', label: t('logs.allLevels') },
                            { value: 'standard', label: t('logs.standard') },
                            ...['debug', 'info', 'warn', 'error'].map((value) => ({
                              value,
                              label: value,
                            })),
                          ],
                          onChange: (level) =>
                            change({ ...filters, level: level as LogFilters['level'] }),
                        },
                      ],
                    },
                    {
                      id: 'category',
                      label: t('logs.column.category'),
                      width: 92,
                      minWidth: logColumnMinimumWidths.category,
                      filters: [
                        {
                          label: t('logs.category'),
                          value: filters.category,
                          options: [
                            { value: 'all', label: t('logs.allCategories') },
                            { value: 'normal', label: t('logs.normal') },
                            { value: 'audit', label: t('logs.audit') },
                          ],
                          onChange: (category) =>
                            change({ ...filters, category: category as LogFilters['category'] }),
                        },
                        ...(management.active && filters.category !== 'normal'
                          ? [auditStatusFilter]
                          : []),
                      ],
                    },
                    {
                      id: 'source',
                      label: t('logs.source'),
                      filters: management.active && c.scope.type === 'all'
                        ? [
                            {
                              label: t('logs.source'),
                              value: selectedSourceId,
                              allValue: 'group:all',
                              options: treeFilterOptions(sourceItems),
                              onChange: selectSource,
                            },
                          ]
                        : undefined,
                      width: 112,
                      minWidth: logColumnMinimumWidths.source,
                    },
                    {
                      id: 'message',
                      label: t('logs.column.message'),
                      width: 220,
                      minWidth: logColumnMinimumWidths.message,
                      grow: 1,
                      hideable: false,
                    },
                  ]}
                  {...dataGridLayoutProps<LogColumn>(layout, (update) =>
                    saveLayout({ ...layoutRef.current, ...update(layoutRef.current) }),
                  )}
                  onReturnToRow={() => {
                    if (rowNavigation.activeId) rowNavigation.focusItem(rowNavigation.activeId);
                    else scroll.current?.querySelector('table')?.focus();
                  }}
                  rowKeys={rowKeys}
                  rowCount={c.older ? -1 : c.entries.length + 1}
                  preserveScrollOffset={c.scrollTop === 0}
                  retainedKey={virtualKey ?? detailKey}
                  onViewportChange={reportScroll}
                  initialAnchor={
                    c.scrollAnchor
                      ? {
                          key: `${c.fileId}:${c.scrollAnchor.offset}`,
                          delta: c.scrollAnchor.delta,
                        }
                      : undefined
                  }
                  onEndReached={() => {
                    const before = c.entries.at(-1)?.offset;
                    if (
                      !c.active ||
                      c.loading ||
                      c.loadingMore ||
                      !c.older ||
                      c.error ||
                      before === undefined ||
                      readingMore.current
                    )
                      return;
                    readingMore.current = true;
                    void act({ id: model.id, type: 'log-more', view: c.view, before }).finally(
                      () => {
                        readingMore.current = false;
                      },
                    );
                  }}
                  empty={
                    <div className="empty">{t(c.loading ? 'workspace.loading' : 'logs.empty')}</div>
                  }
                  rowProps={(index) => {
                    const row = c.entries[index];
                    return {
                      ...rowNavigation.itemProps(rowKeys[index]),
                      className: 'log-row',
                      'aria-selected': detailKey === rowKeys[index],
                      'data-log-offset': row.offset,
                      onContextMenu(event) {
                        event.preventDefault();
                        openRowMenu(row, event.currentTarget, {
                          x: event.clientX,
                          y: event.clientY,
                        });
                      },
                      onKeyDown(event) {
                        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                        if (
                          event.key === 'ContextMenu' ||
                          (event.shiftKey && event.key === 'F10')
                        ) {
                          event.preventDefault();
                          event.stopPropagation();
                          openRowMenu(row, event.currentTarget);
                        }
                      },
                    };
                  }}
                  renderCell={(index, column) => {
                    const row = c.entries[index];
                    if (column === 'date' || column === 'timeOfDay') {
                      const timestamp = new Date(row.time);
                      return (
                        <time dateTime={row.time}>
                          {column === 'date'
                            ? timestamp.toLocaleDateString()
                            : timestamp.toLocaleTimeString(undefined, {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                                fractionalSecondDigits: 3,
                              })}
                        </time>
                      );
                    }
                    if (column === 'level') return <LogLevel level={row.level} />;
                    if (column === 'category')
                      return (
                        <span className="log-kind" data-category={row.category}>
                          {t(row.category === 'audit' ? 'logs.audit' : 'logs.normal')}
                        </span>
                      );
                    if (column === 'source') return <span className="log-source">{row.source}</span>;
                    return (
                      <>
                        {row.audit && (
                          <div className="log-audit-summary">
                            <span>
                              {auditEntityText(row.audit.actor)} ·{' '}
                              {row.audit.operation.label ?? row.audit.operation.name} ·{' '}
                              {t(`logs.auditStatus.${row.audit.status}`)}
                            </span>
                          </div>
                        )}
                        {row.audit?.reportedSpeechSource && (
                          <div className="log-speech-source">
                            {t('logs.reportedSpeechSource')}{' '}
                            {speechSourceText(row.audit.reportedSpeechSource)}
                          </div>
                        )}
                        {row.category === 'audit' && !row.audit && (
                          <span className="muted">
                            {t(row.auditUnavailable ? 'logs.auditUnsupported' : 'logs.auditLegacy')}
                          </span>
                        )}
                        {!row.audit && <p className="log-message">{row.message}</p>}
                      </>
                    );
                  }}
                />
              </div>
            </section>
          </NavigationLayout>
        </PagePaneLayout>
      </section>
      {menu && c.active && (
        <ContextMenu
          title={menu.title}
          opener={menu.opener}
          point={menu.point}
          items={menuItems}
          close={() => setMenu(null)}
        />
      )}
      {rowMenu && c.active && !switchingFile && (
        <ContextMenu
          title={t('logs.detail')}
          opener={rowMenu.opener}
          point={rowMenu.point}
          items={[
            { label: t('logs.copyLog'), icon: 'copy', run: () => copyRow(rowMenu, false) },
            { label: t('logs.copyDetails'), icon: 'copy', run: () => copyRow(rowMenu, true) },
          ]}
          close={() => setRowMenu(undefined)}
        />
      )}
    </>
  );
}
