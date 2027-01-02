import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ExtensionSnapshot, UpdateState } from '../../shared/contracts';
import type { AppletCatalogEntry, CatalogRelease } from '../../shared/applet-catalog';
import type { AppletPackagePlan } from '../../shared/applet-packages';
import { ManagementVisits } from '../../shared/management-visits';
import { settingsItemId } from '../../shared/settings-catalog';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import {
  managementListMinimums,
  type AppletListMode as View,
  type ManagementAssignmentTarget,
  type ManagementListColumn,
  type ManagementView,
} from '../../shared/system-management';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { ManagementListPage, useManagementList } from '../ui/management-list/ManagementListPage';
import { ManagementViewInteractive } from './ManagementViewInteractive';
import { CatalogEditionDisplay, useAppletCatalog } from './AppletCatalog';
import { AppletInstallDialog } from '../settings-ui/AppletInstallDialog';
import {
  AppletUninstallDialog,
  type AppletActionInvoker,
} from '../settings-ui/AppletPackageDialogs';
import { AppletPrivilegeBadge } from '../settings-ui/ProcessPrivilegeBadge';
import { WindowsOnlyBadge } from '../settings-ui/WindowsOnlyBadge';
import { AppletIcon } from '../settings-ui/AppletIcon';
import {
  appletStates,
  appletStateLabel,
  formatAppletStartupDuration,
  startupPhaseLabels,
} from '../settings-ui/applet-runtime-display';
import { SettingsMcpLock } from '../settings-ui/SettingsMcpAccess';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { Toggle } from '../settings-ui/Toggle';
import { UpdateCheckTime, VersionDisplay } from '../settings-ui/VersionCheck';
import { ActionButton } from '../ui/controls/ActionButton';
import { type DataGridColumn } from '../ui/data-grid/DataGrid';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { SplitScrollContainer } from '../ui/split-scroll/SplitScrollContainer';
import { TreeView } from '../ui/tree-view/TreeView';
import {
  ManagementNavigation,
  treeFilterOptions,
  useCenterListScroll,
  useManagementCenter,
  useManagementListLayout,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import './managed-applets.css';
import '../settings-ui/command-link.css';

type Column = ManagementListColumn<'applet-management'>;
const minimums = managementListMinimums['applet-management'].columns;
type Entry = {
  id: string;
  name: string;
  platforms?: ExtensionSnapshot['platforms'];
  applet?: ExtensionSnapshot;
  candidate?: AppletCatalogEntry;
};
type Visit = {
  mode: View;
  query: string;
  state: string;
  updatesOnly: boolean;
  selected: Partial<Record<View, string>>;
  scroll: CenterListPositions;
};
const visits = new ManagementVisits<Visit>();
function candidateEntry(candidate: AppletCatalogEntry): Entry {
  const info = typeof candidate.release === 'object' ? candidate.release : candidate.development;
  return {
    id: candidate.repository,
    name: typeof info === 'object' ? info.displayName : candidate.repository,
    platforms: typeof info === 'object' ? info.platforms : undefined,
    candidate,
  };
}
export function ManagedAppletsView({
  applets,
  data,
  updates,
  invoke,
  selectView,
  headerActions,
}: {
  applets: ExtensionSnapshot[];
  data: NonNullable<SettingsPageAuxiliary['appletManagement']>;
  updates?: UpdateState;
  invoke: AppletActionInvoker;
  selectView(view: ManagementView, assignment?: ManagementAssignmentTarget): Promise<void>;
  headerActions: HTMLDivElement | null;
}) {
  const { t } = useHostTranslation();
  const management = useManagementCenter(
    'applet-management',
    (action) =>
      action.type === 'select'
        ? selectView(action.view, action.assignment)
        : invoke('saveManagementLayout', [action.layout]),
    data.management,
  );
  const listLayout = useManagementListLayout(management, 'applet-management');
  const detailSplit = listLayout.list?.detailSplit ?? { pinned: true };
  const [visit] = useState(() => {
    const initial: Visit = {
      mode: data.target?.mode ?? (data.target?.appletId || applets.length ? 'installed' : 'catalog'),
      query: '',
      state: '',
      updatesOnly: false,
      selected: data.target?.appletId ? { installed: data.target.appletId } : {},
      scroll: new Map(),
    };
    return (
      visits.open(data.history, (prev) =>
        prev && !data.target?.appletId
          ? { ...prev, mode: data.target?.mode ?? prev.mode, scroll: new Map(prev.scroll) }
          : initial,
      ) ?? initial
    );
  });
  const [mode, setMode] = useState(visit.mode);
  const [query, setQuery] = useState(visit.query);
  const [state, setState] = useState(visit.state);
  const [updatesOnly, setUpdatesOnly] = useState(visit.updatesOnly);
  const [selected, setSelected] = useState(visit.selected);
  useLayoutEffect(() => {
    Object.assign(visit, {
      mode,
      query,
      state,
      updatesOnly,
      selected,
    });
  }, [visit, mode, query, state, updatesOnly, selected]);
  const panes = useRef<HTMLDivElement>(null);
  const [install, setInstall] = useState<CatalogRelease | 'manual'>();
  const [removal, setRemoval] = useState<AppletPackagePlan>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const busy = pending || data.busy || !!updates?.busy;
  const catalog = useAppletCatalog(applets, query, data.catalogRevision ?? 0, invoke);
  useSettingsFeedback({
    error: error || catalog.rateLimit || (management.error ? t(management.error) : ''),
    message: !updates?.busy ? (updates?.completion?.message ?? updates?.phase ?? '') : '',
    target: t('settings.settings-navigation.applets'),
  });
  const run = async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setPending(true);
    setError('');
    try {
      await work();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  const action = (name: string, ...args: unknown[]) => void run(() => invoke(name, args));
  const installed = mode === 'installed';
  const interactive = useContext(ManagementViewInteractive);
  const canCheck = interactive && updates?.supported !== false;
  function checkUpdates() {
    if (!canCheck || busy || install || removal) return;
    void run(async () => {
      await invoke('checkAppletUpdates');
      catalog.setAttempt((n) => n + 1);
      if (installed && !applets.length && !query) setMode('catalog');
    });
  }
  useEffect(() => {
    if (!canCheck || install || removal) return;
    function keydown(event: KeyboardEvent) {
      if (
        event.key !== 'F5' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        !panes.current?.checkVisibility() ||
        panes.current.closest('[inert], [aria-hidden="true"]') ||
        document.querySelector('dialog[open], [aria-modal="true"], [role="menu"]') ||
        (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="textbox"]')))
      ) return;
      event.preventDefault();
      if (!event.repeat) checkUpdates();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  });
  const results = new Map(updates?.results.map((result) => [result.id, result]));
  const findText = query.toLocaleLowerCase();
  const rows: Entry[] = installed
    ? applets
        .filter(
          (a) =>
            (!state || a.state === state) &&
            (!updatesOnly || results.get(a.id)?.status === 'available') &&
            [a.name, a.displayName, a.id, a.tagline, a.description].some((s) =>
              s?.toLocaleLowerCase().includes(findText),
            ),
        )
        .map((applet) => ({ id: applet.id, name: applet.displayName, applet }))
    : catalog.visible.map(candidateEntry);
  const current = rows.find((row) => row.id === selected[mode]);
  const selectedApplet = current?.applet?.id;
  const activeApplet = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    activeApplet.current = selectedApplet;
    return () => {
      activeApplet.current = undefined;
    };
  }, [selectedApplet]);
  const select = (row: Entry) => setSelected((prev) => ({ ...prev, [mode]: row.id }));
  const list = useManagementList({
    rows,
    selected: current?.id,
    select,
    busy,
    suspended: !!install || !!removal,
    filtered: !!query || !!state || updatesOnly,
    saveOrder: installed
      ? (next, original) => run(() => invoke('reorderApplets', [next, original]))
      : undefined,
  });
  const scroll = useCenterListScroll(
    'applet-management',
    list.viewport.ref,
    JSON.stringify([mode, query, state, updatesOnly]),
    list.grid.rowKeys,
    visit.scroll,
  );
  const title = t('settings.settings-navigation.applets');
  const stateItems = [
    { id: 'all', label: t('setCatalog.all') },
    ...Object.entries(appletStates).map(([id, label]) => ({ id, label })),
  ];
  const selectState = (value: string) => setState(value === 'all' ? '' : value);
  const labels: Record<Column, string> = {
    name: t('settings.appletManagementSettings.name'),
    enabled: t('settings.appletManagementSettings.enabled'),
    state: t('settings.appletManagementSettings.state'),
    version: t('settings.appletManagementSettings.version'),
    time: t('settings.appletManagementSettings.startupTime'),
    restart: t('settings.appletManagementSettings.restart'),
    release: t('settings.appletCatalog.release'),
    development: t('settings.appletCatalog.development'),
  };
  const columns: DataGridColumn<Column>[] = (
    installed
      ? (['name', 'version', 'state', 'time', 'enabled', 'restart'] as const)
      : (['name', 'release', 'development'] as const)
  ).map((id) => ({
    id,
    label: labels[id],
    width: id === 'name' ? 180 : id === 'release' || id === 'development' ? 156 : 100,
    minWidth: minimums[id],
    rowHeader: id === 'name',
    grow: id === 'name' ? 2 : undefined,
    filters:
      id === 'version' && updates?.supported !== false
        ? [
            {
              label: labels.version,
              value: updatesOnly ? 'available' : 'all',
              options: [
                { value: 'all', label: t('setCatalog.all') },
                { value: 'available', label: t('management.appletUpdatesAvailable') },
              ],
              onChange: (value) => setUpdatesOnly(value === 'available'),
            },
          ]
        : id === 'state'
          ? [
              {
                label: labels.state,
                value: state || 'all',
                options: treeFilterOptions(stateItems),
                onChange: selectState,
              },
            ]
          : undefined,
  }));
  const changing = (a: ExtensionSnapshot) =>
    busy || a.state === 'starting' || a.state === 'stopping';
  const move = (id: string, dest: string) => action('openAppletDestination', id, dest);
  const a = current?.applet;
  const timing = a?.state === 'starting' ? undefined : a?.startupTiming;
  const total = timing && formatAppletStartupDuration(timing.durationMs, t, true);
  const candidate = current?.candidate;
  const release =
    candidate && typeof candidate.release === 'object' ? candidate.release : undefined;
  const info =
    release ?? (typeof candidate?.development === 'object' ? candidate.development : undefined);
  const mutable = !!a && data.mutableIds.includes(a.id);
  const assigned = !!a && Object.values(data.assignments).some((ids) => ids.includes(a.id));
  const result = a && results.get(a.id);
  const catalogEmpty =
    catalog.loading || updates?.busy
      ? 'settings.appletCatalog.loading'
      : catalog.failed || (catalog.hasUnresolved && !catalog.candidates.length)
        ? 'settings.appletCatalog.failed'
        : catalog.candidates.length
          ? 'settings.appletManagementSettings.noMatches'
          : catalog.needsRefresh
            ? 'settings.appletCatalog.checkHint'
            : 'settings.appletCatalog.empty';
  function cell(row: Entry, id: Column) {
    const item = row.applet;
    if (!item) {
      if (id === 'name')
        return (
          <div className="applet-name-cell">
            <span className="applet-candidate-name">
              <Icon name="extensions" size={18} />
              <span>{row.name}</span>
            </span>
            <WindowsOnlyBadge platforms={row.platforms} />
          </div>
        );
      if (row.candidate && (id === 'release' || id === 'development'))
        return (
          <span className="applet-catalog-edition">
            <CatalogEditionDisplay value={row.candidate[id]} />
          </span>
        );
      return null;
    }
    switch (id) {
      case 'name':
        return (
          <div className="applet-name-cell">
            {list.handle(row)}
            <button
              type="button"
              className="command-link"
              onClick={() => move(item.id, 'settings')}
            >
              <AppletIcon applet={item} size={18} />
              <span>{item.displayName}</span>
            </button>
            <WindowsOnlyBadge platforms={item.platforms} />
            <AppletPrivilegeBadge applet={item} />
          </div>
        );
      case 'enabled':
        return (
          <>
            <Toggle
              checked={item.enabled}
              label={t('settings.appletManagementSettings.enable', {
                displayName: item.displayName,
              })}
              disabled={changing(item) || item.state === 'unsupported' || (item.state === 'blocked' && !item.enabled)}
              onChange={(value) => action('manageApplet', item.id, value ? 'enable' : 'disable')}
            />
            <SettingsMcpLock
              title={labels.enabled}
              itemId={settingsItemId('applets', 'enabled:' + item.id)}
            />
          </>
        );
      case 'state':
        return (
          <>
            {appletStateLabel(item, t)}
            {item.state === 'waiting' && item.scheduledStartAt && (
              <small>{new Date(item.scheduledStartAt).toLocaleTimeString()}</small>
            )}
          </>
        );
      case 'version':
        return <VersionDisplay version={item.version} result={results.get(item.id)} />;
      case 'time':
        return item.state === 'starting'
          ? t('settings.appletManagementSettings.measuring')
          : item.startupTiming
            ? formatAppletStartupDuration(item.startupTiming.durationMs, t)
            : '—';
      case 'restart':
        return (
          <button
            type="button"
            className="applet-restart"
            title={labels.restart}
            aria-label={t('settings.appletManagementSettings.restartApplet', {
              displayName: item.displayName,
            })}
            disabled={!item.enabled || changing(item) || item.state === 'unsupported' || item.state === 'blocked'}
            onClick={() => action('manageApplet', item.id, 'restart')}
          >
            <Icon name="power" size={14} />
          </button>
        );
    }
  }
  return (
    <section className="navigation-page applet-workspace" data-testid="managed-applets">
      {headerActions && updates?.supported !== false &&
        createPortal(
          <>
            <ActionButton
              icon
              appearance="filled"
              disabled={busy || !data.packagesAvailable}
              onClick={() => setInstall('manual')}
            >
              <Icon name="list-plus" size={16} />
              {t('common.add')}
            </ActionButton>
            <ActionButton
              icon
              title={t('settings.appletManagementSettings.checkAll')}
              disabled={busy}
              aria-keyshortcuts="F5"
              onClick={checkUpdates}
            >
              <Icon name="refresh" size={16} />
              {t('settings.aboutSettings.checkUpdates')}
            </ActionButton>
          </>,
          headerActions,
        )}
      <ManagementListPage<Column>
        list={list}
        viewportClass="applet-grid"
        element={panes}
        additionalLeft={management.additionalPanes.filter(
          (pane) => installed || pane.id !== 'applet-management-source',
        )}
        mainMinWidth={250}
        preserveLeftWidth
        left={{
          open: true,
          closable: false,
          showHeader: false,
          title,
          ...management.primaryWidth,
          children: (
            <ManagementNavigation
              management={management}
              appletNavigation={{
                mode,
                select: setMode,
                counts: {
                  installed: applets.length,
                  catalog: !catalog.candidates.length &&
                    (catalog.loading || catalog.failed || catalog.needsRefresh || catalog.hasUnresolved)
                    ? undefined
                    : catalog.candidates.length,
                },
              }}
              second={
                installed
                  ? {
                      label: labels.state,
                      children: (
                        <TreeView
                          label={labels.state}
                          selectedId={state || 'all'}
                          items={stateItems}
                          onSelect={selectState}
                          onExpandedChange={() => {}}
                          expansionLabel={(n) => n.label}
                        />
                      ),
                    }
                  : undefined
              }
            />
          ),
        }}
        right={{
          open: !!current,
          closable: false,
          showHeader: false,
          title: t('common.details'),
          ...listLayout.detailPane,
          widthLabel: t('pagePanels.rightWidth'),
          className: 'management-detail-pane',
          children: a ? (
            <>
              <DetailToolbar
                aria-label={t('common.details')}
                end={
                  <DetailAction
                    icon="trash"
                    priority={3}
                    appearance="destructive"
                    label={t('settings.appletManagementSettings.uninstall')}
                    disabled={changing(a) || !mutable}
                    onClick={() =>
                      void run(async () => {
                        const plan = (await invoke('prepareAppletUninstall', [
                          a.id,
                        ])) as AppletPackagePlan;
                        if (activeApplet.current === a.id) setRemoval(plan);
                        else await invoke('discardAppletPackage', [plan.planId]);
                      })
                    }
                  />
                }
              >
                <DetailAction
                  icon="settings-gear"
                  priority={0}
                  appearance="filled"
                  label={t('management.appletSettings')}
                  onClick={() => move(a.id, 'settings')}
                />
                {a.state === 'waiting' && (
                  <DetailAction
                    icon="power"
                    label={t('settings.appletManagementSettings.start')}
                    disabled={changing(a)}
                    onClick={() => action('startAppletNow', a.id)}
                  />
                )}
                {result?.installable && (
                  <DetailAction
                    icon="download"
                    label={t('settings.appletManagementSettings.update')}
                    disabled={busy || !mutable}
                    onClick={() => action('installUpdates', a.id)}
                  />
                )}
              </DetailToolbar>
              <div className="management-detail-layout applet-detail-layout">
                <SplitScrollContainer
                  key={a.id}
                  mode={detailSplit.pinned ? 'split' : 'unified'}
                  ratio={detailSplit.ratio ?? 0.6}
                  onModeChange={(mode) =>
                    listLayout.change({ detailSplit: { ...detailSplit, pinned: mode === 'split' } })
                  }
                  onRatioChange={(ratio) =>
                    listLayout.change({ detailSplit: { ...detailSplit, ratio } })
                  }
                  showFirstToolbar={false}
                  secondCollapse={{
                    minimized: management.collapsedSections.has('applet-startup-time'),
                    onChange: (minimized) =>
                      management.changeSectionCollapse('applet-startup-time', minimized),
                  }}
                  modeLabels={{ split: t('management.split'), unified: t('management.merge') }}
                  resizeLabel={t('management.appletDetailRatio')}
                  resizeHint={t('management.appletDetailResizeHint')}
                  first={{
                    label: t('management.appletOverview'),
                    children: (
                      <article className="applet-detail-overview">
                        <div className="applet-detail-summary">
                          <h2>
                            {a.displayName}<WindowsOnlyBadge platforms={a.platforms} /> <AppletPrivilegeBadge applet={a} />
                          </h2>
                          <span
                            className="applet-detail-state"
                            data-running={a.state === 'running'}
                          >
                            {appletStateLabel(a, t)}
                          </span>
                        </div>
                        <p className="muted">{a.id}</p>
                        <div className="applet-detail-links">
                          <button
                            type="button"
                            className="command-link"
                            onClick={() => move(a.id, 'command-center')}
                          >
                            <Icon name="command-center" size={16} />
                            <span>
                              {t('management.commands')}
                              {assigned && t('settings.appletManagementSettings.assigned')}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="command-link"
                            onClick={() => move(a.id, 'logs')}
                          >
                            <Icon name="logs" size={16} />
                            <span>{t('settings.appletManagementSettings.logs')}</span>
                          </button>
                        </div>
                        {a.description && <p>{a.description}</p>}
                        <div className="applet-detail-version">
                          {labels.version} <VersionDisplay version={a.version} result={result} />
                        </div>
                        <UpdateCheckTime
                          checkedAt={result?.checkedAt}
                          label={t('management.appletUpdateChecked')}
                        />
                        {result?.message && <p>{result.message}</p>}
                        {a.error && <p>{t('settings.appletManagementSettings.lifecycleFailed')}</p>}
                        {!mutable && (
                          <p>{t('settings.appletManagementSettings.fileOperationsUnavailable')}</p>
                        )}
                      </article>
                    ),
                  }}
                  second={{
                    label: labels.time,
                    actions: (
                      <strong
                        className="applet-timing-total"
                        title={
                          total &&
                          t('settings.appletManagementSettings.startupTotal', { duration: total })
                        }
                      >
                        {total ??
                          t(
                            a.state === 'starting'
                              ? 'settings.appletManagementSettings.measuring'
                              : 'management.appletStartupUnmeasured',
                          )}
                      </strong>
                    ),
                    children: (
                      <div className="applet-timing">
                        {!!timing?.phases?.length && (
                          <dl>
                            {timing.phases.map(({ phase, durationMs }) => (
                              <Fragment key={phase}>
                                <dt>{t(startupPhaseLabels[phase])}</dt>
                                <dd>{formatAppletStartupDuration(durationMs, t, true)}</dd>
                              </Fragment>
                            ))}
                          </dl>
                        )}
                        {timing?.phases?.some(({ phase }) => phase === 'activate') && (
                          <details>
                            <summary>{t('management.appletStartupWaitDetails')}</summary>
                            <p>{t('settings.appletManagementSettings.startupActivateHint')}</p>
                          </details>
                        )}
                        {timing?.outcome === 'error' && (
                          <p>{t('settings.appletManagementSettings.startupPartial')}</p>
                        )}
                      </div>
                    ),
                  }}
                />
              </div>
            </>
          ) : (
            candidate && (
              <>
                <DetailToolbar aria-label={t('common.details')}>
                  <DetailAction
                    icon="download"
                    appearance="filled"
                    label={t('settings.appletCatalog.install')}
                    disabled={busy || !data.packagesAvailable || !release || !!release.unavailable}
                    onClick={() => release && setInstall(release)}
                  />
                </DetailToolbar>
                <article className="management-detail-scroll">
                  <h2>{current?.name}<WindowsOnlyBadge platforms={info?.platforms} /></h2>
                  <p>{info?.id}</p>
                  <p>{info?.description ?? info?.tagline}</p>
                  <p>{candidate.repository}</p>
                  <p>
                    {labels.release} <CatalogEditionDisplay value={candidate.release} />
                  </p>
                  <p>
                    {labels.development} <CatalogEditionDisplay value={candidate.development} />
                  </p>
                  {release?.unavailable && (
                    <p>
                      {t(
                        release.unavailable === 'host'
                          ? 'settings.appletCatalog.needsHost'
                          : release.unavailable === 'platform'
                            ? 'macApplet.unsupported'
                            : 'settings.appletCatalog.packageUnavailable',
                      )}
                    </p>
                  )}
                  {candidate.refreshFailed && <p>{t('management.appletCatalogPrevious')}</p>}
                </article>
              </>
            )
          ),
        }}
        toolbar={
          <ManagementFilterBar
            pageKey="applet-management"
            management={management}
            visible={rows.length}
            total={installed ? applets.length : catalog.candidates.length}
            search={{
              value: query,
              onSearch: setQuery,
              label: t('settings.appletManagementSettings.search'),
            }}
            filtersActive={installed && (!!state || updatesOnly)}
            onClear={() => {
              setQuery('');
              if (installed) {
                setState('');
                setUpdatesOnly(false);
              }
            }}
          />
        }
        grid={{
          className: installed
            ? 'management-catalog-grid applet-installed-grid'
            : 'management-catalog-grid',
          label: title,
          columns,
          ...listLayout.grid,
          ...scroll,
          estimatedRowHeight: management.layout.compact ? 31 : undefined,
          cellProps: (_, id) => ({
            className: 'management-catalog-cell',
            'data-label': labels[id],
          }),
          renderCell: (index, id) => cell(rows[index], id),
          empty: canCheck && !query && (installed ? !applets.length : !catalog.candidates.length &&
            (catalog.needsRefresh || catalog.failed) && !catalog.loading) ? (
            <div className="applet-empty">
              {installed && <strong>{t('settings.appletManagementSettings.empty')}</strong>}
              <span>{catalog.rateLimit || t(installed ? 'settings.appletCatalog.checkHint' : catalogEmpty)}</span>
              <ActionButton icon disabled={busy} onClick={checkUpdates}
                title={t('settings.appletManagementSettings.checkAll')}>
                <Icon name="refresh" size={16} />
                {t('settings.aboutSettings.checkUpdates')}
              </ActionButton>
            </div>
          ) : t(
            installed
              ? applets.length || query
                ? 'settings.appletManagementSettings.noMatches'
                : 'settings.appletManagementSettings.empty'
              : catalogEmpty,
          ),
        }}
      />
      {install && (
        <AppletInstallDialog
          invoke={invoke}
          release={install === 'manual' ? undefined : install}
          close={() => setInstall(undefined)}
        />
      )}
      {removal && (
        <AppletUninstallDialog
          plan={removal}
          invoke={invoke}
          onClose={() => setRemoval(undefined)}
        />
      )}
    </section>
  );
}
