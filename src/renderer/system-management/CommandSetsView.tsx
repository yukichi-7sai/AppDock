import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  CatalogConfirmation,
  CatalogOperation,
  CatalogPageModel,
  CatalogSetRow,
} from '../../shared/command-set-catalog';
import { managementListMinimums, type ManagementListColumn } from '../../shared/system-management';
import { Icon, type IconName } from '../Icon';
import { useHostTranslation } from '../HostTranslation';
import { createOperationFeedback } from '../operation-feedback/operation-feedback';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { ActionButton } from '../ui/controls/ActionButton';
import { DataGrid } from '../ui/data-grid/DataGrid';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { OpenStorageButton } from './CenterPageHeader';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import { TreeView } from '../ui/tree-view/TreeView';
import {
  ManagementNavigation,
  useCenterListScroll,
  useManagementCenter,
  useManagementListLayout,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import '../ui/navigation-pane/navigation-pane.css';
import './command-set-catalog.css';

const minimums = managementListMinimums['command-sets'].columns;
type Column = ManagementListColumn<'command-sets'>;
const filters = ['all', 'installed', 'updates'] as const;
type CatalogFilter = (typeof filters)[number];
type SetActionId = CatalogOperation | 'open-center';
type SetAction = {
  id: SetActionId;
  label: string;
  icon: IconName;
  appearance?: 'filled' | 'destructive';
  labelPriority: number;
};
type RowMenu = { id: string; token: string; opener: HTMLElement; point?: { x: number; y: number } };

type CatalogView = {
  query: string;
  filter: CatalogFilter;
  selection?: string;
};
type CatalogOpener =
  | { setId: string; target: 'row' }
  | { setId: string; target: 'toolbar' }
  | { setId: string; target: 'command'; commandId: string };
type CatalogVisit = {
  view?: CatalogView;
  opener?: CatalogOpener;
  scroll: CenterListPositions;
};
const visits = new Map<number, CatalogVisit>();
let lastVisit: CatalogVisit | undefined;

export function CommandSetsView({
  model,
  headerActions,
}: {
  model: CatalogPageModel;
  headerActions?: HTMLDivElement | null;
}) {
  const { t, language } = useHostTranslation();
  const management = useManagementCenter('command-sets', model.id, model.management);
  const listLayout = useManagementListLayout(management, 'command-sets');
  const history = model.management.history;
  const [visit] = useState<CatalogVisit>(
    () =>
      visits.get(history.current) ?? {
        view: lastVisit?.view,
        scroll: new Map(lastVisit?.scroll),
      },
  );
  const remembered = visit.view;
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }),
    [language],
  );
  const date = (text?: string) =>
    text && <time dateTime={text}>{dateFormat.format(new Date(text))}</time>;
  const root = useRef<HTMLElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const feedback = useRef<ReturnType<typeof createOperationFeedback> | null>(null);
  useEffect(() => {
    const reporter = createOperationFeedback(() =>
      root.current ? { element: root.current, key: model.id } : undefined,
    );
    feedback.current = reporter;
    return () => {
      reporter.dispose();
      feedback.current = null;
    };
  }, [model.id]);
  const [query, setQuery] = useState(remembered?.query ?? '');
  const [filter, setFilter] = useState<CatalogFilter>(remembered?.filter ?? 'all');
  const [selection, selectId] = useState(remembered?.selection);
  const [retained, retain] = useState<string>();
  useLayoutEffect(() => {
    for (const key of visits.keys()) if (!history.retained.includes(key)) visits.delete(key);
    visits.set(history.current, visit);
    lastVisit = visit;
    visit.view = { query, filter, selection };
    if (visit.opener && visit.opener.setId !== selection) visit.opener = undefined;
  }, [history, visit, query, filter, selection]);
  const [pending, setPending] = useState('');
  const working = useRef(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<CatalogConfirmation>();
  const [menu, setMenu] = useState<RowMenu>();
  const opener = useRef<HTMLElement | null>(null);
  const rows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return model.rows.filter(
      (row) =>
        (filter !== 'installed' || row.loaded || row.managed) &&
        (filter !== 'updates' || row.status === 'update') &&
        (!term ||
          [row.title, row.id, row.description].some((value) =>
            value?.toLocaleLowerCase().includes(term),
          )),
    );
  }, [model.rows, filter, query]);
  const showInitial = !model.hasCatalog && model.rows.length === 0;
  const selected = rows.find((row) => row.id === selection);
  const menuRow = menu && rows.find((row) => row.id === menu.id && row.token === menu.token);
  useEffect(() => {
    if (menu && !menuRow) setMenu(undefined);
  }, [menu, menuRow]);
  const select = (row: CatalogSetRow) => selectId(row.id);
  const nav = useItemNavigation({
    items: rows,
    selectedId: selected?.id,
    onNavigate: select,
    onActivate: select,
    onPointerSelect: select,
    ensureRendered: (row) => retain(row.id),
    suspended: !!menu || !!confirmation,
  });
  const viewport = nav.rootProps.ref;
  const keys = useMemo(() => rows.map((row) => row.id), [rows]);
  const scroll = useCenterListScroll(
    'command-sets',
    viewport,
    JSON.stringify([query, filter]),
    keys,
    visit.scroll,
  );
  const centerButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(visit.opener);
  useLayoutEffect(() => {
    const returnTo = returnFocus.current;
    if (!management.interactive || !returnTo) return;
    returnFocus.current = undefined;
    if (selected?.id === returnTo.setId) {
      if (returnTo.target === 'command') {
        const link = root.current?.querySelector<HTMLElement>(
          `[data-open-command="${CSS.escape(returnTo.commandId)}"]`,
        );
        if (link) {
          link.scrollIntoView({ block: 'nearest' });
          link.focus({ preventScroll: true });
          return;
        }
      }
      if (returnTo.target !== 'row' && centerButton.current)
        centerButton.current.focus({ preventScroll: true });
      else nav.focusItem(selected.id);
    } else viewport.current?.focus({ preventScroll: true });
  }, [management.interactive, selected?.id, nav.focusItem, viewport]);
  const columns = [
    {
      id: 'name',
      label: t('setCatalog.name'),
      width: 180,
      minWidth: minimums.name,
      grow: 1,
      rowHeader: true,
    },
    { id: 'count', label: t('setCatalog.count'), width: 85, minWidth: minimums.count },
    {
      id: 'state',
      label: t('setCatalog.state'),
      width: 110,
      minWidth: minimums.state,
      filters: showInitial
        ? []
        : [
            {
              label: t('setCatalog.filter'),
              value: filter,
              options: filters.map((value) => ({ value, label: t(`setCatalog.${value}`) })),
              onChange: (next: string) =>
                setFilter(filters.find((value) => value === next) ?? 'all'),
            },
          ],
    },
    { id: 'date', label: t('setCatalog.date'), width: 170, minWidth: minimums.date },
  ] as const;

  async function run(action: string, work: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setError('');
    setPending(action);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('setCatalog.installError'));
    } finally {
      working.current = false;
      setPending('');
    }
  }
  const refresh = () =>
    void run('refresh', async () => {
      await window.dock.pages.act({ id: model.id, type: 'command-sets', action: 'refresh' });
    });
  const openDirectory = () =>
    void run('open-directory', async () => {
      await window.dock.pages.act({ id: model.id, type: 'command-sets', action: 'open-directory' });
    });
  function actionsFor(row: CatalogSetRow) {
    const actions: SetAction[] = [];
    if (row.status === 'conflict') return actions;
    if (row.publishedDate) {
      const label = row.managed
        ? row.status === 'update'
          ? 'update'
          : 'reimport'
        : row.loaded
          ? 'adopt'
          : 'install';
      actions.push({
        id: 'install',
        label: t(`setCatalog.${label}`),
        icon: 'download',
        appearance: 'filled',
        labelPriority: 1,
      });
    }
    if (row.loaded)
      actions.push({
        id: 'open-center',
        label: t('setCatalog.managementCommands'),
        icon: 'command-center',
        labelPriority: 2,
      });
    if (row.managed)
      actions.push({
        id: 'remove',
        label: t('setCatalog.remove'),
        icon: 'trash',
        appearance: 'destructive',
        labelPriority: 3,
      });
    return actions;
  }
  function openMenu(row: CatalogSetRow, anchor: HTMLElement, point?: RowMenu['point']) {
    if (working.current || confirmation || !actionsFor(row).length) return;
    nav.focusItem(row.id, false);
    setMenu({ id: row.id, token: row.token, opener: anchor, point });
  }
  function perform(row: CatalogSetRow, operation: SetActionId, anchor: HTMLElement) {
    void run(`${operation}:${row.id}`, async () => {
      if (operation === 'open-center') {
        selectId(row.id);
        visit.opener = {
          setId: row.id,
          target: anchor.closest('[data-navigation-item]') ? 'row' : 'toolbar',
        };
        try {
          await window.dock.pages.act({
            id: model.id,
            type: 'command-sets',
            action: 'open-center',
            setId: row.id,
          });
        } catch (error) {
          visit.opener = undefined;
          throw error;
        }
        return;
      }
      opener.current = anchor;
      const report = feedback.current?.capture({ anchor });
      const plan = (await window.dock.pages.act({
        id: model.id,
        type: 'command-sets',
        action: 'prepare',
        setId: row.id,
        operation,
        token: row.token,
      })) as CatalogConfirmation | null;
      if (plan) setConfirmation(plan);
      else report?.({ message: t('setCatalog.imported', { title: row.title }) });
    });
  }
  function openCommand(row: CatalogSetRow, commandId: string) {
    void run(`open-center:${row.id}:${commandId}`, async () => {
      selectId(row.id);
      visit.opener = { setId: row.id, target: 'command', commandId };
      try {
        await window.dock.pages.act({
          id: model.id,
          type: 'command-sets',
          action: 'open-center',
          setId: row.id,
          commandId,
        });
      } catch (error) {
        visit.opener = undefined;
        throw error;
      }
    });
  }
  const detailActions = selected ? actionsFor(selected) : [];
  const removeAction = detailActions.find((action) => action.id === 'remove');
  function actionButton(row: CatalogSetRow, action: SetAction) {
    return (
      <DetailAction
        key={action.id}
        ref={action.id === 'open-center' ? centerButton : undefined}
        icon={action.icon}
        label={action.label}
        priority={action.labelPriority}
        appearance={action.appearance}
        disabled={!!pending}
        pending={pending === `${action.id}:${row.id}`}
        onClick={(event) => perform(row, action.id, event.currentTarget)}
      />
    );
  }
  const actions = (
    <>
      <OpenStorageButton onClick={openDirectory} disabled={!!pending} />
      <ActionButton
        onClick={refresh}
        pending={pending === 'refresh'}
        pendingIndicator="center"
        disabled={!!pending}
        title={t('management.refreshCommandSetCatalogHint')}
        aria-description={t('management.refreshCommandSetCatalogHint')}
      >
        <Icon name="refresh" size={15} /> {t('management.refreshLatest')}
      </ActionButton>
    </>
  );
  return (
    <section
      className="navigation-page set-catalog-page"
      aria-label={t('commandSets.title')}
      ref={root}
      data-testid="command-set-catalog"
    >
      {headerActions && createPortal(actions, headerActions)}
      {management.error && (
        <p role="alert" className="set-catalog-note">
          {t(management.error)}
        </p>
      )}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        element={panes}
        preserveLeftWidth
        left={{
          open: true,
          title: t('setCatalog.filter'),
          closable: false,
          showHeader: false,
          ...management.primaryWidth,
          children: (
            <ManagementNavigation
              management={management}
              first={{
                label: t('setCatalog.filter'),
                children: (
                  <TreeView
                    label={t('setCatalog.filter')}
                    selectedId={filter}
                    items={filters.map((id) => ({ id, label: t(`setCatalog.${id}`) }))}
                    onSelect={(id) => setFilter(id as CatalogFilter)}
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
          title: selected?.title ?? t('setCatalog.details'),
          className: 'management-detail-pane',
          showHeader: false,
          closable: false,
          ...listLayout.detailPane,
          widthLabel: t('pagePanels.rightWidth'),
          children: selected && (
            <>
              {detailActions.length > 0 && (
                <DetailToolbar
                  aria-label={t('setCatalog.actions')}
                  end={removeAction && actionButton(selected, removeAction)}
                >
                  {detailActions
                    .filter((action) => action.id !== 'remove')
                    .map((action) => actionButton(selected, action))}
                </DetailToolbar>
              )}
              <article
                key={selected.id}
                className="set-catalog-detail management-detail-scroll"
                aria-label={t('setCatalog.details')}
                tabIndex={0}
              >
                <h2>{selected.title}</h2>
                {selected.description && <p>{selected.description}</p>}
                {selected.file && (
                  <dl>
                    <dt>{t('setCatalog.file')}</dt>
                    <dd>
                      <code>{selected.file}</code>
                    </dd>
                  </dl>
                )}
                {selected.commands.length > 0 && (
                  <table className="set-catalog-commands" aria-label={selected.title}>
                    <thead>
                      <tr>
                        <th scope="col">{t('setCatalog.command')}</th>
                        <th scope="col">{t('setCatalog.keys')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.commands.map((c, i) => (
                        <tr key={c.commandId ?? i}>
                          <th scope="row">
                            {c.commandId ? (
                              <button
                                type="button"
                                className="set-catalog-command-link"
                                data-open-command={c.commandId}
                                aria-label={t('management.openCommand', { command: c.title })}
                                title={t('management.openCommand', { command: c.title })}
                                disabled={!!pending}
                                onClick={() => openCommand(selected, c.commandId!)}
                              >
                                <span>{c.title}</span>
                                <Icon name="external-link" size={14} />
                              </button>
                            ) : (
                              c.title
                            )}
                          </th>
                          <td>
                            <kbd>{c.keys}</kbd>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </article>
            </>
          ),
        }}
      >
        <ManagementFilterBar
          management={management}
          pageKey="command-sets"
          search={{ value: query, onSearch: setQuery, label: t('setCatalog.search') }}
          filtersActive={filter !== 'all'}
          visible={rows.length}
          total={model.rows.length}
          onClear={() => {
            setQuery('');
            setFilter('all');
          }}
        />
        {error && !showInitial && (
          <p role="alert" className="set-catalog-note">
            {error}
          </p>
        )}
        <div {...nav.rootProps} tabIndex={-1} className="management-grid-viewport set-catalog-list">
          <DataGrid<Column>
            className="management-catalog-grid"
            estimatedRowHeight={management.layout.compact ? 31 : undefined}
            label={t('commandSets.title')}
            columns={columns}
            {...listLayout.grid}
            stacked="auto"
            viewport={viewport}
            rowKeys={keys}
            {...scroll}
            retainedKey={menu?.id ?? retained ?? nav.activeId}
            onReturnToRow={() => {
              if (nav.activeId) nav.focusItem(nav.activeId);
              else viewport.current?.querySelector('table')?.focus();
            }}
            empty={!showInitial && t(model.rows.length ? 'setCatalog.empty' : 'setCatalog.noSets')}
            rowProps={(i) => ({
              ...nav.itemProps(rows[i].id),
              'aria-selected': selected?.id === rows[i].id,
              'aria-haspopup': actionsFor(rows[i]).length ? 'menu' : undefined,
              onContextMenu(event) {
                event.preventDefault();
                openMenu(rows[i], event.currentTarget, { x: event.clientX, y: event.clientY });
              },
              onKeyDown(event) {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                  event.preventDefault();
                  event.stopPropagation();
                  openMenu(rows[i], event.currentTarget);
                }
              },
            })}
            cellProps={(_, __, index) => ({
              className: 'management-catalog-cell',
              'data-label': columns[index].label,
            })}
            renderCell={(i, col) => {
              const row = rows[i];
              if (col === 'name') return <strong>{row.title}</strong>;
              if (col === 'count') return row.commands.length;
              if (col === 'state')
                return (
                  <>
                    {t(`setCatalog.status.${row.status}`)}
                    {row.modified && <small>{t('setCatalog.modified')}</small>}
                  </>
                );
              return (
                <>
                  {row.status === 'update' && row.installedDate && (
                    <>{date(row.installedDate)} → </>
                  )}
                  {date(row.publishedDate) || '—'}
                </>
              );
            }}
          />
          {showInitial && (
            <div className="set-catalog-initial">
              {error ? (
                <p role="alert">{error}</p>
              ) : (
                <p role="status">
                  {t(pending === 'refresh' ? 'setCatalog.fetching' : 'setCatalog.initial')}
                </p>
              )}
              <ActionButton
                appearance="filled"
                pending={pending === 'refresh'}
                disabled={!!pending}
                onClick={() => {
                  viewport.current?.focus({ preventScroll: true });
                  refresh();
                }}
              >
                <Icon name="download" size={16} /> {t('setCatalog.fetch')}
              </ActionButton>
            </div>
          )}
        </div>
      </PagePaneLayout>
      {menu && menuRow && (
        <ContextMenu
          title={menuRow.title}
          opener={menu.opener}
          point={menu.point}
          close={() => setMenu(undefined)}
          items={actionsFor(menuRow).map((action, index) => ({
            label: action.label,
            icon: action.icon,
            danger: action.id === 'remove',
            separator: action.id === 'remove' && index > 0,
            disabled: !!pending,
            run: () => perform(menuRow, action.id, menu.opener),
          }))}
        />
      )}
      {confirmation && (
        <SettingsDialog
          title={t(
            confirmation.operation === 'remove' ? 'setCatalog.remove' : 'setCatalog.reimport',
          )}
          returnFocus={opener.current}
          resolveReturnFocus={() =>
            opener.current?.isConnected
              ? opener.current
              : (viewport.current?.querySelector<HTMLElement>(
                  '[data-navigation-item][tabindex="0"]',
                ) ?? viewport.current)
          }
          applyAppearance="destructive"
          applyLabel={t(
            confirmation.operation === 'remove' ? 'setCatalog.remove' : 'setCatalog.replace',
          )}
          onClose={() => setConfirmation(undefined)}
          onApply={async () => {
            const report = feedback.current?.capture({
              anchor: opener.current,
              returnTarget: viewport.current,
            });
            await window.dock.pages.act({
              id: model.id,
              type: 'command-sets',
              action: 'apply',
              nonce: confirmation.nonce,
            });
            report?.({
              message: t(
                confirmation.operation === 'remove' ? 'setCatalog.removed' : 'setCatalog.imported',
                { title: confirmation.title },
              ),
            });
          }}
        >
          <p>
            {t(
              confirmation.operation === 'remove'
                ? 'setCatalog.removeQuestion'
                : 'setCatalog.overwrite',
              { title: confirmation.title },
            )}
          </p>
          <p>
            <code>{confirmation.file}</code>
          </p>
          {confirmation.operation === 'remove' && (
            <p>{t('setCatalog.assignments', { count: confirmation.assignments })}</p>
          )}
          {confirmation.operation === 'remove' && confirmation.modified && (
            <p>{t('setCatalog.editedRemove')}</p>
          )}
        </SettingsDialog>
      )}
    </section>
  );
}
