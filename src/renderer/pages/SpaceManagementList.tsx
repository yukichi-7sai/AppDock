import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DataGridLayout } from '../../shared/data-grid-columns';
import { ManagementVisits } from '../../shared/management-visits';
import {
  spaceManagementSections,
  validSpaceManagementSection,
  type SpaceManagementLayout,
  type SpaceManagementModel,
} from '../../shared/space-management';
import type { SpaceManagementAction } from '../../shared/space-page';
import { useHostTranslation } from '../HostTranslation';
import type { PagePaneSlot } from '../page-panes/PagePaneLayout';
import { usePagePaneWidth } from '../page-panes/usePagePaneWidth';
import { Icon, type IconName } from '../Icon';
import { ActionButton } from '../ui/controls/ActionButton';
import type { ContextMenuItem } from '../ui/context-menu/ContextMenu';
import type { DataGridProps } from '../ui/data-grid/DataGrid';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { ManagementFilterBar, useManagementDisplay } from '../ui/management-list/ManagementDisplay';
import { ManagementListPage, useManagementList } from '../ui/management-list/ManagementListPage';
import {
  useCenterListScroll,
  type CenterListPositions,
} from '../ui/management-list/useCenterListScroll';
import { useManagementDraftGuard } from '../ui/management-list/useManagementDraftGuard';
import { TreeView } from '../ui/tree-view/TreeView';
import type { SpaceActionResult } from './space-extensions/types';

export type SectionProps = {
  manager: SpaceManagementModel;
  revision: number;
  headerActions: HTMLDivElement | null;
  answerLeave(request: string, allowed: boolean): void;
  change(action: SpaceManagementAction): Promise<SpaceActionResult>;
};

export const spaceManagementSectionLabels = {
  'folder-sources': 'folderSources.manage',
  'work-views': 'space.workViews.manage',
  extensions: 'spaceExtensions.manage',
} as const;

const selectionKeys = {
  'folder-sources': 'selectedFolderId',
  'work-views': 'selectedId',
  extensions: 'selectedExtensionId',
} as const;

const orderCommands = {
  'folder-sources': 'folder-order',
  'work-views': 'work-view-order',
  extensions: 'extension-order',
} as const;

type Visit = { selected?: string; query: string; scroll: CenterListPositions; entered: boolean };
const visits = {
  'work-views': new ManagementVisits<Visit>(),
  'folder-sources': new ManagementVisits<Visit>(),
  extensions: new ManagementVisits<Visit>(),
};

export function useSpaceManagementEditor(
  props: SectionProps,
  initialId?: string,
  initialError = '',
  availableIds?: readonly string[],
) {
  const { t } = useHostTranslation();
  const { manager, change } = props;
  const section = manager.target.section;
  const [visit] = useState(() =>
    visits[section].open({ current: manager.visit, retained: manager.retained }, () => ({
      selected: initialId,
      query: '',
      scroll: new Map(),
      entered: false,
    }))!,
  );
  const [selected, setSelected] = useState(() =>
    visit.selected && availableIds && !availableIds.includes(visit.selected)
      ? initialId
      : visit.selected,
  );
  const [query, setQuery] = useState(visit.query);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const apply = async (action: SpaceManagementAction) => {
    const result = await change(action);
    if (!result.ok) setError(result.error || t('common.saveFailed'));
    return result;
  };
  const saveLayout = (patch: SpaceManagementLayout, previous?: SpaceManagementLayout) =>
    apply({ command: 'management-layout', patch, previous });
  const mutate = async (action: SpaceManagementAction) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      return await apply(action);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  useLayoutEffect(() => {
    visit.entered = true;
    visit.selected = selected;
    visit.query = query;
  }, [visit, selected, query]);
  const saveSelected = (id?: string) =>
    saveLayout({ [selectionKeys[section]]: id });
  const select = (id?: string) => {
    setSelected(id);
    setError('');
    return saveSelected(id);
  };
  return {
    ...props,
    visit,
    selected,
    select,
    saveSelected,
    query,
    setQuery,
    error,
    setError,
    busy,
    mutate,
    saveLayout,
  };
}
export function useSpaceGridLayout<Column extends string>(
  columnLayout: DataGridLayout<Column> | undefined,
  saveColumns: (next: DataGridLayout<Column>) => Promise<SpaceActionResult>,
) {
  const savedColumns = useRef(columnLayout);
  const writes = useRef(Promise.resolve());
  return dataGridLayoutProps(columnLayout, (update) => {
    writes.current = writes.current.then(async () => {
      const next = update(savedColumns.current);
      if ((await saveColumns(next)).ok) savedColumns.current = next;
    });
    return writes.current;
  });
}
type Editor = ReturnType<typeof useSpaceManagementEditor>;
type Guard = ReturnType<typeof useManagementDraftGuard>;
const leaveWithoutDraft: Guard['leave'] = (destination) => destination.proceed(false);

