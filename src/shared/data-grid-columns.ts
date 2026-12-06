export interface DataGridLayout<Id extends string> {
  columnWidths?: Partial<Record<Id, number>>;
  hiddenColumns?: Id[];
  forceStacked?: boolean;
}

export function validHiddenColumns(
  value: unknown,
  columns: Readonly<Record<string, number>>,
  primary: string,
) {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      new Set(value).size === value.length &&
      [...value].every(
        (id) => typeof id === 'string' && id !== primary && Object.hasOwn(columns, id),
      ))
  );
}

/** Page-specific saved widths may include any subset of the known columns. */
export function validColumnWidths(value: unknown, minimums: Readonly<Record<string, number>>) {
  return (
    value === undefined ||
    (value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([id, width]) =>
          Object.hasOwn(minimums, id) && Number.isSafeInteger(width) && width >= minimums[id],
      ))
  );
}
