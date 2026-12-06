export const inputPaletteRowHeight = 50;
export const defaultInputPaletteRows = 8;
export const defaultInputPaletteWidth = 370;
export const minimumInputPaletteWidth = 260;
export type InputPaletteKind = 'snippets' | 'history';
/** Applet-owned candidates; the host owns the non-activating surface and input target. */
export interface InputPaletteRequest {
  kind: InputPaletteKind;
  entries: { id: string; name: string; text: string }[];
  titles: Record<InputPaletteKind, string>;
  rows: Record<InputPaletteKind, number>;
  widths: Record<InputPaletteKind, number>;
  guide: boolean;
  includeHistory: boolean;
  manageLabel: string;
  /** Optional empty state for the Applet-supplied list; Windows history keeps its own states. */
  emptyText?: string;
}
export function parseInputPaletteRequest(value: unknown): InputPaletteRequest {
  const object = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);
  const invalid = (): never => {
    throw Error('Invalid input palette request');
  };
  if (
    !object(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          'kind',
          'entries',
          'titles',
          'rows',
          'widths',
          'guide',
          'includeHistory',
          'manageLabel',
          'emptyText',
        ].includes(key),
    )
  )
    return invalid();
  if (
    typeof value.kind !== 'string' ||
    !['snippets', 'history'].includes(value.kind) ||
    !Array.isArray(value.entries) ||
    typeof value.guide !== 'boolean' ||
    typeof value.includeHistory !== 'boolean' ||
    typeof value.manageLabel !== 'string' ||
    !value.manageLabel.trim() ||
    (value.emptyText !== undefined &&
      (typeof value.emptyText !== 'string' || !value.emptyText.trim()))
  )
    return invalid();
  const ids = new Set<string>();
  for (const entry of value.entries) {
    if (
      !object(entry) ||
      Object.keys(entry).some((k) => !['id', 'name', 'text'].includes(k)) ||
      typeof entry.id !== 'string' ||
      !entry.id.trim() ||
      ids.has(entry.id) ||
      typeof entry.name !== 'string' ||
      !entry.name.trim() ||
      typeof entry.text !== 'string'
    )
      return invalid();
    ids.add(entry.id);
  }
  for (const key of ['titles', 'rows', 'widths'] as const) {
    const values = value[key];
    if (!object(values) || Object.keys(values).some((k) => !['snippets', 'history'].includes(k)))
      return invalid();
    for (const kind of ['snippets', 'history']) {
      const item = values[kind];
      if (
        key === 'titles'
          ? typeof item !== 'string' || !item.trim()
          : typeof item !== 'number' ||
            !Number.isSafeInteger(item) ||
            item < (key === 'widths' ? minimumInputPaletteWidth : 1)
      )
        return invalid();
    }
  }
  return structuredClone(value) as unknown as InputPaletteRequest;
}

export type InputPopupDirection = 'left' | 'right';
export interface InputPopupMetrics {
  rowHeight: number;
  chromeHeight: number;
}
export type InputPopupEntry = { id: string; name: string; preview?: string } & (
  { text: string } | { command: string }
);
export type InputPopupView = InputPopupMetrics & {
  id: string;
  title: string;
  rows: number;
  width: number;
  emptyText?: string;
  manageLabel?: string;
} & ({ source: 'items'; entries: InputPopupEntry[] } | { source: 'clipboard-history' });
export interface InputPopupRequest {
  ui: string;
  initialView: string;
  views: InputPopupView[];
  includeHistory?: boolean;
  labels?: Record<string, string>;
}

export function parseInputPopupRequest(value: unknown): InputPopupRequest {
  const invalid = (): never => {
    throw Error('Invalid input popup request');
  };
  const object = (v: unknown): v is Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v);
  const keys = (v: object, allowed: string[]) =>
    Object.keys(v).every((key) => allowed.includes(key));
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
  const integer = (v: unknown, minimum: number) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= minimum;
  if (
    !object(value) ||
    !keys(value, ['ui', 'initialView', 'views', 'includeHistory', 'labels']) ||
    !text(value.ui) ||
    !text(value.initialView) ||
    !Array.isArray(value.views) ||
    (value.includeHistory !== undefined && typeof value.includeHistory !== 'boolean') ||
    (value.labels !== undefined &&
      (!object(value.labels) ||
        Object.values(value.labels).some((label) => typeof label !== 'string')))
  )
    return invalid();
  const views = new Set<string>();
  for (const view of value.views) {
    if (
      !object(view) ||
      !keys(view, [
        'id',
        'title',
        'rows',
        'width',
        'rowHeight',
        'chromeHeight',
        'emptyText',
        'manageLabel',
        'source',
        'entries',
      ]) ||
      !text(view.id) ||
      views.has(view.id) ||
      !text(view.title) ||
      !integer(view.rows, 1) ||
      !integer(view.width, minimumInputPaletteWidth) ||
      !integer(view.rowHeight, 1) ||
      !integer(view.chromeHeight, 0) ||
      (view.emptyText !== undefined && !text(view.emptyText)) ||
      (view.manageLabel !== undefined && !text(view.manageLabel))
    )
      return invalid();
    views.add(view.id);
    if (view.source === 'clipboard-history' && view.entries === undefined) continue;
    if (view.source !== 'items' || !Array.isArray(view.entries)) return invalid();
    const entries = new Set<string>();
    for (const entry of view.entries) {
      if (
        !object(entry) ||
        !keys(entry, ['id', 'name', 'preview', 'text', 'command']) ||
        !text(entry.id) ||
        entries.has(entry.id) ||
        !text(entry.name) ||
        (entry.preview !== undefined && typeof entry.preview !== 'string') ||
        !(
          (typeof entry.text === 'string' && entry.command === undefined) ||
          (text(entry.command) && entry.text === undefined)
        )
      )
        return invalid();
      entries.add(entry.id);
    }
  }
  if (!views.has(value.initialView)) return invalid();
  return structuredClone(value) as unknown as InputPopupRequest;
}

