import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LogPageModel } from '../../shared/host-pages';
import { relatedColumnMinimumWidths, type RelatedLogColumn } from '../../shared/log-view';
import { useHostTranslation } from '../HostTranslation';
import { DataGrid } from '../ui/data-grid/DataGrid';
import type { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import { revealLogRow } from './log-row-scroll';

type RelatedRecord = NonNullable<LogPageModel['content']['related']>['entries'][number];

export function LogRelatedGrid({
  entries,
  selectedId,
  followSelection,
  disabled,
  scrollOwner,
  grid,
  onSelect,
  timeFormat,
}: {
  entries: RelatedRecord[];
  selectedId: string;
  followSelection: boolean;
  disabled: boolean;
  scrollOwner: HTMLElement;
  grid: ReturnType<typeof dataGridLayoutProps<RelatedLogColumn>>;
  onSelect(record: RelatedRecord): Promise<unknown>;
  timeFormat: Intl.DateTimeFormat;
}) {
  const { t } = useHostTranslation();
  const viewport = useMemo(() => ({ current: scrollOwner }), [scrollOwner]);
  const items = useMemo(
    () =>
      entries.map((record) => ({
        id: `${record.fileId}:${record.entry.offset}`,
        record,
      })),
    [entries],
  );
  const keys = useMemo(() => items.map((item) => item.id), [items]);
  const [retainedKey, setRetainedKey] = useState<string>();
  const pending = useRef<string>(undefined);
  const select = ({ id, record }: (typeof items)[number]) => {
    if (id === (pending.current ?? selectedId)) return;
    pending.current = id;
    void onSelect(record).finally(() => {
      if (pending.current === id) pending.current = undefined;
    });
  };
  const navigation = useItemNavigation({
    items,
    selectedId,
    enabled: !disabled,
    ensureRendered: (item) => setRetainedKey(item.id),
    onActivate: select,
    onNavigate: select,
    onPointerSelect: select,
    reveal: (_, row) => revealLogRow(row, scrollOwner, () => {
      const top = scrollOwner.getBoundingClientRect().top;
      const heading = row.closest('.log-related-list')?.querySelector('.data-grid-stacked-filters, thead');
      return Math.max(top, heading?.getBoundingClientRect().bottom ?? top);
    }),
    viewport: () => scrollOwner.getBoundingClientRect(),
  });
  const syncRow = navigation.setActiveItem;
  const target = followSelection && !disabled && keys.includes(selectedId) ? selectedId : undefined;
  useLayoutEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(() => syncRow(target));
    return () => cancelAnimationFrame(frame);
  }, [target, syncRow]);
  return (
    <div {...navigation.rootProps}>
      <DataGrid<RelatedLogColumn>
        label={t('logs.auditRelated')}
        className="log-related-grid"
        viewport={viewport}
        columns={[
          {
            id: 'time',
            label: t('logs.relatedTime'),
            width: 140,
            minWidth: relatedColumnMinimumWidths.time,
          },
          {
            id: 'operation',
            label: t('logs.auditOperation'),
            width: 136,
            minWidth: relatedColumnMinimumWidths.operation,
            grow: 1,
            hideable: false,
          },
          {
            id: 'status',
            label: t('logs.auditStatus'),
            width: 68,
            minWidth: relatedColumnMinimumWidths.status,
          },
        ]}
        {...grid}
        onReturnToRow={() => navigation.activeId && navigation.focusItem(navigation.activeId)}
        disabled={disabled}
        rowKeys={keys}
        retainedKey={retainedKey ?? navigation.activeId}
        preserveScrollOffset
        rowProps={(index) => ({
          ...navigation.itemProps(keys[index]),
          'aria-selected': keys[index] === selectedId,
        })}
        renderCell={(index, column) => {
          const entry = entries[index].entry;
          if (column === 'time')
            return <time dateTime={entry.time}>{timeFormat.format(new Date(entry.time))}</time>;
          const audit = entry.audit!;
          return column === 'operation'
            ? (audit.operation.label ?? audit.operation.name)
            : t(`logs.auditStatus.${audit.status}`);
        }}
      />
    </div>
  );
}
