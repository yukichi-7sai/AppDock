import { Icon } from '../Icon';
import { DataGrid } from '../ui/data-grid/DataGrid';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  defaultSpaceColumnWidths,
  minimumSpaceColumnWidths,
  orderedSpaceDetailsColumns,
  spaceDetailsMedia,
  spaceDetailsNeededForSort,
  spaceFileExtension,
  spaceSortMedia,
  type SpaceDetailsColumn,
  type SpaceViewState,
} from '../../shared/space';
import type { GalleryModel } from '../../shared/image-gallery';
import { fileSize } from '../../shared/file-metadata';
import { useHostTranslation } from '../HostTranslation';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import type { ItemActivationModifiers } from '../ui/item-navigation/ItemNavigation';
import { mountGalleryInteractions } from '../ui/image-gallery/interactions';
import {
  spaceContainingFolder,
  spaceDimensions,
  spaceDuration,
  spaceFrameRate,
  spaceModifiedDate,
  spaceSampleRate,
  spaceRelativeKey,
  spaceParent,
  type SpaceEntry,
} from './space-presentation';
import './space-details.css';

const heading = '@details-heading';
const isInformationCell = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('td[data-column]');
function fitSpaceColumns(
  columns: SpaceDetailsColumn[],
  widths: number[],
  viewport: number,
  manual: boolean[],
) {
  const requested = widths.reduce((sum, width) => sum + width, 0);
  const extra = Math.max(0, viewport - requested);
  if (!extra) return widths;
  const automatic = columns.map((id, index) => !manual[index] && id !== 'modified');
  const name = widths[0];
  const modified = widths[columns.indexOf('modified')] ?? 0;
  const otherWidth = widths.reduce(
    (sum, width, index) => sum + (index !== 0 && automatic[index] ? width : 0),
    0,
  );
  const nameShare = automatic[0] ? (name + modified) / (name + modified + otherWidth) : 0;
  const nameExtra = extra * nameShare;
  const otherScale = otherWidth ? 1 + (extra - nameExtra) / otherWidth : 1;
  return widths.map((width, index) =>
    index === 0 ? name + nameExtra : automatic[index] ? width * otherScale : width,
  );
}
type Row = { id: string; entry?: SpaceEntry };
type View = Omit<SpaceViewState, 'folder' | 'expanded'>;
export interface SpaceDetailsNavigation {
  focusItem(key: string, scroll?: boolean): void;
  setActiveItem(key: string): void;
}
export interface SpaceDetailsViewProps {
  fileIcon(entry?: SpaceEntry): import('../Icon').IconName;
  navigationRef: RefObject<SpaceDetailsNavigation | null>;
  entries: SpaceEntry[];
  selected: string[];
  cut: string[];
  dropHover?: string;
  parent: boolean;
  folder: string;
  view: View;
  sortDescription: string;
  showLocation: boolean;
  rowHeight: number;
  scroll: RefObject<HTMLDivElement | null>;
  columnFitContainer?: RefObject<HTMLDivElement | null>;
  page: RefObject<HTMLElement | null>;
  suspended: boolean;
  holdOrder: boolean;
  empty: string;
  filtering: boolean;
  initialFocus: { key?: string; column: SpaceDetailsColumn };
  onFocus(key: string, column: SpaceDetailsColumn): void;
  onSelect(keys: string[]): void;
  onBackgroundClick(focusedId?: string): void;
  onClick(key: string, modifiers: ItemActivationModifiers, order?: string[]): void;
  onOpen(key: string): void;
  onContext(key: string, event: MouseEvent | KeyboardEvent, opener: HTMLElement): void;
  onDrag(key: string, button: 1 | 2): void;
  onView(patch: Partial<View>): void;
  onColumnWidth(column: SpaceDetailsColumn, width?: number): Promise<unknown>;
  onResetColumnWidths(): void;
  onForceStackedChange(forceStacked: boolean): Promise<unknown>;
  onColumnVisibility(column: SpaceDetailsColumn, visible: boolean): void;
  onColumnMove(column: SpaceDetailsColumn, before?: SpaceDetailsColumn): Promise<boolean>;
  onMetadata(entries: SpaceEntry[]): Promise<unknown>;
  onLayout(): void;
}

