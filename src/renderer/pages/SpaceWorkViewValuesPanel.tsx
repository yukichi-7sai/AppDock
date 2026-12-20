import { useMemo, useState, type ReactNode } from 'react';
import type { HostTextKey, HostTranslator } from '../../shared/i18n';
import type { SectionBoundary } from '../../shared/section-scroll-layout';
import {
  spaceWorkViewItems,
  type SpaceSortKey,
  type SpaceWorkViewItem,
  type SpaceWorkViewOptions,
} from '../../shared/space';
import {
  valueColumns,
  type SpaceManagementLayout,
  type WorkViewValueColumn,
} from '../../shared/space-management';
import {
  hasWorkViewValue,
  readWorkViewValue,
  type WorkViewReset,
  type WorkViewValue,
  type WorkViewValues,
} from '../../shared/space-work-view-values';
import { Icon } from '../Icon';
import { useHostTranslation } from '../HostTranslation';
import { ActionButton } from '../ui/controls/ActionButton';
import { DataGrid } from '../ui/data-grid/DataGrid';
import { useManagementList } from '../ui/management-list/ManagementListPage';
import {
  SplitScrollContainer,
  type SplitScrollColumn,
} from '../ui/split-scroll/SplitScrollContainer';
import { useSpaceGridLayout } from './SpaceManagementList';
import type { SpaceActionResult } from './space-extensions/types';

const fieldLabels = {
  view: 'space.view',
  sort: 'space.sort',
  showFolders: 'space.showFolders',
  includeSubfolders: 'space.includeSubfolders',
  showHidden: 'space.showHidden',
  compactMode: 'space.compactMode',
  showDetailsLocation: 'space.showDetailsLocation',
  showSubfolderIcons: 'space.showSubfolderIcons',
  autoExpandCurrentFolder: 'space.autoExpandCurrentFolder',
  selectFirstFileOnOpen: 'space.selectFirstFileOnOpen',
  selectFocusedFileOnBlankClick: 'space.selectFocusedFileOnBlankClick',
  treeSortDirection: 'space.treeSortDirection',
  sidebarWidth: 'space.sidebarWidth',
  cardWidth: 'space.workViews.values.cardWidth',
  detailsColumnOrder: 'space.workViews.values.order',
  detailsForceStacked: 'dataGrid.forceStacked',
  previewPaneOpen: 'space.previewPane',
  showEmptyPreviewPane: 'space.previewPane.showEmpty',
  previewPanePlacement: 'space.workViews.values.placement',
  previewPanePercent: 'space.previewPane.height',
  previewPaneWidthPercent: 'space.previewPane.width',
  leftPaneMinimized: 'space.workViews.values.leftMinimized',
  extensionPanelPinned: 'space.extensionPanel.pinned',
  generationWidth: 'space.workViews.values.rightWidth',
  generationJobsInColumn: 'space.workViews.values.jobsColumn',
  generationJobsWidth: 'spaceGeneration.jobsWidth',
} satisfies Record<
  Exclude<SpaceWorkViewItem['field'], 'detailsColumnWidths' | 'hiddenDetailsColumns'>,
  HostTextKey
>;
function itemName(item: SpaceWorkViewItem, t: HostTranslator) {
  const label = item.column
    ? t(
        item.field === 'detailsColumnWidths'
          ? 'space.workViews.values.columnWidth'
          : 'space.workViews.values.columnVisible',
        { column: t(`space.sort.${item.column}`) },
      )
    : t(fieldLabels[item.field]);
  return t(`space.workViews.values.${item.group}`) + ' › ' + label;
}
function valueText(item: SpaceWorkViewItem, value: WorkViewValue, t: HostTranslator): string {
  if (value === null) return t('space.workViews.values.auto');
  if (typeof value === 'boolean')
    return t(value ? 'space.workViews.values.on' : 'space.workViews.values.off');
  if (typeof value === 'number')
    return item.field === 'previewPanePercent' || item.field === 'previewPaneWidthPercent'
      ? `${value}%`
      : `${value} px`;
  if (Array.isArray(value)) return value.map((column) => t(`space.sort.${column}`)).join(' → ');
  if (typeof value === 'object') {
    const sortLabel = (key: SpaceSortKey) =>
      t('space.sort.keyLabel', {
        column: t(`space.sort.${key.sort}`),
        direction: t(`space.${key.direction}`),
      });
    const primary = sortLabel(value.primary);
    return value.secondary
      ? t('space.sort.order', { primary, secondary: sortLabel(value.secondary) })
      : primary;
  }
  return value === 'bottom' || value === 'right'
    ? t(`space.previewPane.${value}`)
    : t(`space.${value}`);
}

