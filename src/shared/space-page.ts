import type { HostPageAction } from './host-pages';
import type {
  SpaceEntry,
  SpaceDetailsColumn,
  SpaceFolderSnapshot,
  SpaceViewSettings,
  SpaceWorkViewDefinition,
  SpaceWorkViewInput,
  SpaceWorkViewScope,
  SpaceWorkViewState,
  SpaceLocation,
  SpaceRootSnapshot,
} from './space';
import type { ExtensionCall, ExtensionSnapshot, SpaceDropZone } from './space-extensions';

export type SpaceSelection = Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>[];
export type SpaceSearchPane = 'tree' | 'files';
/** Transient renderer-to-native pixels; never persisted or used as file-transfer data. */
export interface SpaceDragImage {
  png: string;
  offsetX: number;
  offsetY: number;
}
export interface SpaceEditRequest {
  kind: 'rename' | 'new-folder' | 'move' | 'permanent';
  selection: SpaceSelection;
  destination: SpaceLocation;
}
export type SpaceOperation =
  | { command: 'copy' | 'cut'; selection: SpaceSelection }
  | { command: 'paste'; destination: SpaceLocation }
  | { command: 'drag'; selection: SpaceSelection; button: 1 | 2; dragImage?: SpaceDragImage }
  | {
      command: 'operation';
      kind: 'copy' | 'move' | 'rename' | 'delete' | 'new-folder';
      selection: SpaceSelection;
      destination?: SpaceLocation;
      name?: string;
      permanent?: boolean;
    };
export interface SpaceRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface SpaceDropLayout {
  /** Replies to the native receiver's final hit-test request. */
  request?: string;
  bounds: SpaceRectangle;
  extensionToolbar?: SpaceRectangle;
  targets?: SpaceDropZone[];
  regions: { location: SpaceLocation; bounds: SpaceRectangle }[];
}
export interface SpacePageRequest {
  id: string;
  kind: 'space';
  route: 'space';
}
export interface SpacePageModel {
  schemaVersion: 1;
  id: string;
  kind: 'space';
  contextId: 'primary';
  revision: number;
  dark: boolean;
  content: {
    roots: SpaceRootSnapshot[];
    canWrite: boolean;
    rootPath: string;
    folderPath: string;
    navigation: { back: boolean; forward: boolean };
    view: SpaceViewSettings;
    management?: import('./space-management').SpaceManagementModel;
    workViews: Pick<SpaceWorkViewState, 'definitions' | 'selectedId'>;
    query: string;
    queryPane?: SpaceSearchPane;
    temporarySearchPane?: SpaceSearchPane;
    queryEditId?: string;
    folder: Omit<SpaceFolderSnapshot, 'entries'>;
    tree: SpaceFolderSnapshot[];
    entries: SpaceEntry[];
    selected: string[];
    cut: string[];
    canPaste: boolean;
    busy: boolean;
    error: string;
    undo: { available: boolean; title: string };
    dropHover?: string;
    dropActive?: boolean;
    dropRevealExtensions?: boolean;
    dropLayoutRequest?: string;
    extensions: ExtensionSnapshot[];
  };
}
export type SpacePageAction = { id: string; type: 'space'; revision: number } & (
  | { command: 'extension-action'; moduleId: string; lease: string; call: ExtensionCall }
  | {
      command: 'view';
      target?: SpaceWorkViewScope;
      patch: Partial<
        Pick<
          SpaceViewSettings,
          | 'folder'
          | 'view'
          | 'sort'
          | 'direction'
          | 'sidebarWidth'
          | 'leftPaneMinimized'
          | 'cardWidth'
          | 'showFolders'
          | 'showSubfolderIcons'
          | 'autoExpandCurrentFolder'
          | 'selectFirstFileOnOpen'
          | 'selectFocusedFileOnBlankClick'
          | 'treeSortDirection'
          | 'showHidden'
          | 'includeSubfolders'
          | 'compactMode'
          | 'showDetailsLocation'
          | 'treeDragLocked'
          | 'workViewBarOpen'
          | 'searchBarOpen'
          | 'displayBarOpen'
          | 'previewPaneOpen'
          | 'showEmptyPreviewPane'
          | 'previewPanePlacement'
          | 'previewPanePercent'
          | 'previewPaneWidthPercent'
          | 'codePreviewWrap'
          | 'detailsColumnWidths'
          | 'extensionPanelPinned'
          | 'generationWidth'
          | 'textJobMode'
          | 'imageJobMode'
          | 'soundJobMode'
          | 'generationMode'
          | 'generationRatio'
          | 'generationJobsMinimized'
          | 'generationJobsInColumn'
          | 'generationJobsWidth'
        >
      >;
    }
  | SpaceWorkViewAction
  | ({
      target?: SpaceWorkViewScope;
    } & (
      | { command: 'details-column-width'; column: SpaceDetailsColumn; width?: number }
      | { command: 'details-column-width-reset-all' }
      | { command: 'details-force-stacked'; forceStacked: boolean }
      | { command: 'details-column-visibility'; column: SpaceDetailsColumn; visible: boolean }
      | { command: 'details-column-move'; column: SpaceDetailsColumn; before?: SpaceDetailsColumn }
    ))
  | { command: 'back' | 'forward' }
  | { command: 'expand'; key: SpaceLocation; expanded: boolean; editToken?: string }
  | { command: 'edit-open'; edit: SpaceEditRequest }
  | { command: 'edit-close'; editToken: string }
  | { command: 'edit-commit'; editToken: string; name: string; destination: SpaceLocation }
  | { command: 'query'; query: string; queryPane?: SpaceSearchPane; queryEditId?: string; folder?: SpaceLocation }
  | { command: 'select'; keys: string[] }
  | { command: 'refresh' | 'undo' | 'undo-state' | 'drop-hide' | 'cancel' }
  | { command: 'file-operation'; operation: SpaceOperation }
  | { command: 'open' | 'reveal'; entry: SpaceSelection[number] }
  | { command: 'open-folder' }
  | { command: 'copy-path' }
  | { command: 'copy-paths' | 'copy-image'; entries: SpaceSelection }
  | { command: 'thumbnail'; entry: SpaceSelection[number]; edge: number }
  | { command: 'details-metadata'; entries: SpaceSelection }
  | { command: 'drop-layout'; layout: SpaceDropLayout }
);
export type SpaceWorkViewAction =
  | { command: 'work-view-open-window'; viewId: string }
  | { command: 'work-view-select'; viewId: string }
  | { command: 'management-open'; target?: import('./space-management').SpaceManagementTarget }
  | { command: 'management-leave'; token: string; request: string; allowed: boolean }
  | { command: 'management-close'; token: string }
  | ({ token: string } & SpaceManagementAction);
