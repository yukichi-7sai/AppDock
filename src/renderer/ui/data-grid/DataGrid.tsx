import {
  startTransition,
  useEffect,
  useId,
  useLayoutEffect,
  useOptimistic,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useHostTranslation } from '../../HostTranslation';
import { Icon } from '../../Icon';
import { VirtualTableBody } from '../../settings-ui/VirtualTableBody';
import type { VirtualRowsProps } from '../../settings-ui/VirtualRows';
import { ContextMenu, type ContextMenuItem } from '../context-menu/ContextMenu';
import { DataGridFilterButton, type DataGridFilter } from './DataGridFilterButton';
import { useColumnDrag } from './useColumnDrag';
import './data-grid.css';

export type { DataGridFilter } from './DataGridFilterButton';

export interface DataGridColumn<Id extends string> {
  id: Id;
  label: string;
  width: number;
  minWidth: number;
  /** Reserve this much space for an unsized column when the viewport allows it. */
  preferredMinWidth?: number;
  maxWidth?: number;
  /** Share of surplus width while the column has no manual preference. */
  grow?: number;
  rowHeader?: boolean;
  /** Keep a column visible when it identifies a row without serving as a row header. */
  hideable?: false;
  onSort?(): void;
  filters?: readonly DataGridFilter[];
}

export interface DataGridColumnOptions<Id extends string> {
  hiddenColumns?: readonly Id[];
  forceStacked?: boolean;
  onForceStackedChange?(forceStacked: boolean): void | Promise<unknown>;
  onVisibilityChange(id: Id, visible: boolean): void;
  onResetWidth(id: Id): void | Promise<unknown>;
  onResetAllWidths(ids: readonly Id[]): void | Promise<unknown>;
  /** Use an existing header interaction without adding the menu button to the first column. */
  showHeaderButton?: false;
}

type RowProps = ComponentPropsWithRef<'tr'>;
type CellProps = ComponentPropsWithRef<'td'>;
type GridRows = Pick<
  VirtualRowsProps,
  | 'retainedKey'
  | 'initialAnchor'
  | 'preserveScrollOffset'
  | 'layoutKey'
  | 'onEndReached'
  | 'onViewportChange'
  | 'estimatedRowHeight'
>;

export interface DataGridProps<Id extends string> extends GridRows {
  label: string;
  columns: readonly DataGridColumn<Id>[];
  widths?: Partial<Record<Id, number>>;
  onResize(id: Id, width: number): void | Promise<unknown>;
  columnOptions?: DataGridColumnOptions<Id>;
  onMoveColumn?(id: Id, before?: Id): Promise<boolean>;
  viewport: RefObject<HTMLElement | null>;
  /** Container whose width is available for fitting columns before the viewport is split. */
  columnFitContainer?: RefObject<HTMLElement | null>;
  tableRef?: RefObject<HTMLTableElement | null>;
  fitColumns?(preferred: number[], viewport: number, manual: boolean[]): number[];
  sort?: { id: Id; direction: 'ascending' | 'descending'; description: string; pending?: string };
  headerRowProps?: RowProps;
  headerClassName?: string;
  activeHeaderColumn?: number;
  onReturnToRow?(): void;
  rowKeys: readonly string[];
  rowCount?: number;
  rowProps(index: number): RowProps;
  cellProps?(index: number, column: Id, columnIndex: number): CellProps;
  renderCell(index: number, column: Id): ReactNode;
  empty?: ReactNode;
  className?: string;
  style?: CSSProperties;
  lockFirstColumnPosition?: boolean;
  /** Pin the first column horizontally only while it fits within this fraction of the viewport. */
  freezeFirstWithin?: number;
  /** 'auto' uses the default widths. 'overflow' uses the fitted table width. */
  stacked?: boolean | 'auto' | 'overflow';
  multiple?: boolean;
  disabled?: boolean;
  busy?: boolean;
}

function clamp(column: DataGridColumn<string>, width: number) {
  return Math.max(column.minWidth, Math.min(column.maxWidth ?? Infinity, Math.round(width)));
}