/** Keep a layout change visible until its save and the matching page model have arrived. */
export function useSpaceManagementLayoutValue<Key extends keyof SpaceManagementLayout>(
  { manager, revision, saveLayout }: Editor,
  key: Key,
) {
  type Save = { value: SpaceManagementLayout[Key]; viewRevision?: number };
  const [requested, setRequested] = useState<Save>();
  const value =
    requested && (requested.viewRevision === undefined || revision < requested.viewRevision)
      ? requested.value
      : manager.layout[key];
  const save = async (next: SpaceManagementLayout[Key]) => {
    const request: Save = { value: next };
    setRequested(request);
    const result = await saveLayout({ [key]: next }, { [key]: value });
    setRequested((current) => {
      if (current !== request) return current;
      return result.ok && result.viewRevision !== undefined
        ? { ...request, viewRevision: result.viewRevision }
        : undefined;
    });
    return result;
  };
  return [value, save] as const;
}

export function useSpaceManagementPaneWidth(
  editor: Editor,
  key: 'leftWidth' | 'rightWidth' | 'valuesColumnWidth' | 'associationsColumnWidth',
  fallback: number,
): Pick<PagePaneSlot, 'width' | 'onWidth' | 'onResizing'> {
  const [saved, save] = useSpaceManagementLayoutValue(editor, key);
  return usePagePaneWidth(saved ?? fallback, (width) => void save(width));
}

export function SpaceManagementList<
  Row extends { id: string; name: string; icon?: IconName },
  Column extends string,
