import { audioExtensions } from './audio-formats';
import { validWindowState, type WindowState } from './window-state';
import { validSpaceExtensionId, validSpaceExtensionOrder } from './core-plugins/space-extensions';
import { validFolderSourceId } from './folder-sources';
import { isVideoName, spaceVideoExtensions, spaceImageExtensions } from './space-extensions';

export const standardSpaceRoot = '@space';
export interface SpaceLocation {
  rootId: string;
  key: string;
}
export const spaceLocationId = (location: SpaceLocation) => `${location.rootId}:${location.key}`;
export const spaceLocationIdentity = (location: SpaceLocation) =>
  spaceLocationId(location).toLowerCase();
export function spaceLocationFromId(value: string): SpaceLocation {
  const split = value.indexOf(':');
  const location = { rootId: value.slice(0, split), key: value.slice(split + 1) };
  if (split < 1 || !validSpaceLocation(location)) throw Error('INVALID_PATH');
  return location;
}
export const validSpaceLocation = (value: unknown): value is SpaceLocation =>
  !!value &&
  typeof value === 'object' &&
  ((value as SpaceLocation).rootId === standardSpaceRoot ||
    validFolderSourceId((value as SpaceLocation).rootId)) &&
  validSpaceKey((value as SpaceLocation).key);
export const spaceLocationOf = ({ rootId, key }: SpaceLocation): SpaceLocation => ({ rootId, key });
export const sameSpaceLocation = (a: SpaceLocation, b: SpaceLocation) =>
  spaceLocationIdentity(a) === spaceLocationIdentity(b);
export const spaceLocationContains = (folder: SpaceLocation, entry: SpaceLocation) =>
  folder.rootId === entry.rootId && spaceContains(folder.key, entry.key);
export const spaceParentLocation = (location: SpaceLocation): SpaceLocation => ({
  rootId: location.rootId,
  key: spaceParent(location.key),
});
export interface SpaceRootSnapshot {
  id: string;
  name: string;
  path: string;
  access: 'read-only' | 'read-write';
  state: 'loading' | 'ready' | 'disconnected' | 'unavailable';
  generation: string;
}

/** Relative filesystem identities, not permanent asset IDs. The empty key is the root. */
export function validSpaceKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === '' ||
      value
        .split('/')
        .every((part) => !!part && part !== '.' && part !== '..' && !/[\\:\x00]/.test(part)))
  );
}
export const spaceParent = (key: string) =>
  key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '';
export const spaceName = (key: string) => key.split('/').at(-1)!;
export const spaceIdentity = (key: string) => key.toLowerCase();
export const spaceContains = (folder: string, key: string) =>
  !folder ||
  spaceIdentity(folder) === spaceIdentity(key) ||
  spaceIdentity(key).startsWith(spaceIdentity(folder) + '/');

export type SpaceMedia = 'image' | 'sound';
export const spaceMediaDefinitions: ReadonlyArray<{
  id: SpaceMedia;
  icon: string;
  titleKey: string;
  extensions: readonly string[];
}> = [
  {
    id: 'image',
    icon: 'image',
    titleKey: 'space.mode.image',
    extensions: spaceImageExtensions,
  },
  { id: 'sound', icon: 'volume-2', titleKey: 'space.mode.sound', extensions: audioExtensions },
];
export function spaceMedia(name: string): SpaceMedia | undefined {
  if (isVideoName(name)) return undefined;
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return spaceMediaDefinitions.find((kind) => kind.extensions.includes(extension ?? ''))?.id;
}
export interface SpaceEntry extends SpaceLocation {
  key: string;
  name: string;
  directory: boolean;
  link: boolean;
  /** Windows FILE_ATTRIBUTE_HIDDEN; a leading dot alone is not hidden. */
  hidden?: boolean;
  /** A link itself can be managed even when its target is outside the root. */
  navigable: boolean;
  media?: SpaceMedia;
  bytes: number;
  modified: number;
  generation: string;
  /** Stable stat signature, independent of the current root registration. */
  fileRevision?: string;
  /** Transient, generation-checked metadata; never part of the directory index. */
  details?: SpaceEntryDetails;
}
export type SpaceEntryDetails =
  | { state: 'unrequested' | 'loading' | 'not-applicable' | 'unavailable' }
  | ({
      state: 'ready';
      duration?: number;
      width?: number;
      height?: number;
      dimensionsNotApplicable?: true;
    } & SpaceTrackMetadata);

