import { validColumnWidths, validHiddenColumns, type DataGridLayout } from './data-grid-columns';

export interface CenterLayout<Column extends string> extends DataGridLayout<Column> {
  sidebarWidth: number;
  detailWidth: number;
  navigationMode: 'unified' | 'split';
  navigationRatio: number;
}

export const defaultCenterLayout = {
  sidebarWidth: 220,
  detailWidth: 360,
  navigationMode: 'unified',
  navigationRatio: 0.35,
} as const;

export function validCenterLayout<Column extends string>(
  value: unknown,
  minimums: Record<Column, number>,
  primary: Column,
): value is CenterLayout<Column> {
  const v = value as CenterLayout<Column>;
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).every((key) =>
      [
        'sidebarWidth',
        'detailWidth',
        'navigationMode',
        'navigationRatio',
        'columnWidths',
        'hiddenColumns',
        'forceStacked',
      ].includes(key),
    ) &&
    validColumnWidths(v.columnWidths, minimums) &&
    validHiddenColumns(v.hiddenColumns, minimums, primary) &&
    (v.forceStacked === undefined || typeof v.forceStacked === 'boolean') &&
    Number.isFinite(v.sidebarWidth) &&
    v.sidebarWidth >= 170 &&
    Number.isFinite(v.detailWidth) &&
    v.detailWidth >= 280 &&
    ['unified', 'split'].includes(v.navigationMode) &&
    Number.isFinite(v.navigationRatio) &&
    v.navigationRatio >= 0 &&
    v.navigationRatio <= 1
  );
}
