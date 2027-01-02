import { mergeManagementLayout, SpaceManagementSession, type SpaceManagementHost } from './space-management-session';
import { validSpaceManagementLayout, validSpaceManagementTarget } from '../../../shared/space-management';
import type { FolderSourceRegistry } from '../../core/storage/folder-source-registry';
import { OperationIssueError } from '../../../shared/operation-issue';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import {
  allSpaceWorkView,
  projectSpaceEntries,
  orderedSpaceDetailsColumns,
  spaceDetailsColumns,
  spaceDetailsNeededForSort,
  spaceSortMedia,
  spaceWorkViewFilterKey,
  spaceWorkViewIncludesRoot,
  validSpaceDisplayRootIds,
  spaceLocationIdentity,
  spaceLocationContains,
  spaceLocationFromId,
  spaceParentLocation,
  validSpaceLocation,
  spaceLocationId,
  sameSpaceLocation,
  spaceLocationOf,
  standardSpaceRoot,
  type SpaceLocation,
  type SpaceEntry,
  type SpaceFolderSnapshot,
  type SpacePathChange,
  type SpaceViewSettings,
  type SpaceWorkViewDefinition,
} from '../../../shared/space';
import type {
  SpaceDropLayout,
  SpaceEditRequest,
  SpacePageModel,
  SpacePageRequest,
  SpaceSelection,
  SpaceSearchPane,
  SpaceManagementAction,
} from '../../../shared/space-page';
import type { HostPageAction, HostPageModel } from '../../../shared/host-pages';
import { spacePageDelta } from '../../../shared/space-page-update';
import type { HostPageController } from '../../core/workspace/host-page-controller';
import type { SpaceFiles } from './space-files';
import type { SpaceViewStateStore } from './space-view-state';
import type { SpaceFileOperations } from './space-file-operations';
import type { SpaceClipboardState, SpaceUndoState } from './space-native';
import type { SpaceMedia } from './space-media';
import { searchSpaceTree, visibleSpaceBranches } from './space-tree-preview';
import { SpaceNavigation } from './space-navigation';
import { SpaceDetails } from './space-details';
import { spaceMetadataReader } from './space-metadata-cache';
import { SpaceNameOrder } from './space-name-order';
import type { SpaceGenerationPanel } from '../generation-ai/generation-jobs';
import { SpacePageExtensions, type ExtensionDefinition } from '../space-extensions/registry';
import { SettingsConflictError } from '../../core/settings/settings';

const emptyEntries: SpaceEntry[] = [];

export class SpacePageState {
  navigation = new SpaceNavigation();
  query = '';
  queryPane?: SpaceSearchPane;
  temporarySearchPane?: SpaceSearchPane;
  queryEditId?: string;
  selected = new Map<string, string>();
  clipboard: SpaceClipboardState = { files: [], available: false, preferred: 0 };
  undo: SpaceUndoState = { available: false, title: '' };
  dropHover?: string;
  dropActive = false;
  dropRevealExtensions = false;
  dropLayoutRequest?: string;
}

