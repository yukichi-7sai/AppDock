import { corePluginDefinition } from '../../shared/core-plugins/catalog';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { Settings } from '../../shared/contracts';
import {
  customCommandId,
  customCommandVersion,
  customItems,
  sameCustomOwner,
  type CustomCommandDefinition,
  type CustomCommandDescriptor,
} from '../../shared/custom-commands';
import {
  commandCategoryNames,
  commandCategoryTree,
  categoryPathLabel,
  categoryMatchesFilter,
  categoryFilterOptions,
} from '../../shared/command-category-tree';
import { commandCategoryItems } from './command-category-items';
import { ManagementVisits } from '../../shared/management-visits';
import { throwOperationIssue, type OperationIssueResponse } from '../../shared/operation-issue';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { shortcutPageChoices } from '../../shared/shortcut-pages';
import {
  managementListMinimums,
  type ManagementAssignmentTarget,
  type ManagementListColumn,
  type ManagementView,
} from '../../shared/system-management';
import { useHostTranslation } from '../HostTranslation';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { SettingsStatusArea, useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { ActionButton } from '../ui/controls/ActionButton';
import { ContextMenu, type ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { Icon } from '../Icon';
import { DataGrid, type DataGridColumn, type DataGridFilter } from '../ui/data-grid/DataGrid';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import { TreeView, type TreeViewItem } from '../ui/tree-view/TreeView';
import { GroupedDraft } from '../settings-ui/grouped-draft';
import { OpenStorageButton } from './CenterPageHeader';
import { CustomCommandEditor } from './CustomCommandEditor';
import {
  ManagementNavigation,
  useCenterListScroll,
  useManagementCenter,
  useManagementListLayout,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import './custom-commands.css';

type Column = ManagementListColumn<'custom-commands'>;
const minimums = managementListMinimums['custom-commands'].columns;
type Filters = Record<Exclude<Column, 'name' | 'category'>, string>;
const allFilters: Filters = { kind: '', owner: '', state: '' };
type Visit = {
  query: string;
  folder: string;
  category: string;
  filters: Filters;
  selected?: string;
  scroll: CenterListPositions;
};
const visits = new ManagementVisits<Visit>();
type Editing = {
  kind: 'edit' | 'delete';
  item: CustomCommandDefinition | null;
  duplicate?: boolean;
  types: CustomCommandDescriptor[];
  revision: string;
  fields: Map<string, unknown>;
  saving?: boolean;
};
// Connections are replaced when navigating. The draft belongs to the current window until OK or Cancel.
let activeEditor: Editing | undefined;
const listeners = new Set<() => void>();
function subscribeEditor(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publishEditor(value?: Editing) {
  activeEditor = value;
  for (const listener of listeners) listener();
}
const getEditor = () => activeEditor;

function folderTree(files: Record<string, string>, root: string, all: string): TreeViewItem[] {
  type Folder = { id: string; label: string; children: Folder[] };
  const paths = new Map<string, Folder>();
  const folders: Folder[] = [];
  for (const file of Object.values(files).sort((a, b) => a.localeCompare(b))) {
    let prefix = '';
    let children = folders;
    for (const part of file.split('/').slice(0, -1)) {
      prefix += '/' + part;
      let node = paths.get(prefix);
      if (!node) {
        node = { id: prefix, label: part, children: [] };
        children.push(node);
        paths.set(prefix, node);
      }
      children = node.children!;
    }
  }
  return [
    { id: 'all', label: all },
    { id: '/', label: root, children: folders },
  ];
}

export function CustomCommandsView({
  settings,
  auxiliary,
  busy,
  invoke,
  selectManagementView,
  headerActions,
}: {
  settings: Settings;
  auxiliary: SettingsPageAuxiliary;
  busy: boolean;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  selectManagementView(view: ManagementView, target?: ManagementAssignmentTarget): Promise<void>;
  headerActions?: HTMLDivElement | null;
}) {
  const { t } = useHostTranslation();
  type LabelKey = Extract<Parameters<typeof t>[0], `settings.customCommandsSettings.${string}`>;
  const label = (key: string) => t(`settings.customCommandsSettings.${key}` as LabelKey);
  const data = auxiliary.customCommands!;
  const management = useManagementCenter(
    'custom-commands',
    (action) =>
      action.type === 'select'
        ? selectManagementView(action.view, action.assignment)
        : invoke('saveManagementLayout', [action.layout]),
    data.management,
  );
  const listLayout = useManagementListLayout(management, 'custom-commands');
  const [visit] = useState<Visit>(() => {
    const initial: Visit = {
      query: '',
      folder: 'all',
      category: 'all',
      filters: allFilters,
      selected: data.target?.definitionId,
      scroll: new Map(),
    };
    return (
      visits.open(data.history, (previous) =>
        previous && !data.target?.definitionId
          ? { ...previous, scroll: new Map(previous.scroll) }
          : initial,
      ) ?? initial
    );
  });
  const [selectedId, select] = useState(visit.selected);
  const [query, setQuery] = useState(visit.query);
  const [folder, setFolder] = useState(visit.folder);
  const [category, setCategory] = useState(visit.category);
  const [filters, setFilters] = useState(visit.filters);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const editor = useSyncExternalStore(subscribeEditor, getEditor);
  const [confirmation, setConfirmation] = useState<Editing>();
  const dialog = editor ?? confirmation;
  const menuId = useId();
  const [menu, setMenu] = useState<{
    id: string;
    opener: HTMLElement;
    point?: { x: number; y: number };
  }>();
  const newButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<{ id?: string } | undefined>(undefined);
  const close = () => {
    if (dialog?.kind === 'edit') returnTo.current ??= { id: dialog.item?.id };
    if (dialog?.kind === 'edit' && getEditor()?.fields === dialog.fields) publishEditor(undefined);
    setConfirmation(undefined);
  };
  const [error, setError] = useState('');
  const [retained, retain] = useState<string>();
  const panes = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    Object.assign(visit, { query, folder, category, filters, selected: selectedId });
  }, [visit, query, folder, category, filters, selectedId]);
  useSettingsFeedback({ error: error || (management.error ? t(management.error) : '') });
  const openDirectory = () => {
    setError('');
    void invoke('openCustomCommandDirectory').catch((cause) =>
      setError(cause instanceof Error ? cause.message : String(cause)),
    );
  };
  const types = new Map(data.types.map((x) => [x.id, x]));
  const owners = new Map((auxiliary.applets ?? []).map((x) => [x.id, x.displayName]));
  const summaries = new Map(data.summaries.map((x) => [x.id, x]));
  const items = customItems(settings.customCommands);
  const supported =
    !settings.customCommands || settings.customCommands.version === customCommandVersion;
  const stateLabel = (state: string) =>
    state === 'available' ? t('management.available') : label(state);
  const fields = (item: CustomCommandDefinition) => {
    const type = types.get(item.typeId);
    const owner =
      type?.corePluginId ? t(corePluginDefinition(type.corePluginId).titleKey)
        : item.owner.kind === 'host' ? 'AppDock' : (owners.get(item.owner.id) ?? item.owner.id);
    const kind = type?.title ?? item.typeId;
    const state = summaries.get(item.id)?.available === false ? 'unavailableFilter' : 'available';
    return {
      name: item.title,
      kind,
      owner,
      state,
    };
  };
  const records = items.map((item) => ({
    id: item.id,
    item,
    ...fields(item),
    category: item.category?.trim() ?? '',
    file: data.files?.[item.id] ?? '',
  }));
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const categoryMatches = records.filter((row) => {
    const directory = '/' + row.file.split('/').slice(0, -1).join('/');
    if (
      folder !== 'all' &&
      directory !== folder &&
      (folder === '/' || !directory.startsWith(folder + '/'))
    )
      return false;
    if (
      Object.keys(filters).some((k) => {
        const key = k as keyof Filters;
        return filters[key] && row[key] !== filters[key];
      })
    )
      return false;
    const text = [
      row.name,
      row.kind,
      row.owner,
      row.file,
      row.item.typeId,
      row.item.category,
      row.item.description,
      customCommandId(row.id),
      summaries.get(row.id)?.unavailableReason,
    ]
      .join(' ')
      .toLocaleLowerCase();
    return words.every((w) => text.includes(w));
  });
  const rows = categoryMatches.filter((row) => categoryMatchesFilter(row.category, category));
  const categories = commandCategoryTree(commandCategoryNames(records));
  const categoryItems = commandCategoryItems(categories, categoryMatches, collapsed);
  const categorySuggestions = useMemo(
    () =>
      commandCategoryNames([
        ...(auxiliary.commands ?? []).filter((command) => !command.hidden && !command.missing),
        ...customItems(settings.customCommands),
      ])
        .filter(Boolean)
        .map((name) => ({ id: name, name })),
    [auxiliary.commands, settings.customCommands],
  );
  const selected = rows.find((row) => row.id === selectedId);
  const menuRow = rows.find((row) => row.id === menu?.id);
  useLayoutEffect(() => {
    if (menu && (!menuRow || dialog)) setMenu(undefined);
  }, [dialog, menu, menuRow]);
  const open = (kind: Editing['kind'], item: CustomCommandDefinition | null, duplicate = false) => {
    setError('');
    if (getEditor()) return;
    const show = kind === 'edit' ? publishEditor : setConfirmation;
    show({
      fields: new Map(),
      kind,
      item: structuredClone(item),
      duplicate,
      types: structuredClone(data.types),
      revision: data.revision,
    });
  };
  const update = async (operation: unknown, revision = data.revision) => {
    const result = (await invoke('updateCustomCommands', [
      { expectedRevision: revision, operations: [operation] },
    ])) as Partial<OperationIssueResponse> | undefined;
    if (result?.operationIssue) throwOperationIssue({ operationIssue: result.operationIssue });
    return result;
  };
  const openRow = (row: (typeof rows)[number]) => select(row.id);
  const nav = useItemNavigation({
    items: rows,
    selectedId: selected?.id,
    onNavigate: openRow,
    onPointerSelect: openRow,
    onActivate: openRow,
    ensureRendered: (row) => retain(row.id),
    suspended: !!dialog || !!menu,
  });
  const viewport = nav.rootProps.ref;
  useLayoutEffect(() => {
    if (editor || !management.interactive || !returnTo.current) return;
    const { id } = returnTo.current;
    returnTo.current = undefined;
    if (id && rows.some((row) => row.id === id)) nav.focusItem(id);
    else newButton.current?.focus({ preventScroll: true });
  }, [editor, management.interactive, rows, nav]);
  const keys = rows.map((row) => row.id);
  const scroll = useCenterListScroll(
    'custom-commands',
    viewport,
    JSON.stringify([query, folder, category, filters]),
    keys,
    visit.scroll,
  );
  const firstTarget = useRef(data.target?.definitionId);
  useLayoutEffect(() => {
    if (!management.interactive || !firstTarget.current) return;
    const id = firstTarget.current;
    firstTarget.current = undefined;
    if (rows.some((row) => row.id === id)) nav.focusItem(id);
  }, [management.interactive, rows, nav]);
  const filter = (key: keyof Filters, title: string): DataGridFilter => ({
    label: title,
    value: filters[key],
    allValue: '',
    options: [
      { value: '', label: t('setCatalog.all') },
      ...Array.from(new Set(records.map((row) => row[key])))
        .sort()
        .map((value) => ({
          value,
          label: key === 'state' ? stateLabel(value) : value,
        })),
    ],
    onChange: (value) => setFilters((previous) => ({ ...previous, [key]: value })),
  });
  const columns: DataGridColumn<Column>[] = [
    {
      id: 'name',
      label: label('name'),
      minWidth: minimums.name,
      width: 160,
      grow: 2,
      rowHeader: true,
    },
    {
      id: 'category',
      label: t('commandCenter.categories'),
      minWidth: minimums.category,
      width: 140,
      filters: [
        {
          label: t('commandCenter.categories'),
          value: category,
          allValue: 'all',
          options: categoryFilterOptions(categories),
          onChange: setCategory,
        },
      ],
    },
    ...(['kind', 'owner', 'state'] as const).map((id) => {
      const title = id === 'state' ? t('setCatalog.state') : label(id);
      return { id, label: title, width: 125, minWidth: minimums[id], filters: [filter(id, title)] };
    }),
  ];
  const folders = useMemo(
    () => folderTree(data.files ?? {}, t('management.rootFolder'), t('management.allFolders')),
    [data.files, t],
  );
  const toggleExpanded = (id: string, expanded: boolean) =>
    setCollapsed((old) =>
      expanded ? old.filter((key) => key !== id) : [...new Set([...old, id])],
    );
  const expand = (nodes: readonly TreeViewItem[]): TreeViewItem[] =>
    nodes.map((node) => ({
      ...node,
      expanded: !collapsed.includes(node.id),
      children: node.children?.length ? expand(node.children) : undefined,
    }));
  const action = (task: Promise<unknown>) => {
    setError('');
    void task.catch((e) => setError(String(e)));
  };
  const editingDisabled = busy || !supported;
  const addAction = {
    icon: 'list-plus',
    label: label('add'),
    disabled: editingDisabled || !!editor || !data.types.length,
    run: () => open('edit', null),
  } satisfies ContextMenuItem;
  const rowActions = (row: (typeof rows)[number]) =>
    ({
      edit: {
        icon: 'edit',
        label: label('edit'),
        disabled: editingDisabled,
        run: () => open('edit', row.item),
      },
      duplicate: {
        icon: 'copy',
        label: label('duplicateTitle'),
        disabled:
          editingDisabled ||
          !data.types.some(
            (type) =>
              type.id === row.item.typeId &&
              sameCustomOwner(type.owner, row.item.owner) &&
              type.configVersion === row.item.configVersion,
          ),
        run: () => open('edit', row.item, true),
      },
      open: {
        icon: 'external-link',
        label: t('management.openCommandRow'),
        run: () =>
          action(
            selectManagementView('commands', {
              view: 'commands',
              provider: 'all',
              commandId: customCommandId(row.id),
            }),
          ),
      },
      remove: {
        icon: 'trash',
        label: label('delete'),
        disabled: editingDisabled,
        danger: true,
        separator: true,
        run: () => open('delete', row.item),
      },
    }) satisfies Record<string, ContextMenuItem>;
  const detailActions = selected && rowActions(selected);
  const openMenu = (
    row: (typeof rows)[number],
    opener: HTMLElement,
    point?: { x: number; y: number },
  ) => {
    if (dialog) return;
    nav.focusItem(row.id, false);
    openRow(row);
    setMenu({ id: row.id, opener, point });
  };
  const editingPane = dialog?.kind === 'edit' && (
    <GroupedDraft.Provider value={dialog.fields}>
      <SettingsMcpScope itemId="custom-commands/definitions">
        <CustomCommandEditor
          original={dialog.duplicate ? null : dialog.item}
          duplicateOf={dialog.duplicate ? (dialog.item ?? undefined) : undefined}
          types={dialog.types}
          categories={categorySuggestions}
          applets={shortcutPageChoices(auxiliary.applets ?? [])}
          onClose={close}
          saving={dialog.saving}
          onApply={async (operation) => {
            if (getEditor()?.saving) throw Error(t('settings.pageError.operationDenied'));
            publishEditor({ ...dialog, saving: true });
            let result;
            try {
              result = await update(operation, dialog.revision);
            } catch (error) {
              if (getEditor()?.fields === dialog.fields)
                publishEditor({ ...dialog, saving: false });
              throw error;
            }
            const op = operation as { item?: { id: string } };
            if (op.item) {
              returnTo.current = { id: op.item.id };
              setFolder('all');
              setCategory('all');
              setFilters(allFilters);
              setQuery('');
              select(op.item.id);
            }
            return result;
          }}
        />
      </SettingsMcpScope>
    </GroupedDraft.Provider>
  );
  return (
    <section className="custom-management navigation-page" data-testid="custom-commands">
      {headerActions &&
        createPortal(
          <>
            <ActionButton
              appearance="filled"
              disabled={addAction.disabled}
              onClick={addAction.run}
              data-testid="custom-commands-add"
              ref={newButton}
            >
              <Icon name={addAction.icon} size={15} />
              {addAction.label}
            </ActionButton>
            <OpenStorageButton onClick={openDirectory} disabled={busy || !!dialog} />
          </>,
          headerActions,
        )}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        element={panes}
        preserveLeftWidth
        mainMinWidth={editor ? 188 : 240}
        left={{
          open: true,
          closable: false,
          title: t('management.definitionFolder'),
          showHeader: false,
          ...management.primaryWidth,
          children: (
            <ManagementNavigation
              management={management}
              first={{
                label: t('management.definitionFolder'),
                children: (
                  <TreeView
                    label={t('management.definitionFolder')}
                    items={expand(folders)}
                    selectedId={folder}
                    onSelect={setFolder}
                    onExpandedChange={toggleExpanded}
                    expansionLabel={(node) => node.label}
                  />
                ),
              }}
              second={{
                label: t('commandCenter.categories'),
                children: (
                  <TreeView
                    label={t('commandCenter.categories')}
                    items={categoryItems}
                    selectedId={category}
                    onSelect={setCategory}
                    onExpandedChange={toggleExpanded}
                    expansionLabel={(node, expanded) =>
                      t(expanded ? 'commandCenter.collapse' : 'commandCenter.expand', {
                        name: node.label,
                      })
                    }
                  />
                ),
              }}
            />
          ),
        }}
        right={{
          open: !!editor || !!selected,
          closable: false,
          title: editor
            ? label(editor.item && !editor.duplicate ? 'edit' : 'add')
            : t('commandCenter.details'),
          showHeader: false,
          className: editor ? 'custom-management-editor-pane' : 'management-detail-pane',
          ...listLayout.detailPane,
          widthLabel: t('pagePanels.rightWidth'),
          children:
            editingPane ||
            (selected && detailActions ? (
              <>
                <DetailToolbar
                  aria-label={t('commandCenter.details')}
                  end={
                    <DetailAction
                      icon={detailActions.remove.icon}
                      label={detailActions.remove.label}
                      priority={3}
                      appearance="destructive"
                      disabled={detailActions.remove.disabled}
                      onClick={detailActions.remove.run}
                    />
                  }
                >
                  <DetailAction
                    icon={detailActions.edit.icon}
                    label={label('editAction')}
                    appearance="filled"
                    data-testid="custom-commands-edit"
                    disabled={detailActions.edit.disabled}
                    onClick={detailActions.edit.run}
                  />
                  <DetailAction
                    icon={detailActions.duplicate.icon}
                    label={label('duplicateAction')}
                    appearance="filled"
                    data-testid="custom-commands-duplicate"
                    disabled={detailActions.duplicate.disabled}
                    onClick={detailActions.duplicate.run}
                  />
                  <DetailAction
                    icon={detailActions.open.icon}
                    label={detailActions.open.label}
                    priority={2}
                    onClick={detailActions.open.run}
                  />
                </DetailToolbar>
                <article className="custom-management-detail management-detail-scroll">
                  <h2>{selected.name}</h2>
                  <p>{selected.item.description}</p>
                  <dl>
                    {[
                      [label('kind'), selected.kind],
                      [label('owner'), selected.owner],
                      [t('setCatalog.state'), stateLabel(selected.state)],
                      [t('commandSets.sourceFile'), selected.file],
                      ['ID', customCommandId(selected.id)],
                    ].map(
                      ([key, value]) =>
                        value && (
                          <div key={key}>
                            <dt>{key}</dt>
                            <dd>{value}</dd>
                          </div>
                        ),
                    )}
                  </dl>
                  {summaries.get(selected.id)?.unavailableReason && (
                    <p>{summaries.get(selected.id)?.unavailableReason}</p>
                  )}
                </article>
              </>
            ) : null),
        }}
      >
        <ManagementFilterBar
          management={management}
          pageKey="custom-commands"
          visible={rows.length}
          total={records.length}
          onClear={() => {
            setQuery('');
            setFolder('all');
            setCategory('all');
            setFilters(allFilters);
          }}
          search={{ value: query, onSearch: setQuery, label: label('search') }}
          filtersActive={
            folder !== 'all' || category !== 'all' || Object.values(filters).some(Boolean)
          }
        />
        {!supported && <p role="alert">{label('unsupportedVersion')}</p>}
        {!!data.fileIssues?.length && (
          <ul aria-label={t('settings.customCommandFiles.problems')}>
            {data.fileIssues.map(({ file, reason }) => (
              <li key={reason + file}>{t(`settings.customCommandFiles.${reason}`, { file })}</li>
            ))}
          </ul>
        )}
        <div {...nav.rootProps} tabIndex={-1} className="management-grid-viewport custom-management-grid">
          <DataGrid<Column>
            label={label('registered')}
            columns={columns}
            {...listLayout.grid}
            viewport={viewport}
            rowKeys={keys}
            {...scroll}
            retainedKey={retained ?? selected?.id}
            estimatedRowHeight={management.layout.compact ? 31 : undefined}
            stacked="auto"
            onReturnToRow={() => {
              if (nav.activeId) nav.focusItem(nav.activeId);
              else viewport.current?.querySelector('table')?.focus();
            }}
            rowProps={(i) => ({
              ...nav.itemProps(rows[i].id),
              'aria-selected': rows[i].id === selectedId,
              'data-definition-id': rows[i].id,
              onDoubleClick: () => {
                if (!editingDisabled) open('edit', rows[i].item);
              },
              onContextMenu(event) {
                event.preventDefault();
                openMenu(rows[i], event.currentTarget, { x: event.clientX, y: event.clientY });
              },
              onKeyDown(event) {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                  event.preventDefault();
                  event.stopPropagation();
                  openMenu(rows[i], event.currentTarget);
                }
              },
            })}
            cellProps={(_, __, i) => ({
              className: 'custom-grid-cell',
              'data-label': columns[i].label,
            })}
            renderCell={(i, key) =>
              key === 'category'
                ? categoryPathLabel(rows[i].category)
                : key === 'state'
                  ? stateLabel(rows[i][key])
                  : rows[i][key]
            }
            empty={records.length ? label('noMatches') : t('management.customNone')}
          />
        </div>
      </PagePaneLayout>
      {menu && menuRow && (
        <ContextMenu
          id={menuId}
          title={menuRow.name}
          opener={menu.opener}
          point={menu.point}
          close={() => setMenu(undefined)}
          items={[addAction, ...Object.values(rowActions(menuRow))]}
        />
      )}
      {dialog?.kind === 'delete' && dialog.item && (
        <SettingsDialog
          title={label('deleteTitle')}
          description={label('deleteHint')}
          applyLabel={label('delete')}
          onClose={close}
          onApply={() => update({ op: 'remove', id: dialog.item!.id }, dialog.revision)}
        >
          <p>{dialog.item.title}</p>
        </SettingsDialog>
      )}
      <SettingsStatusArea collapseWhenEmpty showMessages />
    </section>
  );
}
