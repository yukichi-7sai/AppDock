import { validSectionBoundary, type SectionBoundary } from './section-scroll-layout';
import type { WorkViewValues } from './space-work-view-values';
import { validFolderSourceId, type FolderSourceSnapshot } from './folder-sources';
import { standardSpaceRoot, validSpaceWorkViewId } from './space';
import { validSpaceExtensionId, type SpaceExtensionRow } from './core-plugins/space-extensions';
import { type DataGridLayout, validColumnWidths, validHiddenColumns } from './data-grid-columns';

export const workViewColumns = { name: 96, extensions: 110, visible: 88 };
export type WorkViewColumn = keyof typeof workViewColumns;
export const valueColumns = { name: 94, saved: 76, common: 76 };
export type WorkViewValueColumn = keyof typeof valueColumns;
export const folderColumns = { name: 96, path: 140, state: 84, access: 88 };
export type FolderColumn = keyof typeof folderColumns;
export const extensionColumns = { name: 120, kind: 100, description: 146, enabled: 64 };
export const associationColumns = { suffix: 70, use: 60, first: 100, others: 100 };
export type AssociationColumn = keyof typeof associationColumns;
export type SpaceExtensionColumn = keyof typeof extensionColumns;
export const spaceManagementSections = ['folder-sources', 'work-views', 'extensions'] as const;
export type SpaceManagementSection = (typeof spaceManagementSections)[number];
export type SpaceManagementTarget =
  | { section: 'folder-sources'; sourceId?: string; intent?: 'add' | 'remove' }
  | { section: 'work-views'; viewId?: string }
  | { section: 'extensions' };
export const validSpaceManagementSection = (value: unknown): value is SpaceManagementSection =>
  spaceManagementSections.some((section) => section === value);
export function spaceManagementRouteSection(route: string | undefined) {
  const section = route?.startsWith('space-') ? route.slice('space-'.length) : undefined;
  return validSpaceManagementSection(section) ? section : undefined;
}
export interface SpaceManagementLayout {
  section?: SpaceManagementSection;
  selectedFolderId?: string;
  folders?: DataGridLayout<FolderColumn>;
  selectedExtensionId?: string;
  extensions?: DataGridLayout<SpaceExtensionColumn>;
  associations?: DataGridLayout<AssociationColumn>;
  associationSplit?: SectionBoundary;
  associationsMinimized?: boolean;
  associationsInColumn?: boolean;
  associationsColumnWidth?: number;
  leftWidth?: number;
  rightWidth?: number;
  compact?: boolean;
  selectedId?: string;
  workViews?: DataGridLayout<WorkViewColumn>;
  valueGrid?: DataGridLayout<WorkViewValueColumn>;
  valueSplit?: SectionBoundary;
  valuesMinimized?: boolean;
  valuesInColumn?: boolean;
  valuesColumnWidth?: number;
}
export interface SpaceManagementModel {
  token: string;
  navigationRequest: number;
  visit: number;
  retained: number[];
  target: SpaceManagementTarget;
  sources?: FolderSourceSnapshot[];
  extensions?: SpaceExtensionRow[];
  leaveRequest?: string;
  values?: WorkViewValues;
  layout: SpaceManagementLayout;
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export function validSpaceManagementTarget(value: unknown): value is SpaceManagementTarget {
  if (!record(value)) return false;
  if (value.section === 'extensions') return true;
  if (value.section === 'work-views')
    return value.viewId === undefined || validSpaceWorkViewId(value.viewId);
  return (
    value.section === 'folder-sources' &&
    (value.sourceId === undefined || value.sourceId === standardSpaceRoot || validFolderSourceId(value.sourceId)) &&
    (value.intent === undefined ||
      (value.intent === 'add' && value.sourceId === undefined) ||
      (value.intent === 'remove' && validFolderSourceId(value.sourceId)))
  );
}
const width = (n: unknown) =>
  n === undefined || (typeof n === 'number' && Number.isSafeInteger(n) && n > 0);

export function validSpaceManagementLayout(value: unknown): value is SpaceManagementLayout {
  if (
    !record(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          'leftWidth',
          'rightWidth',
          'compact',
          'section',
          'selectedId',
          'selectedFolderId',
          'workViews',
          'valueGrid',
          'valueSplit',
          'valuesMinimized',
          'valuesInColumn',
          'valuesColumnWidth',
          'folders',
          'associations',
          'associationSplit',
          'associationsMinimized',
          'associationsInColumn',
          'associationsColumnWidth',
          'selectedExtensionId',
          'extensions',
        ].includes(key),
    )
  )
    return false;
  return (
    (value.section === undefined || validSpaceManagementSection(value.section)) &&
    (value.selectedFolderId === undefined || value.selectedFolderId === standardSpaceRoot ||
      validFolderSourceId(value.selectedFolderId)) &&
    width(value.leftWidth) &&
    width(value.rightWidth) &&
    (value.selectedId === undefined || validSpaceWorkViewId(value.selectedId)) &&
    (value.compact === undefined || typeof value.compact === 'boolean') &&
    validList(value.workViews, workViewColumns) &&
    validList(value.valueGrid, valueColumns) &&
    (value.valuesInColumn === undefined || typeof value.valuesInColumn === 'boolean') &&
    width(value.valuesColumnWidth) &&
    (value.valueSplit === undefined || validSectionBoundary(value.valueSplit)) &&
    (value.valuesMinimized === undefined || typeof value.valuesMinimized === 'boolean') &&
    validList(value.folders, folderColumns) &&
    (value.selectedExtensionId === undefined || validSpaceExtensionId(value.selectedExtensionId)) &&
    validList(value.associations, associationColumns) &&
    (value.associationSplit === undefined || validSectionBoundary(value.associationSplit)) &&
    (value.associationsMinimized === undefined || typeof value.associationsMinimized === 'boolean') &&
    (value.associationsInColumn === undefined || typeof value.associationsInColumn === 'boolean') &&
    width(value.associationsColumnWidth) &&
    !value.associations?.hiddenColumns?.includes('use') &&
    validList(value.extensions, extensionColumns) &&
    !value.extensions?.hiddenColumns?.includes('enabled')
  );
}
function validList<Column extends string>(
  list: unknown,
  columns: Record<Column, number>,
): list is DataGridLayout<Column> | undefined {
  return (
    list === undefined ||
    (record(list) &&
      Object.keys(list).every((key) =>
        ['columnWidths', 'hiddenColumns', 'forceStacked'].includes(key),
      ) &&
      validColumnWidths(list.columnWidths, columns) &&
      validHiddenColumns(list.hiddenColumns, columns, 'name') &&
      (list.forceStacked === undefined || typeof list.forceStacked === 'boolean'))
  );
}