/** Fit the displayed widths without changing the page's saved preferences. */
function fitFlexibleColumns(
  columns: readonly DataGridColumn<string>[],
  preferred: number[],
  manual: boolean[],
  viewport: number,
) {
  if (!viewport) return preferred;
  const sizes = columns.map((column) => column.minWidth);
  let room = Math.max(0, viewport - sizes.reduce((sum, size) => sum + size, 0));
  const indices = columns.map((_, index) => index);
  const automatic = indices.filter((index) => !manual[index]);
  function grantWidths(group: number[], target: readonly number[]) {
    const wanted = group.reduce((sum, index) => sum + target[index] - sizes[index], 0);
    if (!wanted) return;
    const granted = Math.min(wanted, room);
    for (const index of group) sizes[index] += (target[index] - sizes[index]) * (granted / wanted);
    room -= granted;
  }
  // Honor explicit widths, then reserve room for default labels before filling to preferred widths.
  grantWidths(
    indices.filter((index) => manual[index]),
    preferred,
  );
  grantWidths(
    automatic,
    columns.map((column, index) =>
      clamp(column, Math.min(preferred[index], column.preferredMinWidth ?? column.minWidth)),
    ),
  );
  grantWidths(automatic, preferred);
  if (room > 0) {
    // Keep explicit widths when possible and give descriptive columns the most space.
    const candidates = automatic.length ? automatic : indices;
    const flexible = candidates.filter((index) => columns[index].grow);
    const recipients = flexible.length ? flexible : candidates;
    const weight = recipients.reduce((sum, index) => sum + (columns[index].grow ?? 1), 0);
    for (const index of recipients) sizes[index] += (room * (columns[index].grow ?? 1)) / weight;
  }
  return sizes;
}