export type InputPaletteSize = { width: number; height: number };
export type InputPaletteRectangle = InputPaletteSize & { x: number; y: number };
export const inputPaletteChromeHeight = (guide: boolean) => (guide ? 96 : 69);

export function inputPaletteResizedBounds(
  start: InputPaletteRectangle,
  area: InputPaletteRectangle,
  size: InputPaletteSize,
  guide: boolean,
  metrics?: InputPopupMetrics,
): InputPaletteRectangle {
  // Keep the title, management button, one row and resize grip reachable.
  const minWidth = Math.min(minimumInputPaletteWidth, area.width);
  const minHeight = Math.min(
    (metrics?.chromeHeight ?? inputPaletteChromeHeight(guide)) +
      (metrics?.rowHeight ?? inputPaletteRowHeight),
    area.height,
  );
  const x = Math.max(area.x, Math.min(start.x, area.x + area.width - minWidth));
  const y = Math.max(area.y, Math.min(start.y, area.y + area.height - minHeight));
  return {
    x,
    y,
    width: Math.round(Math.max(minWidth, Math.min(size.width, area.x + area.width - x))),
    height: Math.round(Math.max(minHeight, Math.min(size.height, area.y + area.height - y))),
  };
}

export function inputPaletteSelection(
  key: string,
  selected: number,
  count: number,
  pageSize: number,
) {
  const last = Math.max(0, count - 1);
  const next =
    key === 'home'
      ? 0
      : key === 'end'
        ? last
        : selected +
          (key === 'up'
            ? -1
            : key === 'down'
              ? 1
              : key === 'page-up'
                ? -pageSize
                : key === 'page-down'
                  ? pageSize
                  : 0);
  return Math.max(0, Math.min(last, next));
}

export function inputPaletteBounds(
  anchor: { x: number; y: number },
  area: { x: number; y: number; width: number; height: number },
  rowCount: number,
  displayRows = defaultInputPaletteRows,
  guide = true,
  size?: InputPaletteSize,
  displayWidth = defaultInputPaletteWidth,
  metrics?: InputPopupMetrics,
) {
  const chromeHeight = metrics?.chromeHeight ?? inputPaletteChromeHeight(guide);
  const rowHeight = metrics?.rowHeight ?? inputPaletteRowHeight;
  const width = Math.min(
    Math.max(minimumInputPaletteWidth, size?.width ?? displayWidth),
    area.width,
  );
  const bottom = area.y + area.height;
  const below = bottom - anchor.y - 4;
  const above = anchor.y - 16 - area.y;
  const rowsThatFit = Math.floor((Math.max(above, below) - chromeHeight) / rowHeight);
  const rows = Math.max(1, Math.min(displayRows, rowCount, rowsThatFit));
  const height = Math.min(
    area.height,
    size ? Math.max(chromeHeight + rowHeight, size.height) : chromeHeight + rows * rowHeight,
  );
  const y = below >= above ? anchor.y + 4 : anchor.y - 16 - height;
  return {
    x: Math.max(area.x, Math.min(anchor.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, bottom - height)),
    width,
    height,
  };
}

export interface InputPaletteModel {
  session: string;
  view: number;
  kind: string;
  selected: number;
  scrollTop: number;
  restoreScroll: boolean;
  rows: { name: string; preview: string; thumbnail?: string; title?: string }[];
  title: string;
  keys: string;
  keyHelp: string;
  manage: string;
  guide: boolean;
  resize: string;
  empty: string;
  views: string[];
  labels?: Record<string, string>;
}
export interface InputPaletteApi {
  resize(
    session: string,
    view: number,
    phase: 'start' | 'move' | 'end',
    x: number,
    y: number,
  ): void;
  ready(session: string, view: number): void;
  models(callback: (model: InputPaletteModel | null) => void): void;
  choose(session: string, view: number, index: number): void;
  manage(session: string, view: number): void;
  scroll(session: string, view: number, top: number): void;
  captureView(callback: (session: string, view: number) => void): void;
  viewState(session: string, view: number, top: number): void;
  selected(callback: (session: string, view: number, index: number) => void): void;
  navigate(
    callback: (session: string, view: number, direction: InputPopupDirection) => string | undefined,
  ): void;
  close(session: string, view: number): void;
}
