import { commandTriggerKinds, type CommandTriggerKind } from './command-triggers';
import { validColumnWidths, validHiddenColumns, type DataGridLayout } from './data-grid-columns';
import { validSectionBoundary, type SectionBoundary } from './section-scroll-layout';

export const gestureColumnMinimumWidths = {
  method: 96,
  input: 100,
  status: 68,
  execution: 96,
  block: 48,
  commands: 112,
};
export type GestureColumn = keyof typeof gestureColumnMinimumWidths;
export type GestureAssignmentMethod = 'all' | CommandTriggerKind;
export const gestureConditionsMinWidth = 320;

export interface GestureConditionsLayout {
  width?: number;
  startsColumn?: boolean;
  boundary?: SectionBoundary;
}

export interface GestureAssignmentLayout extends DataGridLayout<GestureColumn> {
  sidebarWidth: number;
  detailWidth: number;
  kind: GestureAssignmentMethod;
  editorConditions?: GestureConditionsLayout;
}

export const defaultGestureAssignmentLayout: GestureAssignmentLayout = {
  sidebarWidth: 152,
  detailWidth: 296,
  kind: 'all',
};

function validEditorConditions(section: GestureConditionsLayout): boolean {
  return (
    !!section &&
    typeof section === 'object' &&
    !Array.isArray(section) &&
    Object.keys(section).every((key) => ['width', 'startsColumn', 'boundary'].includes(key)) &&
    (section.width === undefined ||
      (Number.isSafeInteger(section.width) && section.width >= gestureConditionsMinWidth)) &&
    (section.startsColumn === undefined || typeof section.startsColumn === 'boolean') &&
    (section.boundary === undefined || validSectionBoundary(section.boundary))
  );
}

export function validGestureAssignmentLayout(value: unknown): value is GestureAssignmentLayout {
  const v = value as GestureAssignmentLayout;
  return (
    !!v &&
    Number.isSafeInteger(v.sidebarWidth) &&
    v.sidebarWidth >= 106 &&
    Number.isSafeInteger(v.detailWidth) &&
    v.detailWidth >= 184 &&
    validColumnWidths(v.columnWidths, gestureColumnMinimumWidths) &&
    validHiddenColumns(v.hiddenColumns, gestureColumnMinimumWidths, 'input') &&
    (v.forceStacked === undefined || typeof v.forceStacked === 'boolean') &&
    (v.editorConditions === undefined || validEditorConditions(v.editorConditions)) &&
    (v.kind === 'all' || commandTriggerKinds.includes(v.kind))
  );
}
