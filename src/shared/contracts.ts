export interface HostSettings {
  desktopDisplayOffSeconds: number;
  desktopAutoLockEnabled: boolean;
  desktopAutoLockMinutes: number;
  language: import('./host-language').HostLanguage;
  theme: string;
  ribbonTheme: string;
  titlebarTheme: string;
  statusbarTheme: string;
  zoomFactor: number;
  uiFontFamily: string;
  monospaceFontFamily: string;
  accentColor: import('./appearance').AccentColor;
  customAccentDark: string;
  customAccentLight: string;
  showHints: boolean;
  titlebarShowName: boolean;
  titlebarShowMark: boolean;
  showStatusBar: boolean;
  ribbonExpandOnHover: boolean;
  ribbonDisplayMode: import('./ribbon').RibbonDisplayMode;
  ribbonExpandedWidth: number;
  ribbonHoverCollapseDelayMs: number;
  ribbonButtonSpacing: import('./ribbon').RibbonButtonSpacing;
  overlayBackground: 'blur' | 'transparent' | 'translucent';
  overlayShadow: boolean;
  speechPlaybackEnabled: boolean;
  speechPlaybackVolume: number;
  notificationSoundEnabled: boolean;
  notificationSoundVolume: number;
  notificationSoundMode: 'queued' | 'overlay';
  notificationBannerPosition: import('./notifications').NotificationBannerPosition;
  notificationBannerShadow: boolean;
  notificationDesktopShadow: boolean;
  windowCloseAction: import('./window-behavior').WindowCloseAction;
  logFileRetentionCount: number;
  debugLogging: boolean;
  auditLogMasking: boolean;
  recordSpeechText: boolean;
  httpErrorLogMasking: boolean;
  cacheEnabled: boolean;
  cacheRetentionDays: number;
  fileWatchAssistanceEnabled: boolean;
  fileWatchAssistanceIntervalSeconds: number;
  startupWindowDisplay: import('./window-behavior').StartupWindowDisplay;
  startPage: import('./start-page').StartPage;
  startAtLogon: boolean;
  runAsAdministrator: boolean;
  hardwareAcceleration: boolean;
  graphicsBackend: import('./graphics').GraphicsBackend;
  trayClickCommand: string;
}
export interface ExtensionSettings extends Partial<
  import('./applet-common-settings').AppletCommonValues
