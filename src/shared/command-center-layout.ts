import { validColumnWidths, validHiddenColumns, type DataGridLayout } from './data-grid-columns';
import { validSectionBoundary, type SectionBoundary } from './section-scroll-layout';

export const commandColumnMinimumWidths = { name: 136, provider: 96, category: 96, triggers: 80 };
export type CommandColumn = keyof typeof commandColumnMinimumWidths;
export const defaultCommandDetailRatio = 2 / 3;
export const commandDetailMinWidth = 320;
export const commandDetailSections = ['command-details', 'command-bindings', 'trigger-targets'] as const;
export type CommandDetailSection = (typeof commandDetailSections)[number];
export const isCommandDetailSection = (id: string): id is CommandDetailSection =>
  commandDetailSections.some((section) => section === id);
export interface CommandDetailSectionLayout {
  width?: number;
  startsColumn?: boolean;
  boundary?: SectionBoundary;
}

/** Device-local presentation state; command filters remain temporary. */
export interface CommandCenterLayout extends DataGridLayout<CommandColumn> {
  sidebarWidth: number;
  /** Fallbacks for layouts saved before per-section sizing. */
  detailWidth?: number;
  detailRatio?: number;
  detailSections?: Partial<Record<CommandDetailSection, CommandDetailSectionLayout>>;
  navigationMode: 'unified' | 'split';
  navigationRatio: number;
  collapsed: string[];
}

export const defaultCommandCenterLayout: CommandCenterLayout = {
  sidebarWidth: 220,
  navigationMode: 'split',
  navigationRatio: 0.5,
  collapsed: [],
};

export function commandDetailWidth(layout: CommandCenterLayout, section: CommandDetailSection) {
  return (
    layout.detailSections?.[section]?.width ??
    (section === 'command-details' ? (layout.detailWidth ?? 400) : commandDetailMinWidth)
  );
}

export function commandTargetBoundary(layout: CommandCenterLayout): SectionBoundary {
  return (
    layout.detailSections?.['trigger-targets']?.boundary ?? {
      pinned: true,
      ratio: layout.detailRatio ?? defaultCommandDetailRatio,
    }
  );
}

const validDetailWidth = (width: number) =>
  Number.isFinite(width) && width >= commandDetailMinWidth;

function validDetailSections(sections: NonNullable<CommandCenterLayout['detailSections']>) {
  return (
    !!sections &&
    typeof sections === 'object' &&
    !Array.isArray(sections) &&
    Object.entries(sections).every(
      ([id, section]) =>
        isCommandDetailSection(id) &&
        !!section &&
        typeof section === 'object' &&
        !Array.isArray(section) &&
        Object.keys(section).every(
          (key) =>
            key === 'width' ||
            (id !== 'command-details' && (key === 'startsColumn' || key === 'boundary')),
        ) &&
        (section.width === undefined || validDetailWidth(section.width)) &&
        (section.startsColumn === undefined || typeof section.startsColumn === 'boolean') &&
        (section.boundary === undefined || validSectionBoundary(section.boundary)),
    )
  );
}

export function validCommandCenterLayout(value: unknown): value is CommandCenterLayout {
  const v = value as CommandCenterLayout;
  return (
    !!v &&
    validColumnWidths(v.columnWidths, commandColumnMinimumWidths) &&
    validHiddenColumns(v.hiddenColumns, commandColumnMinimumWidths, 'name') &&
    (v.forceStacked === undefined || typeof v.forceStacked === 'boolean') &&
    Number.isFinite(v.sidebarWidth) &&
    v.sidebarWidth >= 170 &&
    (v.detailWidth === undefined || validDetailWidth(v.detailWidth)) &&
    (v.detailSections === undefined || validDetailSections(v.detailSections)) &&
    (v.detailRatio === undefined ||
      (Number.isFinite(v.detailRatio) && v.detailRatio >= 0 && v.detailRatio <= 1)) &&
    ['unified', 'split'].includes(v.navigationMode) &&
    Number.isFinite(v.navigationRatio) &&
    v.navigationRatio >= 0 &&
    v.navigationRatio <= 1 &&
    Array.isArray(v.collapsed) &&
    v.collapsed.every((id) => typeof id === 'string')
  );
}
