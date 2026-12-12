import type { ExtensionSnapshot, GlobalHotKeyStatus, HostSnapshot } from './contracts';
import type { UiCommand } from './commands';
import type { SettingsPageDefinition, SettingsItem } from './settings-catalog';
import type { SettingsEdit } from './settings-editing';
import type { CommandPaletteRequest, CommandPaletteResult } from './overlays';
export function isTriggerWorkspace(
  value: unknown,
): value is 'command-center' | 'gesture-assignments' {
  return value === 'command-center' || value === 'gesture-assignments';
}

export interface SettingsPageRequest {
  id: string;
  route: 'settings' | 'extensions' | 'system-management';
  kind: 'settings';
  context:
    | 'full'
    | 'applet'
    | 'command-center'
    | 'gesture-assignments'
    | 'custom-commands'
    | 'applet-management';
  pageId?: string;
  sidebarWidth?: number;
  hostWidth?: number;
}
export function isTriggerPageRequest(
  request: SettingsPageRequest,
  view?: import('./system-management').ManagementView,
) {
  return (
    request.pageId === 'command-triggers' &&
    isTriggerWorkspace(request.context) &&
    request.route === 'system-management' &&
    (!view || view === (request.context === 'command-center' ? 'commands' : 'gesture-assignments'))
  );
}
export function isManagementSettingsContext(value: unknown) {
  return isTriggerWorkspace(value) || value === 'custom-commands' || value === 'applet-management';
}
export function isManagementSettingsRequest(
  request: SettingsPageRequest,
  view?: import('./system-management').ManagementView,
) {
  return (
    isTriggerPageRequest(request, view) ||
    (request.route === 'system-management' &&
      request.context === 'custom-commands' &&
      request.pageId === 'custom-commands' &&
      (!view || view === 'custom-commands')) ||
    (request.route === 'system-management' &&
      request.context === 'applet-management' &&
      request.pageId === 'applets' &&
      (!view || view === 'applet-management'))
  );
}
/** Page values are an allowlisted projection, never Settings or HostSnapshot. */
export interface SettingsPageModel {
  schemaVersion: 2;
  id: string;
  contextId: 'primary';
  kind: 'settings';
  revision: number;
  dark: boolean;
  content: {
    context: SettingsPageRequest['context'];
    sidebarWidth: number;
    hostWidth: number;
    showHints: boolean;
    language: import('./host-language').HostLanguage;
    page: SettingsPageDefinition;
    values: Record<string, unknown>;
    jsonValues?: Record<string, unknown>;
    defaults?: Record<string, unknown>;
    navigation: Pick<SettingsPageDefinition, 'id' | 'title' | 'owner' | 'appletIcon'>[];
    query: string;
    results: (SettingsItem & { pageTitle: string })[];
    move?: { id: string; itemId: string; pageId: string; completed?: boolean };
    editing: {
      sessionId: string;
      editRevision: number;
      pending: boolean;
      error: string;
      mode: 'form' | 'json';
    };
    actions: Record<string, string>;
    auxiliary: SettingsPageAuxiliary;
  };
}
export type SettingsStorageBadgeScope = 'shared' | 'device' | 'local';