/** The page supplies row identity, cell content, selection and actions. */
export function DataGrid<Id extends string>(props: DataGridProps<Id>) {
  const { t } = useHostTranslation();
  const { columns: allColumns, columnOptions, widths, rowKeys, disabled, viewport } = props;
  const primary = allColumns.find((column) => column.rowHeader || column.hideable === false);
  const canHide = (column: DataGridColumn<Id>) =>
    !column.rowHeader && column.hideable !== false && column !== (primary ?? allColumns[0]);
  const hideable = columnOptions ? allColumns.filter(canHide) : [];
  const hidden = new Set(
    hideable.filter(({ id }) => columnOptions?.hiddenColumns?.includes(id)).map(({ id }) => id),
  );
  const columns = hidden.size ? allColumns.filter(({ id }) => !hidden.has(id)) : allColumns;
  const localTable = useRef<HTMLTableElement>(null);
  const header = useRef<HTMLTableSectionElement>(null);
  const stackedHeader = useRef<HTMLDivElement>(null);
  const table = props.tableRef ?? localTable;
  const tableId = useId();
  const menuId = useId();
  const optionsButton = useRef<HTMLButtonElement>(null);
  const layoutFocus = useRef<{ opener: HTMLElement; forceStacked: boolean }>(null);
  const [columnMenu, setColumnMenu] = useState<{
    id?: Id;
    opener: HTMLElement;
    point?: { x: number; y: number };
  }>();
  if (columnMenu && (!columnOptions || disabled)) setColumnMenu(undefined);
  const [{ visible: viewportWidth, fit: fitWidth }, setLayoutWidths] = useState({
    visible: 0,
    fit: 0,
  });
  const [draft, setDraft] = useState<{ id: Id; value: number }>();
  const [displayWidths, showWidth] = useOptimistic<
    DataGridProps<Id>['widths'],
    { id: Id; value?: number }
  >(widths, (current, { id, value }) => {
    const next: Partial<Record<Id, number>> = { ...current };
    if (value === undefined) delete next[id];
    else next[id] = value;
    return next;
  });
  const drag = useRef<{ id: Id; pointer: number; start: number; width: number; value: number }>(
    undefined,
  );
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const container = props.columnFitContainer?.current ?? element;
    const measure = () => {
      const visible = element.clientWidth;
      const fit = container.clientWidth;
      setLayoutWidths((previous) =>
        previous.visible === visible && previous.fit === fit ? previous : { visible, fit },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (container !== element) observer.observe(container);
    return () => observer.disconnect();
  }, [viewport, props.columnFitContainer]);
  const preferred = columns.map((column) =>
    clamp(
      column,
      draft?.id === column.id ? draft.value : (displayWidths?.[column.id] ?? column.width),
    ),
  );
  const manual = columns.map(
    (column) => displayWidths?.[column.id] !== undefined || draft?.id === column.id,
  );
  const sizes = props.fitColumns
    ? props.fitColumns(preferred, fitWidth, manual)
    : fitFlexibleColumns(columns, preferred, manual, fitWidth);
  const tableWidth = sizes.reduce((total, width) => total + width, 0);
  const forceStacked = columnOptions?.forceStacked === true;
  const automaticLayout =
    !forceStacked && (props.stacked === 'auto' || props.stacked === 'overflow');
  const stackingWidth =
    props.stacked === 'auto'
      ? columns.reduce((total, column) => total + column.width, 0)
      : Math.round(tableWidth);
  const stacked =
    forceStacked ||
    (automaticLayout ? viewportWidth > 0 && viewportWidth < stackingWidth : props.stacked === true);
  const supplementalFilters = (
    stacked ? allColumns : allColumns.filter(({ id }) => hidden.has(id))
  ).flatMap((column) => column.filters ?? []);
  const supplementalToolbar = !!stacked && (!!supplementalFilters.length || !!columnOptions);
  // A saved row offset is meaningful only after the grid has chosen its row layout.
  const awaitingAnchorLayout = !!props.initialAnchor && automaticLayout && !viewportWidth;
  const resizeBase = (index: number) => Math.round(sizes[index]);
  const commitWidth = (id: Id, value?: number) => {
    if (value === undefined && !columnOptions) return;
    const write = value === undefined ? columnOptions!.onResetWidth(id) : props.onResize(id, value);
    if (!write) return;
    startTransition(async () => {
      showWidth({ id, value });
      await write;
    });
  };
  const resetWidth = (id: Id) => {
    if (displayWidths?.[id] !== undefined) commitWidth(id);
  };
  const resizeHint = [t('dataGrid.resizeKeys'), columnOptions && t('dataGrid.resetColumnWidth')]
    .filter(Boolean)
    .join('。');

  const currentColumns = useRef(columns);
  currentColumns.current = columns;
  const firstMovable = props.lockFirstColumnPosition ? 1 : 0;
  const frozenFirst =
    !stacked &&
    props.freezeFirstWithin !== undefined &&
    sizes[0] <= viewportWidth * props.freezeFirstWithin;
  const movedColumn = useRef<{ id: Id; index: number; source: Element | null }>(undefined);
  const moveStatus = useRef<HTMLSpanElement>(null);
  const moveColumn = props.onMoveColumn;
  const moveFromHeading = async (id: Id, before?: Id) => {
    const pending = {
      id,
      index: columns.findIndex((column) => column.id === id),
      source: document.activeElement,
    };
    movedColumn.current = pending;
    try {
      if (await moveColumn?.(id, before)) return;
    } catch {
      // The caller owns reporting errors.
    }
    if (movedColumn.current === pending) movedColumn.current = undefined;
  };
  const reorder = useColumnDrag(
    header,
    viewport,
    columns,
    firstMovable,
    frozenFirst,
    moveColumn && !disabled && !stacked ? moveFromHeading : undefined,
  );
  useLayoutEffect(() => {
    const pending = movedColumn.current;
    if (!pending) return;
    const index = columns.findIndex((column) => column.id === pending.id);
    if (index === pending.index) return;
    movedColumn.current = undefined;
    if (index < 0) return;
    if (document.activeElement === pending.source || document.activeElement === document.body)
      header.current?.rows[0]?.cells[index]
        ?.querySelector<HTMLButtonElement>('button.data-grid-heading')
        ?.focus();
    if (moveStatus.current)
      moveStatus.current.textContent = t('dataGrid.columnMoved', {
        column: columns[index].label,
        position: String(index + 1),
      });
  }, [columns, t]);
  useLayoutEffect(() => {
    const element = table.current!;
    const command = (event: Event) => {
      const action = event as Event & { command: string; source: HTMLElement };
      if (action.command === '--sort' && !action.source.matches(':disabled')) {
        const index = action.source.closest<HTMLElement>('[data-column]')?.dataset.column;
        if (index !== undefined) currentColumns.current[Number(index)]?.onSort?.();
      }
    };
    element.addEventListener('command', command);
    return () => element.removeEventListener('command', command);
  }, [table]);

  const headingOpener = (cell: HTMLTableCellElement) =>
    cell.querySelector<HTMLElement>('button:not(:disabled):not([data-column-options-trigger])') ??
    (columnOptions ? cell : cell.querySelector<HTMLElement>('[role="separator"]'));
  const focusHeading = (index: number, preventScroll = false) => {
    const cell = header.current?.rows[0]?.cells[index];
    if (cell) headingOpener(cell)?.focus({ preventScroll });
  };
  useLayoutEffect(() => {
    const pending = layoutFocus.current;
    const layoutOpener = pending?.forceStacked === forceStacked ? pending.opener : undefined;
    if (layoutOpener) layoutFocus.current = null;
    const opener = columnMenu?.opener ?? layoutOpener;
    if (!opener || opener.checkVisibility({ visibilityProperty: true })) return;
    const { activeElement, body } = opener.ownerDocument;
    if (columnMenu) setColumnMenu(undefined);
    else if (activeElement !== opener && activeElement !== body) return;
    if (optionsButton.current) optionsButton.current.focus({ preventScroll: true });
    else focusHeading(0, true);
  });
  const toggleColumn = (id: Id) => {
    const visible = hidden.has(id);
    const from = columnMenu?.opener.closest<HTMLTableCellElement>('thead th');
    if (!visible && from?.dataset.columnId === id) {
      setColumnMenu(undefined);
      const index = from.cellIndex;
      focusHeading(index + 1 < columns.length ? index + 1 : index - 1, true);
    }
    columnOptions?.onVisibilityChange(id, visible);
  };
  const optionsLabel = t('dataGrid.columnMenu');
  const optionsTrigger = (id?: Id) => (
    <button
      ref={optionsButton}
      type="button"
      className="data-grid-filter-button"
      data-navigation-ignore=""
      data-column-options-trigger=""
      disabled={disabled}
      title={optionsLabel}
      aria-label={optionsLabel}
      aria-haspopup="menu"
      aria-expanded={!!columnMenu && columnMenu.opener === optionsButton.current}
      aria-controls={columnMenu && columnMenu.opener === optionsButton.current ? menuId : undefined}
      onPointerDown={(event) => {
        if (columnMenu?.opener === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => {
        const opener = event.currentTarget;
        if (columnMenu?.opener === opener) {
          setColumnMenu(undefined);
          opener.focus({ preventScroll: true });
        } else setColumnMenu({ id, opener });
      }}
      onKeyDown={(event) => {
        if (
          event.key !== 'ArrowDown' ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        setColumnMenu({ id, opener: event.currentTarget });
      }}
    >
      <Icon name="more" size={16} />
      {id === undefined && optionsLabel}
    </button>
  );
  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (
      disabled ||
      stacked ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    )
      return;
    const target = event.target as HTMLElement;
    if (target.closest('[role="menu"]')) return;
    const head = target.closest<HTMLTableCellElement>('thead th');
    if (event.key === 'Escape' && reorder.cancel()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (
      head &&
      columnOptions &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && event.key === 'F10')
        setColumnMenu({ id: columns[head.cellIndex].id, opener: target });
      return;
    }
    if (
      head &&
      moveColumn &&
      head.cellIndex >= firstMovable &&
      target.matches('button.data-grid-heading') &&
      !event.altKey &&
      event.ctrlKey &&
      !event.metaKey &&
      event.shiftKey &&
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    ) {
      event.preventDefault();
      event.stopPropagation();
      const index = head.cellIndex;
      const left = event.key === 'ArrowLeft';
      if (left ? index > firstMovable : index < columns.length - 1)
        void moveFromHeading(columns[index].id, columns[left ? index - 1 : index + 2]?.id);
      return;
    }
    if (head && event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const buttons = Array.from(
        head.querySelectorAll<HTMLButtonElement>(
          '.data-grid-heading-content > button:not(:disabled)',
        ),
      );
      const index = buttons.findIndex((button) => button === target);
      const next = index >= 0 && buttons[index + (event.shiftKey ? -1 : 1)];
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        next.focus();
      }
      return;
    }
    if (
      head &&
      event.altKey &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      (event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        (event.key === 'Backspace' && columnOptions))
    ) {
      const column = columns[head.cellIndex];
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Backspace') resetWidth(column.id);
      else
        commitWidth(
          column.id,
          clamp(column, resizeBase(head.cellIndex) + (event.key === 'ArrowRight' ? 16 : -16)),
        );
      return;
    }
    if (!props.onReturnToRow || event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (event.altKey && !head && event.key === 'ArrowUp') {
      focusHeading(0);
    } else if (event.altKey) {
      return;
    } else if (head && (event.key === 'ArrowDown' || event.key === 'Escape')) {
      props.onReturnToRow();
    } else if (head && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      focusHeading(
        Math.max(
          0,
          Math.min(columns.length - 1, head.cellIndex + (event.key === 'ArrowRight' ? 1 : -1)),
        ),
      );
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  const cancelResize = () => {
    drag.current = undefined;
    setDraft(undefined);
  };

  const cancelPointer = (event: { pointerId: number }) => {
    if (drag.current?.pointer === event.pointerId) cancelResize();
  };

  const grid = (
    <table
      ref={table}
      id={tableId}
      role="grid"
      className={['data-grid', props.className].filter(Boolean).join(' ')}
      style={{
        ...props.style,
        width: stacked ? '100%' : tableWidth,
      }}
      data-frozen-first={frozenFirst || undefined}
      data-stacked={stacked || undefined}
      data-column-dragging={reorder.dragging || undefined}
      aria-multiselectable={props.multiple ?? false}
      aria-busy={props.busy}
      aria-rowcount={props.rowCount ?? rowKeys.length + 1}
      aria-colcount={columns.length}
      aria-description={props.onReturnToRow && !stacked ? t('dataGrid.headerKeys') : undefined}
      aria-keyshortcuts={props.onReturnToRow && !stacked ? 'Alt+ArrowUp' : undefined}
      tabIndex={props.onReturnToRow && !rowKeys.length ? 0 : undefined}
      onKeyDown={onKeyDown}
      onKeyUp={
        columnOptions &&
        ((event) => {
          if (
            disabled ||
            stacked ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229 ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.key !== 'ContextMenu'
          )
            return;
          const target = event.target as HTMLElement;
          const head = target.closest<HTMLTableCellElement>('thead th');
          if (!head) return;
          event.preventDefault();
          event.stopPropagation();
          setColumnMenu({ id: columns[head.cellIndex].id, opener: target });
        })
      }
    >
      <caption className="data-grid-caption">{props.label}</caption>
      <colgroup>
        {columns.map((column, index) => (
          <col key={column.id} style={{ width: sizes[index] }} />
        ))}
      </colgroup>
      <thead ref={header} className={props.headerClassName}>
        <tr {...props.headerRowProps} aria-rowindex={1} data-navigation-ignore="">
          {columns.map((column, index) => {
            const sorted = props.sort?.id === column.id ? props.sort : undefined;
            const movable = !!moveColumn && !!column.onSort && !stacked && index >= firstMovable;
            const showOptions =
              columnOptions && columnOptions.showHeaderButton !== false && index === 0 && !stacked;
            const showHiddenFilters = !stacked && index === 0 && !!supplementalFilters.length;
            return (
              <th
                key={column.id}
                scope="col"
                data-column={index}
                data-column-id={column.id}
                data-column-drop={reorder.drop?.id === column.id ? reorder.drop.edge : undefined}
                aria-label={
                  column.filters?.length || showOptions || showHiddenFilters
                    ? column.label
                    : undefined
                }
                aria-sort={sorted?.direction}
                aria-busy={sorted?.pending ? true : undefined}
                tabIndex={columnOptions && !stacked ? -1 : undefined}
                onContextMenu={
                  columnOptions &&
                  ((event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const opener = headingOpener(event.currentTarget);
                    if (!disabled && !stacked && opener)
                      setColumnMenu({
                        id: column.id,
                        opener,
                        point: { x: event.clientX, y: event.clientY },
                      });
                  })
                }
              >
                <div
                  className="data-grid-heading-content"
                  data-filterable={column.filters?.length || showHiddenFilters ? true : undefined}
                  data-movable={movable || undefined}
                  data-column-options={showOptions || undefined}
                >
                  {column.onSort ? (
                    <button
                      {...(movable && !disabled ? reorder.headingProps(column.id) : undefined)}
                      type="button"
                      className="data-grid-heading"
                      {...{ commandfor: tableId, command: '--sort' }}
                      disabled={disabled}
                      title={sorted?.description ?? column.label}
                      tabIndex={props.activeHeaderColumn === index ? 0 : -1}
                      aria-keyshortcuts={
                        movable ? 'Control+Shift+ArrowLeft Control+Shift+ArrowRight' : undefined
                      }
                      aria-description={[
                        sorted?.description,
                        resizeHint,
                        movable && t('dataGrid.moveColumnKeys'),
                        sorted?.pending,
                      ]
                        .filter(Boolean)
                        .join('。')}
                    >
                      <span className="data-grid-heading-text">{column.label}</span>
                      <span className="data-grid-sort" aria-hidden="true">
                        <Icon name="sort-ascending" size={12} />
                      </span>
                      {sorted?.pending && <span aria-hidden="true">…</span>}
                    </button>
                  ) : (
                    <span className="data-grid-heading" title={column.label}>
                      <span className="data-grid-heading-text">{column.label}</span>
                    </span>
                  )}
                  {!stacked && !!column.filters?.length && (
                    <DataGridFilterButton
                      column={column.label}
                      filters={column.filters}
                      disabled={disabled}
                      tabIndex={props.onReturnToRow || props.headerRowProps ? -1 : undefined}
                    />
                  )}
                  {showHiddenFilters && (
                    <DataGridFilterButton
                      filters={supplementalFilters}
                      disabled={disabled}
                      compact
                    />
                  )}
                  {showOptions && optionsTrigger(column.id)}
                </div>
                <span
                  className="data-grid-resizer"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('dataGrid.columnWidth', { column: column.label })}
                  aria-description={resizeHint}
                  title={resizeHint}
                  aria-valuemin={column.minWidth}
                  aria-valuemax={column.maxWidth}
                  aria-valuenow={Math.round(resizeBase(index))}
                  tabIndex={-1}
                  data-resize-handle="true"
                  onPointerDown={(event) => {
                    if (disabled || event.button !== 0 || drag.current) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const width = resizeBase(index);
                    drag.current = {
                      id: column.id,
                      start: event.clientX,
                      width,
                      value: width,
                      pointer: event.pointerId,
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerMove={(event) => {
                    const active = drag.current;
                    if (!active || active.pointer !== event.pointerId || active.id !== column.id)
                      return;
                    active.value = clamp(column, active.width + event.clientX - active.start);
                    setDraft(
                      active.value === active.width
                        ? undefined
                        : { id: column.id, value: active.value },
                    );
                  }}
                  onPointerUp={(event) => {
                    const active = drag.current;
                    if (!active || active.pointer !== event.pointerId || active.id !== column.id)
                      return;
                    if (!disabled && !stacked && active.value !== active.width)
                      commitWidth(column.id, active.value);
                    cancelResize();
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }}
                  onPointerCancel={cancelPointer}
                  onLostPointerCapture={cancelPointer}
                  onDoubleClick={
                    columnOptions
                      ? (event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (!disabled && !stacked && !drag.current) resetWidth(column.id);
                        }
                      : undefined
                  }
                />
              </th>
            );
          })}
        </tr>
      </thead>
      {!awaitingAnchorLayout && (
        <VirtualTableBody
          scrollContainer={viewport}
          stickyHeader={supplementalToolbar ? stackedHeader : header}
          columns={columns.length}
          count={rowKeys.length}
          rowKeys={rowKeys}
          enabled
          tabNavigation={false}
          estimatedRowHeight={props.estimatedRowHeight}
          layoutKey={props.layoutKey ?? stacked}
          retainedKey={props.retainedKey}
          initialAnchor={props.initialAnchor}
          preserveScrollOffset={props.preserveScrollOffset}
          onViewportChange={props.onViewportChange}
          onEndReached={props.onEndReached}
          empty={
            props.empty && (
              <tr>
                <td className="data-grid-empty" colSpan={columns.length}>
                  {props.empty}
                </td>
              </tr>
            )
          }
        >
          {(index) => (
            <tr {...props.rowProps(index)} key={rowKeys[index]} role="row">
              {columns.map((column, col) => {
                const Cell = column.rowHeader ? 'th' : 'td';
                return (
                  <Cell
                    {...props.cellProps?.(index, column.id, col)}
                    key={column.id}
                    scope={column.rowHeader ? 'row' : undefined}
                    role={column.rowHeader ? 'rowheader' : 'gridcell'}
                    data-column={col}
                    data-column-id={column.id}
                    aria-description={stacked ? column.label : undefined}
                  >
                    {props.renderCell(index, column.id)}
                  </Cell>
                );
              })}
            </tr>
          )}
        </VirtualTableBody>
      )}
    </table>
  );
  const columnMenuItems: ContextMenuItem[] = [];
  if (columnMenu && columnOptions) {
    const id = columnMenu.id;
    if (!stacked) {
      if (id !== undefined)
        columnMenuItems.push({
          label: t('dataGrid.useAutomaticColumnWidth'),
          run: () => resetWidth(id),
        });
      columnMenuItems.push({
        label: t('dataGrid.useAutomaticColumnWidths'),
        run: () => void columnOptions.onResetAllWidths(allColumns.map((column) => column.id)),
      });
    }
    const onForceStackedChange = columnOptions.onForceStackedChange;
    if (onForceStackedChange)
      columnMenuItems.push({
        label: t('dataGrid.forceStacked'),
        checked: forceStacked,
        run: () => {
          layoutFocus.current = { opener: columnMenu.opener, forceStacked: !forceStacked };
          void onForceStackedChange(!forceStacked);
        },
      });
    columnMenuItems.push(
      ...hideable.map((column, index) => ({
        label: column.label,
        checked: !hidden.has(column.id),
        separator: index === 0,
        run: () => toggleColumn(column.id),
      })),
    );
  }
  return (
    <>
      {supplementalToolbar && (
        <div
          className="data-grid-stacked-filters"
          ref={stackedHeader}
          data-navigation-ignore=""
          onContextMenu={(event) => {
            const opener = optionsButton.current;
            if (!opener || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            if (!disabled) setColumnMenu({ opener, point: { x: event.clientX, y: event.clientY } });
          }}
        >
          {!!supplementalFilters.length && (
            <DataGridFilterButton filters={supplementalFilters} disabled={disabled} />
          )}
          {stacked && columnOptions && optionsTrigger()}
        </div>
      )}
      {grid}
      {columnMenu && columnOptions && !disabled && (
        <ContextMenu
          id={menuId}
          title={optionsLabel}
          opener={columnMenu.opener}
          point={columnMenu.point}
          close={() => setColumnMenu(undefined)}
          items={columnMenuItems}
        />
      )}
      {moveColumn && <span className="data-grid-caption" ref={moveStatus} role="status" />}
    </>
  );
}
