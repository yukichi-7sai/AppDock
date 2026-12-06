import {
  defaultSpaceViewState,
  orderedSpaceDetailsColumns,
  spaceWorkViewGroups,
  spaceWorkViewFieldsFrom,
  type SpaceDetailsColumn,
  type SpacePreviewPlacement,
  type SpaceWorkViewField,
  type SpaceSortKey,
  type SpaceViewSettings,
  type SpaceWorkViewItem,
  type SpaceWorkViewItemId,
  type SpaceWorkViewSavedLayout,
} from './space';

type WorkViewFields = Partial<Pick<SpaceViewSettings, SpaceWorkViewField>>;
export type WorkViewValue =
  | SpaceViewSettings['view']
  | SpaceSortKey['direction']
  | SpacePreviewPlacement
  | boolean
  | number
  | null
  | SpaceDetailsColumn[]
  | { primary: SpaceSortKey; secondary: SpaceSortKey | null };
export interface WorkViewReset {
  id: SpaceWorkViewItemId;
  expected: WorkViewValue;
}
export interface WorkViewValues {
  id: string;
  common: WorkViewFields;
  layout: SpaceWorkViewSavedLayout;
}

export function workViewCommonValues(settings: SpaceViewSettings): WorkViewFields {
  return Object.assign(
    {},
    ...spaceWorkViewGroups.map((group) => spaceWorkViewFieldsFrom(settings, group)),
  );
}

export function hasWorkViewValue(layout: SpaceWorkViewSavedLayout, item: SpaceWorkViewItem) {
  return !!layout[item.group] && !layout.inherited?.includes(item.id);
}

/** Preserve the meaning of omitted fields in snapshots written before per-item inheritance. */
export function readWorkViewValue(item: SpaceWorkViewItem, source: WorkViewFields): WorkViewValue {
  const { field, column } = item;
  switch (field) {
    case 'detailsColumnWidths':
      return source.detailsColumnWidths?.[column] ?? null;
    case 'hiddenDetailsColumns':
      return !source.hiddenDetailsColumns?.includes(column);
    case 'detailsColumnOrder':
      return orderedSpaceDetailsColumns(source);
    case 'sort': {
      const primary = {
        sort: source.sort ?? defaultSpaceViewState.sort,
        direction: source.direction ?? defaultSpaceViewState.direction,
      };
      return { primary, secondary: source.secondarySort ?? null };
    }
    default:
      return source[field] ?? defaultSpaceViewState[field] ?? null;
  }
}

/** Copy one logical value, or erase its stored fields when starting inheritance. */
export function copyWorkViewItem(
  target: Partial<SpaceViewSettings>,
  item: SpaceWorkViewItem,
  source?: Partial<SpaceViewSettings>,
) {
  const { field, column } = item;
  if (field === 'detailsColumnWidths') {
    const widths = { ...target.detailsColumnWidths };
    const value = source?.detailsColumnWidths?.[column];
    if (value === undefined) delete widths[column];
    else widths[column] = value;
    target.detailsColumnWidths = widths;
  } else if (field === 'hiddenDetailsColumns') {
    const hidden = new Set(target.hiddenDetailsColumns);
    if (source?.hiddenDetailsColumns?.includes(column)) hidden.add(column);
    else hidden.delete(column);
    target.hiddenDetailsColumns = [...hidden];
  } else {
    const fields = field === 'sort' ? (['sort', 'direction', 'secondarySort'] as const) : [field];
    for (const key of fields) {
      if (source?.[key] === undefined) delete target[key];
      else Object.assign(target, { [key]: source[key] });
    }
  }
}