export interface GestureResetFolder {
  kind: import('./trigger-stacks').TriggerStackKind;
  directory: string;
  created: number;
  updated: number;
  removed: number;
}
export interface SettingsPageAuxiliary {
  extensionEnablement?: import('./extension-enablement').ExtensionEnablementSettings;
  generationPreviewJson?: readonly string[];
  gestureAssignments?: {
    layout: import('./gesture-assignment-layout').GestureAssignmentLayout;
    layoutUnavailable: boolean;
    fileIssues?: import('./trigger-stacks').GestureFileIssue[];
    history?: import('./system-management').ManagementHistory;
    target?: Extract<
      import('./system-management').ManagementAssignmentTarget,
      { view: 'gesture-assignments' }
    >;
    management?: import('./system-management').ManagementPresentation;
  };
  generationAiNotice?: import('./i18n').HostTextKey;
  mcpIntegrationNotice?: import('./i18n').HostTextKey;
  appletMcpModules?: { modules: import('./mcp-tool-modules').McpToolModuleState[]; error?: string };
  commandCenter?: {
    layout: import('./command-center-layout').CommandCenterLayout;
    unavailable: boolean;
    target?: Extract<
      import('./system-management').ManagementAssignmentTarget,
      { view: 'commands' }
    >;
    history?: import('./system-management').ManagementHistory;
    management?: import('./system-management').ManagementPresentation;
    gestureFileIssues?: import('./trigger-stacks').GestureFileIssue[];
  };
  commandSets?: import('./command-sets').CommandSetsSnapshot;
  automation?: import('./automation').AutomationState;
  customThemes?: import('./contracts').SettingOption[];
  startPages?: import('./contracts').SettingOption[];
  commandReferences?: import('./command-text').CommandReference[];
  pageReferences?: import('./page-links').PageReference[];
  commandPins?: string[];
  mcpAccess?: import('./settings-mcp-access').SettingsMcpAccess;
  commandAssignments?: { shortcuts: string[]; gestures: string[]; 'touchpad-gestures': string[] };
  triggerExecutionModes?: Record<import('./trigger-stacks').TriggerStackKind, 'first' | 'all'>;
  triggerEnablement?: Record<import('./command-triggers').CommandTriggerKind, boolean>;
  touchpadReleaseSwipes?: boolean;
  touchpadInputEnablement?: Record<import('./touchpad-gestures').TouchpadGestureId, boolean>;
  touchpad?: import('./touchpad-gestures').TouchpadSnapshot;
  touchpadShortcuts?: import('./keybindings').Keybinding[];
  appletManagement?: {
    target?: Extract<import('./system-management').ManagementCenterTarget, { view: 'applet-management' }>;
    management?: import('./system-management').ManagementPresentation;
    history?: import('./system-management').ManagementHistory;
    assignments: { shortcuts: string[]; gestures: string[] };
    packagesAvailable: boolean;
    mutableIds: string[];
    busy: boolean;
    discoveryIssueCount: number;
    catalogRevision?: number;
  };
  shortcutCapture?: { token: string; key: string; sequence: number };
  customCommands?: {
    files?: Record<string, string>;
    history?: import('./system-management').ManagementHistory;
    target?: Extract<
      import('./system-management').ManagementAssignmentTarget,
      { view: 'custom-commands' }
    >;
    management?: import('./system-management').ManagementPresentation;
    fileIssues?: import('./custom-commands').CustomCommandFileIssue[];
    types: import('./custom-commands').CustomCommandDescriptor[];
    summaries: import('./custom-commands').CustomCommandSummary[];
    revision: string;
  };
  storage?: {
    canSwitch: boolean;
    local: boolean;
    /** Display scope for a page's fixed primary settings. */
    badge?: SettingsStorageBadgeScope;
    signature: string;
    revision: number;
    files: { scope: 'shared' | 'device' | 'local'; name: string }[];
  };
  dataFolder?: import('./data-folder').DataFolderInfo;
  settingsFiles?: {
    scope: 'shared' | 'device';
    path: string;
    recovered: boolean;
    errors: string[];
    canRestore: boolean;
  }[];
  settingsHealth?: {
    restartRequired: boolean;
    reasons: string[];
    errors: string[];
    recovered: boolean;
    canRestore: boolean;
    busy: boolean;
    launchRecovery?: boolean;
  };
  imageAi?: {
    connections: { id: string; apiKeyConfigured: boolean; keyRevision: string; error?: string }[];
  };
  ai?: {
    connections: { id: string; apiKeyConfigured: boolean; keyRevision: string; error?: string }[];
    jobs: import('./ai').AiJob[];
  };
  tts?: {
    connections: { id: string; apiKeyConfigured: boolean; keyRevision: string; error?: string }[];
    jobs: import('./tts').TtsJob[];
  };
  notificationSpeech?: {
    connections: { id: string; name: string; configured: boolean }[];
    defaultConnectionId?: string;
    jobs: import('./tts').TtsJob[];
  };
  notificationTypes?: import('./notification-types').NotificationTypeEntry[];
  notificationSound?: {
    playback?: import('./setting-assets').AudioPreviewState;
    enabled: boolean;
    error: string;
  };
  applets?: ExtensionSnapshot[];
  commands?: UiCommand[];
  statuses?: GlobalHotKeyStatus[];
  launch?: HostSnapshot['launch'];
  runtime?: HostSnapshot['runtime'];
  graphics?: import('./graphics').GraphicsDiagnostics;
  aboutStats?: { commandCount: number; availableCommandCount: number };
  appletStats?: { commandCount: number; availableCommandCount: number };
  hostStartupTiming?: import('./host-startup-timing').HostStartupTiming;
  version?: string;
  updates?: HostSnapshot['updates'];
  mcpToolModules?: { error?: string };
}
/** Display-only index; contains no setting values, edit session or action handles. */
export type SettingsIndexModel = Pick<
  SettingsPageModel['content'],
  'navigation' | 'query' | 'results' | 'language'