/** A mounted page owns presentation; the file and operation services outlive it. */
export class SpacePageSession implements HostPageController {
  readonly kind = 'space' as const;
  readonly route = 'space';
  readonly id: string;
  projectUpdate(previous: HostPageModel, current: HostPageModel) {
    if (previous.kind === 'space' && current.kind === 'space')
      return spacePageDelta(previous, current);
    return current;
  }
  private closed = false;
  private revision = 0;
  private signature = '';
  private error = '';
  private ready: Promise<void>;
  private recovery?: Promise<void>;
  private loadEpoch = 0;
  private navigationTask: Promise<unknown> = Promise.resolve();
  private fileSource?: SpaceEntry[];
  private replacedSelection?: { selection: Map<string, string>; key: string; generation: string };
  private waitingBatches: SpaceEntry[][] = [];
  private treeSources: SpaceFolderSnapshot[] = [];
  private searchSource?: SpaceEntry[];
  private searchBatches: SpaceEntry[][] = [];
  private searchEntries: SpaceEntry[] = emptyEntries;
  private treeFilter = '';
  private workViewFilter: string;
  private readonly scanOwner = randomUUID();
  private nameSource?: SpaceEntry[];
  private searchCollapsed = new Set<string>();
  private treeFiles: SpaceEntry[] = [];
  private tree: SpaceFolderSnapshot[] = [];
  private fileKey = '';
  private entries: SpaceEntry[] = [];
  private decorated = new WeakMap<SpaceEntry, SpaceEntry>();
  private visibleIndices = new Map<string, number>();
  private projectionRevision = 0;
  private known = new Map<string, SpaceEntry>();
  private readonly management: SpaceManagementSession;
  private edit?: { token: string; request: SpaceEditRequest };
  readonly extensions: SpacePageExtensions;
  private readonly detach: (() => void)[] = [];
  private details: SpaceDetails;
  private names?: SpaceNameOrder;
  constructor(
    request: SpacePageRequest,
    private options: {
      files: SpaceFiles;
      sources: Pick<FolderSourceRegistry, 'add' | 'update' | 'updateStandard' | 'remove' | 'reorder'>;
      view: SpaceViewStateStore;
      management?: SpaceManagementHost;
      operations: SpaceFileOperations;
      state: SpacePageState;
      dark(): boolean;
      changed(): void;
      diagnostic(error: unknown): void;
      open(entry: SpaceSelection[number]): Promise<void>;
      openFolder?(folder: SpaceLocation): Promise<void>;
      openWindow?(viewId: string, folder: SpaceLocation): Promise<void>;
      reveal(file: string): void;
      copyText?(value: string): void | Promise<void>;
      copyImage?(entry: SpaceEntry, active: () => boolean): Promise<void>;
      sortNames?(names: string[], sorted: string[]): Promise<string[]>;
      media?: SpaceMedia;
      showImages?: import('./space-image-window').ShowSpaceImages;
      kvCache?: import('../../core/storage/kv-cache').KvCache;
      generation?: SpaceGenerationPanel;
      extensions: readonly ExtensionDefinition[];
      fileIcon(entry: SpaceEntry): Promise<string>;
      drop(layout?: SpaceDropLayout): Promise<unknown>;
    },
  ) {
    this.id = request.id;
    this.workViewFilter = spaceWorkViewFilterKey(options.view.selectedWorkView());
    this.management = new SpaceManagementSession(options.management);
    this.extensions = new SpacePageExtensions(options.extensions, {
      ...options,
      pageId: this.id,
      selected: () =>
        this.snapshot().content.entries.filter((e) =>
          options.state.selected.has(spaceLocationId(e)),
        ),
      visible: () => this.snapshot().content.entries,
      select: (entry) => {
        options.state.selected = new Map([[spaceLocationId(entry), entry.generation]]);
      },
      retainReplacedSelection: (entry, generation) => {
        const key = spaceLocationId(entry);
        const { selected } = options.state;
        if (selected.get(key) === entry.generation)
          this.replacedSelection = { selection: selected, key, generation };
      },
      read: (entry, followView) => this.readEntry(entry, followView),
      busy: () => options.operations.busy,
      dialogOpen: () => !!this.edit || !!this.options.management?.place() || this.extensions.dialogOpen(),
      stopPlayback: (except) => this.stopSound(except),
      changed: this.changed,
    });
    if (options.sortNames)
      this.names = new SpaceNameOrder(options.sortNames, this.changed, (error) =>
        this.failed(error),
      );
    const cache = options.kvCache;
    const metadata = cache && options.media && spaceMetadataReader(cache, options.files, options.media, this.id);
    this.details = new SpaceDetails({
      used: metadata?.used,
      read: metadata?.read ?? ((entry, signal) =>
        options.media?.metadata(entry, signal) ?? Promise.resolve({ state: 'unavailable' })),
      changed: this.changed,
      diagnostic: options.diagnostic,
    });
    if (metadata && cache) {
      const cleared = () => this.details.clearPersistent();
      cache.on('clear', cleared);
      this.detach.push(() => {
        cache.off('clear', cleared);
        metadata.dispose();
      });
    }
    const filesChanged = () => {
      this.extensions.filesChanged();
      const location = options.view.get().folder;
      if (!options.files.hasRoot(location.rootId)) {
        const { displayFolder, displayRootIds } = options.view.selectedWorkView();
        if (displayFolder || displayRootIds) { this.changed(); return; }
        void this.load().catch((error) => this.failed(error));
        return;
      }
      const folder = options.files.pageSnapshot(location);
      const boundary = options.view.selectedWorkView().displayFolder;
      if (
        folder?.state === 'unavailable' &&
        ['ENOENT', 'ENOTDIR'].includes(folder.error ?? '') &&
        !(boundary && sameSpaceLocation(boundary, location)) &&
        !options.operations.busy && !options.files.operationBusy &&
        !this.recovery
      ) {
        this.recovery = this.load()
          .catch((error) => this.failed(error))
          .finally(() => {
            this.recovery = undefined;
          });
      }
      this.changed();
    };
    const completed = ({ changes }: { changes: SpacePathChange[] }) => this.filesMoved(changes);
    const operationsChanged = () => {
      // A rename/move briefly removes the old path before its result rebases
      // the view. Recover a missing folder only after that operation settles.
      if (options.operations.busy) this.changed();
      else filesChanged();
    };
    const rootsChanged = () => {
      this.extensions.filesChanged();
      this.details.reset();
      void this.load().catch((error) => this.failed(error));
    };
    options.files.on('roots', rootsChanged);
    options.files.on('changed', filesChanged);
    options.operations.on('changed', operationsChanged);
    options.operations.on('completed', completed);
    this.detach.push(
      options.files.retainListings(() => this.treeLocations(options.view.presentation().folder)),
      () => options.files.off('roots', rootsChanged),
      () => options.files.off('changed', filesChanged),
      () => options.operations.off('changed', operationsChanged),
      () => options.operations.off('completed', completed),
    );
    this.ready = options.files
      .start()
      .then(() => this.load())
      .then(async () => {
        if (!this.closed && !options.operations.busy)
          options.state.clipboard = await options.operations.clipboard();
        this.changed();
      })
      .catch((error) => this.failed(error));
  }
  private changed = () => {
    if (!this.closed) this.options.changed();
  };
  stopSound(except?: string) {
    this.extensions.stopPlayback(except);
    this.changed();
  }
  private leaveFolder() {
    this.options.state.selected.clear();
    this.options.state.query = '';
    this.options.state.queryPane = undefined;
    this.options.state.temporarySearchPane = undefined;
    this.options.state.queryEditId = undefined;
    this.extensions.leaveFolder();
  }
  canReceiveDrop() {
    return !this.closed && !this.edit && !this.options.management?.place() &&
      !this.extensions.dialogOpen() && !this.options.operations.busy;
  }
  filesMoved(changes: SpacePathChange[]) {
    if (this.closed) return;
    this.options.state.navigation.apply(changes);
    this.refreshView();
  }
  refreshView() {
    const filter = spaceWorkViewFilterKey(this.options.view.selectedWorkView());
    if (!this.closed && this.workViewFilter !== filter) {
      this.workViewFilter = filter;
      this.options.state.selected.clear();
      this.searchCollapsed.clear();
      this.edit = undefined;
      this.extensions.leaveFolder();
    }
    if (!this.closed) void this.load().catch((error) => this.failed(error));
  }
  private failed(error: unknown) {
    this.options.diagnostic(error);
    this.error = this.errorMessage(error);
    this.changed();
  }
  private errorMessage(error: unknown, reading = false) {
    const code = (error as { code?: string }).code;
    return hostText(
      code === 'INVALID_NAME'
        ? 'space.error.name'
        : code === 'STALE' || code === 'ENOENT'
          ? 'space.error.changed'
          : code === 'BOUNDARY' || code === 'SELF_DESTINATION'
            ? 'space.error.destination'
            : reading
              ? 'space.error.read'
              : 'space.error.operation',
    );
  }
  private inScope = (location: SpaceLocation) => {
    const workView = this.options.view.selectedWorkView();
    return workView.displayFolder ? spaceLocationContains(workView.displayFolder, location)
      : spaceWorkViewIncludesRoot(workView, location.rootId);
  };
  private requireScope(location: SpaceLocation) {
    if (!validSpaceLocation(location) || !this.inScope(location))
      throw Object.assign(Error('BOUNDARY'), { code: 'BOUNDARY' });
  }
  private visibleRoots(workView = this.options.view.selectedWorkView()) {
    return this.options.files.roots().filter((root) => spaceWorkViewIncludesRoot(workView, root.id));
  }
  private scopedFolder(folder: SpaceLocation, workView: SpaceWorkViewDefinition) {
    if (workView.displayFolder)
      return spaceLocationContains(workView.displayFolder, folder) ? folder : workView.displayFolder;
    if (!workView.displayRootIds) return folder;
    const roots = this.visibleRoots(workView);
    const current = roots.find((root) => root.id === folder.rootId);
    if (current?.state === 'ready') return folder;
    const first = roots.find((root) => root.state === 'ready') ?? current ?? roots[0];
    if (first) return first.id === folder.rootId ? folder : { rootId: first.id, key: '' };
    // All configured roots may be hidden or unregistered. Keep this view within its saved scope.
    return workView.displayRootIds.includes(folder.rootId) ? folder : { rootId: workView.displayRootIds[0], key: '' };
  }
  private searchFolders(folder: SpaceLocation, workView: SpaceWorkViewDefinition, roots = this.visibleRoots(workView)) {
    if (workView.displayRootIds) return roots.map((root) => ({ rootId: root.id, key: '' }));
    const base = workView.displayFolder ?? folder;
    return roots.some((root) => root.id === base.rootId) ? [base] : [];
  }
  private scan(view: SpaceViewSettings) {
    const tree = view.view === 'tree-preview';
    const bases = tree && this.options.state.query.trim()
      ? this.searchFolders(view.folder, this.options.view.selectedWorkView())
      : !tree && view.includeSubfolders ? [view.folder] : [];
    this.options.files.descendants(bases, view.showHidden, tree, this.scanOwner);
  }
  private treeLocations(folder?: SpaceLocation, roots = this.visibleRoots()) {
    const { view } = this.options;
    const scope = view.selectedWorkView().displayFolder;
    const rootIds = new Set(roots.map((root) => root.id));
    const values = [...(scope ? [scope] : roots.map((root) => ({ rootId: root.id, key: '' }))), ...view.get().expanded];
    for (let location = folder; location?.key; location = spaceParentLocation(location))
      values.push(location);
    if (view.presentation().view === 'tree-preview') {
      for (const key of this.options.state.selected.keys()) {
        for (let parent = spaceParentLocation(spaceLocationFromId(key)); parent.key; parent = spaceParentLocation(parent)) values.push(parent);
      }
    }
    return [...new Map(values.filter((location) => rootIds.has(location.rootId) && (!scope || spaceLocationContains(scope, location)))
      .map((location) => [spaceLocationId(location), location])).values()];
  }
  private async load() {
    if (this.closed) return;
    const { files, view } = this.options;
    const epoch = ++this.loadEpoch;
    const workView = view.selectedWorkView();
    const before = view.get().folder;
    const previous = this.scopedFolder(before, workView);
    if (!sameSpaceLocation(previous, before)) {
      view.save({ ...view.get(), folder: previous });
      this.options.state.navigation.visit(before, previous, true);
      this.options.state.selected.clear();
      this.extensions.leaveFolder();
    }
    if (!files.hasRoot(previous.rootId)) {
      if (workView.displayRootIds || workView.displayFolder) {
        files.descendants([], false, false, this.scanOwner);
        this.changed();
        return;
      }
      this.leaveFolder();
      this.options.state.undo = { available: false, title: '' };
      const fallback = files.fallbackRoot(previous.rootId);
      if (!fallback) {
        files.descendants([], false, false, this.scanOwner);
        this.changed();
        return;
      }
      view.save({ ...view.get(), folder: { rootId: fallback.id, key: '' } });
    }
    const current = view.presentation();
    this.scan(current);
    let folder = await files.nearestFolder(current.folder);
    if (
      this.closed ||
      epoch !== this.loadEpoch ||
      !sameSpaceLocation(view.get().folder, current.folder)
    )
      return;
    if (workView.displayFolder && !this.inScope(folder)) folder = workView.displayFolder;
    if (this.options.operations.busy || files.operationBusy) folder = current.folder;
    if (!sameSpaceLocation(folder, current.folder)) view.save({ ...view.get(), folder });
    if (current.autoExpandCurrentFolder !== false) view.reveal(folder);
    else if (folder.key) view.reveal(spaceParentLocation(folder));
    this.scan({ ...current, folder });
    // Each root publishes independently; inaccessible network roots do not hold page actions.
    for (const location of this.treeLocations(folder))
      void files
        .list(location)
        .then(this.changed)
        .catch((error) => this.options.diagnostic(error));
    this.changed();
  }
  private decorate(entry: SpaceEntry) {
    const details = this.details.value(entry);
    const cached = this.decorated.get(entry);
    if (cached && cached.details === details) return cached;
    const previous = this.known.get(spaceLocationId(entry));
    // A watcher can enumerate an entire directory for a single changed file.
    const item =
      previous &&
      previous.details === details &&
      previous.generation === entry.generation &&
      previous.hidden === entry.hidden &&
      previous.navigable === entry.navigable &&
      previous.directory === entry.directory &&
      previous.link === entry.link &&
      previous.name === entry.name &&
      previous.bytes === entry.bytes &&
      previous.modified === entry.modified &&
      previous.media === entry.media
        ? previous
        : { ...entry, details };
    this.decorated.set(entry, item);
    return item;
  }
  private readyFileBatch(fresh: SpaceEntry[], rebuild: boolean, names?: SpaceNameOrder) {
    if (rebuild) this.waitingBatches = [];
    if (!names || (names.ready && !this.waitingBatches.length)) return fresh;
    if (rebuild && !names.ready) {
      // On replacement or refilter, keep current verified rows and discard obsolete pending rows.
      const ready: SpaceEntry[] = [];
      const waiting: SpaceEntry[] = [];
      for (const entry of fresh) {
        if (names.canDisplay(entry.name)) ready.push(entry);
        else waiting.push(entry);
      }
      if (waiting.length) this.waitingBatches.push(waiting);
      return ready;
    }
    if (fresh.length) this.waitingBatches.push(fresh);
    let count = 0;
    for (const batch of this.waitingBatches) {
      if (!names.ready && !batch.every((entry) => names.canDisplay(entry.name))) break;
      count++;
    }
    if (!count) return emptyEntries;
    const ready = this.waitingBatches.splice(0, count);
    return ready.length === 1 ? ready[0] : ready.flat();
  }
  private searchSnapshot(current: SpaceLocation, listings: (SpaceFolderSnapshot | undefined)[], omitted: boolean): SpaceFolderSnapshot {
    // Keep row identity stable while another root reports its connection or progress.
    const batches = listings.map((listing) => listing && listing.state !== 'unavailable' ? listing.entries : emptyEntries);
    if (batches.length !== this.searchBatches.length || batches.some((rows, i) => rows !== this.searchBatches[i])) {
      this.searchBatches = batches;
      this.searchEntries = batches.length === 1 ? batches[0] : batches.flat();
    }
    const loading = listings.some((listing) => !listing || listing.state === 'loading');
    const ready = listings.some((listing) => listing?.state === 'ready');
    return {
      ...current,
      revision: listings.reduce((sum, listing) => sum + (listing?.revision ?? 0), 0),
      state: loading ? 'loading' : ready ? 'ready' : 'unavailable',
      partial: omitted || listings.some((listing) => listing?.partial || listing?.state === 'unavailable'),
      error: !loading && !ready ? listings.find((listing) => listing?.error)?.error : undefined,
      entries: this.searchEntries,
    };
  }
  snapshot(): SpacePageModel {
    const { files, view, state, operations } = this.options;
    const saved = view.presentation();
    state.navigation.sync(saved.folder);
    const workView = view.selectedWorkView();
    const scope = workView.displayFolder;
    const treeMode = saved.view === 'tree-preview';
    const searchTree = treeMode && !this.edit && !!state.query.trim();
    const fileQuery = treeMode || state.queryPane === 'tree' ? '' : state.query;
    const roots = this.visibleRoots(workView);
    const hasScope = !!(scope || workView.displayRootIds);
    const hasFolder = roots.some((root) => root.id === saved.folder.rootId) && this.inScope(saved.folder);
    const direct = hasFolder ? files.pageSnapshot(saved.folder) : undefined;
    const listing = hasFolder && !treeMode && saved.includeSubfolders ? files.pageSnapshot(saved.folder, true, this.scanOwner) : direct;
    let folder: SpaceFolderSnapshot = (direct?.state === 'unavailable' ? direct : listing) || {
      ...saved.folder,
      revision: 0,
      state: hasFolder ? 'loading' : hasScope ? 'unavailable' : 'ready',
      error: !hasFolder && hasScope ? 'UNAVAILABLE' : undefined,
      entries: emptyEntries,
    };
    const searches = searchTree ? this.searchFolders(saved.folder, workView, roots)
      .map((location) => files.pageSnapshot(location, true, this.scanOwner)) : [];
    if (searches.length) {
      const omitted = !!workView.displayRootIds && roots.length !== workView.displayRootIds.length;
      folder = this.searchSnapshot(saved.folder, searches, omitted);
    } else if (this.searchBatches.length) {
      this.searchBatches = [];
      this.searchEntries = emptyEntries;
    }
    const rawTree = this.treeLocations(hasFolder ? saved.folder : undefined, roots).flatMap(
      (location) => files.pageSnapshot(location) ?? [],
    );
    const treeChanged =
      rawTree.length !== this.treeSources.length ||
      rawTree.some((item, i) => {
        const old = this.treeSources[i];
        // Disconnected roots have no directory listing and return a fresh empty header.
        return (
          item !== old &&
          !(
            old &&
            item.entries === old.entries &&
            old.state === item.state &&
            sameSpaceLocation(item, old) &&
            item.revision === old.revision &&
            item.error === old.error
          )
        );
      });
    const filter = spaceWorkViewFilterKey(workView);
    const extensions = workView.id === allSpaceWorkView || workView.allExtensions ? null : new Set(workView.extensions);
    const expanded = new Set(saved.expanded.map(spaceLocationId));
    const retained = treeMode && [...state.selected.keys()].filter((id) => {
      for (let parent = spaceParentLocation(spaceLocationFromId(id)); this.inScope(parent); parent = spaceParentLocation(parent)) {
        if (!expanded.has(spaceLocationId(parent))) return true;
        if (!parent.key) break;
      }
      return false;
    });
    const treeSort = { sort: 'name', direction: saved.treeSortDirection ?? 'ascending', showHidden: saved.showHidden } as const;
    const treeFilter = JSON.stringify([treeMode, filter, treeSort.direction, saved.showHidden, searchTree && state.query, treeMode && saved.expanded, retained]);
    const previousSource = this.fileSource;
    const sourceChanged = this.nameSource !== folder.entries;
    this.nameSource = folder.entries;
    // Recursive loading appends immutable rows. A rescan can replace or remove any row.
    const appended =
      sourceChanged &&
      !treeMode && saved.includeSubfolders &&
      previousSource !== undefined &&
      previousSource.length <= folder.entries.length &&
      previousSource.every((entry, index) => entry === folder.entries[index])
        ? folder.entries.slice(previousSource.length)
        : undefined;
    if (appended && !treeChanged) {
      this.names?.add(appended.map((entry) => entry.name));
    } else if (sourceChanged || treeChanged) {
      this.names?.retain([
        ...folder.entries.map((entry) => entry.name),
        ...rawTree.flatMap((item) =>
          item.entries.filter((entry) => treeMode || entry.directory).map((entry) => entry.name),
        ),
      ]);
    }
    const ranked = this.names?.takeChanges();
    const treeUpdated =
      treeChanged ||
      treeFilter !== this.treeFilter || (searchTree && this.searchSource !== folder.entries) ||
      (!!ranked?.size &&
        this.tree.some((item) => item.entries.some((entry) => ranked.has(entry.name))));
    if (treeUpdated) {
      this.treeSources = rawTree;
      this.treeFilter = treeFilter;
      this.searchSource = searchTree ? folder.entries : undefined;
      const branches = searchTree ? searches.flatMap((listing) => listing && listing.state !== 'unavailable'
        ? searchSpaceTree(listing, extensions, state.query, saved.showHidden) : []) : rawTree;
      const projected = branches.map((item) => ({
        ...item,
        entries: projectSpaceEntries(
          treeMode ? item.entries : item.entries.filter((entry) => entry.directory),
          treeMode ? extensions : null,
          '',
          treeSort,
          this.names?.compare,
        ),
      }));
      this.tree = treeMode && !searchTree
        ? visibleSpaceBranches(projected, scope ? [scope] : roots.map((root) => ({ rootId: root.id, key: '' })), expanded, state.selected)
        : projected;
      this.treeFiles = treeMode ? this.tree.flatMap((branch) => branch.entries.filter((entry) => !entry.directory)) : emptyEntries;
    }
    if (treeMode) folder = { ...folder, ...saved.folder, entries: this.treeFiles };
    const fileSourceChanged = previousSource !== folder.entries;
    const fileKey = JSON.stringify([
      spaceLocationId(saved.folder),
      saved.view,
      filter,
      fileQuery,
      saved.sort,
      saved.direction,
      saved.secondarySort,
      saved.showHidden,
      saved.showFolders,
      saved.includeSubfolders,
      this.details.epoch,
    ]);
    const reuse = fileKey === this.fileKey && (!fileSourceChanged || appended !== undefined);
    const metadata = this.details.takeChanges();
    const sortMedia = spaceSortMedia(saved);
    const previous = this.entries;
    const moved = new Set<SpaceEntry>();
    if (reuse) {
      for (const entry of metadata) {
        const id = spaceLocationId(entry);
        const index = this.visibleIndices.get(id);
        if (index === undefined || previous[index].generation !== entry.generation) continue;
        const details = this.details.value(entry);
        if (previous[index].details === details) continue;
        if (previous === this.entries) this.entries = previous.slice();
        const updated = { ...previous[index], details };
        this.entries[index] = updated;
        this.known.set(id, updated);
        if (details.state === 'ready' && spaceDetailsNeededForSort(entry, sortMedia))
          moved.add(updated);
      }
    }
    if (fileSourceChanged && !appended) this.details.retain(folder.entries);
    this.fileSource = folder.entries;
    this.fileKey = fileKey;
    let fresh = emptyEntries;
    if (
      !reuse ||
      fileSourceChanged ||
      ranked?.size ||
      moved.size ||
      (this.waitingBatches.length && !this.names?.pending)
    ) {
      fresh = this.readyFileBatch(
        reuse ? (appended ?? emptyEntries) : folder.entries,
        !reuse,
        !treeMode && saved.includeSubfolders ? this.names : undefined,
      );
      let batch = fresh.map((entry) => this.decorate(entry));
      let sorted = reuse ? this.entries : emptyEntries;
      if (reuse && (ranked?.size || moved.size)) {
        const retained: SpaceEntry[] = [];
        const changed: SpaceEntry[] = [];
        for (const entry of sorted) {
          if (ranked?.has(entry.name) || moved.has(entry)) changed.push(entry);
          else retained.push(entry);
        }
        if (changed.length) {
          sorted = retained;
          batch = changed.concat(batch);
        }
      }
      // Metadata may make two previously distinct sort values equal. Use enumeration
      // order for exact ties, just as a stable full sort would, building the index on demand.
      let positions: Map<string, number> | undefined;
      const sourceOrder = (a: SpaceEntry, b: SpaceEntry) => {
        positions ??= new Map(folder.entries.map((entry, i) => [spaceLocationId(entry), i]));
        return positions.get(spaceLocationId(a))! - positions.get(spaceLocationId(b))!;
      };
      const ordered = projectSpaceEntries(
        batch,
        extensions,
        fileQuery,
        treeMode ? treeSort : saved,
        this.names?.compare,
        sorted,
        reuse && moved.size ? sourceOrder : undefined,
      );
      if (ordered !== this.entries) {
        this.entries = ordered;
        this.visibleIndices.clear();
        for (let i = 0; i < ordered.length; i++)
          this.visibleIndices.set(spaceLocationId(ordered[i]), i);
      }
      if (fresh.length && sortMedia.video)
        this.details.request(
          this.entries.filter((entry) => spaceDetailsNeededForSort(entry, sortMedia)),
        );
    }
    if (previous !== this.entries || treeUpdated) this.projectionRevision++;
    if (!reuse || treeUpdated) {
      this.known.clear();
      for (const snapshot of this.tree)
        for (const entry of snapshot.entries) this.known.set(spaceLocationId(entry), entry);
      for (const entry of this.entries) this.known.set(spaceLocationId(entry), entry);
    } else {
      for (const entry of fresh) {
        const id = spaceLocationId(entry);
        const index = this.visibleIndices.get(id);
        if (index !== undefined) this.known.set(id, this.entries[index]);
      }
    }
    const folderState = folder.state === 'ready' && this.names?.pending ? 'loading' : folder.state;
    for (const [key, generation] of state.selected) {
      const visible = this.visibleIndices.has(key);
      const current = this.known.get(key)?.generation;
      if (visible && current === generation) continue;
      const replacement = this.replacedSelection;
      if (replacement?.selection === state.selected && replacement.key === key) {
        if (visible && current === replacement.generation) {
          state.selected.set(key, current);
          this.replacedSelection = undefined;
          continue;
        }
        if (folderState !== 'loading') this.replacedSelection = undefined;
      }
      // Other roots may still be scanning when this file's root is removed or reconnected.
      const fromUnavailableRoot = searchTree && !!workView.displayRootIds && !roots.some((root) =>
        root.id === spaceLocationFromId(key).rootId && root.state === 'ready' && generation.startsWith(root.generation + '|'));
      if (folderState !== 'loading' || fromUnavailableRoot) state.selected.delete(key);
    }
    const cut =
      state.clipboard.preferred === 2
        ? state.clipboard.files.flatMap((absolute) => {
            const location = files.locate(absolute);
            return location?.key ? [spaceLocationId(location)] : [];
          })
        : [];
    const { entries: _rawEntries, ...header } = folder;
    const management = this.management.snapshot();
    if (management?.target.section === 'folder-sources' || management?.target.section === 'work-views')
      management.sources = files.folderSources();
    if (management?.target.section === 'extensions')
      management.extensions = this.extensions.managementRows();
    if (management?.target.section === 'work-views') {
      const catalogue = view.catalogue();
      const id = management.layout.selectedId ?? management.target.viewId;
      management.values = view.workViewValues(
        catalogue.definitions.find((definition) => definition.id === id)?.id ?? catalogue.selectedId,
      );
    }
    const canWrite = hasFolder && direct?.state !== 'unavailable' && folder.state !== 'unavailable' && files.canWrite(saved.folder);
    const content = {
      roots,
      canWrite,
      rootPath: hasFolder ? files.root(saved.folder).path : '',
      folderPath: hasFolder ? files.absolute(saved.folder) : '',
      navigation: hasFolder ? state.navigation.snapshot((location) => this.inScope(location) &&
        (!workView.displayRootIds || roots.some((root) => root.id === location.rootId && root.state === 'ready'))) : { back: false, forward: false },
      view: searchTree ? { ...saved, expanded: this.tree.filter((branch) => !this.searchCollapsed.has(spaceLocationId(branch))).map(spaceLocationOf) } : saved,
      workViews: view.catalogue(),
      management,
      query: state.query,
      queryPane: state.queryPane,
      temporarySearchPane: state.temporarySearchPane,
      queryEditId: state.queryEditId,
      folder: { ...header, state: folderState },
      selected: [...state.selected.keys()],
      cut,
      canPaste:
        canWrite &&
        state.clipboard.available &&
        state.clipboard.files.length > 0,
      busy: operations.busy,
      error: this.error,
      undo: state.undo,
      dropHover: state.dropHover,
      dropActive: state.dropActive,
      dropRevealExtensions: state.dropRevealExtensions && (state.dropActive ||
        (!!state.dropLayoutRequest && !state.dropLayoutRequest.startsWith('peer-'))),
      dropLayoutRequest: state.dropLayoutRequest,
      extensions: this.extensions.snapshot(),
    };
    const signature = JSON.stringify([this.options.dark(), this.projectionRevision, content]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return {
      schemaVersion: 1,
      contextId: 'primary',
      id: this.id,
      kind: 'space',
      revision: this.revision,
      dark: this.options.dark(),
      content: { ...content, tree: this.tree, entries: this.entries },
    };
  }
  private entry(value: SpaceSelection[number]) {
    this.requireScope(value);
    const scope = this.options.view.selectedWorkView().displayFolder;
    if (scope && sameSpaceLocation(scope, value)) throw Object.assign(Error('BOUNDARY'), { code: 'BOUNDARY' });
    const entry = this.known.get(validSpaceLocation(value) ? spaceLocationId(value) : '');
    if (!entry || entry.generation !== value.generation)
      throw Object.assign(Error('STALE'), { code: 'STALE' });
    return entry;
  }
  private async readEntry(value: SpaceSelection[number], followView: boolean) {
    const epoch = this.loadEpoch;
    const folder = this.options.view.get().folder;
    const filter = spaceWorkViewFilterKey(this.options.view.selectedWorkView());
    const readFilter = () => {
      const { query, queryPane } = this.options.state;
      return queryPane === 'tree' && this.options.view.presentation().view !== 'tree-preview' ? '' : query;
    };
    const query = readFilter();
    let entry: SpaceEntry;
    try {
      entry = this.entry(value);
      await this.options.files.verify(entry);
    } catch (error) {
      if (
        !validSpaceLocation(value) ||
        !['STALE', 'ENOENT'].includes((error as { code?: string }).code ?? '')
      )
        throw error;
      entry = await this.options.files.revalidateRead(value);
    }
    if (
      this.closed ||
      (followView &&
        (epoch !== this.loadEpoch ||
          !sameSpaceLocation(folder, this.options.view.get().folder) ||
          filter !== spaceWorkViewFilterKey(this.options.view.selectedWorkView()) ||
          query !== readFilter()))
    )
      throw Object.assign(Error('PAGE_CLOSED'), { code: 'PAGE_CLOSED' });
    return entry;
  }
  passive(action: HostPageAction) {
    return (
      action.type === 'space' &&
      (['thumbnail', 'details-metadata', 'drop-layout', 'drop-hide'].includes(action.command) ||
        (action.command === 'extension-action' &&
          this.extensions.passiveAction(action.moduleId, action.lease, action.call)))
    );
  }
  dialogAction(action: HostPageAction) {
    const section = this.options.management?.place()?.target.section;
    return (
      action.type === 'space' &&
      action.id === this.id &&
      ((action.command === 'extension-action' &&
        this.extensions.dialogAction(action.moduleId, action.lease, action.call)) ||
        (!!this.edit &&
          ['edit-commit', 'edit-close', 'expand'].includes(action.command) &&
          'editToken' in action &&
          action.editToken === this.edit.token) ||
        (!!section &&
          (['management-close', 'management-leave', 'management-layout', 'management-ready', 'management-section'].includes(action.command) ||
            (section === 'work-views' &&
              ['work-view-edit', 'work-view-duplicate', 'work-view-delete', 'work-view-visibility', 'work-view-order'].includes(action.command)) ||
            (section === 'folder-sources' &&
              ['folder-add', 'folder-edit', 'folder-remove', 'folder-order'].includes(action.command)) ||
            (section === 'extensions' &&
              ['extension-toggle', 'extension-order', 'extension-suffix', 'extension-setting'].includes(action.command))) &&
          'token' in action &&
          this.management.accepts(action.token)))
    );
  }
  allowNavigation() { return this.management.allowNavigation(); }
  get isOpen() { return !this.closed; }
  async selectWorkView(id: string) {
    if (this.edit || this.extensions.dialogOpen() || this.options.operations.busy || this.options.management?.place())
      return { ok: false, busy: this.options.operations.busy };
    return this.actOnWorkView({ command: 'work-view-select', viewId: id });
  }
  async act(action: HostPageAction): Promise<unknown> {
    const navigation =
      action.type === 'space' &&
      (action.command === 'back' ||
        action.command === 'forward' ||
        (action.command === 'view' && 'folder' in action.patch) ||
        (action.command === 'open' &&
          this.known.get(validSpaceLocation(action.entry) ? spaceLocationId(action.entry) : '')
            ?.directory));
    if (!navigation) return this.applyAction(action);
    // Preserve rapid navigation in arrival order without blocking unrelated reads.
    const result = this.navigationTask.then(() => this.applyAction(action));
    this.navigationTask = result.catch(() => {});
    return result;
  }
  private async applyPresentation(previous: SpaceViewSettings, previousFilter: string, switchingWorkView = false) {
    const { view, state } = this.options;
    const workView = view.selectedWorkView();
    this.workViewFilter = spaceWorkViewFilterKey(workView);
    const filterChanged = previousFilter !== spaceWorkViewFilterKey(workView);
    if (filterChanged) {
      this.searchCollapsed.clear();
      await this.options.drop();
    }
    const saved = view.get();
    const folder = this.scopedFolder(saved.folder, workView);
    if (!sameSpaceLocation(saved.folder, folder)) view.save({ ...saved, folder });
    const next = view.presentation();
    const folderChanged = !sameSpaceLocation(next.folder, previous.folder);
    const listingChanged = next.includeSubfolders !== previous.includeSubfolders ||
      next.showHidden !== previous.showHidden;
    if (folderChanged) {
      if (filterChanged) {
        state.selected.clear();
        this.extensions.leaveFolder();
        if (!switchingWorkView) this.stopSound();
      } else this.leaveFolder();
      state.navigation.visit(previous.folder, next.folder, filterChanged);
    } else if (listingChanged || next.showFolders !== previous.showFolders || filterChanged) {
      state.selected.clear();
      if (switchingWorkView) this.extensions.leaveFolder();
      else this.stopSound();
    }
    if (next.view === 'tree-preview' && next.view !== previous.view) {
      if (state.selected.size === 1) view.reveal(spaceParentLocation(spaceLocationFromId([...state.selected.keys()][0])));
      else state.selected.clear();
    }
    if (folderChanged || listingChanged || filterChanged || next.view !== previous.view ||
      next.autoExpandCurrentFolder !== previous.autoExpandCurrentFolder) await this.load();
    this.changed();
    return { ok: true, viewRevision: this.snapshot().revision };
  }
  private async actOnWorkView(action: (SpaceManagementAction & {token: string}) | { command: 'work-view-select'; viewId: string }) {
    const { view } = this.options;
    if (action.command === 'work-view-edit' || action.command === 'work-view-duplicate') {
      const ids = action.input.displayRootIds;
      if (ids !== undefined) {
        const previousIds = action.expected?.displayRootIds ??
          (action.expected?.displayFolder?.key === '' ? [action.expected.displayFolder.rootId] : []);
        const available = new Set(this.options.files.roots().filter((root) => root.state === 'ready').map((root) => root.id));
        if (!validSpaceDisplayRootIds(ids) || ids.some((id) => !previousIds.includes(id) && !available.has(id)))
          throw new SettingsConflictError(hostText('folderSources.changed'));
      }
    }
    const previous = view.presentation();
    const previousFilter = spaceWorkViewFilterKey(view.selectedWorkView());
    let editedId: string | undefined;
    switch (action.command) {
      case 'work-view-select':
        if (view.catalogue().selectedId === action.viewId) return { ok: true };
        view.selectWorkView(action.viewId);
        break;
      case 'work-view-edit':
        editedId = view.editWorkView(action.input, action.expected, action.resets);
        break;
      case 'work-view-duplicate':
        editedId = view.duplicateWorkView(action.input, action.expected);
        break;
      case 'work-view-delete':
        view.deleteWorkView(action.expected);
        break;
      case 'work-view-visibility':
        view.showWorkView(action.viewId, action.visible, action.expectedVisible);
        break;
      case 'work-view-order':
        view.orderWorkViews(action.order, action.expected);
        break;
    }
    return this.applyPresentation(previous, previousFilter, action.command === 'work-view-select')
      .then((result) => ({ ...result, editedId }));
  }
  private async applyAction(action: HostPageAction): Promise<unknown> {
    if (action.type !== 'space' || action.id !== this.id || this.closed)
      return { pageClosed: true };
    await this.ready;
    if (this.closed) return { pageClosed: true };
    const { files, view, state, operations } = this.options;
    try {
      if (
        !Number.isSafeInteger(action.revision) ||
        action.revision < 1 ||
        action.revision > this.revision
      )
        throw Object.assign(Error('STALE'), { code: 'STALE' });
      if (
        !['thumbnail', 'details-metadata', 'select', 'drop-layout', 'drop-hide'].includes(
          action.command,
        )
      )
        this.error = '';
      if (this.options.management?.place() && !this.dialogAction(action) &&
          !['thumbnail', 'details-metadata', 'drop-hide'].includes(action.command))
        return { ok: false };
      switch (action.command) {
        case 'work-view-open-window':
          if (!this.options.openWindow || operations.busy ||
              !view.catalogue().definitions.some((definition) => definition.visible && definition.id === action.viewId))
            throw Object.assign(Error('STALE'), { code: 'STALE' });
          await this.options.openWindow(action.viewId, view.get().folder);
          return { ok: true };
        case 'extension-action':
          return await this.extensions.act(action.moduleId, action.lease, action.call);
        case 'edit-open': {
          if (this.edit || this.options.management?.place() || this.extensions.dialogOpen() || operations.busy)
            return { ok: false, busy: true };
          const request = structuredClone(action.edit);
          this.requireScope(request.destination);
          if (
            !['rename', 'new-folder', 'move', 'permanent'].includes(request.kind) ||
            !validSpaceLocation(request.destination) ||
            !Array.isArray(request.selection)
          )
            throw Error('INVALID_EDIT');
          if (request.kind !== 'new-folder' && !request.selection.length)
            throw Error('INVALID_SELECTION');
          for (const value of request.selection) await files.verify(this.entry(value), true);
          await files.resolve(request.destination, true, true);
          this.edit = { token: randomUUID(), request };
          this.changed();
          return { ok: true, editToken: this.edit.token };
        }
        case 'edit-close':
          if (!this.dialogAction(action)) return { ok: false };
          this.edit = undefined;
          this.changed();
          return { ok: true };
        case 'edit-commit': {
          if (!this.dialogAction(action)) return { ok: false };
          const edit = this.edit!;
          this.requireScope(action.destination);
          for (const item of edit.request.selection) this.requireScope(item);
          await operations.execute({
            command: 'operation',
            kind: edit.request.kind === 'permanent' ? 'delete' : edit.request.kind,
            selection: edit.request.selection,
            destination:
              edit.request.kind === 'move' ? action.destination : edit.request.destination,
            name: action.name,
            permanent: edit.request.kind === 'permanent',
          });
          if (this.edit === edit) this.edit = undefined;
          break;
        }
        case 'details-column-width': {
          if (!spaceDetailsColumns.includes(action.column)) throw Error('INVALID_VIEW');
          const previous = view.presentation(action.target?.id);
          const detailsColumnWidths = { ...previous.detailsColumnWidths };
          if (action.width === undefined) delete detailsColumnWidths[action.column];
          else detailsColumnWidths[action.column] = action.width;
          view.updatePresentation({ detailsColumnWidths }, action.target, [`width:${action.column}`]);
          break;
        }
        case 'details-column-width-reset-all':
          view.updatePresentation({ detailsColumnWidths: {} }, action.target, spaceDetailsColumns.map((id) => `width:${id}` as const));
          break;
        case 'details-force-stacked': {
          if (typeof action.forceStacked !== 'boolean') throw Error('INVALID_VIEW');
          view.updatePresentation({ detailsForceStacked: action.forceStacked }, action.target);
          break;
        }
        case 'details-column-visibility': {
          const { column, visible } = action;
          if (
            column === 'name' ||
            !spaceDetailsColumns.includes(column) ||
            typeof visible !== 'boolean'
          )
            throw Error('INVALID_VIEW');
          const previous = view.presentation(action.target?.id);
          const hiddenDetailsColumns = new Set(previous.hiddenDetailsColumns);
          if (visible) hiddenDetailsColumns.delete(column);
          else hiddenDetailsColumns.add(column);
          view.updatePresentation({ hiddenDetailsColumns: [...hiddenDetailsColumns] }, action.target, [`visible:${column}`]);
          break;
        }
        case 'details-column-move': {
          const { column, before } = action;
          const previous = view.presentation(action.target?.id);
          const hidden = new Set(previous.hiddenDetailsColumns);
          const order = orderedSpaceDetailsColumns(previous).slice(1);
          const remaining = order.filter((id) => !hidden.has(id));
          const from = remaining.indexOf(column);
          if (from < 0) throw Error('INVALID_VIEW');
          if (before === column) break;
          remaining.splice(from, 1);
          const target = before === undefined ? remaining.length : remaining.indexOf(before);
          if (target < 0) throw Error('INVALID_VIEW');
          if (target === from) break;
          remaining.splice(target, 0, column);
          let index = 0;
          view.updatePresentation({
            detailsColumnOrder: order.map((id) => (hidden.has(id) ? id : remaining[index++])),
          }, action.target);
          break;
        }
        case 'view': {
          if (
            !Object.keys(action.patch).every((key) =>
              [
                'folder',
                'view',
                'sort',
                'direction',
                'sidebarWidth',
                'leftPaneMinimized',
                'cardWidth',
                'showFolders',
                'showSubfolderIcons',
                'autoExpandCurrentFolder',
                'selectFirstFileOnOpen',
                'selectFocusedFileOnBlankClick',
                'treeSortDirection',
                'showHidden',
                'includeSubfolders',
                'compactMode',
                'showDetailsLocation',
                'treeDragLocked',
                'workViewBarOpen',
                'searchBarOpen',
                'displayBarOpen',
                'previewPaneOpen',
                'showEmptyPreviewPane',
                'previewPanePlacement',
                'previewPanePercent',
                'previewPaneWidthPercent',
                'codePreviewWrap',
                'detailsColumnWidths',
                'extensionPanelPinned',
                'generationWidth',
                'textJobMode',
                'imageJobMode',
                'soundJobMode',
                'generationMode',
                'generationRatio',
                'generationJobsMinimized',
                'generationJobsInColumn',
                'generationJobsWidth',
              ].includes(key),
            )
          )
            throw Error('INVALID_VIEW');
          const folder = action.patch.folder;
          if (folder !== undefined) {
            this.requireScope(folder);
            if (
              !sameSpaceLocation(folder, view.get().folder) &&
              !sameSpaceLocation(await files.nearestFolder(folder), folder)
            )
              throw Object.assign(Error('STALE'), { code: 'STALE' });
          }
          const previous = view.presentation();
          const previousFilter = spaceWorkViewFilterKey(view.selectedWorkView());
          view.updatePresentation(action.patch, action.target);
          if (action.patch.searchBarOpen !== undefined) state.temporarySearchPane = undefined;
          return await this.applyPresentation(previous, previousFilter);
        }
        case 'back':
        case 'forward': {
          state.navigation.sync(view.get().folder);
          const folder = await state.navigation.move(
            action.command === 'back' ? -1 : 1,
            async (folder) =>
              files.hasRoot(folder.rootId) &&
              sameSpaceLocation(await files.nearestFolder(folder), folder),
            (folder) => {
              this.requireScope(folder);
              view.save({ ...view.get(), folder });
            },
            (folder) => this.inScope(folder) && (!view.selectedWorkView().displayRootIds ||
              (files.hasRoot(folder.rootId) && files.root(folder).state === 'ready')),
          );
          if (folder !== undefined) {
            this.leaveFolder();
            await this.load();
          }
          break;
        }
        case 'management-open':
        case 'management-section': {
          const host = this.options.management;
          if (!host || operations.busy || this.edit || this.extensions.dialogOpen()) return { ok: false };
          const target = action.command === 'management-open'
            ? action.target ?? { section: host.layout().section ?? 'folder-sources' }
            : { section: action.section };
          if (!validSpaceManagementTarget(target) || (action.command === 'management-section' &&
              !this.dialogAction(action))) return { ok: false };
          await host.open(target);
          const manager = this.management.snapshot();
          if (this.closed || manager?.target.section !== target.section) return { ok: false };
          return { ok: true, token: manager.token };
        }
        case 'management-ready': {
          if (!this.management.mountEditor(action.token)) return { ok: false };
          const host = this.options.management!;
          const section = host.place()!.target.section;
          if (host.layout().section !== section) host.save({ section });
          this.stopSound();
          await this.options.drop();
          return { ok: true };
        }
        case 'management-close':
          if (!this.management.accepts(action.token)) return { ok: false };
          await this.options.management!.close();
          return { ok: !this.management.snapshot() };
        case 'management-leave':
          return { ok: this.management.accepts(action.token) && this.management.answer(action.request, action.allowed) };
        case 'management-layout':
          if (!this.management.accepts(action.token) || !validSpaceManagementLayout(action.patch)) return { ok: false };
          if (action.previous && !validSpaceManagementLayout(action.previous)) return { ok: false };
          const manager = this.options.management!;
          manager.save(mergeManagementLayout(manager.layout(), action.patch, action.previous));
          this.options.changed();
          return { ok: true, viewRevision: this.snapshot().revision };
        case 'extension-toggle':
        case 'extension-suffix':
        case 'extension-setting':
        case 'extension-order':
          if (operations.busy || !this.dialogAction(action)) return { ok: false, busy: operations.busy };
          if (action.command === 'extension-toggle')
            this.extensions.toggle(action.moduleId, action.enabled, action.expectedEnabled);
          else if (action.command === 'extension-suffix')
            this.extensions.toggleSuffix(action.moduleId, action.suffix, action.enabled, action.expectedEnabled, action.kind);
          else if (action.command === 'extension-setting')
            this.extensions.setSetting(action.moduleId, action.settingId, action.enabled, action.expectedEnabled);
          else this.extensions.order(action.order, action.expected);
          return { ok: true };
        case 'work-view-select':
          return await this.selectWorkView(action.viewId);
        case 'work-view-edit':
        case 'work-view-duplicate':
        case 'work-view-delete':
        case 'work-view-visibility':
        case 'work-view-order':
          if (operations.busy || !this.dialogAction(action)) return { ok: false, busy: operations.busy };
          return await this.actOnWorkView(action);
        case 'expand': {
          this.requireScope(action.key);
          if (!this.edit && view.presentation().view === 'tree-preview' && state.query.trim()) {
            const id = spaceLocationId(action.key);
            if (action.expanded) this.searchCollapsed.delete(id);
            else this.searchCollapsed.add(id);
            break;
          }
          const saved = view.get();
          const expanded = saved.expanded.filter(
            (key) => spaceLocationIdentity(key) !== spaceLocationIdentity(action.key),
          );
          if (action.expanded) {
            await files.list(action.key);
            expanded.push(action.key);
          }
          view.save({ ...view.get(), expanded });
          break;
        }
        case 'query':
          if (action.folder !== undefined && (!validSpaceLocation(action.folder) ||
              !sameSpaceLocation(action.folder, view.get().folder))) return { ok: false };
          if (typeof action.query !== 'string' ||
            (action.queryPane !== undefined && action.queryPane !== 'files' && action.queryPane !== 'tree') ||
            (action.queryEditId !== undefined && typeof action.queryEditId !== 'string')) throw Error('INVALID_QUERY');
          if (!action.queryPane) {
            this.stopSound();
            state.selected.clear();
          }
          if (!action.query) state.temporarySearchPane = undefined;
          else if (action.queryPane && view.get().searchBarOpen === false)
            state.temporarySearchPane = action.queryPane;
          state.query = action.query;
          state.queryPane = action.query ? action.queryPane : undefined;
          state.queryEditId = action.queryEditId;
          this.searchCollapsed.clear();
          if (view.presentation().view === 'tree-preview') this.scan(view.presentation());
          break;
        case 'select': {
          const tree = view.presentation().view === 'tree-preview';
          if (!Array.isArray(action.keys) || (tree && action.keys.length > 1)) throw Error('INVALID_SELECTION');
          state.selected = new Map(
            action.keys.map((key) => {
              const entry = this.known.get(key);
              if (!entry || (tree && (entry.directory || !this.visibleIndices.has(key)))) throw Error('INVALID_SELECTION');
              if (action.keys.length === 1) this.details.value(entry);
              return [key, entry.generation];
            }),
          );
          break;
        }
        case 'refresh':
          this.names?.reset();
          this.details.reset();
          await files.refresh();
          await this.load();
          break;
        case 'undo-state':
          if (operations.busy) return { ok: false, busy: true };
          if (!files.hasRoot(view.get().folder.rootId)) return { ok: false };
          state.undo = await operations.undo(false);
          this.changed();
          return { ok: true, undo: state.undo };
        case 'undo':
          if (!operations.busy && files.hasRoot(view.get().folder.rootId))
            state.undo = await operations.undo(true);
          break;
        case 'cancel':
          await operations.cancel();
          break;
        case 'file-operation':
          if ('destination' in action.operation && action.operation.destination) this.requireScope(action.operation.destination);
          if ('selection' in action.operation)
            action.operation.selection.forEach((entry) => this.entry(entry));
          await operations.execute(action.operation);
          break;
        case 'folder-add':
        case 'folder-edit':
        case 'folder-remove':
        case 'folder-order': {
          if (operations.busy || !this.dialogAction(action)) return { ok: false };
          const { sources } = this.options;
          if (action.command === 'folder-add') {
            const { name, path, access, showInTree } = action.input;
            const source = await sources.add(name, path, access, showInTree);
            return { ok: true, editedId: source.id };
          }
          if (action.command === 'folder-edit') {
            if (action.expected.id === standardSpaceRoot)
              sources.updateStandard(action.expected, files.standardRoot(), action.input);
            else sources.update(action.expected, action.input);
          }
          else if (action.command === 'folder-remove') sources.remove(action.expected);
          else sources.reorder(action.order, action.expected);
          return { ok: true };
        }
        case 'reveal': {
          if (operations.busy || this.edit || this.extensions.dialogOpen()) return { ok: false, busy: true };
          const target = action.entry;
          this.requireScope(target);
          const boundary = view.selectedWorkView().displayFolder;
          let file: string;
          if (!target.key || (boundary && sameSpaceLocation(boundary, target))) {
            // Tree roots have a source generation, but no selectable listing entry.
            if (files.root(target).generation !== target.generation)
              throw Object.assign(Error('STALE'), { code: 'STALE' });
            file = await files.resolve(target);
          } else {
            file = await files.verify(this.entry(target));
          }
          if (this.closed) return { pageClosed: true };
          this.options.reveal(file);
          break;
        }
        case 'open-folder': {
          const folder = view.get().folder;
          await files.resolve(folder);
          await this.options.openFolder?.(folder);
          break;
        }
        case 'copy-path': {
          if (!this.options.copyText) throw Error('COPY_UNAVAILABLE');
          await this.options.copyText(files.absolute(view.get().folder));
          break;
        }
        case 'copy-paths':
        case 'copy-image': {
          if (operations.busy || this.edit || this.extensions.dialogOpen())
            return { ok: false, busy: true };
          if (!Array.isArray(action.entries) || !action.entries.length)
            throw Error('INVALID_SELECTION');
          const entries = action.entries.map((value) => this.entry(value));
          for (const entry of entries) await files.verify(entry);
          if (action.command === 'copy-paths') {
            if (!this.options.copyText) throw Error('COPY_UNAVAILABLE');
            if (this.closed) return { pageClosed: true };
            await this.options.copyText(entries.map((entry) => files.absolute(entry)).join('\r\n'));
          } else {
            if (
              entries.length !== 1 ||
              entries[0].directory ||
              entries[0].media !== 'image' ||
              !this.options.copyImage
            )
              throw Error('UNSUPPORTED_IMAGE');
            await this.options.copyImage(entries[0], () => !this.closed);
          }
          break;
        }
        case 'open': {
          const entry = this.entry(action.entry);
          await files.verify(entry);
          if (entry.directory) {
            if (!entry.navigable) throw Object.assign(Error('BOUNDARY'), { code: 'BOUNDARY' });
            await files.resolve(entry);
            const previousFolder = view.get().folder;
            view.save({ ...view.get(), folder: spaceLocationOf(entry) });
            state.navigation.visit(previousFolder, spaceLocationOf(entry));
            this.leaveFolder();
            await this.load();
          } else {
            this.stopSound();
            await files.resolve(entry);
            await this.options.open(action.entry);
          }
          break;
        }
        case 'thumbnail': {
          const entry = this.entry(action.entry);
          if (![64, 512, 1024, 2048].includes(action.edge)) throw Error('INVALID_EDGE');
          const id = spaceLocationId(entry);
          const current = () => !this.closed && this.known.get(id)?.generation === entry.generation &&
            this.visibleIndices.has(id);
          if (!current()) return { source: null };
          const source = await this.extensions.cardImage(entry, action.edge, () => this.options.fileIcon(entry), current);
          return this.closed ? { pageClosed: true } : { source };
        }
        case 'details-metadata': {
          this.snapshot();
          const entries = action.entries.map((entry) => this.entry(entry));
          if (entries.some((entry) => !this.visibleIndices.has(spaceLocationId(entry))))
            throw Error('STALE');
          this.details.request(entries, true);
          this.changed();
          return { ok: true };
        }
        case 'drop-layout': {
          if (!files.hasRoot(view.get().folder.rootId)) return this.options.drop();
          const boundary = view.selectedWorkView().displayFolder;
          action.layout.regions.forEach((region) => {
            this.requireScope(region.location);
            if (
              !sameSpaceLocation(region.location, view.get().folder) &&
              !(boundary && sameSpaceLocation(region.location, boundary)) &&
              region.location.key !== '' &&
              !this.known.get(spaceLocationId(region.location))?.navigable
            )
              throw Error('INVALID_PATH');
          });
          return await this.options.drop(action.layout);
        }
        case 'drop-hide':
          return await this.options.drop();
      }
      this.changed();
      return { ok: true };
    } catch (error) {
      if (error instanceof OperationIssueError) {
        this.changed();
        return { ok: false, error: error.message, field: error.issue.field };
      }
      if (action.command === 'work-view-open-window') {
        this.options.diagnostic(error);
        return { ok: false, error: this.errorMessage(error) };
      }
      if (action.command === 'thumbnail') return { source: null, pageClosed: this.closed };
      if (action.command === 'details-metadata') return { ok: false, pageClosed: this.closed };
      if (action.command === 'extension-toggle' || action.command === 'extension-order' || action.command === 'extension-suffix' || action.command === 'extension-setting' ||
        action.command.startsWith('work-view-') ||
        error instanceof SettingsConflictError) {
        if (!(error instanceof SettingsConflictError)) this.options.diagnostic(error);
        if (error instanceof SettingsConflictError) this.changed();
        return {
          ok: false,
          error: error instanceof SettingsConflictError ? error.message : hostText('common.saveFailed'),
        };
      }
      if (action.command === 'extension-action' && this.dialogAction(action)) {
        this.options.diagnostic(error);
        return { ok: false, error: hostText('space.error.preview') };
      }
      if ((error as { code?: string }).code === 'BUSY') return { ok: false, busy: true };
      if (this.closed || (error as { code?: string }).code === 'PAGE_CLOSED')
        return { pageClosed: true };
      this.options.diagnostic(error);
      if (['STALE', 'ENOENT'].includes((error as { code?: string }).code ?? '')) {
        try {
          await files.refresh(view.get().folder);
        } catch (refreshError) {
          this.options.diagnostic(refreshError);
        }
      }
      this.changed();
      return {
        ok: false,
        error: this.errorMessage(error, action.command === 'extension-action'),
      };
    }
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.management.dispose();
    this.details.dispose();
    this.names?.dispose();
    this.options.files.descendants([], false, false, this.scanOwner);
    this.extensions.dispose();
    for (const detach of this.detach) detach();
    void this.options.drop().catch(this.options.diagnostic);
  }
}
