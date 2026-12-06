import type { DataGridLayout } from '../../../shared/data-grid-columns';
import type { DataGridColumnOptions } from './DataGrid';

/** Adapt a page's saved display state to the grid's resize and column menu callbacks. */
export function dataGridLayoutProps<Id extends string>(
  layout: DataGridLayout<Id> | undefined,
  update: (change: (current?: DataGridLayout<Id>) => DataGridLayout<Id>) => void | Promise<unknown>,
) {
  const columnOptions: DataGridColumnOptions<Id> = {
    hiddenColumns: layout?.hiddenColumns,
    forceStacked: layout?.forceStacked,
    onForceStackedChange: (forceStacked) => update((current) => ({ ...current, forceStacked })),
    onVisibilityChange: (id, visible) =>
      update((current) => {
        const hidden = new Set(current?.hiddenColumns);
        if (visible) hidden.delete(id);
        else hidden.add(id);
        return { ...current, hiddenColumns: [...hidden] };
      }),
    onResetWidth: (id) => columnOptions.onResetAllWidths([id]),
    onResetAllWidths: (ids) =>
      update((current) => {
        const columnWidths: Partial<Record<Id, number>> = { ...current?.columnWidths };
        for (const id of ids) delete columnWidths[id];
        return { ...current, columnWidths };
      }),
  };
  return {
    widths: layout?.columnWidths,
    columnOptions,
    onResize: (id: Id, width: number) =>
      update((current) => ({
        ...current,
        columnWidths: { ...current?.columnWidths, [id]: width },
      })),
  };
}