/** A row-selection grid on native table layout; shared navigation owns focus and selection gestures. */
export function SpaceDetailsView(props: SpaceDetailsViewProps) {
  const { t, language } = useHostTranslation();
  const current = useRef(props);
  current.current = props;
  const table = useRef<HTMLTableElement>(null);
  const orderedColumns = useMemo(
    () => orderedSpaceDetailsColumns(props.view),
    [props.view.detailsColumnOrder],
  );
  const hiddenColumns = useMemo(
    () => new Set(props.view.hiddenDetailsColumns),
    [props.view.hiddenDetailsColumns],
  );
  const visibleColumns = useMemo(
    () => orderedColumns.filter((id) => !hiddenColumns.has(id)),
    [orderedColumns, hiddenColumns],
  );
  const [activeColumn, setActiveColumn] = useState(props.initialFocus.column);
  const column = Math.max(0, visibleColumns.indexOf(activeColumn));
  const columnRef = useRef(column);
  columnRef.current = column;
  const chooseColumn = (index: number) => {
    columnRef.current = index;
    setActiveColumn(visibleColumns[index] ?? 'name');
  };
  const [retained, setRetained] = useState<string | undefined>(props.initialFocus.key);
  const [holding, setHolding] = useState(false);
  const held = useRef(props.entries);
  if (!holding && !props.suspended && !props.holdOrder) held.current = props.entries;
  const entries = held.current;
  const rows = useMemo<Row[]>(
    () => [
      ...(props.parent ? [{ id: '..' }] : []),
      ...entries.map((entry) => ({ id: entry.key, entry })),
    ],
    [entries, props.parent],
  );
  const rowKeys = useMemo(() => rows.map((row) => row.id), [rows]);
  const { rowHeight } = props;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const entryKeys = useMemo(() => entries.map((entry) => entry.key), [entries]);
  const clickRow = (key: string, modifiers: ItemActivationModifiers) =>
    current.current.onClick(key, modifiers, entryKeys);
  const selected = useMemo(() => new Set(props.selected), [props.selected]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const byKey = useMemo(
    () => new Map(props.entries.map((entry) => [entry.key, entry])),
    [props.entries],
  );
  const stacked = props.view.detailsForceStacked === true;
  const navigationRows = useMemo(
    () => (stacked ? rows : [{ id: heading }, ...rows]),
    [rows, stacked],
  );
  const bodyViewport = () => {
    const scroller = current.current.scroll.current!;
    const rect = scroller.getBoundingClientRect();
    const header = table.current?.parentElement?.querySelector('.data-grid-stacked-filters, thead');
    return {
      left: rect.left + scroller.clientLeft,
      right: rect.left + scroller.clientLeft + scroller.clientWidth,
      top: rect.top + (header?.getBoundingClientRect().height ?? 0),
      bottom: rect.top + scroller.clientTop + scroller.clientHeight,
    };
  };
  const navigation = useItemNavigation<Row>({
    items: navigationRows,
    filterMatch: props.filtering ? (row) => !!row.entry : undefined,
    selectedId: rows.some((row) => row.id === props.initialFocus.key)
      ? props.initialFocus.key
      : (props.selected[0] ?? rows[0]?.id ?? (stacked ? undefined : heading)),
    suspended: props.suspended,
    ensureRendered: (row) => setRetained(row.id),
    focusTarget: (row, element) =>
      element.querySelector<HTMLElement>(
        row.id === heading
          ? `[data-column="${columnRef.current}"] button`
          : `[data-column="${columnRef.current}"]`,
      ) ?? element,
    viewport: bodyViewport,
    reveal: (_row, element) => {
      const scroller = current.current.scroll.current!;
      const cell =
        element.querySelector<HTMLElement>(`[data-column="${columnRef.current}"]`) ?? element;
      const bounds = bodyViewport(),
        rect = cell.getBoundingClientRect();
      if (element.closest('tbody')) {
        if (rect.top < bounds.top) scroller.scrollTop -= bounds.top - rect.top;
        else if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom;
      }
      const frozen = table.current?.hasAttribute('data-frozen-first');
      if (!stacked && (!frozen || columnRef.current > 0)) {
        const pinnedWidth = frozen
          ? element.querySelector('[data-column="0"]')?.getBoundingClientRect().width
          : 0;
        const left = bounds.left + (pinnedWidth ?? 0);
        if (rect.left < left || rect.width > bounds.right - left)
          scroller.scrollLeft += rect.left - left;
        else if (rect.right > bounds.right) scroller.scrollLeft += rect.right - bounds.right;
      }
    },
    pageTarget: (row, direction) => {
      const index = rows.findIndex((item) => item.id === row.id);
      const bounds = bodyViewport();
      const step = Math.max(1, Math.floor((bounds.bottom - bounds.top) / rowHeight) - 1);
      return rows[Math.max(0, Math.min(rows.length - 1, index + direction * step))]?.id;
    },
    onNavigate: (row, modifiers) => {
      if (row.id !== heading) clickRow(row.id, modifiers);
    },
    onActivate: (row, modifiers) => {
      if (row.id === heading) return;
      if (row.id === '..' || current.current.selected.includes(row.id))
        current.current.onOpen(row.id);
      else clickRow(row.id, modifiers);
    },
    onPointerSelect: (row, event) => {
      if (row.id !== heading) clickRow(row.id, event);
    },
    deferPointerSelection: (row, event) =>
      row.id === heading ||
      isInformationCell(event.target) ||
      (current.current.selected.includes(row.id) &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.metaKey),
  });
  useImperativeHandle(
    props.navigationRef,
    () => ({ focusItem: navigation.focusItem, setActiveItem: navigation.setActiveItem }),
    [navigation.focusItem, navigation.setActiveItem],
  );
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  const sort = (id: SpaceDetailsColumn) => {
    const { view, onView, suspended } = current.current;
    if (!suspended)
      onView({
        sort: id,
        direction: view.sort === id && view.direction === 'ascending' ? 'descending' : 'ascending',
      });
  };
  const pendingMetadata = useRef(new Set<string>());
  const requestMetadata = () => {
    const visible = new Set(
      [...(table.current?.querySelectorAll<HTMLElement>('[data-image-id]') ?? [])].map(
        (row) => row.dataset.imageId,
      ),
    );
    const requested = [...visible].flatMap((key) => {
      const entry = key && byKey.get(key);
      return entry &&
        entry.details?.state === 'unrequested' &&
        !pendingMetadata.current.has(entry.key + entry.generation)
        ? [entry]
        : [];
    });
    if (!requested.length) return;
    requested.forEach((entry) => pendingMetadata.current.add(entry.key + entry.generation));
    void current.current.onMetadata(requested).finally(() => {
      requested.forEach((entry) => pendingMetadata.current.delete(entry.key + entry.generation));
    });
  };
  useLayoutEffect(() => {
    requestMetadata();
    props.onLayout();
  });
  useEffect(() => {
    const element = navigation.rootProps.ref.current!,
      scroller = props.scroll.current!;
    const model = (): GalleryModel => ({
      items: [...element.querySelectorAll<HTMLElement>('[data-image-id]')].map((node) => {
        const id = node.dataset.imageId!;
        return {
          id,
          assetId: id,
          title: id,
          detail: '',
          labels: [],
          state: 'ready',
          actions: [],
          selected: selectedRef.current.has(id),
          selectable: id !== '..',
        };
      }),
      cardWidth: 160,
      view: 'list',
      fit: 'contain',
      selection: 'multiple',
      empty: '',
    });
    const interactions = mountGalleryInteractions(
      element,
      scroller,
      model,
      {
        root: scroller,
        marqueeScrollArea: props.page.current!,
        enabled: () => !current.current.suspended && !element.closest('[inert]'),
        viewport: bodyViewport,
        marqueeFromItem: isInformationCell,
        canReorder: () => false,
        beginDrag: async () => {
          throw Error('Native transfer required');
        },
        nativeDrag: (id, button) => current.current.onDrag(id, button),
        drop: () => {},
        reorder: () => {},
        more: () => {},
        targets: () => [],
        focusedId: () => navigationRef.current.commandItem()?.id ?? current.current.initialFocus.key,
        clickBackground: (id) => current.current.onBackgroundClick(id),
        selectRange: (ids, additive) =>
          current.current.onSelect([
            ...new Set([...(additive ? current.current.selected : []), ...ids]),
          ]),
        scrollTargets: () => [scroller],
        horizontalScroll: () => scroller,
        rangeItems: (bounds) => {
          const body = table.current!.tBodies[0].getBoundingClientRect();
          const viewport = bodyViewport();
          if (bounds.right <= viewport.left || bounds.left >= viewport.right) return [];
          const height = current.current.rowHeight;
          const first = Math.max(0, Math.floor((bounds.top - body.top) / height));
          const end = Math.min(
            rowsRef.current.length,
            Math.ceil((bounds.bottom - body.top) / height),
          );
          return rowsRef.current
            .slice(first, end)
            .filter((row) => row.entry)
            .map((row) => row.id);
        },
      },
      () => navigationRef.current.focusBackground(),
    );
    const release = () => setHolding(false);
    const hold = (event: PointerEvent) => {
      if (!current.current.suspended && event.button === 0) setHolding(true);
    };
    scroller.addEventListener('pointerdown', hold, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', release);
    return () => {
      interactions.dispose();
      setHolding(false);
      scroller.removeEventListener('pointerdown', hold, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('blur', release);
    };
  }, [props.scroll, props.page]);
  const contents = (entry: SpaceEntry | undefined, column: SpaceDetailsColumn) => {
    if (!entry) return column === 'name' ? '../' : '—';
    const details = entry.details;
    switch (column) {
      case 'name':
        return entry.name;
      case 'size':
        return entry.directory ? '—' : fileSize(entry.bytes);
      case 'modified':
        return spaceModifiedDate(entry.modified);
      case 'type':
        return entry.directory
          ? t('space.folder')
          : spaceFileExtension(entry.name)
            ? t('space.type.extension', {
                extension: spaceFileExtension(entry.name).toLocaleUpperCase(),
              })
            : t('space.type.file');
      case 'duration': {
        const media = spaceDetailsMedia(entry);
        if (media !== 'sound' && media !== 'video') return '—';
        if (details?.state === 'ready' && details.duration !== undefined)
          return spaceDuration(details.duration);
        return details?.state === 'unavailable' || details?.state === 'ready'
          ? t('space.details.unavailable')
          : '…';
      }
      case 'dimensions': {
        const media = spaceDetailsMedia(entry);
        if (media !== 'image' && media !== 'video') return '—';
        if (details?.state === 'ready') {
          if (details.dimensionsNotApplicable) return '—';
          if (details.width && details.height)
            return spaceDimensions(details.width, details.height);
        }
        return details?.state === 'unavailable' || details?.state === 'ready'
          ? t('space.details.unavailable')
          : '…';
      }
      case 'videoCodec':
      case 'audioCodec':
        return details?.state === 'ready' ? (details[column] ?? '') : '';
      case 'frameRate':
        return details?.state === 'ready' && details.frameRate
          ? spaceFrameRate(details.frameRate, language)
          : '';
      case 'sampleRate':
        return details?.state === 'ready' && details.sampleRate
          ? spaceSampleRate(details.sampleRate, language)
          : '';
    }
  };
  const sortMedia = spaceSortMedia(props.view);
  const pendingSort =
    sortMedia.video &&
    props.entries.some(
      (entry) =>
        spaceDetailsNeededForSort(entry, sortMedia) &&
        ['unrequested', 'loading'].includes(entry.details?.state ?? 'unrequested'),
    );
  return (
    <div
      {...navigation.rootProps}
      className="space-details-navigation"
      onFocusCapture={(event) => {
        navigation.rootProps.onFocusCapture(event);
        const cell = (event.target as Element).closest<HTMLElement>('[data-column]');
        const id = cell?.closest<HTMLElement>('[data-image-id]')?.dataset.imageId;
        if (cell) chooseColumn(Number(cell.dataset.column));
        if (id && cell) props.onFocus(id, visibleColumns[Number(cell.dataset.column)] ?? 'name');
      }}
      onPointerDownCapture={(event) => {
        navigation.rootProps.onPointerDownCapture(event);
      }}
      onMouseDownCapture={(event) => {
        const cell = (event.target as Element).closest<HTMLElement>('[data-column]');
        if (cell) chooseColumn(Number(cell.dataset.column));
      }}
      onKeyDown={(event) => {
        if (
          props.suspended ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        const cell = (event.target as Element).closest<HTMLElement>('[data-column]');
        if (!cell) {
          if (event.target === event.currentTarget) navigation.rootProps.onKeyDown(event);
          return;
        }
        if ((event.target as Element).closest('[role="separator"]')) return;
        const id = navigation.commandItem()?.id ?? navigation.activeId;
        if (event.altKey || event.metaKey) return;
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          chooseColumn(
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? visibleColumns.length - 1
                : Math.max(
                    0,
                    Math.min(
                      visibleColumns.length - 1,
                      column + (event.key === 'ArrowRight' ? 1 : -1),
                    ),
                  ),
          );
          const destination =
            event.ctrlKey && (event.key === 'Home' || event.key === 'End')
              ? (event.key === 'Home' ? rows[0] : rows.at(-1))?.id
              : id;
          if (destination) {
            navigation.focusItem(destination);
            if (event.ctrlKey && event.shiftKey && destination !== heading)
              clickRow(destination, event);
          }
          return;
        }
        if (id === heading && ['Enter', ' '].includes(event.key)) return;
        navigation.rootProps.onKeyDown(event);
      }}
    >
      <DataGrid
        tableRef={table}
        viewport={props.scroll}
        columnFitContainer={props.columnFitContainer}
        className="space-details"
        style={{ '--space-detail-row-height': `${rowHeight}px` } as React.CSSProperties}
        label={t('space.files')}
        multiple
        lockFirstColumnPosition
        freezeFirstWithin={0.65}
        disabled={props.suspended}
        columns={orderedColumns.map((id) => ({
          id,
          label: t(`space.sort.${id}`),
          width: defaultSpaceColumnWidths[id],
          minWidth: minimumSpaceColumnWidths[id],
          maxWidth: id === 'modified' ? defaultSpaceColumnWidths.modified : undefined,
          rowHeader: id === 'name',
          onSort: () => sort(id),
        }))}
        fitColumns={(widths, viewport, manual) =>
          fitSpaceColumns(visibleColumns, widths, viewport, manual)
        }
        widths={props.view.detailsColumnWidths}
        onResize={props.onColumnWidth}
        columnOptions={{
          hiddenColumns: props.view.hiddenDetailsColumns,
          forceStacked: stacked,
          onForceStackedChange: props.onForceStackedChange,
          onVisibilityChange: props.onColumnVisibility,
          onResetWidth: (id) => props.onColumnWidth(id),
          onResetAllWidths: props.onResetColumnWidths,
          showHeaderButton: false,
        }}
        onMoveColumn={props.onColumnMove}
        sort={{
          id: props.view.sort,
          direction: props.view.direction,
          description: props.sortDescription,
          pending: pendingSort ? t('space.details.loading') : undefined,
        }}
        headerRowProps={{ ...navigation.itemProps(heading), tabIndex: -1 }}
        activeHeaderColumn={navigation.activeId === heading ? column : undefined}
        rowKeys={rowKeys}
        preserveScrollOffset
        retainedKey={retained}
        estimatedRowHeight={rowHeight}
        layoutKey={stacked ? -rowHeight : rowHeight}
        onViewportChange={() => {
          requestMetadata();
          current.current.onLayout();
        }}
        empty={props.empty}
        rowProps={(index) => {
          const row = rows[index];
          return {
            ...navigation.itemProps(row.id),
            tabIndex: -1,
            'data-image-id': row.id,
            'aria-selected': row.entry ? selected.has(row.id) : undefined,
            className: selected.has(row.id) ? 'ad-gallery-selected' : '',
            'data-space-cut': props.cut.includes(row.id),
            onDoubleClick(event) {
              if (!props.suspended && event.button === 0) props.onOpen(row.id);
            },
            onContextMenu(event) {
              event.preventDefault();
              event.stopPropagation();
              if (!props.suspended)
                props.onContext(
                  row.id,
                  event.nativeEvent,
                  (event.target as Element).closest<HTMLElement>('[data-column]') ??
                    event.currentTarget,
                );
            },
          };
        }}
        cellProps={(index, id, col) => {
          const row = rows[index];
          return {
            'data-space-name': col === 0 ? '' : undefined,
            'data-space-drop':
              col === 0 &&
              props.dropHover === (row.id === '..' ? spaceParent(props.folder) : row.id),
            tabIndex: navigation.activeId === row.id && column === col ? 0 : -1,
            title:
              id === 'name' && row.entry
                ? spaceRelativeKey(row.entry.key)
                : String(contents(row.entry, id)),
          };
        }}
        renderCell={(index, id) => {
          const entry = rows[index].entry;
          if (id !== 'name') return contents(entry, id);
          return (
            <div className="space-details-name">
              <Icon name={props.fileIcon(entry)} />
              <span>
                <span>{contents(entry, id)}</span>
                {props.showLocation && (
                  <small>
                    {entry
                      ? spaceContainingFolder(entry.key, props.folder)
                      : t('space.parentFolder')}
                  </small>
                )}
              </span>
            </div>
          );
        }}
      />
    </div>
  );
}