export function SpaceWorkViewValuesPanel({
  title,
  values,
  layout,
  saveLayout,
  split,
  onSplitChange,
  minimized,
  onMinimizedChange,
  column,
  readOnly,
  options,
  resets,
  onReset,
  busy,
  children,
}: {
  title: string;
  values?: WorkViewValues;
  layout: SpaceManagementLayout;
  saveLayout(patch: SpaceManagementLayout): Promise<SpaceActionResult>;
  split: SectionBoundary;
  onSplitChange(patch: Partial<SectionBoundary>): void;
  minimized: boolean;
  onMinimizedChange(minimized: boolean): void;
  column: SplitScrollColumn;
  readOnly: boolean;
  options: SpaceWorkViewOptions;
  resets: WorkViewReset[];
  onReset(resets: WorkViewReset[]): void;
  busy: boolean;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const [selected, setSelected] = useState<string>();
  const [scrollOwner, setScrollOwner] = useState<HTMLDivElement | null>(null);
  const viewport = useMemo(() => ({ current: scrollOwner }), [scrollOwner]);
  const pending = new Set(resets.map((reset) => reset.id));
  const rows = values
    ? spaceWorkViewItems.map((item) => {
        const dedicated = hasWorkViewValue(values.layout, item) && !pending.has(item.id);
        const expected = dedicated
          ? readWorkViewValue(item, values.layout[item.group]!)
          : undefined;
        let saved = t('space.workViews.values.inherit');
        if (expected !== undefined) {
          saved = valueText(item, expected, t);
          if (!options[item.group]) saved = t('space.workViews.values.dormant', { value: saved });
        }
        return {
          id: item.id,
          name: itemName(item, t),
          saved,
          common: valueText(item, readWorkViewValue(item, values.common), t),
          reset: expected === undefined ? undefined : { id: item.id, expected },
        };
      })
    : [];
  const resettable = rows.flatMap((row) => (row.reset ? [row.reset] : []));
  const label = t('space.workViews.values.title');
  const list = useManagementList({
    rows,
    selected,
    select: (row) => setSelected(row.id),
    filtered: false,
    busy,
    contextMenu: readOnly
      ? undefined
      : {
          title: label,
          items: (row) =>
            row
              ? [
                  {
                    label: t('space.workViews.values.reset'),
                    disabled: !row.reset,
                    run: () => {
                      if (row.reset) onReset([row.reset]);
                    },
                  },
                ]
              : [],
        },
  });
  const gridLayout = useSpaceGridLayout(layout.valueGrid, (valueGrid) => saveLayout({ valueGrid }));
  const columns = (Object.keys(valueColumns) as WorkViewValueColumn[])
    .filter((id) => !readOnly || id !== 'saved')
    .map((id) => ({
      id,
      label: t(`space.workViews.values.${id}`),
      rowHeader: id === 'name',
      hideable: readOnly && id === 'common' ? (false as const) : undefined,
      width: id === 'name' ? 165 : 104,
      minWidth: valueColumns[id],
    }));
  return (
    <div className="space-work-values-layout">
      <SplitScrollContainer
        mode={split.pinned ? 'split' : 'unified'}
        ratio={split.ratio ?? 0.5}
        onRatioChange={(ratio) => onSplitChange({ ratio })}
        onModeChange={(mode) => onSplitChange({ pinned: mode === 'split' })}
        secondColumn={column}
        secondCollapse={{ minimized, onChange: onMinimizedChange }}
        paneClassName="space-work-values-pane"
        modeLabels={{ split: t('management.split'), unified: t('management.merge') }}
        resizeLabel={t('space.workViews.values.ratio')}
        resizeHint={t('spaceGeneration.resizeHint')}
        showFirstToolbar={false}
        first={{ label: title, children }}
        second={{
          label,
          onScrollViewport: setScrollOwner,
          actions: !readOnly && (
            <ActionButton
              icon
              className="space-work-values-reset"
              aria-label={t('space.workViews.values.resetAll')}
              title={t('space.workViews.values.resetAll')}
              disabled={busy || !resettable.length}
              onClick={() => onReset(resettable)}
            >
              <Icon name="undo" size={16} />
              <span className="reset-label-full">{t('space.workViews.values.resetAll')}</span>
              <span className="reset-label-short">{t('space.workViews.values.resetAllShort')}</span>
            </ActionButton>
          ),
          children: (
            <div {...list.viewport} className="space-work-values-grid management-list-grid">
              <DataGrid
                {...list.grid}
                {...gridLayout}
                viewport={viewport}
                label={label}
                columns={columns}
                stacked="overflow"
                className="management-catalog-grid"
                cellProps={(_, id) => ({
                  className: 'management-catalog-cell',
                  'data-label': t(`space.workViews.values.${id}`),
                })}
                renderCell={(index, id) => rows[index][id]}
              />
              {list.menu}
            </div>
          ),
        }}
      />
    </div>
  );
}
