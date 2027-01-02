import { commandDetailSections } from './command-center-layout';
import { validColumnWidths, validHiddenColumns, type DataGridLayout } from './data-grid-columns';
import type { GestureAssignmentMethod } from './gesture-assignment-layout';
import { validSectionBoundary, type SectionBoundary } from './section-scroll-layout';

export const managementCenters = ['notifications', 'jobs', 'logs'] as const;
export const managementExtensions = ['core-plugins', 'applet-management'] as const;
export const managementTools = [
  'commands',
  'gesture-assignments',
  'command-sets',
  'custom-commands',
] as const;
export const managementViews = [
  ...managementCenters,
  ...managementExtensions,
  ...managementTools,
] as const;
export type ManagementView = (typeof managementViews)[number];
export const managementRoute = (view: ManagementView) =>
  view === 'commands' ? 'command-center' : view;
export const managementEntryView = (route: string) =>
  managementViews.find((view) => managementRoute(view) === route);
export type AppletListMode = 'installed' | 'catalog';
type AppletListTarget = { view: 'applet-management'; mode: AppletListMode };
export function isAppletListTarget(value: unknown): value is AppletListTarget {
  return (
    !!value && typeof value === 'object' &&
    'view' in value && value.view === 'applet-management' &&
    'mode' in value && (value.mode === 'installed' || value.mode === 'catalog')
  );
}
export type ManagementCenterTarget =
  | { view: 'core-plugins'; pluginId: import('./core-plugins/catalog').CorePluginId }
  | { view: 'jobs'; group: import('./job-center').JobGroup }
  | { view: 'notifications'; notificationId?: string }
  | { view: 'logs'; source: string }
  | { view: 'applet-management'; appletId?: string; mode?: AppletListMode };
export const assignmentMethodTitles = {
  shortcuts: 'settings.commandTriggers.keys',
  gestures: 'settings.commandTriggers.mouse',
  'touchpad-gestures': 'settings.commandTriggers.touchpad',
} as const;

type ManagementGestureMethodTarget = {
  view: 'gesture-assignments';
  method: GestureAssignmentMethod;
};
export function isManagementGestureMethodTarget(
  value: unknown,
): value is ManagementGestureMethodTarget {
  return (
    !!value &&
    typeof value === 'object' &&
    'view' in value &&
    value.view === 'gesture-assignments' &&
    'method' in value &&
    typeof value.method === 'string' &&
    (value.method === 'all' || Object.hasOwn(assignmentMethodTitles, value.method))
  );
}
export type ManagementAssignmentTarget =
  | AppletListTarget
  | { view: 'custom-commands'; definitionId?: string }
  | { view: 'commands'; provider: string; commandId?: string }
  | ManagementGestureMethodTarget
  | {
      view: 'gesture-assignments';
      kind: import('./trigger-stacks').TriggerStackKind;
      input?: string;
    };
export function assignmentSettingsTarget(
  pageId: string,
  itemId: string | undefined,
): ManagementAssignmentTarget | undefined {
  if (pageId === 'custom-commands') return { view: 'custom-commands' };
  if (itemId !== pageId + '/bindings') return undefined;
  if (pageId === 'command-triggers') return { view: 'commands', provider: 'all' };
  if (pageId === 'shortcuts' || pageId === 'gestures' || pageId === 'touchpad-gestures')
    return { view: 'gesture-assignments', kind: pageId };
}

export type ManagementHistory = { current: number; retained: number[] };
export const isManagementView = (value: unknown): value is ManagementView =>
  managementViews.some((view) => view === value);

type ManagementSourceSection = `${Exclude<ManagementView, 'command-sets'>}-source`;
export type ManagementSplitSection = 'extensions' | 'centers' | 'filters' | ManagementSourceSection;
export type ManagementSectionKey =
  'input-tools' | 'extensions' | 'centers' | `${ManagementView}-filters` | ManagementSourceSection;
const managementDetailSections = [
  ...commandDetailSections,
  'applet-startup-time',
  'log-related',
] as const;
type ManagementDetailSection = (typeof managementDetailSections)[number];
export type ManagementCollapseKey = ManagementSectionKey | ManagementDetailSection;
export function managementSectionKey(
  view: ManagementView,
  section: ManagementSplitSection | 'input-tools',
): ManagementSectionKey {
  return section === 'filters' ? `${view}-filters` : section;
}
export const managementMinWidth = 170;
export const managementDefaultWidth = 220;

/** Boundaries follow the visible section order, including when a column is inserted in the middle. */
export function managementSplitSections(
  view: ManagementView,
  includeLegacy = false,
): ManagementSplitSection[] {
  const sections: ManagementSplitSection[] = ['extensions', 'centers'];
  // Accept saved input-method and Applet switcher sections without rendering empty columns.
  if (includeLegacy || (view !== 'gesture-assignments' && view !== 'applet-management'))
    sections.push('filters');
  if (view !== 'command-sets') sections.push(`${view}-source`);
  return sections;
}

export const managementListMinimums = {
  'core-plugins': { columns: { name: 90, state: 87, next: 110 }, detail: 240 },
  'command-sets': { columns: { name: 105, count: 65, state: 85, date: 115 }, detail: 240 },
  'custom-commands': {
    columns: { name: 100, category: 75, kind: 75, owner: 75, state: 75 },
    detail: 260,
  },
  'applet-management': {
    columns: {
      name: 100,
      version: 92,
      state: 60,
      time: 82,
      enabled: 49,
      restart: 52,
      release: 144,
      development: 144,
    },
    detail: 240,
  },
};
export type ManagementListView = keyof typeof managementListMinimums;
export type ManagementListColumn<View extends ManagementListView> =
  keyof (typeof managementListMinimums)[View]['columns'] & string;
