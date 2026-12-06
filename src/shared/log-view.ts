import type { LogEntry } from './contracts';
import { validColumnWidths, validHiddenColumns, type DataGridLayout } from './data-grid-columns';
import type { LogFilters } from './host-pages';
import { validSectionBoundary, type SectionBoundary } from './section-scroll-layout';

/** Only AppDock session filenames participate in retention and carry a local start time. */
export const sessionLogName =
  /^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})-\d{3}-[a-f0-9]{8}\.log$/;

export interface LogFileInfo {
  id: string;
  device: string;
  name: string;
  modified: number;
  size: number;
}
export interface LogFileEntry extends LogEntry {
  offset: number;
}

/** Copy the saved record, independent of the preview, collapsed fields and current mask settings. */
export function logEntryCopyText(entry: LogFileEntry, includeDetails = false): string {
  const { offset: _offset, audit, ...record } = entry;
  return JSON.stringify(includeDetails && audit ? { ...record, audit } : record, null, 2);
}
export const logColumnMinimumWidths = {
  date: 96,
  timeOfDay: 96,
  level: 84,
  category: 84,
  source: 88,
  message: 144,
};
export type LogColumn = keyof typeof logColumnMinimumWidths;
export const relatedColumnMinimumWidths = { time: 84, operation: 88, status: 58 };
export type RelatedLogColumn = keyof typeof relatedColumnMinimumWidths;

export interface LogLayout extends DataGridLayout<LogColumn> {
  detailWidth?: number;
  relatedBoundary?: SectionBoundary;
  relatedInColumn?: boolean;
  relatedWidth?: number;
  relatedColumnWidths?: Partial<Record<RelatedLogColumn, number>>;
  relatedHiddenColumns?: RelatedLogColumn[];
  relatedForceStacked?: boolean;
  sidebarWidth: number;
  navigationMode: 'unified' | 'split';
  navigationRatio: number;
  collapsed: string[];
}
export const defaultLogLayout: LogLayout = {
  sidebarWidth: 280,
  navigationMode: 'split',
  navigationRatio: 0.5,
  collapsed: [],
};
export function validLogLayout(value: unknown): value is LogLayout {
  const v = value as LogLayout;
  return (
    !!v &&
    validColumnWidths(v.columnWidths, logColumnMinimumWidths) &&
    validHiddenColumns(v.hiddenColumns, logColumnMinimumWidths, 'message') &&
    (v.forceStacked === undefined || typeof v.forceStacked === 'boolean') &&
    (v.relatedBoundary === undefined || validSectionBoundary(v.relatedBoundary)) &&
    (v.relatedInColumn === undefined || typeof v.relatedInColumn === 'boolean') &&
    (v.relatedWidth === undefined || (Number.isFinite(v.relatedWidth) && v.relatedWidth >= 280)) &&
    validColumnWidths(v.relatedColumnWidths, relatedColumnMinimumWidths) &&
    validHiddenColumns(v.relatedHiddenColumns, relatedColumnMinimumWidths, 'operation') &&
    (v.relatedForceStacked === undefined || typeof v.relatedForceStacked === 'boolean') &&
    (v.detailWidth === undefined || (Number.isFinite(v.detailWidth) && v.detailWidth >= 280)) &&
    Number.isFinite(v.sidebarWidth) &&
    v.sidebarWidth >= 160 &&
    ['unified', 'split'].includes(v.navigationMode) &&
    Number.isFinite(v.navigationRatio) &&
    v.navigationRatio >= 0 &&
    v.navigationRatio <= 1 &&
    Array.isArray(v.collapsed) &&
    v.collapsed.every((id) => typeof id === 'string')
  );
}

const internalSources = new Set([
  'navigation',
  'applets',
  'custom-commands',
  'gestures',
  'input',
  'hotkeys',
  'shortcuts',
  'touchpad',
  'tray',
  'updates',
  'web-site-accounts',
  'notifications',
  'window-bar',
  'ribbon',
  'pages',
  'renderer',
  'settings',
  'mcp',
  'automation',
  'tts',
  'ai',
  'image-ai',
  'audio',
  'audio-playback',
  'window-state',
  'http',
  'commands',
  'mcp-events',
  'text-palette',
  'clipboard-history',
]);
export type LogSourceGroup = 'appdock' | 'applets' | 'internal' | 'other';
export function logSourceGroup(source: string, applets: ReadonlySet<string>): LogSourceGroup {
  if (applets.has(source)) return 'applets';
  if (source === 'host') return 'appdock';
  return internalSources.has(source) ? 'internal' : 'other';
}
export const knownLogSources = ['host', ...internalSources];

/** Counts apply the content filters to every source, independent of tree selection. */
export function sameLogCountFilters(a: LogFilters | undefined, b: LogFilters | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.level === b.level &&
    a.category === b.category &&
    a.text === b.text &&
    (a.actor ?? '') === (b.actor ?? '') &&
    (a.operation ?? '') === (b.operation ?? '') &&
    (a.target ?? '') === (b.target ?? '') &&
    (a.status ?? '') === (b.status ?? '') &&
    (a.traceId ?? '') === (b.traceId ?? '')
  );
}