>({
  editor,
  guard,
  rows,
  matches,
  current,
  creating = false,
  onSelect,
  add: addAction,
  rowActions,
  searchLabel,
  empty,
  columns,
  labels,
  columnLayout,
  saveColumns,
  renderCell,
  rightTitle,
  initialRightWidth = 330,
  additionalRight,
  children,
  modal,
  focusEditor = false,
}: {
  editor: Editor;
  guard?: Guard;
  rows: Row[];
  matches(row: Row, query: string): boolean;
  current?: Row;
  creating?: boolean;
  onSelect(id: string): void;
  add?: { label: string; run(): void };
  rowActions?(row: Row, openEditor: (open: (saved: boolean) => void) => void): ContextMenuItem[];
  searchLabel: string;
  empty: string;
  columns: DataGridProps<Column>['columns'];
  labels: Record<Column, string>;
  columnLayout?: DataGridLayout<Column>;
  saveColumns(next: DataGridLayout<Column>): Promise<SpaceActionResult>;
  renderCell(row: Row, column: Column): ReactNode;
  rightTitle?: string;
  initialRightWidth?: number;
  additionalRight?: (PagePaneSlot & { id: string })[];
  children?: ReactNode;
  modal?: ReactNode;
  focusEditor?: boolean;
}) {
  const { t } = useHostTranslation();
  const { manager, visit, change, headerActions, busy, query, saveLayout } = editor;
  const { layout, target } = manager;
  const leave = guard?.leave ?? leaveWithoutDraft;
  const section = t(spaceManagementSectionLabels[target.section]);
  const panes = useRef<HTMLDivElement>(null);
  const visible = rows.filter((row) => matches(row, query));
  const display = useManagementDisplay(
    true,
    { compact: layout.compact },
    (patch) => void saveLayout(patch),
  );
  const leftPane = useSpaceManagementPaneWidth(editor, 'leftWidth', 195);
  const rightPane = useSpaceManagementPaneWidth(editor, 'rightWidth', initialRightWidth);
  const gridLayout = useSpaceGridLayout(columnLayout, saveColumns);
  const seenLeave = useRef<string>(undefined);
  useEffect(() => {
    const request = manager.leaveRequest;
    if (!request || seenLeave.current === request || busy || guard?.pending || modal) return;
    seenLeave.current = request;
    leave({
      proceed: () => editor.answerLeave(request, true),
      stay: () => editor.answerLeave(request, false),
    });
  }, [manager.leaveRequest, busy, guard?.pending, leave, editor, modal]);
  const focusFirstField = () =>
    panes.current
      ?.querySelector<HTMLElement>('[data-page-pane="right"] input:not([readonly])')
      ?.focus();
  const openEditor = (open: (saved: boolean) => void) =>
    leave({
      proceed: (saved) => {
        open(saved);
        requestAnimationFrame(focusFirstField);
      },
    });
  const add = addAction && {
    label: addAction.label,
    icon: 'list-plus' as const,
    run: () => openEditor(addAction.run),
  };
  const list = useManagementList({
    rows: visible,
    selected: creating ? undefined : current?.id,
    busy,
    filtered: !!query,
    contextMenu: rowActions && {
      title: section,
      items: (row) => [
        ...(add ? [add] : []),
        ...(row ? rowActions(row, openEditor) : []),
      ],
    },
    suspended: guard?.pending || !!modal,
    select: (row) => {
      if (!busy && (creating || current?.id !== row.id))
        leave({ proceed: () => onSelect(row.id) });
    },
    saveOrder: async (order, expected) =>
      !!(
        await editor.mutate({
          command: orderCommands[target.section],
          order,
          expected: [...expected],
        })
      )?.ok,
  });
  const scroll = useCenterListScroll(
    target.section,
    list.viewport.ref,
    query,
    list.grid.rowKeys,
    visit.scroll,
  );
  useLayoutEffect(() => {
    void change({ command: 'management-ready' });
    const id = current?.id;
    if (id && id !== layout[selectionKeys[target.section]])
      void editor.saveSelected(id);
    if (focusEditor && creating) {
      focusFirstField();
      return;
    }
    const node = list.viewport.ref.current;
    const row =
      id && node?.querySelector<HTMLElement>('[data-management-row="' + CSS.escape(id) + '"]');
    if (row) {
      row.focus({ preventScroll: true });
      if (!visit.scroll.size) row.scrollIntoView({ block: 'nearest' });
    } else node?.focus({ preventScroll: true });
  }, []);
  const search = (value: string) => {
    const update = () => editor.setQuery(value);
    if (current && !creating && !matches(current, value)) leave({ proceed: update });
    else update();
  };
  return (
    <>
      {headerActions && add &&
        createPortal(
          <ActionButton appearance="filled" disabled={busy} onClick={add.run}>
            <span aria-hidden="true">＋</span>
            {add.label}
          </ActionButton>,
          headerActions,
        )}
      <ManagementListPage
        element={panes}
        list={list}
        left={{
          open: true,
          closable: false,
          title: t('space.management.section'),
          minWidth: 130,
          widthLabel: t('pagePanels.leftWidth'),
          ...leftPane,
          children: (
            <TreeView
              label={t('space.management.section')}
              selectedId={target.section}
              items={spaceManagementSections.map((id) => ({
                id,
                label: t(spaceManagementSectionLabels[id]),
              }))}
              onSelect={(section) => {
                if (
                  !busy &&
                  !guard?.pending &&
                  !modal &&
                  section !== target.section &&
                  validSpaceManagementSection(section)
                )
                  void change({ command: 'management-section', section });
              }}
              onExpandedChange={() => {}}
              expansionLabel={(node) => node.label}
            />
          ),
        }}
        additionalRight={additionalRight}
        right={{
          open: rightTitle !== undefined,
          title: rightTitle ?? '',
          showHeader: false,
          closable: false,
          minWidth: 210,
          widthLabel: t('pagePanels.rightWidth'),
          ...rightPane,
          children,
        }}
        toolbar={
          <ManagementFilterBar
            management={{ active: true, display }}
            pageKey="space-management"
            visible={visible.length}
            total={rows.length}
            search={{ value: query, onSearch: search, label: searchLabel, disabled: busy }}
            onClear={() => search('')}
          />
        }
        grid={{
          label: section,
          className: 'management-catalog-grid',
          columns,
          ...gridLayout,
          ...scroll,
          estimatedRowHeight: display.compact ? 31 : undefined,
          empty,
          cellProps: (_, id) => ({
            className: 'management-catalog-cell',
            'data-label': labels[id],
          }),
          renderCell: (index, column) => {
            const row = visible[index];
            return column === 'name' ? (
              <span className="space-management-name">
                {list.handle(row)}
                {row.icon && <Icon name={row.icon} size={16} />}
                {row.name}
              </span>
            ) : (
              renderCell(row, column)
            );
          },
        }}
      />
      {editor.error && (
        <p role="alert" className="space-management-error">
          {editor.error}
        </p>
      )}
      {modal}
      {guard?.dialog}
    </>
  );
}