type ManagementListLayouts = {
  [View in ManagementListView]?: DataGridLayout<ManagementListColumn<View>> & {
    detailWidth?: number;
  } & (View extends 'applet-management' ? { detailSplit?: SectionBoundary } : unknown);
};

function validManagementLists(value: unknown): boolean {
  return (
    value === undefined ||
    (!!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.entries(value).every(([view, list]) => {
        if (!Object.hasOwn(managementListMinimums, view)) return false;
        const minimums = managementListMinimums[view as ManagementListView];
        return (
          !!list &&
          typeof list === 'object' &&
          !Array.isArray(list) &&
          Object.keys(list).every(
            (key) =>
              key === 'columnWidths' ||
              key === 'hiddenColumns' ||
              key === 'forceStacked' ||
              key === 'detailWidth' ||
              (view === 'applet-management' && key === 'detailSplit'),
          ) &&
          validColumnWidths(list.columnWidths, minimums.columns) &&
          validHiddenColumns(list.hiddenColumns, minimums.columns, 'name') &&
          (list.forceStacked === undefined || typeof list.forceStacked === 'boolean') &&
          (list.detailWidth === undefined ||
            (Number.isSafeInteger(list.detailWidth) && list.detailWidth >= minimums.detail)) &&
          (list.detailSplit === undefined || validSectionBoundary(list.detailSplit))
        );
      }))
  );
}

export interface ManagementLayout {
  sectionWidths: Partial<Record<ManagementSectionKey, number>>;
  compact?: boolean;
  /** Accepted in existing layouts. Search is always available in the toolbar. */
  searchVisible?: boolean;
  columnStarts?: Partial<Record<ManagementView, ManagementSplitSection[]>>;
  sectionSplits: Partial<Record<ManagementSectionKey, SectionBoundary>>;
  collapsedSections?: ManagementCollapseKey[];
  lists?: ManagementListLayouts;
}
export const defaultManagementLayout: ManagementLayout = {
  sectionWidths: { 'input-tools': managementDefaultWidth },
  sectionSplits: Object.fromEntries(
    managementViews.map((view) => [
      view === 'gesture-assignments' ? 'gesture-assignments-source' : `${view}-filters`,
      { pinned: true },
    ]),
  ),
};
const splitKeys = new Set<string>(
  managementViews.flatMap((view) =>
    managementSplitSections(view, true).map((id) => managementSectionKey(view, id)),
  ),
);
const isSidebarSection = (key: string) => key === 'input-tools' || splitKeys.has(key);
const detailCollapseKeys = new Set<string>(managementDetailSections);
export const validManagementWidth = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= managementMinWidth;

export function validManagementLayout(value: unknown): value is ManagementLayout {
  const v = value as ManagementLayout;
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).every((key) =>
      [
        'sectionWidths',
        'compact',
        'searchVisible',
        'columnStarts',
        'sectionSplits',
        'collapsedSections',
        'lists',
      ].includes(key),
    ) &&
    !!v.sectionWidths &&
    typeof v.sectionWidths === 'object' &&
    !Array.isArray(v.sectionWidths) &&
    Object.entries(v.sectionWidths).every(
      ([id, width]) => isSidebarSection(id) && validManagementWidth(width),
    ) &&
    (v.compact === undefined || typeof v.compact === 'boolean') &&
    (v.searchVisible === undefined || typeof v.searchVisible === 'boolean') &&
    (v.collapsedSections === undefined ||
      (Array.isArray(v.collapsedSections) &&
        new Set(v.collapsedSections).size === v.collapsedSections.length &&
        [...v.collapsedSections].every((key) => isSidebarSection(key) || detailCollapseKeys.has(key)))) &&
    validManagementLists(v.lists) &&
    (v.columnStarts === undefined ||
      (!!v.columnStarts &&
        typeof v.columnStarts === 'object' &&
        !Array.isArray(v.columnStarts) &&
        Object.entries(v.columnStarts).every(
          ([view, ids]) =>
            isManagementView(view) &&
            Array.isArray(ids) &&
            new Set(ids).size === ids.length &&
            [...ids].every((id) => managementSplitSections(view, true).includes(id)),
        ))) &&
    !!v.sectionSplits &&
    typeof v.sectionSplits === 'object' &&
    !Array.isArray(v.sectionSplits) &&
    Object.entries(v.sectionSplits).every(
      ([key, split]) => splitKeys.has(key) && validSectionBoundary(split),
    )
  );
}
export type ManagementPresentation = {
  layout: ManagementLayout;
  layoutUnavailable: boolean;
  appletCounts?: { installed: number; catalog?: number };
};
export type ManagementCenterPresentation = ManagementPresentation & {
  history: ManagementHistory;
  target?: ManagementCenterTarget;
};
export type ManagementAction = {
  id: string;
  type: 'management';
  action:
    | { type: 'layout'; layout: ManagementLayout }
    | { type: 'select'; view: ManagementView; assignment?: ManagementGestureMethodTarget | AppletListTarget };
};
