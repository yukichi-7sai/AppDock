import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  jobColumnMinimumWidths,
  jobCommandLabels,
  jobGroupLabels,
  jobGroups,
  isJobCleanup,
  type JobCleanupResult,
  type JobCenterLayout,
  type JobCenterModel,
  type JobCenterRow,
  type JobColumn,
  type JobCommand,
  type JobGroup,
} from '../../shared/job-center';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import type { IconName } from '../../shared/ui-icons';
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
import { DataGrid } from '../ui/data-grid/DataGrid';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
} from '../ui/item-navigation/background';
import { ActionButton } from '../ui/controls/ActionButton';
import { ContextMenu, type ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { JobCleanupDialog, type JobCleanupSelection } from './JobCleanupDialog';
import { JobGenerationParameters, useJobDetail } from './JobGenerationParameters';
import '../ui/navigation-pane/navigation-pane.css';
import './job-center.css';

type View = { group: JobGroup; source: string; text: string; selected?: string };
const initialView = (group: JobGroup = 'all'): View => ({ group, source: '', text: '' });
const visits = new ManagementVisits<{ view: View; scroll: CenterListPositions }>();
let relatedJobOpener: string | undefined;
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase();
const commandIcons: Record<JobCommand, IconName> = {
  cancel: 'close',
  retry: 'refresh',
  resume: 'play',
  export: 'download',
  space: 'folder',
  remove: 'trash',
  discard: 'trash',
  abandon: 'trash',
  hide: 'list-minus',
};

export function JobsView({
  model,
  headerActions,
}: {
  model: JobCenterModel;
  headerActions?: HTMLDivElement | null;
}) {
  const { t } = useHostTranslation();
  const c = model.content;
  const management = useManagementCenter('jobs', model.id, c.management);
  const [visit] = useState(() =>
    visits.open(c.management.history, (last) => {
      const target = c.management.target;
      return target?.view === 'jobs'
        ? { view: initialView(target.group), scroll: new Map() }
        : { view: last?.view ?? initialView(), scroll: new Map(last?.scroll) };
    }),
  );
  const [view, setView] = useState(() => visit?.view ?? initialView());
  const [layout, setLayout] = useState(c.layout);
  const layoutRef = useRef(layout),
    saves = useRef(0),
    dragging = useRef(false);
  const [error, setError] = useState('');
  const [layoutError, setLayoutError] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [cleanup, setCleanup] = useState<JobCleanupSelection>();
  const [cleanupMessage, setCleanupMessage] = useState('');
  const element = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{
    id: string;
    token: string;
    opener: HTMLElement;
    point?: { x: number; y: number };
  }>();
  const [requested, setRequested] = useState<string>();
  useLayoutEffect(() => {
    if (visit) visit.view = view;
  }, [view, visit]);
  useEffect(() => {
    if (!dragging.current && !saves.current) {
      layoutRef.current = c.layout;
      setLayout(c.layout);
    }
  }, [c.layout]);
  const updateLayout = (patch: Partial<JobCenterLayout>, commit = true) => {
    const next = { ...layoutRef.current, ...patch };
    layoutRef.current = next;
    setLayout(next);
    if (!commit) return;
    setLayoutError(false);
    saves.current++;
    void window.dock.pages
      .act({ id: model.id, type: 'jobs', action: { type: 'layout', layout: next } })
      .catch(() => {
        setLayoutError(true);
      })
      .finally(() => {
        saves.current--;
      });
  };
  const resize = (active: boolean) => {
    dragging.current = active;
  };
  const sources = useMemo(
    () =>
      [...new Map(c.items.map((row) => [row.sourceId, row.sourceTitle]))].sort((a, b) =>
        a[1].localeCompare(b[1]),
      ),
    [c.items],
  );
  useEffect(() => {
    if (view.source && !sources.some(([id]) => id === view.source))
      setView((v) => ({ ...v, source: '' }));
  }, [sources, view.source]);
  const rows = useMemo(() => {
    const term = normalize(view.text.trim());
    return c.items.filter(
      (r) =>
        (view.group === 'all' || view.group === r.group) &&
        (!view.source || view.source === r.sourceId) &&
        (!term || normalize([r.title, ...r.summary, r.sourceTitle].join(' ')).includes(term)),
    );
  }, [c.items, view.group, view.source, view.text]);
  const eligible = useMemo(
    () =>
      rows.flatMap((row) => {
        if (row.group !== 'ended') return [];
        const command = row.actions.find((c) => c === 'remove' || c === 'hide');
        return command ? [{ row, command }] : [];
      }),
    [rows],
  );
  const requestedRow = rows.find((row) => row.id === view.selected);
  const ready = useJobDetail(model.id, requestedRow);
  const readyRow = ready && rows.find((row) => row.id === ready.id && row.token === ready.token);
  const selected = requestedRow && (readyRow ?? requestedRow);
  const switching = selected?.id !== requestedRow?.id;
  const notificationButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!management.interactive || !relatedJobOpener) return;
    if (relatedJobOpener === selected?.id)
      notificationButton.current?.focus({ preventScroll: true });
    relatedJobOpener = undefined;
  }, [model.id, management.interactive]);
  const keys = useMemo(() => rows.map((r) => r.id), [rows]);
  const select = (item: JobCenterRow) => {
    setView((v) => ({ ...v, selected: item.id }));
  };
  const navigation = useItemNavigation({
    items: rows,
    selectedId: selected?.id,
    suspended: !!menu || !!cleanup,
    ensureRendered: (r) => setRequested(r.id),
    onActivate: select,
    onPointerSelect: select,
    onNavigate: select,
  });
  const viewport = navigation.rootProps.ref;
  const scroll = useCenterListScroll(
    'jobs',
    viewport,
    JSON.stringify([view.group, view.source, view.text]),
    keys,
    visit?.scroll,
  );
  const filter = (next: Partial<View>) => {
    setView((v) => ({ ...v, ...next }));
    setMenu(undefined);
    setError('');
    setCleanupMessage('');
  };
  const targeted = rows.find(
    (r) => r.id === menu?.id && r.token === menu?.token && r.actions.length,
  );
  useEffect(() => {
    if (menu && !targeted) setMenu(undefined);
  }, [menu, targeted]);
  const openMenu = (item: JobCenterRow, opener: HTMLElement, point?: { x: number; y: number }) => {
    if (item.actions.length) setMenu({ id: item.id, token: item.token, opener, point });
  };
  const prepare = async (
    entries: JobCleanupSelection['entries'],
    bulk: boolean,
    opener: HTMLElement | null,
  ) => {
    if (running.current || cleanup || !entries.length) return;
    running.current = true;
    setBusy(true);
    setError('');
    setCleanupMessage('');
    try {
      const reply = (await window.dock.pages.act({
        id: model.id,
        type: 'jobs',
        action: {
          type: 'prepare',
          bulk,
          targets: entries.map(({ row, command }) => ({ job: row.id, token: row.token, command })),
        },
      })) as { confirmation: string };
      setCleanup({ entries, bulk, opener, confirmation: reply.confirmation });
    } catch {
      setError(t('jobs.stale'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const finishCleanup = async (apply: boolean) => {
    if (!cleanup || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const result = (await window.dock.pages.act({
        id: model.id,
        type: 'jobs',
        action: {
          type: apply ? 'confirm' : 'dismiss',
          confirmation: cleanup.confirmation,
        },
      })) as JobCleanupResult | undefined;
      if (apply && result) {
        if (result.problem) {
          setError(
            cleanup.bulk
              ? t('jobs.partialCleanup', {
                  done: result.done,
                  remaining: result.remaining,
                  title: result.firstTitle,
                  reason: t(result.problem),
                })
              : t(result.problem),
          );
        } else if (cleanup.bulk) setCleanupMessage(t('jobs.cleanedCount', { count: result.done }));
      }
    } catch {
      setError(t('jobs.stale'));
    } finally {
      setCleanup(undefined);
      running.current = false;
      setBusy(false);
    }
  };
  const run = async (row: JobCenterRow, command: JobCommand, opener: HTMLElement | null) => {
    if (running.current || !row.actions.includes(command)) return;
    if (isJobCleanup(command)) return prepare([{ row, command }], false, opener);
    running.current = true;
    setBusy(true);
    setError('');
    if (command !== 'space') navigation.focusItem(row.id);
    try {
      await window.dock.pages.act({
        id: model.id,
        type: 'jobs',
        action: { type: 'run', job: row.id, token: row.token, command },
      });
    } catch {
      setError(t('jobs.failed'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const commands = (
    row: JobCenterRow,
    opener?: HTMLElement,
  ): (ContextMenuItem & { command: JobCommand })[] =>
    row.actions.map((command) => ({
      command,
      label: t(jobCommandLabels[command]),
      icon: commandIcons[command],
      disabled: busy,
      run: () =>
        void run(
          row,
          command,
          opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
        ),
    }));
  const detailActions = selected ? commands(selected) : [];
  const detailButton = (a: (typeof detailActions)[number]) => (
    <DetailAction
      key={a.command}
      icon={commandIcons[a.command]}
      label={a.label}
      priority={isJobCleanup(a.command) ? 3 : 1}
      disabled={a.disabled}
      appearance={
        a.command === 'retry' || a.command === 'space'
          ? 'filled'
          : a.command === 'remove' || a.command === 'discard' || a.command === 'abandon'
            ? 'destructive'
            : undefined
      }
      onClick={a.run}
    />
  );
  const formatCount = (count: number) => t('notifications.count', { count });
  return (
    <section
      className="job-center navigation-page"
      data-testid="job-center"
      aria-label={t('jobs.title')}
    >
      {headerActions &&
        createPortal(
          <ActionButton
            appearance="destructive"
            disabled={busy || !eligible.length}
            onClick={(event) => void prepare(eligible, true, event.currentTarget)}
          >
            <Icon name="trash" size={15} />
            {t('jobs.bulk', { count: eligible.length })}
          </ActionButton>,
          headerActions,
        )}
      {management.error && (
        <p className="jobs-error" role="alert">
          {t(management.error)}
        </p>
      )}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        preserveLeftWidth
        element={element}
        left={{
          open: true,
          closable: false,
          showHeader: false,
          title: t('jobs.groupTitle'),
          ...management.primaryWidth,
          onResizing: resize,
          className: 'jobs-navigation',
          children: (
            <ManagementNavigation
              management={management}
              toolbarClassName="navigation-heading"
              first={{
                label: t('jobs.groupTitle'),
                children: (
                  <TreeView
                    label={t('jobs.groupTitle')}
                    selectedId={view.group}
                    items={jobGroups.map((id) => ({
                      id,
                      label: t(jobGroupLabels[id]),
                      icon: (
                        <Icon
                          name={id === 'attention' ? 'info' : id === 'active' ? 'clock' : 'list'}
                        />
                      ),
                      status: <TreeViewCount>{c.counts[id]}</TreeViewCount>,
                    }))}
                    onSelect={(id) => filter({ group: id as JobGroup })}
                    onExpandedChange={() => {}}
                    expansionLabel={(item) => item.label}
                  />
                ),
              }}
              second={{
                label: t('jobs.source'),
                children: (
                  <TreeView
                    label={t('jobs.source')}
                    selectedId={view.source || 'all'}
                    items={[
                      { id: 'all', label: t('jobs.allSources'), icon: <Icon name="list" /> },
                      ...sources.map(([id, label]) => ({
                        id,
                        label,
                        icon: <Icon name={id === 'space' ? 'folder' : 'extensions'} />,
                      })),
                    ]}
                    onSelect={(id) => filter({ source: id === 'all' ? '' : id })}
                    onExpandedChange={() => {}}
                    expansionLabel={(item) => item.label}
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
          title: t('jobs.details'),
          width: layout.detailWidth,
          minWidth: 280,
          widthLabel: t('pagePanels.rightWidth'),
          onWidth: (n, commit) => updateLayout({ detailWidth: n }, commit),
          onResizing: resize,
          children: selected && (
            <div
              className="management-detail-layout"
              data-testid="job-detail"
              inert={switching}
              aria-busy={switching || undefined}
            >
              {(detailActions.length > 0 || selected.failureNotificationId) && (
                <DetailToolbar
                  aria-label={t('jobs.details')}
                  end={
                    detailActions.some((a) => isJobCleanup(a.command))
                      ? detailActions.filter((a) => isJobCleanup(a.command)).map(detailButton)
                      : undefined
                  }
                >
                  {detailActions.filter((a) => !isJobCleanup(a.command)).map(detailButton)}
                  {selected.failureNotificationId && (
                    <DetailAction
                      icon="bell"
                      label={t('management.jobNotification')}
                      priority={2}
                      ref={notificationButton}
                      onClick={() => {
                        relatedJobOpener = selected.id;
                        void window.dock.pages
                          .act({
                            id: model.id,
                            type: 'jobs',
                            action: { type: 'notification', job: selected.id },
                          })
                          .catch(() => {
                            relatedJobOpener = undefined;
                            setError(t('jobs.stale'));
                          });
                      }}
                    />
                  )}
                </DetailToolbar>
              )}
              <article className="jobs-detail management-detail-scroll">
                <h2>{selected.title}</h2>
                <span>{selected.status}</span>
                <dl>
                  <dt>{t('jobs.source')}</dt>
                  <dd>{selected.sourceTitle}</dd>
                  <dt>{t('jobs.kind')}</dt>
                  <dd>{selected.kindTitle}</dd>
                  <dt>{t('jobs.created')}</dt>
                  <dd>{new Date(selected.createdAt).toLocaleString()}</dd>
                  <dt>{t(selected.origin === 'api' ? 'jobs.available' : 'jobs.saved')}</dt>
                  <dd>{formatCount(selected.saved)}</dd>
                  {selected.pending > 0 && (
                    <>
                      <dt>{t(selected.origin === 'api' ? 'jobs.apiPending' : 'jobs.pending')}</dt>
                      <dd>{formatCount(selected.pending)}</dd>
                    </>
                  )}
                </dl>
                {selected.origin === 'space' &&
                  selected.pending > 0 &&
                  selected.pending === selected.preservedPending && <p>{t('jobs.preserved')}</p>}
                {selected.issue && <p>{selected.issue}</p>}
                {selected.origin === 'api' && <p>{t('jobs.apiOwner')}</p>}
                <JobGenerationParameters
                  key={selected.id}
                  row={selected}
                  result={readyRow ? ready : undefined}
                />
              </article>
            </div>
          ),
        }}
      >
        <div
          className="jobs-main"
          onPointerDownCapture={navigationBackgroundPointerDown}
          onClick={navigationBackgroundClick}
        >
          <ManagementFilterBar
            management={management}
            pageKey="jobs"
            search={{
              value: view.text,
              onSearch: (text) => filter({ text }),
              label: t('jobs.search'),
              clearOnEscape: true,
            }}
            filtersActive={view.group !== 'all' || !!view.source}
            visible={rows.length}
            total={c.items.length}
            onClear={() => filter({ text: '', group: 'all', source: '' })}
          />
          {cleanupMessage && (
            <p role="status" className="jobs-feedback">
              {cleanupMessage}
            </p>
          )}
          {(error || layoutError || c.layoutUnavailable) && (
            <p role="alert" className="jobs-error">
              {error || t('jobs.layoutError')}
            </p>
          )}
          <div
            {...navigation.rootProps}
            tabIndex={-1}
            className="management-grid-viewport jobs-list"
            onFocusCapture={(e) => {
              navigation.rootProps.onFocusCapture(e);
              if (requested) setRequested(undefined);
            }}
          >
            <DataGrid<JobColumn>
              label={t('jobs.list')}
              viewport={viewport}
              stacked="auto"
              rowKeys={keys}
              columns={[
                {
                  id: 'title',
                  label: t('jobs.job'),
                  minWidth: jobColumnMinimumWidths.title,
                  width: 190,
                  grow: 3,
                  rowHeader: true,
                },
                {
                  id: 'source',
                  label: t('jobs.source'),
                  filters: [
                    {
                      label: t('jobs.source'),
                      value: view.source,
                      allValue: '',
                      options: [
                        { value: '', label: t('jobs.allSources') },
                        ...sources.map(([value, label]) => ({ value, label })),
                      ],
                      onChange: (source) => filter({ source }),
                    },
                  ],
                  minWidth: jobColumnMinimumWidths.source,
                  grow: 1,
                  width: 115,
                },
                {
                  id: 'state',
                  label: t('jobs.state'),
                  filters: [
                    {
                      label: t('jobs.groupTitle'),
                      value: view.group,
                      options: jobGroups.map((value) => ({
                        value,
                        label: t(jobGroupLabels[value]),
                      })),
                      onChange: (group) => filter({ group: group as JobGroup }),
                    },
                  ],
                  minWidth: jobColumnMinimumWidths.state,
                  width: 95,
                },
                {
                  id: 'time',
                  label: t('jobs.created'),
                  minWidth: jobColumnMinimumWidths.time,
                  width: 145,
                },
              ]}
              {...dataGridLayoutProps<JobColumn>(layout, (update) =>
                updateLayout(update(layoutRef.current)),
              )}
              onReturnToRow={() =>
                navigation.activeId
                  ? navigation.focusItem(navigation.activeId)
                  : viewport.current?.querySelector('table')?.focus()
              }
              retainedKey={requested ?? navigation.activeId}
              {...scroll}
              estimatedRowHeight={management.layout.compact ? 41 : 49}
              rowProps={(i) => {
                const item = rows[i];
                return {
                  ...navigation.itemProps(item.id),
                  'aria-selected': selected?.id === item.id,
                  className: 'jobs-row',
                  'data-testid': 'job-row',
                  onContextMenu: (e) => {
                    e.preventDefault();
                    openMenu(item, e.currentTarget, { x: e.clientX, y: e.clientY });
                  },
                  onKeyDown: (e) => {
                    if (
                      !e.nativeEvent.isComposing &&
                      e.nativeEvent.keyCode !== 229 &&
                      (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      openMenu(item, e.currentTarget);
                    }
                  },
                };
              }}
              renderCell={(i, col) => {
                const row = rows[i];
                switch (col) {
                  case 'title':
                    return (
                      <>
                        <strong>{row.title}</strong>
                        {(row.summary.length > 1 || row.summary[0] !== row.title) && (
                          <small>
                            {row.summary.map((part, index) => (
                              <span className="jobs-summary-part" key={index}>
                                {index > 0 && ' · '}
                                {part}
                              </span>
                            ))}
                          </small>
                        )}
                      </>
                    );
                  case 'source':
                    return row.sourceTitle;
                  case 'state':
                    return <span data-group={row.group}>{row.status}</span>;
                  case 'time':
                    return (
                      <time dateTime={row.createdAt}>
                        {new Date(row.createdAt).toLocaleString()}
                      </time>
                    );
                }
              }}
              empty={<span className="jobs-empty">{t('jobs.empty')}</span>}
            />
          </div>
        </div>
      </PagePaneLayout>
      {menu && targeted && (
        <ContextMenu
          title={targeted.title}
          opener={menu.opener}
          point={menu.point}
          items={commands(targeted, menu.opener)}
          close={() => setMenu(undefined)}
        />
      )}
      {cleanup && (
        <JobCleanupDialog
          selection={cleanup}
          busy={busy}
          close={() => void finishCleanup(false)}
          confirm={() => void finishCleanup(true)}
          fallback={() =>
            viewport.current?.querySelector<HTMLElement>('[data-navigation-item][tabindex="0"]') ??
            viewport.current
          }
        />
      )}
    </section>
  );
}