export type SpaceManagementAction =
  | { command: 'management-section'; section: import('./space-management').SpaceManagementSection }
  | { command: 'folder-add'; input: Omit<import('./folder-sources').FolderSource, 'id'> }
  | { command: 'folder-edit'; expected: import('./folder-sources').FolderSource; input: Pick<import('./folder-sources').FolderSource, 'name' | 'access' | 'showInTree'> }
  | { command: 'folder-remove'; expected: import('./folder-sources').FolderSource }
  | { command: 'folder-order'; order: string[]; expected: string[] }
  | { command: 'management-ready' }
  | { command: 'management-layout'; patch: import('./space-management').SpaceManagementLayout;
      previous?: import('./space-management').SpaceManagementLayout }
  | { command: 'work-view-edit'; input: SpaceWorkViewInput; expected?: SpaceWorkViewDefinition; resets?: import('./space-work-view-values').WorkViewReset[] }
  | { command: 'work-view-duplicate'; input: SpaceWorkViewInput; expected: SpaceWorkViewDefinition }
  | { command: 'work-view-delete'; expected: SpaceWorkViewDefinition }
  | { command: 'work-view-visibility'; viewId: string; visible: boolean; expectedVisible: boolean }
  | { command: 'work-view-order'; order: string[]; expected: string[] }
  | { command: 'extension-toggle'; moduleId: string; enabled: boolean; expectedEnabled: boolean }
  | { command: 'extension-suffix'; moduleId: string; kind?: import('./core-plugins/space-extensions').SpaceAssociationKind; suffix: string; enabled: boolean; expectedEnabled: boolean }
  | { command: 'extension-setting'; moduleId: string; settingId: string; enabled: boolean; expectedEnabled: boolean }
  | { command: 'extension-order'; order: string[]; expected: string[] };
export const isSpaceDisplayRequest = (action: HostPageAction) =>
  action.type === 'space' && (action.command === 'thumbnail' || action.command === 'drop-hide');
