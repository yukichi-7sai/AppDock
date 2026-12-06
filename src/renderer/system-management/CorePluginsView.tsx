import { corePluginDefinition } from '../../shared/core-plugins/catalog';
import { platformRestriction } from '../../shared/platform-support';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  CorePluginManagementModel,
  CorePluginManagementOperation,
  CorePluginManagementResult,
  CorePluginManagementRow,
} from '../../shared/core-plugin-management';
import { ManagementVisits } from '../../shared/management-visits';
import { managementListMinimums, type ManagementListColumn } from '../../shared/system-management';
import { HostMessage, useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { SettingsStatusArea, SettingsStatusProvider } from '../settings-ui/SettingsStatus';
import { PageNavigationLink } from '../settings-ui/PageNavigationLink';
import { WindowsOnlyBadge } from '../settings-ui/WindowsOnlyBadge';
import { ProcessPrivilegeBadge } from '../settings-ui/ProcessPrivilegeBadge';
import { Toggle } from '../settings-ui/Toggle';
import { ActionButton } from '../ui/controls/ActionButton';
import type { DataGridColumn } from '../ui/data-grid/DataGrid';
import { ManagementListPage, useManagementList } from '../ui/management-list/ManagementListPage';
import { useRestartView } from '../useRestartView';
import {
  ManagementNavigation,
  useCenterListScroll,
  useManagementCenter,
  useManagementListLayout,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import './core-plugins-view.css';

const view = 'core-plugins';
const minimums = managementListMinimums[view].columns;
const visits = new ManagementVisits<{
  query: string;
  selected: string;
  scroll: CenterListPositions;
}>();
type Column = ManagementListColumn<typeof view>;
type Row = CorePluginManagementRow & { name: string };

function searchKey(text: string) {
  return text.normalize('NFKC').toLocaleLowerCase();
}

export function CorePluginsView({
  model,
  headerActions,
}: {
  model: CorePluginManagementModel;
  headerActions?: HTMLDivElement | null;
}) {
  const { t } = useHostTranslation();
  const title = t('corePlugins.management');
  const management = useManagementCenter(view, model.id, model.management);
  const layout = useManagementListLayout(management, view);
  const [restored, saveRestore] = useRestartView<string>('corePluginSelection', '');
  const target = model.management.target;
  const requested = target?.view === view ? target.pluginId : undefined;
  const [visit] = useState(() =>
    visits.open(model.management.history, (last) => ({
      query: requested ? '' : last?.query ?? '',
      selected: requested ?? last?.selected ?? restored,
      scroll: new Map(last?.scroll),
    }))!,
  );
  const [query, search] = useState(visit.query);
  const [selectedId, select] = useState(visit.selected);
  const panes = useRef<HTMLDivElement>(null);
  const working = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const term = searchKey(query.trim());
  const rows = model.rows.flatMap<Row>((plugin) => {
    const row = { ...plugin, name: t(plugin.titleKey) };
    if (searchKey(row.name).includes(term) || searchKey(row.id).includes(term)) return [row];
    const matches = row.searchExtensions?.some(
      ({ id, nameKey }) => searchKey(t(nameKey)).includes(term) || searchKey(id).includes(term),
    );
    return matches ? [row] : [];
  });
  const selected = rows.find(({ id }) => id === selectedId) ?? rows[0];
  if (selected && selected.id !== selectedId) select(selected.id);
  useLayoutEffect(() => {
    if (!management.interactive) return;
    visit.query = query;
    visit.selected = selectedId;
    if (selectedId) saveRestore(selectedId);
  }, [management.interactive, query, selectedId, visit, saveRestore]);

  const list = useManagementList({
    rows,
    selected: selected?.id,
    select: (row) => select(row.id),
    filtered: !!term,
  });
  const scroll = useCenterListScroll(view, list.viewport.ref, query, list.grid.rowKeys, visit.scroll);
  const restartPending = model.rows.some((row) => row.restartPending);
  const readOnly = !!model.settingsError;
  const labels = {
    name: t('corePlugins.name'),
    state: t('corePlugins.currentState'),
    next: t('corePlugins.nextStartup'),
  };
  const columns: DataGridColumn<Column>[] = [
    {
      id: 'name',
      label: labels.name,
      width: 155,
      minWidth: minimums.name,
      grow: 1,
      rowHeader: true,
    },
    { id: 'state', label: labels.state, width: 105, minWidth: minimums.state, hideable: false },
    { id: 'next', label: labels.next, width: 130, minWidth: minimums.next, hideable: false },
  ];

  async function run(operation: CorePluginManagementOperation) {
    if (working.current || readOnly || !management.interactive) return;
    working.current = true;
    setPending(true);
    setError('');
    const failure = t(
      operation.command === 'restart' ? 'corePlugins.restartFailed' : 'common.saveFailed',
    );
    try {
      const result = (await window.dock.pages.act({
        id: model.id,
        type: view,
        ...operation,
      })) as CorePluginManagementResult;
      if (!result?.ok) setError(result?.error || failure);
    } catch {
      setError(failure);
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  function cell(row: Row, column: Column) {
    if (column === 'name') {
      const plugin = corePluginDefinition(row.id);
      return (
        <>
          <span className="core-plugin-name-icon"><Icon name={plugin.icon} /></span>
          <span>{row.name}</span><WindowsOnlyBadge platforms={row.platforms} />
          {plugin.requestAdministratorFor === 'inputHost' && (
            <ProcessPrivilegeBadge
              target="inputHost"
              requested
              privilege={model.inputHostPrivilege}
              openAdministratorSetting={async () => {
                await window.dock.pages.act({ id: model.id, type: view, command: 'open-administrator-setting' });
              }}
            />
          )}
        </>
      );
    }
    if (column === 'state')
      return (
        <span data-core-plugin-state={row.status}>
          {row.status === 'unsupported' ? platformRestriction(row.platforms, t) : t(`corePlugins.${row.status}`)}
        </span>
      );
    return (
      <div className="core-plugin-next">
        <Toggle
          checked={row.savedEnabled}
          label={t('corePlugins.nextStartupFor', { name: row.name })}
          disabled={readOnly || row.status === 'unsupported' || corePluginDefinition(row.id).activation === 'platform'}
          pending={pending}
          onChange={(enabled) =>
            void run({
              command: 'set-plugin',
              pluginId: row.id,
              enabled,
              expectedRevision: model.settingsRevision,
            })
          }
        />
        {row.restartPending && <small>{t('corePlugins.restartPending')}</small>}
      </div>
    );
  }

  return (
    <SettingsStatusProvider
      error={error || model.settingsError || (management.error && t(management.error))}
      target={title}
    >
      <div className="navigation-page core-plugins-view">
        {headerActions &&
          createPortal(
            <>
              <span className="core-plugin-restart-status" role="status">
                {restartPending ? t('corePlugins.restartPending') : ''}
              </span>
              {restartPending && (
                <ActionButton
                  aria-disabled={pending || readOnly || undefined}
                  onClick={() => void run({ command: 'restart' })}
                >
                  <Icon name="refresh" size={16} />
                  {t('corePlugins.restart')}
                </ActionButton>
              )}
            </>,
            headerActions,
          )}
        <SettingsStatusArea collapseWhenEmpty />
        <ManagementListPage
          element={panes}
          list={list}
          additionalLeft={management.additionalPanes}
          preserveLeftWidth
          left={{
            open: true,
            closable: false,
            showHeader: false,
            title,
            ...management.primaryWidth,
            children: <ManagementNavigation management={management} />,
          }}
          right={{
            open: !!selected,
            title: t('common.details'),
            widthLabel: t('pagePanels.rightWidth'),
            ...layout.detailPane,
            className: 'management-detail-pane',
            closable: false,
            showHeader: false,
            children: selected && (
              <CorePluginDetails
                row={selected}
                key={selected.id}
                open={(operation) => window.dock.pages.act({ id: model.id, type: view, ...operation })}
              />
            ),
          }}
          toolbar={
            <ManagementFilterBar
              pageKey={view}
              management={management}
              search={{ value: query, onSearch: search, label: t('corePlugins.search') }}
              visible={rows.length}
              total={model.rows.length}
              onClear={() => search('')}
            />
          }
          grid={{
            className: 'management-catalog-grid core-plugins-grid',
            label: title,
            columns,
            ...layout.grid,
            ...scroll,
            estimatedRowHeight: management.layout.compact ? 34 : undefined,
            cellProps: (_, id) => ({
              className: 'management-catalog-cell',
              'data-label': labels[id],
            }),
            renderCell: (index, id) => cell(rows[index], id),
            empty: t('settings.settingsListTable.noMatches'),
          }}
        />
      </div>
    </SettingsStatusProvider>
  );
}

function CorePluginDetails({
  row,
  open,
}: {
  row: CorePluginManagementRow;
  open(operation: Extract<CorePluginManagementOperation, { command: 'open-settings' | 'open-space-extensions' }>): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const name = t(row.titleKey);
  const active = row.status === 'active';
  const connection = t('settings.touchpadRaw.inputs');
  const openSettings = (target?: 'connections') => open({ command: 'open-settings', pluginId: row.id, target });
  return (
    <article
      className="management-detail-scroll core-plugin-detail"
      data-core-plugin-detail={row.id}
    >
      <h2>{name}<WindowsOnlyBadge platforms={row.platforms} /></h2>
      <p>
        {row.id === 'touchpad-gestures' ? (
          <HostMessage
            message={row.descriptionKey}
            values={{
              connection: row.settingsPage ? (
                <PageNavigationLink kind="setting" icon={false} label={connection}
                  onOpen={() => openSettings('connections')} />
              ) : connection,
            }}
          />
        ) : t(row.descriptionKey)}
      </p>
      {row.disableMessageKey && active && !row.savedEnabled && <p>{t(row.disableMessageKey)}</p>}
      {row.status === 'unsupported' && <p>{platformRestriction(row.platforms, t)}</p>}
      {row.status === 'failed' && <p>{t('corePlugins.checkLogs')}</p>}
      {row.settingsPage && (
        <PageNavigationLink kind="setting" label={t('commands.basic.settings')} onOpen={() => openSettings()} />
      )}
      {row.id === 'space' && active && (
        <PageNavigationLink kind="page" label={t('spaceExtensions.manage')} onOpen={() => open({ command: 'open-space-extensions' })} />
      )}
    </article>
  );
}