export interface SpaceTrackMetadata {
  videoCodec?: string;
  audioCodec?: string;
  frameRate?: number;
  sampleRate?: number;
}

/** Detail columns can use video metadata independently of the file's filter group. */
export function spaceDetailsMedia(entry: Pick<SpaceEntry, 'directory' | 'name' | 'media'>) {
  if (entry.directory) return undefined;
  return isVideoName(entry.name) ? 'video' : entry.media;
}
export const spaceDetailsColumns = [
  'name',
  'size',
  'modified',
  'type',
  'duration',
  'dimensions',
  'videoCodec',
  'audioCodec',
  'frameRate',
  'sampleRate',
] as const;
export type SpaceDetailsColumn = (typeof spaceDetailsColumns)[number];
export const defaultSpaceColumnWidths: Record<SpaceDetailsColumn, number> = {
  name: 300,
  size: 110,
  modified: 180,
  type: 130,
  duration: 110,
  dimensions: 130,
  videoCodec: 116,
  audioCodec: 116,
  frameRate: 72,
  sampleRate: 112,
};
export const minimumSpaceColumnWidths: Record<SpaceDetailsColumn, number> = {
  name: 80,
  size: 56,
  modified: 80,
  type: 56,
  duration: 56,
  dimensions: 64,
  videoCodec: 64,
  audioCodec: 64,
  frameRate: 48,
  sampleRate: 56,
};
export interface SpaceFolderSnapshot extends SpaceLocation {
  key: string;
  revision: number;
  state: 'loading' | 'ready' | 'unavailable';
  entries: SpaceEntry[];
  /** Private diagnostic code. The page supplies a localized, actionable message. */
  error?: string;
  partial?: boolean;
}
const generationJobModes = ['serial', 'server', 'connection', 'parallel'] as const;
export type GenerationJobMode = typeof generationJobModes[number];
export const jobModeKeys = { text: 'textJobMode', image: 'imageJobMode', sound: 'soundJobMode' } as const;
export function defaultJobMode(media: keyof typeof jobModeKeys): GenerationJobMode {
  return media === 'sound' ? 'serial' : 'server';
}
export type SpaceGenerationPanelMode = 'split' | 'unified';
export interface SpaceSortKey {
  sort: SpaceDetailsColumn;
  direction: 'ascending' | 'descending';
}
export type SpacePreviewPlacement = 'bottom' | 'right';
export interface SpaceViewSettings extends SpaceSortKey {
  schemaVersion: 3;
  folder: SpaceLocation;
  showFolders: boolean;
  showSubfolderIcons?: boolean;
  autoExpandCurrentFolder?: boolean;
  selectFirstFileOnOpen?: boolean;
  selectFocusedFileOnBlankClick?: boolean;
  treeSortDirection?: SpaceSortKey['direction'];
  showHidden?: boolean;
  includeSubfolders: boolean;
  compactMode?: boolean;
  showDetailsLocation?: boolean;
  treeDragLocked?: boolean;
  expanded: SpaceLocation[];
  view: 'cards' | 'details' | 'tree-preview';
  secondarySort?: SpaceSortKey | null;
  sidebarWidth: number;
  leftPaneMinimized?: boolean;
  cardWidth: number;
  workViewBarOpen?: boolean;
  searchBarOpen?: boolean;
  displayBarOpen?: boolean;
  previewPaneOpen?: boolean;
  showEmptyPreviewPane?: boolean;
  previewPanePlacement?: SpacePreviewPlacement;
  previewPanePercent?: number;
  previewPaneWidthPercent?: number;
  codePreviewWrap?: boolean;
  detailsColumnWidths?: Partial<Record<SpaceDetailsColumn, number>>;
  detailsColumnOrder?: SpaceDetailsColumn[];
  hiddenDetailsColumns?: SpaceDetailsColumn[];
  detailsForceStacked?: boolean;
  extensionEnabled?: Record<string, boolean>;
  extensionSettings?: Record<string, Record<string, boolean>>;
  extensionOrder?: string[];
  extensionDisabledSuffixes?: Record<string, string[]>;
  extensionDisabledThumbnailSuffixes?: Record<string, string[]>;
  extensionPanelPinned?: boolean;
  generationWidth?: number;
  textJobMode?: GenerationJobMode;
  imageJobMode?: GenerationJobMode;
  soundJobMode?: GenerationJobMode;
  generationMode?: SpaceGenerationPanelMode;
  generationRatio?: number;
  generationJobsMinimized?: boolean;
  generationJobsInColumn?: boolean;
  generationJobsWidth?: number;
}
export interface SpaceViewState extends SpaceViewSettings {
  /** Older schema-3 settings used a multi-select media mode. */
  mode?: string;
  workViews?: SpaceWorkViewState;
}

