import type { TitlebarBuiltin, TitlebarSide } from './titlebar';

export type TitlebarCommandAction = `command:${string}`;
export type TitlebarVisual = {
  defaultIcon?: ReturnType<typeof import('./titlebar').titlebarButtonIcon>;
  icon?: import('./ribbon').RibbonBuiltinIcon;
  displayStyle?: import('./bar-layout').BarDisplayStyle;
  assetId?: string;
};
export type TitlebarButton = TitlebarVisual & {
  id: string;
  title: string;
  operation: TitlebarBuiltin | TitlebarCommandAction;
};
export type TitlebarGroupView = TitlebarVisual & {
  id: string;
  title: string;
  children: (TitlebarButton | { id: string; separator: true; title?: string })[];
};
export type TitlebarView = Record<TitlebarSide, (TitlebarButton | TitlebarGroupView)[]> & {
  showName: boolean;
  showMark: boolean;
};

export interface WindowBarViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WindowBarRegion = 'titlebar' | 'statusbar';
export interface WindowBarModel {
  schemaVersion: 1;
  contextId: 'primary';
  region: WindowBarRegion;
  revision: number;
  dark: boolean;
  version: string;
  paletteKey: string;
  titlebar?: TitlebarView;
  maximized: boolean;
  runningApplets: number;
  jobs: {
    active: number;
    ended: number;
    attention: number;
    completed: number;
    failed: number;
    canceled: number;
  };
  activeNotificationCount: number;
  speechPlaybackEnabled: boolean;
  update: {
    busy: boolean;
    blocked: boolean;
    phase: string;
    cancellable: boolean;
    progress?: {
      name: string;
      index: number;
      count: number;
      receivedBytes: number;
      totalBytes?: number;
    };
  };
  /** Opaque host-issued IDs. Unavailable operations are omitted. */
  actions: Partial<
    Record<
      | TitlebarCommandAction
      | 'back'
      | 'forward'
      | 'ribbonToggle'
      | 'palette'
      | 'notifications'
      | 'jobsActive'
      | 'jobsEnded'
      | 'jobsAttention'
      | 'soundToggle'
      | 'minimize'
      | 'maximize'
      | 'close'
      | 'update'
      | 'cancel',
      string
    >
  >;
}
export interface WindowBarAction {
  sessionId: string;
  requestId: string;
  actionId: string;
}
export type TitlebarMenuAnchor = Pick<WindowBarViewport, 'x' | 'width'> & { id: string };
export type TitlebarMenuEntry = 'pointer' | 'first' | 'last';
export type TitlebarMenuExit = 'opener' | 'next' | 'previous';
export type TitlebarMenuRequest =
  | { sessionId: string; type: 'dismiss' }
  | {
      sessionId: string;
      type: 'toggle' | 'hover' | 'open';
      id: string;
      anchors: TitlebarMenuAnchor[];
      entry: TitlebarMenuEntry;
    };
export type TitlebarMenuState =
  { id: string } | { id: null; restore?: { id: string; exit: TitlebarMenuExit } };
/** Private bridge for host-owned title/status bars. */
export interface WindowBarApi {
  connect(): Promise<{ sessionId: string; snapshot: WindowBarModel }>;
  ready(sessionId: string): Promise<void>;
  invoke(action: WindowBarAction): Promise<unknown>;
  onChanged(callback: (model: WindowBarModel) => void): () => void;
  onFocus(callback: (edge: 'first' | 'last') => void): () => void;
}
export interface TitlebarApi extends WindowBarApi {
  asset(id: string): Promise<{ dataUrl: string; monochrome?: boolean }>;
  menu(request: TitlebarMenuRequest): Promise<void>;
  onMenuChanged(callback: (state: TitlebarMenuState) => void): () => void;
}