> {
  enabled: boolean;
  updateSource?: string;
  pages?: Record<string, { display: import('./applet-pages').PageDisplay }>;
  settings: Record<string, unknown>;
}
export interface Settings {
  extensionEnablement?: import('./extension-enablement').SharedExtensionEnablement;
  customCommands?: import('./custom-commands').CustomCommandBlock;
  tts?: import('./tts').TtsConfiguration;
  ai?: import('./ai').AiSettings;
  imageAi?: import('./image-ai').ImageAiSettings;
  notificationPreferences?: import('./notification-types').NotificationPreferences;
  appletOrder: string[];
  commandTriggerOptions?: import('./command-trigger-options').CommandTriggerOptions;
  touchpadGestures?: import('./touchpad-gestures').TouchpadGestureSettings;
  gestures?: import('./gestures').GestureSettings;
  gestureDefaultsInitialized?: string[];
  keybindings?: import('./keybindings').Keybinding[];
  keybindingOptions?: import('./keybindings').KeybindingOptions;
  keybindingDefaultsInitialized?: string[];
  schemaVersion: 1;
  host: HostSettings;
  updates: UpdateSettings;
  extensions: Record<string, ExtensionSettings>;
  shortcuts: Record<string, string[]>;
  globalShortcutCommands: string[];
  trayCommands: string[];
  titlebar: import('./titlebar').TitlebarLayout;
  trayMenu?: import('./tray-menu').TrayMenuItem[];
  pinnedCommands: string[];
  ribbon: import('./ribbon').RibbonLayout;
  /** Opaque legacy data retained on save; never used for host presentation. */
  profile?: unknown;
}
export interface SettingsSnapshot<T = Settings> {
  value: T;
  revision: number;
  path: string;
  syncError?: string;
  recovered?: boolean;
}
export interface Command {
  id: string;
  title: string;
  description?: string;
  category?: string;
  defaults?: import('./command-defaults').CommandDefaults;
}
export interface DeclaredCommand extends Command {
  /** Read-only compatibility marker for retired Shell-only commands. */
  retiredShellCommand?: true;
  automation?: boolean;
  activateOnExecute?: boolean;
  aliases?: string[];
}
export interface AppletCommand extends DeclaredCommand {
  collection?: {
    id: string;
    rowId: string;
    providerId: string;
    tab: string;
    serviceContract: string;
    editAction?: string;
  };
  completion?: 'accepted' | 'handlerReturned';
  disabledReason?: string;
  available: boolean;
  hidden?: boolean;
}
export interface TrayItem {
  title: string;
  command: string;
}
export interface SettingDefinition {
  /** Presentation only. Conditions compare this Applet's effective top-level settings. */
  visibleWhen?: { key: string; equals: unknown } | { key: string; equals: unknown }[];
  automation?: boolean;
  secret?: boolean;
  localOnly?: boolean;
  generateCommands?: ('on' | 'off' | 'toggle')[];
  key: string;
  title: string;
  type:
    | 'boolean'
    | 'number'
    | 'string'
    | 'registered-image'
    | 'json'
    | 'select'
    | 'shortcut-list'
    | 'string-list'
    | 'object-list';
  description?: string;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  step?: number;
  integer?: boolean;
  required?: boolean;
  options?: SettingOption[];
  dynamic?: boolean;
  fields?: SettingDefinition[];
  itemTitle?: string;
  aliases?: string[];
  format?: 'directory' | 'url';
  directoryBase?: 'space';
  numericOptions?: boolean;
  /** Edit a scalar list field only when a sibling has this value. Storage is unchanged. */
  enabledWhen?: { key: string; equals: string | number | boolean };
  /** Opt-in read-only summary table with grouped editing. */
  list?: {
    uniqueKeys?: string[];
    columns: string[];
    titleKey: string;
    descriptionKey?: string;
    enabledKey?: string;
    idKey?: string;
    imageKey?: string;
    confirmDelete?: boolean;
    showIndex?: boolean;
  };
  /** Nested storage path for an object-list field; never a JavaScript expression. */
  propertyPath?: string[];
}
export interface SettingOption {
  label: string;
  value: string;
}
export interface SettingAction {
  title: string;
  command: string;
  /** Place this action inside an existing top-level setting field. Presentation only. */
  settingKey?: string;
  /** Attached actions default to inline; below starts a separate action row. */
  placement?: 'inline' | 'below';
  appearance?: 'standard' | 'filled';
  icon?: import('./ribbon').RibbonBuiltinIcon;
  /** The required title remains the accessible name and tooltip. */
  iconOnly?: boolean;
  description?: string;
  successMessage?: string;
}
/** Presentation only: references existing settings, page display fields and actions. */
export interface SettingSection {
  id: string;
  title: string;
  description?: string;
  settings?: string[];
  /** Display controls for this Applet's static pages, rendered before settings. */
  pages?: string[];
  /** Host-owned publication controls for modules declared by this Applet. */
  mcpModules?: string[];
  actions?: string[];
  collapsible?: boolean;
}
export interface ExtensionManifest extends Partial<
  import('./applet-common-settings').AppletCommonValues
> {
  requiredCorePlugins?: import('./core-plugins/catalog').CorePluginId[];
  mcpToolModules?: import('./mcp-tool-modules').AppletMcpModuleDeclaration[];
  speechArchive?: import('./tts-sequences').SpeechArchiveSettings;
  serviceProviders?: import('./providers').ServiceProviderDeclaration[];
  settingsProviders?: import('./providers').SettingsProviderDeclaration[];
  commandCollections?: import('./providers').CommandCollectionDeclaration[];
  localization?: import('./applet-localization').AppletLocalizationDeclaration;
  ribbonItems?: import('./ribbon').AppletRibbonItem[];
  customCommandTypes?: import('./custom-commands').CustomCommandType[];
  pageActions?: { id: string; parameters?: Record<string, 'string' | 'number' | 'boolean'> }[];
  pageCollections?: import('./page-collections').PageCollectionDefinition[];
  notificationTypes?: import('./notification-types').NotificationTypeDefinition[];
  defaultGestureBindings?: import('./gestures').GestureBinding[];
  apiVersion: 1;
  id: string;
  name: string;
  displayName?: string;
  version: string;
  minimumHostVersion?: string;
  platforms?: import('./platform-support').DesktopPlatform[];
  requestAdministrator?: boolean;
  updateRepository?: string;
  description?: string;
  runtime: 'node' | 'dotnet' | 'native' | 'web';
  icon?: import('./ribbon').RibbonBuiltinIcon;
  iconImage?: string;
  tagline?: string;
  entry: string;
  type?: string;
  capabilities?: string[];
  settings?: SettingDefinition[];
  settingActions?: SettingAction[];
  settingSections?: SettingSection[];
  settingsTabs?: import('./setting-tabs').AppletSettingsTab[];
  commands?: DeclaredCommand[];
  defaultKeybindings?: import('./keybindings').KeybindingDefault[];
  webAccounts?: import('./web-accounts').WebAccountDefinition;
  pages?: import('./applet-pages').AppletPageDefinition[];
}
export type AppletStartupPhase = 'prepare' | 'process' | 'activate' | 'validate';
export interface AppletStartupPhaseTiming {
  phase: AppletStartupPhase;
  durationMs: number;
}
export type ExecutionPrivilege = 'normal' | 'administrator';