export const spaceWorkViewFields = {
  display: [
    'view', 'cardWidth', 'sort', 'direction', 'secondarySort', 'showFolders', 'includeSubfolders',
    'showHidden', 'compactMode', 'showDetailsLocation', 'showSubfolderIcons', 'autoExpandCurrentFolder',
    'selectFirstFileOnOpen', 'selectFocusedFileOnBlankClick', 'treeSortDirection', 'previewPaneOpen',
    'showEmptyPreviewPane', 'previewPanePlacement', 'previewPanePercent', 'previewPaneWidthPercent',
  ],
  details: ['detailsColumnWidths', 'detailsColumnOrder', 'hiddenDetailsColumns', 'detailsForceStacked'],
  left: ['sidebarWidth', 'leftPaneMinimized'],
  right: ['extensionPanelPinned', 'generationWidth', 'generationJobsInColumn', 'generationJobsWidth'],
} as const satisfies Record<string, readonly (keyof SpaceViewSettings)[]>;
export type SpaceWorkViewGroup = keyof typeof spaceWorkViewFields;
export const spaceWorkViewGroups = Object.keys(spaceWorkViewFields) as SpaceWorkViewGroup[];
export type SpaceWorkViewOptions = Record<SpaceWorkViewGroup, boolean>;
export type SpaceWorkViewLayout = {
  [Group in SpaceWorkViewGroup]: Pick<SpaceViewSettings, (typeof spaceWorkViewFields)[Group][number]>;
};
export type SpaceWorkViewField = (typeof spaceWorkViewFields)[SpaceWorkViewGroup][number];
type SingleWorkViewField = Exclude<SpaceWorkViewField, 'direction' | 'secondarySort' | 'detailsColumnWidths' | 'hiddenDetailsColumns'>;
export type SpaceWorkViewItem = { group: SpaceWorkViewGroup } & (
  | { id: SingleWorkViewField; field: SingleWorkViewField; column?: undefined }
  | { id: `width:${SpaceDetailsColumn}`; field: 'detailsColumnWidths'; column: SpaceDetailsColumn }
  | { id: `visible:${Exclude<SpaceDetailsColumn, 'name'>}`; field: 'hiddenDetailsColumns'; column: Exclude<SpaceDetailsColumn, 'name'> }
);
export type SpaceWorkViewItemId = SpaceWorkViewItem['id'];
export const spaceWorkViewItems: SpaceWorkViewItem[] = spaceWorkViewGroups.flatMap((group) =>
  spaceWorkViewFields[group].flatMap((field): SpaceWorkViewItem[] => {
    if (field === 'direction' || field === 'secondarySort') return [];
    if (field === 'detailsColumnWidths')
      return spaceDetailsColumns.map((column) => ({ id: `width:${column}`, group, field, column }));
    if (field === 'hiddenDetailsColumns')
      return spaceDetailsColumns.filter((c) => c !== 'name')
        .map((column) => ({ id: `visible:${column}`, group, field, column }));
    return [{ id: field, group, field }];
  }),
);
export const spaceWorkViewItemById = new Map(spaceWorkViewItems.map((item) => [item.id, item]));
export type SpaceWorkViewSavedLayout = {
  [G in SpaceWorkViewGroup]?: Partial<SpaceWorkViewLayout[G]>;
} & { inherited?: SpaceWorkViewItemId[]; window?: WindowState };
export type SpaceWorkViewScope = { id: string; save: SpaceWorkViewOptions };
export interface SpaceWorkViewDefinition extends SpaceWorkViewScope {
  rememberWindowBounds?: boolean;
  name?: string;
  extensions: string[];
  allExtensions?: boolean;
  /** Existing single-folder views keep their original boundary until the selection is replaced. */
  displayFolder?: SpaceLocation;
  displayRootIds?: string[];
  visible: boolean;
}
export type SpaceWorkViewInput = Pick<SpaceWorkViewDefinition, 'name' | 'extensions' | 'allExtensions' | 'displayFolder' | 'displayRootIds' | 'save' | 'rememberWindowBounds'>;
export interface SpaceWorkViewState {
  selectedId: string;
  definitions: SpaceWorkViewDefinition[];
  layouts: Record<string, SpaceWorkViewSavedLayout>;
}
export const allSpaceWorkView = 'all';
export const spaceBuiltInWorkViews = ['all', 'image', 'sound', 'video'] as const;
export function spaceWorkViewName(definition: SpaceWorkViewDefinition, translate: (key: `space.mode.${typeof spaceBuiltInWorkViews[number]}`) => string) {
  const builtIn = spaceBuiltInWorkViews.find((id) => id === definition.id);
  return definition.name ?? (builtIn ? translate(`space.mode.${builtIn}`) : definition.id);
}
export const isBuiltInSpaceWorkView = (id: string) =>
  spaceBuiltInWorkViews.some((builtIn) => builtIn === id);
