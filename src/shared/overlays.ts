import type { UiCommand } from './commands';
import { validCommandId } from './command-id';
import type { TitlebarMenuAnchor, TitlebarMenuEntry, TitlebarMenuExit } from './window-bars';

/** Host-owned content; presentation providers may implement each kind independently. */
export interface CommandPaletteRequest {
  requestId: string;
  mode: 'execute';
  initialCommandId?: string;
}
export function validSettingsPaletteRequest(request: CommandPaletteRequest): boolean {
  return (
    !!request &&
    request.mode === 'execute' &&
    validCommandId(request.initialCommandId) &&
    Object.keys(request).every((key) => ['requestId', 'mode', 'initialCommandId'].includes(key))
  );
}
export type CommandPaletteResult =
  { status: 'executed'; commandId: string } | { status: 'cancelled'; reason: string };
export interface CommandPaletteModel {
  schemaVersion: 1;
  id: string;
  contextId: 'primary';
  kind: 'command-palette';
  revision: number;
  dark: boolean;
  language?: import('./host-language').HostLanguage;
  modal: true;
  content: {
    commands: UiCommand[];
    pins: string[];
    shortcuts: Record<string, string[]>;
    triggers?: Record<string, import('./command-triggers').CommandTriggerMark[]>;
    busy: boolean;
    error: string;
    initialCommandId?: string;
  };
}
export interface RibbonGroupModel {
  schemaVersion: 1;
  id: string;
  contextId: 'primary';
  kind: 'ribbon-group';
  revision: number;
  dark: boolean;
  modal: true;
  content: {
    groupId: string;
    title: string;
    anchor: import('./ribbon').RibbonAnchor;
    parent: import('./workspace-ui').RibbonView['items'][number];
    /** Source ribbon rectangle in the same host CSS coordinates as anchor. */
    viewport?: import('./ribbon').RibbonAnchor;
    displayMode?: import('./ribbon').RibbonDisplayMode;
    buttonSpacing?: import('./ribbon').RibbonButtonSpacing;
    items: import('./workspace-ui').RibbonView['items'];
  };
}
export interface TitlebarMenuModel {
  schemaVersion: 1;
  id: string;
  contextId: 'primary';
  kind: 'titlebar-group';
  revision: number;
  dark: boolean;
  modal: false;
  content: {
    anchor: TitlebarMenuAnchor;
    title: string;
    entry: TitlebarMenuEntry;
    items: (
      | (import('./window-bars').TitlebarVisual & { id: string; title: string; actionId?: string })
      | { id: string; separator: true; title?: string }
    )[];
  };
}
export type OverlayModel = CommandPaletteModel | RibbonGroupModel | TitlebarMenuModel;
export type TitlebarMenuAction =
  | { id: string; type: 'titlebarChoose'; groupId: string; actionId: string; requestId: string }
  | { id: string; type: 'titlebarMove'; groupId: string; direction: -1 | 1 }
  | { id: string; type: 'titlebarClose'; groupId: string; exit: TitlebarMenuExit };
export type CommandPaletteAction =
  | { id: string; type: 'dismiss' }
  | { id: string; type: 'choose'; commandId: string }
  | { id: string; type: 'openTriggerSettings'; commandId: string }
  | { id: string; type: 'togglePin'; commandId: string }
  | { id: string; type: 'movePin'; commandId: string; direction: -1 | 1; visibleIds: string[] };
export type OverlayAction =
  | CommandPaletteAction
  | TitlebarMenuAction
  | { id: string; type: 'ribbonChoose'; actionId: string; requestId: string };
export interface WorkspaceOverlayApi {
  connect(): Promise<{ sessionId: string; snapshot: RibbonGroupModel | TitlebarMenuModel }>;
  ready(sessionId: string, options?: { reusable?: boolean; modelId?: string }): Promise<void>;
  act(action: OverlayAction): Promise<void>;
  asset(id: string): Promise<{ dataUrl: string }>;
  onChanged(callback: (model: RibbonGroupModel | TitlebarMenuModel) => void): () => void;
  onSuspended?(callback: () => void): () => void;
}
/** Only exposed to the fixed host-owned command palette. */
export interface CommandPaletteViewApi {
  connect(): Promise<{ sessionId: string; snapshot: CommandPaletteModel }>;
  ready(sessionId: string, modelId: string): Promise<void>;
  measure(sessionId: string, card: { x: number; y: number; width: number; height: number }): Promise<void>;
  act(action: CommandPaletteAction): Promise<void>;
  onChanged(callback: (model: CommandPaletteModel) => void): () => void;
  onSuspended(callback: () => void): () => void;
}