export interface ExtensionSnapshot extends ExtensionManifest {
  requiredCorePluginStates?: import('./core-plugins/catalog').CorePluginState[];
  iconImageUrl?: string;
  executionPrivilege?: ExecutionPrivilege;
  collection?: import('./page-collections').CollectionBinding;
  sourceKind?: 'builtin' | 'external';
  displayName: string;
  folder: string;
  state: 'stopped' | 'waiting' | 'starting' | 'running' | 'stopping' | 'error' | 'unsupported' | 'blocked';
  scheduledStartAt?: number;
  startupTiming?: {
    durationMs: number;
    outcome: 'success' | 'error';
    phases?: AppletStartupPhaseTiming[];
  };
  error: string | null;
  enabled: boolean;
  commands: AppletCommand[];
  tray: TrayItem[];
  settingOptions: Record<string, SettingOption[]>;
}
export type LogCategory = 'normal' | 'audit';
export interface LogEntry {
  time: string;
  level: string;
  category?: LogCategory;
  source: string;
  message: string;
  audit?: import('./audit-log').AuditDetail;
  auditUnavailable?: boolean;
}
export interface HostSnapshot {
  revision: number;
  corePlugins: import('./core-plugins/catalog').CorePluginState[];
  keyRecordingProvider?: 'windows-desktop';
  navigationHistory: import('./navigation').HistoryAvailability;
  ribbonDisplayMode?: import('./ribbon').RibbonDisplayMode;
  navigation: import('./workspace-ui').NavigationState;
  overlay: { active: boolean; kind: string | null };
  appletApi?: {
    permissions: import('./appdock-api').AppletApiPermissions;
    error?: string;
  };
  launch: LaunchState;
  webPages: Record<string, import('./web-content').WebPageState>;
  startupReady: boolean;
  uiReady: boolean;
  windowVisible: boolean;
  updates: UpdateState;
  globalHotKeys: GlobalHotKeyStatus[];
  settings: SettingsSnapshot;
  extensions: ExtensionSnapshot[];
  version: string;
  dataDirectory: string;
  sharedDirectory: string;
  runtime: { electron: string; chrome: string; node: string; platform: string; arch: string };
  dark: boolean;
}
export interface GlobalHotKeyStatus {
  commandId: string;
  shortcut: string;
  registered: boolean;
  error?: string;
  backend?: 'hook';
  inputKeys?: string[];
  effectiveBlockOriginalInput?: boolean;
}
export interface DockApi {
  gesturePractice: import('./gesture-practice').GesturePracticeApi;
  gestureIndicators: import('./gesture-html').GestureHtmlApi;
  onOverlayState(callback: (state: HostSnapshot['overlay']) => void): () => void;
  settingAssets: import('./setting-assets').SettingAssetsApi;


  settingsPage: import('./settings-page').SettingsPageApi;
  settingsEditing(): Promise<import('./settings-editing').SettingsInputState>;
  settingsEditingMetadata(): Promise<Omit<import('./settings-editing').SettingsInputState, 'value'>>;
  flushSettings(): Promise<void>;
  onSettingsSidebarWidth(callback: (width: number) => void): () => void;
  editSettings(
    request: import('./settings-editing').SettingsEditRequest,
  ): Promise<import('./settings-editing').SettingsInputState>;
  onSettingsEditingChanged(callback: () => void): () => void;
  pages: import('./host-pages').HostPageApi;
  onOperationFeedback(
    callback: (event: import('./operation-feedback').OperationFeedbackEvent) => void,
  ): () => void;
  focusRibbon(edge: 'first' | 'last'): Promise<void>;
  onRibbonFocusHost(callback: (edge: 'before' | 'after') => void): () => void;
  navigate(route: string | null, restore?: true): Promise<void>;
  ribbonViewport(
    bounds: { x: number; y: number; width: number; height: number } | null,
  ): Promise<void>;
  overlayViewport(
    bounds: { x: number; y: number; width: number; height: number } | null,
  ): Promise<void>;
  automation(
    action: import('./automation').AutomationAction,
  ): Promise<import('./automation').AutomationReply>;
  restoreSettingsBackup(revision: number): Promise<SettingsSnapshot | null>;
  refreshLaunchState(): Promise<LaunchState>;
  onFlushSettingsInputs(callback: (id: string) => void): () => void;
  settingsInputsFlushed(id: string): Promise<void>;
  acceptLocalShortcut(keys: string[], code: string): boolean;
  onLocalShortcutFailed(callback: () => void): () => void;
  dispatchShortcut(
    key: string | readonly string[],
  ): Promise<{ executed: number; failed: number } | undefined>;