export const defaultSpaceWorkViewOptions: SpaceWorkViewOptions = {
  display: false, details: false, left: false, right: false,
};
export const defaultSpaceWorkViews: SpaceWorkViewState = {
  selectedId: allSpaceWorkView,
  definitions: [
    { id: 'all', extensions: [] },
    { id: 'image', extensions: spaceImageExtensions },
    { id: 'sound', extensions: audioExtensions.filter((extension) => !spaceVideoExtensions.includes(extension)) },
    { id: 'video', extensions: spaceVideoExtensions },
  ].map((definition) => ({ ...definition, visible: true, save: defaultSpaceWorkViewOptions })),
  layouts: {},
};

export const validSpaceWorkViewId = (value: unknown): value is string =>
  typeof value === 'string' && (
    spaceBuiltInWorkViews.some((id) => id === value) ||
    /^view-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value)
  );

export function normalizeSpaceWorkViewExtensions(values: readonly string[]): string[] | undefined {
  const extensions = values.map((value) => value.trim().replace(/^\./, '').toLowerCase());
  if (extensions.some((value) => !value || /[.<>:"/\\|?*,、\x00-\x1f]/.test(value))) return;
  return [...new Set(extensions)];
}

export function spaceWorkViewFieldsFrom<Group extends SpaceWorkViewGroup>(
  settings: SpaceViewSettings,
  group: Group,
): SpaceWorkViewLayout[Group] {
  return Object.fromEntries(spaceWorkViewFields[group].map((key) => [
    key, settings[key] ?? defaultSpaceViewState[key],
  ])) as
    SpaceWorkViewLayout[Group];
}

export function spaceWorkViewScopeKey(scope: SpaceWorkViewScope, group: SpaceWorkViewGroup) {
  return `${scope.id}:${scope.save[group]}`;
}
export const spacePreviewVisible = (view: SpaceViewSettings) =>
  view.view === 'tree-preview' || view.previewPaneOpen !== false;

export function validSpaceDisplayRootIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
    Array.from(value).every((id) => id === standardSpaceRoot || validFolderSourceId(id));
}

export function spaceWorkViewIncludesRoot(view: SpaceWorkViewDefinition, rootId: string) {
  if (view.displayFolder) return view.displayFolder.rootId === rootId;
  return !view.displayRootIds || view.displayRootIds.includes(rootId);
}

export function spaceWorkViewFilterKey(view: SpaceWorkViewDefinition) {
  return JSON.stringify([
    view.id,
    view.displayFolder?.key ? spaceLocationIdentity(view.displayFolder) :
      view.displayFolder ? [view.displayFolder.rootId] : view.displayRootIds?.slice().sort(),
    view.id === allSpaceWorkView || view.allExtensions ? null : [...view.extensions].sort(),
  ]);
}

export const defaultSpaceViewState: SpaceViewState = {
  schemaVersion: 3,
  folder: { rootId: standardSpaceRoot, key: '' },
  showFolders: true,
  showSubfolderIcons: true,
  autoExpandCurrentFolder: true,
  selectFirstFileOnOpen: false,
  selectFocusedFileOnBlankClick: false,
  treeSortDirection: 'ascending',
  showHidden: false,
  includeSubfolders: false,
  compactMode: false,
  showDetailsLocation: true,
  treeDragLocked: false,
  expanded: [{ rootId: standardSpaceRoot, key: '' }],
  view: 'cards',
  sort: 'name',
  direction: 'ascending',
  secondarySort: null,
  sidebarWidth: 220,
  leftPaneMinimized: false,
  cardWidth: 220,
  workViewBarOpen: true,
  searchBarOpen: false,
  displayBarOpen: false,
  previewPaneOpen: true,
  showEmptyPreviewPane: false,
  previewPanePlacement: 'bottom',
  previewPanePercent: 35,
  previewPaneWidthPercent: 50,
  codePreviewWrap: false,
  detailsColumnWidths: {},
  detailsColumnOrder: [],
  hiddenDetailsColumns: [],
  detailsForceStacked: false,
  extensionEnabled: {},
  extensionSettings: undefined,
  extensionDisabledSuffixes: {},
  extensionDisabledThumbnailSuffixes: undefined,
  extensionOrder: undefined,
  extensionPanelPinned: true,
  generationWidth: 392,
  textJobMode: defaultJobMode('text'),
  imageJobMode: defaultJobMode('image'),
  soundJobMode: defaultJobMode('sound'),
  generationMode: 'split',
  generationRatio: 0.64,
  generationJobsMinimized: false,
  generationJobsInColumn: false,
  generationJobsWidth: 320,
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const validSortDirection = (value: unknown) => value === 'ascending' || value === 'descending';
const validSortKey = (key: Record<string, unknown>) =>
  spaceDetailsColumns.includes(key.sort as SpaceDetailsColumn) && validSortDirection(key.direction);
export function orderedSpaceDetailsColumns({
  detailsColumnOrder = [],
}: Pick<SpaceViewState, 'detailsColumnOrder'>): SpaceDetailsColumn[] {
  return [
    'name',
    ...detailsColumnOrder,
    ...spaceDetailsColumns.filter((id) => id !== 'name' && !detailsColumnOrder.includes(id)),
  ];
}

const validMovableDetailsColumns = (value: unknown) =>
  value === undefined ||
  (Array.isArray(value) &&
    new Set(value).size === value.length &&
    Array.from(value).every((id) => id !== 'name' && spaceDetailsColumns.includes(id)));

const validPreviewPercent = (value: unknown) =>
  value === undefined ||
  (typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 100);

function validSpaceViewSettings(value: Record<string, unknown>) {
  return (
    value.schemaVersion === 3 &&
    (value.extensionEnabled === undefined ||
      (record(value.extensionEnabled) &&
        Object.entries(value.extensionEnabled).every(
          ([id, enabled]) => validSpaceExtensionId(id) && typeof enabled === 'boolean',
        ))) &&
    (value.extensionSettings === undefined ||
      (record(value.extensionSettings) && Object.entries(value.extensionSettings).every(
        ([id, fields]) => validSpaceExtensionId(id) && record(fields) && Object.entries(fields).every(
          ([key, checked]) => validSpaceExtensionId(key) && typeof checked === 'boolean',
        ),
      ))) &&
    [value.extensionDisabledSuffixes, value.extensionDisabledThumbnailSuffixes].every((map) =>
      map === undefined || (record(map) && Object.entries(map).every(
        ([id, suffixes]) => validSpaceExtensionId(id) && Array.isArray(suffixes) &&
          new Set(suffixes).size === suffixes.length && suffixes.every((suffix) => typeof suffix === 'string' && /^[a-z0-9][a-z0-9_+-]*$/.test(suffix)),
      ))) &&
    (value.extensionOrder === undefined || validSpaceExtensionOrder(value.extensionOrder)) &&
    Object.values(jobModeKeys).every((key) =>
      value[key] === undefined || generationJobModes.some((mode) => mode === value[key])) &&
    (value.generationMode === undefined ||
      value.generationMode === 'split' ||
      value.generationMode === 'unified') &&
    (value.extensionPanelPinned === undefined || typeof value.extensionPanelPinned === 'boolean') &&
    (value.generationWidth === undefined ||
      (Number.isSafeInteger(value.generationWidth) && (value.generationWidth as number) >= 280)) &&
    (value.generationJobsInColumn === undefined ||
      typeof value.generationJobsInColumn === 'boolean') &&
    (value.generationJobsMinimized === undefined ||
      typeof value.generationJobsMinimized === 'boolean') &&
    (value.generationJobsWidth === undefined ||
      (Number.isSafeInteger(value.generationJobsWidth) &&
        (value.generationJobsWidth as number) >= 280)) &&
    (value.generationRatio === undefined ||
      (typeof value.generationRatio === 'number' &&
        Number.isFinite(value.generationRatio) &&
        value.generationRatio >= 0 &&
        value.generationRatio <= 1)) &&
    validSpaceLocation(value.folder) &&
    typeof value.showFolders === 'boolean' &&
    (value.showSubfolderIcons === undefined || typeof value.showSubfolderIcons === 'boolean') &&
    (value.autoExpandCurrentFolder === undefined || typeof value.autoExpandCurrentFolder === 'boolean') &&
    (value.selectFirstFileOnOpen === undefined || typeof value.selectFirstFileOnOpen === 'boolean') &&
    (value.selectFocusedFileOnBlankClick === undefined || typeof value.selectFocusedFileOnBlankClick === 'boolean') &&
    (value.treeSortDirection === undefined || validSortDirection(value.treeSortDirection)) &&
    (value.showHidden === undefined || typeof value.showHidden === 'boolean') &&
    typeof value.includeSubfolders === 'boolean' &&
    (value.treeDragLocked === undefined || typeof value.treeDragLocked === 'boolean') &&
    (value.compactMode === undefined || typeof value.compactMode === 'boolean') &&
    (value.showDetailsLocation === undefined || typeof value.showDetailsLocation === 'boolean') &&
    (value.workViewBarOpen === undefined || typeof value.workViewBarOpen === 'boolean') &&
    (value.searchBarOpen === undefined || typeof value.searchBarOpen === 'boolean') &&
    (value.displayBarOpen === undefined || typeof value.displayBarOpen === 'boolean') &&
    (value.previewPaneOpen === undefined || typeof value.previewPaneOpen === 'boolean') &&
    (value.showEmptyPreviewPane === undefined || typeof value.showEmptyPreviewPane === 'boolean') &&
    (value.codePreviewWrap === undefined || typeof value.codePreviewWrap === 'boolean') &&
    (value.previewPanePlacement === undefined ||
      value.previewPanePlacement === 'bottom' ||
      value.previewPanePlacement === 'right') &&
    validPreviewPercent(value.previewPanePercent) &&
    validPreviewPercent(value.previewPaneWidthPercent) &&
    Array.isArray(value.expanded) &&
    value.expanded.every(validSpaceLocation) &&
    new Set(value.expanded.map(spaceLocationIdentity)).size === value.expanded.length &&
    ['cards', 'details', 'tree-preview'].includes(value.view as string) &&
    validSortKey(value) &&
    (value.secondarySort == null ||
      (record(value.secondarySort) &&
        Object.keys(value.secondarySort).every((key) => key === 'sort' || key === 'direction') &&
        validSortKey(value.secondarySort) &&
        value.secondarySort.sort !== value.sort)) &&
    (value.detailsColumnWidths === undefined ||
      (record(value.detailsColumnWidths) &&
        Object.entries(value.detailsColumnWidths).every(
          ([column, width]) =>
            spaceDetailsColumns.includes(column as SpaceDetailsColumn) &&
            Number.isSafeInteger(width) &&
            (width as number) >= minimumSpaceColumnWidths[column as SpaceDetailsColumn],
        ))) &&
    validMovableDetailsColumns(value.detailsColumnOrder) &&
    validMovableDetailsColumns(value.hiddenDetailsColumns) &&
    (value.detailsForceStacked === undefined || typeof value.detailsForceStacked === 'boolean') &&
    (value.leftPaneMinimized === undefined || typeof value.leftPaneMinimized === 'boolean') &&
    Number.isSafeInteger(value.sidebarWidth) &&
    (value.sidebarWidth as number) >= 160 &&
    Number.isSafeInteger(value.cardWidth) &&
    (value.cardWidth as number) >= 80
  );
}

export function validSpaceWorkViewOptions(value: unknown): value is SpaceWorkViewOptions {
  return (
    record(value) &&
    Object.keys(value).length === spaceWorkViewGroups.length &&
    spaceWorkViewGroups.every((group) => typeof value[group] === 'boolean')
  );
}

function validSpaceWorkViews(value: unknown): value is SpaceWorkViewState {
  if (
    !record(value) ||
    !Object.keys(value).every((key) => ['selectedId', 'definitions', 'layouts'].includes(key)) ||
    typeof value.selectedId !== 'string' ||
    !Array.isArray(value.definitions) ||
    !record(value.layouts)
  ) return false;
  const ids = new Set<string>();
  for (const definition of value.definitions) {
    if (
      !record(definition) ||
      !Object.keys(definition).every((key) => ['id', 'name', 'extensions', 'allExtensions', 'displayFolder', 'displayRootIds', 'visible', 'save', 'rememberWindowBounds'].includes(key)) ||
      (definition.rememberWindowBounds !== undefined && typeof definition.rememberWindowBounds !== 'boolean') ||
      (definition.allExtensions !== undefined && typeof definition.allExtensions !== 'boolean') ||
      (definition.displayFolder !== undefined && !validSpaceLocation(definition.displayFolder)) ||
      (definition.displayRootIds !== undefined && (definition.displayFolder !== undefined || !validSpaceDisplayRootIds(definition.displayRootIds))) ||
      !validSpaceWorkViewId(definition.id) || ids.has(definition.id) ||
      typeof definition.visible !== 'boolean' || !validSpaceWorkViewOptions(definition.save) ||
      (definition.name === undefined
        ? !spaceBuiltInWorkViews.some((id) => id === definition.id)
        : typeof definition.name !== 'string' || !definition.name || definition.name !== definition.name.trim()) ||
      !Array.isArray(definition.extensions) ||
      !definition.extensions.every((extension) => typeof extension === 'string')
    ) return false;
    const extensions = definition.extensions;
    const normalized = normalizeSpaceWorkViewExtensions(extensions);
    if (!normalized || normalized.length !== extensions.length ||
      normalized.some((extension, index) => extension !== extensions[index])) return false;
    if (definition.id === allSpaceWorkView &&
      (!definition.visible || definition.name !== undefined || definition.extensions.length || definition.displayFolder || definition.displayRootIds || definition.allExtensions !== undefined)) return false;
    ids.add(definition.id);
    const layout = value.layouts[definition.id];
    if (layout !== undefined) {
      if (!record(layout) || !Object.keys(layout).every(
        (key) => key === 'window' || key === 'inherited' || Object.hasOwn(spaceWorkViewFields, key),
      )) return false;
      if (layout.window !== undefined && !validWindowState(layout.window)) return false;
      const { inherited } = layout;
      if (inherited !== undefined && (
        !Array.isArray(inherited) || new Set(inherited).size !== inherited.length ||
        !inherited.every((id) => {
          const item = spaceWorkViewItemById.get(id);
          return item && record(layout[item.group]);
        })
      )) return false;
    }
    for (const group of spaceWorkViewGroups) {
      const fields = layout?.[group];
      if (fields === undefined) {
        if (definition.save[group]) return false;
      } else if (
        !record(fields) ||
        !Object.keys(fields).every((key) => (spaceWorkViewFields[group] as readonly string[]).includes(key)) ||
        !validSpaceViewSettings({ ...defaultSpaceViewState, ...fields })
      ) return false;
    }
  }
  return spaceBuiltInWorkViews.every((id) => ids.has(id)) &&
    Object.keys(value.layouts).every((id) => ids.has(id));
}

export function validSpaceViewState(value: unknown): value is SpaceViewState {
  return (
    record(value) &&
    Object.keys(value).every((key) => key === 'mode' || key === 'workViews' || Object.hasOwn(defaultSpaceViewState, key)) &&
    (value.mode === undefined || (typeof value.mode === 'string' && /^[a-z][a-z0-9-]*$/.test(value.mode))) &&
    validSpaceViewSettings(value) &&
    (value.workViews === undefined || validSpaceWorkViews(value.workViews))
  );
}
type SpaceSortOrder = Pick<SpaceViewState, 'sort' | 'direction' | 'secondarySort'>;

export function spaceSortMedia({ sort, secondarySort }: SpaceSortOrder) {
  const keys = [sort, secondarySort?.sort];
  const sound =
    keys.includes('duration') || keys.includes('audioCodec') || keys.includes('sampleRate');
  const image = keys.includes('dimensions');
  return {
    sound,
    image,
    video: sound || image || keys.includes('videoCodec') || keys.includes('frameRate'),
  };
}

export function spaceDetailsNeededForSort(
  entry: SpaceEntry,
  media: ReturnType<typeof spaceSortMedia>,
) {
  const kind = spaceDetailsMedia(entry);
  return kind !== undefined && media[kind];
}

function sortValue(entry: SpaceEntry, sort: SpaceDetailsColumn) {
  const details = entry.details?.state === 'ready' ? entry.details : undefined;
  switch (sort) {
    case 'size':
      return entry.directory ? undefined : entry.bytes;
    case 'modified':
      return entry.modified;
    case 'type':
      return entry.directory ? '' : spaceFileExtension(entry.name);
    case 'duration':
    case 'videoCodec':
    case 'audioCodec':
    case 'frameRate':
    case 'sampleRate':
      return details?.[sort];
    case 'dimensions':
      return details?.width && details.height ? details.width * details.height : undefined;
    case 'name':
      return entry.name;
  }
}

export function spaceNameMatcher(query: string) {
  const needle = query.trim().toLocaleLowerCase();
  return (name: string) => name.toLocaleLowerCase().includes(needle);
}

/** Project the batch and merge it with rows already filtered and sorted under the same view. */
export function projectSpaceEntries(
  entries: readonly SpaceEntry[],
  extensions: ReadonlySet<string> | null,
  query: string,
  view: SpaceSortOrder &
    Partial<Pick<SpaceViewState, 'showFolders' | 'includeSubfolders' | 'showHidden'>>,
  compareNames?: (left: string, right: string) => number,
  sorted: SpaceEntry[] = [],
  sourceOrder?: (a: SpaceEntry, b: SpaceEntry) => number,
) {
  if (!entries.length) return sorted;
  const matches = spaceNameMatcher(query);
  const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const compareName = compareNames ?? names.compare;
  const compareKey = (a: SpaceEntry, b: SpaceEntry, { sort, direction }: SpaceSortKey) => {
    const av = sortValue(a, sort);
    const bv = sortValue(b, sort);
    // Unknown values stay last for each key, even in descending order.
    if (av === undefined) return bv === undefined ? 0 : 1;
    if (bv === undefined) return -1;
    let result =
      typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : (sort === 'name' ? compareName : names.compare)(String(av), String(bv));
    if (
      !result &&
      sort === 'dimensions' &&
      a.details?.state === 'ready' &&
      b.details?.state === 'ready'
    )
      result =
        (a.details.width ?? 0) - (b.details.width ?? 0) ||
        (a.details.height ?? 0) - (b.details.height ?? 0);
    return direction === 'descending' ? -result : result;
  };
  const compare = (a: SpaceEntry, b: SpaceEntry) => {
    if (a.directory !== b.directory) return a.directory ? -1 : 1;
    return (
      compareKey(a, b, view) ||
      (view.secondarySort && compareKey(a, b, view.secondarySort)) ||
      compareName(a.name, b.name) ||
      names.compare(spaceLocationId(a), spaceLocationId(b)) ||
      (sourceOrder?.(a, b) ?? 0)
    );
  };
  const batch = entries
    .filter(
      (entry) =>
        (view.showHidden === true || !entry.hidden) &&
        (!entry.directory || view.showFolders !== false) &&
        (entry.directory || extensions === null || extensions.has(spaceFileExtension(entry.name))) &&
        matches(entry.name),
    )
    .sort(compare);
  if (!sorted.length) return batch;
  if (!batch.length) return sorted;
  if (compare(sorted[sorted.length - 1], batch[0]) <= 0) return sorted.concat(batch);
  if (compare(batch[batch.length - 1], sorted[0]) < 0) return batch.concat(sorted);
  const merged: SpaceEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < sorted.length && j < batch.length)
    merged.push(compare(sorted[i], batch[j]) <= 0 ? sorted[i++] : batch[j++]);
  while (i < sorted.length) merged.push(sorted[i++]);
  while (j < batch.length) merged.push(batch[j++]);
  return merged;
}
export const spaceFileExtension = (name: string) =>
  /\.([^.]+)$/.exec(name)?.[1].toLocaleLowerCase() ?? '';

/** Only native, completed path changes may rebase saved folder state. */
export interface SpacePathChange {
  before?: SpaceLocation;
  after?: SpaceLocation;
  directory: boolean;
  operation: 'copy' | 'move' | 'rename' | 'delete' | 'create';
}