> & { page: { id: string } };
export type SettingsPageOperation =
  | {
      kind: 'edit';
      action: Exclude<SettingsEdit, { type: 'values' | 'select-page' }>;
    }
  | { kind: 'invoke'; actionId: string; args?: unknown[] }
  | { kind: 'select'; pageId: string }
  | { kind: 'sidebar-width'; width: number }
  | { kind: 'viewport'; width: number }
  | { kind: 'search'; text: string }
  | { kind: 'move'; itemId: string }
  | { kind: 'moved'; requestId: string; pageId: string };
export function opensAppletManagement(operation: SettingsPageOperation): boolean {
  return (
    (operation.kind === 'select' && operation.pageId === 'applets') ||
    (operation.kind === 'move' &&
      (operation.itemId === 'applets/management' || operation.itemId === 'about/updateSource'))
  );
}

/** UI selection state lives for the primary context, independently of a native View. */
export interface SettingsNavigationState {
  query: string;
  move?: SettingsPageModel['content']['move'];
}
export interface SettingsPageAction {
  id: string;
  type: 'settings';
  sessionId: string;
  editRevision: number;
  operationId: string;
  operation: SettingsPageOperation;
}
export interface SettingsPageConnection {
  connectionId: string;
  snapshot: SettingsPageModel;
}
export interface SettingsInputModeRequest {
  sessionId: string;
  pageId: string;
  actionId: string;
  recording: boolean;
}
export type SettingsPaletteRequest = Pick<
  SettingsInputModeRequest,
  'sessionId' | 'pageId' | 'actionId'
> &
  ({ kind: 'open'; request: CommandPaletteRequest } | { kind: 'cancel'; requestId: string });
export type SettingsImagePreviewRequest = Pick<
  SettingsInputModeRequest,
  'sessionId' | 'pageId' | 'actionId'
> & {
  requestId: string;
  serverId: string;
  prompt: string;
};
export type SettingsPageNavigationAction =
  | { action: 'openGenerationAi' }
  | { action: 'openAssignments'; destinationPageId: string };
export type SettingsPageLinkRequest = Pick<
  SettingsInputModeRequest,
  'sessionId' | 'pageId' | 'actionId'
> &
  (
    | (SettingsPageNavigationAction & { target?: never; view?: never; assignment?: never })
    | { target: import('./description-text').PageLinkTarget; view?: never; assignment?: never }
    | {
        view: import('./system-management').ManagementView;
        assignment?: import('./system-management').ManagementAssignmentTarget;
        target?: never;
      }
  );
/** Trusted host renderer only; never exposed in an Applet preload. */
export interface SettingsPageApi {
  previewImage(connectionId: string, request: SettingsImagePreviewRequest): Promise<string[]>;
  navigate?(connectionId: string, request: SettingsPageLinkRequest): Promise<void>;
  index(): Promise<SettingsIndexModel>;
  open(request: SettingsPageRequest): Promise<SettingsPageConnection>;
  get(connectionId: string): Promise<SettingsPageModel>;
  acknowledge?(connectionId: string, revision: number): Promise<void>;
  act(
    connectionId: string,
    action: SettingsPageAction,
  ): Promise<{ model: SettingsPageModel; result: unknown }>;
  input?(connectionId: string, request: SettingsInputModeRequest): Promise<void>;
  palette?(
    connectionId: string,
    request: SettingsPaletteRequest,
  ): Promise<CommandPaletteResult | void>;
  close(connectionId: string): Promise<void>;
  onChanged(callback: (connection: SettingsPageConnection) => void): () => void;
}