  webNavigate(id: string, action: 'back' | 'forward' | 'reload' | 'home'): Promise<void>;
  cancelUpdates(): Promise<boolean>;
  checkAllUpdates(): Promise<UpdateState>;
  installUpdates(target: 'all' | 'host' | 'applets' | string): Promise<UpdateState>;
  onAppletPage(callback: (key: string | null) => void): () => void;
  openAppletPage(extensionId: string, pageId: string, navigationRequest?: number): Promise<void>;
  pageViewport(
    key: string | null,
    bounds: { x: number; y: number; width: number; height: number } | null,
  ): Promise<void>;
  chooseDirectory(options?: { current: string; base?: 'space' }): Promise<string | null>;
  checkUpdates(id?: string): Promise<UpdateResult>;
  openReleases(id?: string): Promise<void>;
  startExtensionNow(id: string): Promise<void>;
  retryGlobalHotKeys(): Promise<void>;
  setShortcutRecording(recording: boolean): Promise<void>;
  setShortcutCapture(request: { token: string; active: boolean; allowWin: boolean }): Promise<void>;
  onShortcutCaptured(
    callback: (event: { token: string; key: string; sequence: number }) => void,
  ): () => void;
  ownsGlobalShortcut(key: string): boolean;
  onHostCommand(callback: (id: string) => void): () => void;
  onPaletteExecuted(callback: () => void): () => void;
  snapshot(): Promise<HostSnapshot>;
  snapshot(afterRevision: number | undefined): Promise<HostSnapshot | undefined>;
  hostUiRendered(): Promise<void>;
  saveSettings(value: Settings, revision: number): Promise<SettingsSnapshot>;
  setPinnedCommands(ids: string[]): Promise<SettingsSnapshot>;
  openCommandPalette(
    request: import('./overlays').CommandPaletteRequest,
  ): Promise<import('./overlays').CommandPaletteResult>;
  cancelCommandPalette(requestId: string): Promise<void>;
  toggleExtension(id: string, enabled: boolean): Promise<void>;
  restartExtension(id: string): Promise<void>;
  executeCommand(id: string): Promise<unknown>;
  openPath(kind: 'settings' | 'extensions' | 'logs'): Promise<void>;
  windowAction(action: 'minimize' | 'maximize' | 'close' | 'quit'): Promise<void>;
  barViewport(
    region: import('./window-bars').WindowBarRegion,
    bounds: import('./window-bars').WindowBarViewport | null,
  ): Promise<void>;
  focusBar(region: import('./window-bars').WindowBarRegion, edge: 'first' | 'last'): Promise<void>;
  onChanged(callback: () => void): () => void;
}
export interface LaunchState {
  operationsRegistered?: boolean;
  operationsRunning?: boolean;
  operationsRequested?: boolean;
  supported: boolean;
  elevated: boolean;
  registered: boolean;
  taskElevated: boolean;
  taskName: string;
  error?: string;
}
export interface UpdateResult {
  status: 'current' | 'available' | 'unpublished' | 'unsupported' | 'incompatible' | 'error';
  currentVersion: string;
  latestVersion?: string;
  checkedAt: string;
  id?: string;
  name?: string;
  message?: string;
  installable?: boolean;
  releaseUrl?: string;
}
export interface UpdateSettings {
  hostSource: string;
  checkHostOnAboutOpen: boolean;
  checkHostOnStartup: boolean;
  checkAppletsOnStartup: boolean;
  startupDelaySeconds: number;
  notifyOnStartup: boolean;
  allowSameVersion: boolean;
}
export interface UpdateState {
  notice?: { id: string; kind: 'info' | 'available' | 'error'; message: string };
  completion?: { ok: boolean; message: string; operationId?: string };
  cancellable?: boolean;
  progress?: {
    id: string;
    name: string;
    index: number;
    count: number;
    receivedBytes: number;
    totalBytes?: number;
  };
  busy: boolean;
  phase: string;
  results: UpdateResult[];
}
