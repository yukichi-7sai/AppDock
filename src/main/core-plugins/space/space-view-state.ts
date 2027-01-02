import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  allSpaceWorkView,
  defaultSpaceViewState,
  defaultSpaceWorkViewOptions,
  defaultSpaceWorkViews,
  normalizeSpaceWorkViewExtensions,
  spaceLocationContains,
  spaceLocationIdentity,
  spaceParentLocation,
  isBuiltInSpaceWorkView,
  spaceWorkViewFields,
  spaceWorkViewFieldsFrom,
  spaceWorkViewGroups,
  spaceWorkViewItemById,
  type SpaceWorkViewItemId,
  validSpaceWorkViewOptions,
  validSpaceLocation,
  validSpaceDisplayRootIds,
  validSpaceViewState,
  type SpaceLocation,
  type SpacePathChange,
  type SpaceViewState,
  type SpaceViewSettings,
  type SpaceWorkViewDefinition,
  type SpaceWorkViewInput,
  type SpaceWorkViewScope,
  type SpaceWorkViewState,
} from '../../../shared/space';
import {
  copyWorkViewItem,
  readWorkViewValue,
  workViewCommonValues,
  type WorkViewReset,
  type WorkViewValues,
} from '../../../shared/space-work-view-values';
import type { StateStorage } from '../../core/storage/state-storage';
import type { WindowState } from '../../../shared/window-state';
import {
  associationSuffixes,
  type SpaceAssociationKind,
  validSpaceExtensionOrder,
  type CorePluginExtension,
  type ExtensionSetting,
  type SpaceExtensionRow,
} from '../../../shared/core-plugins/space-extensions';
import { hostText } from '../../../shared/i18n';
import { SettingsConflictError } from '../../core/settings/settings';

/** Rebase original locations once, including operations between different roots. */
export function rebaseSpaceLocation(location: SpaceLocation, changes: readonly SpacePathChange[]) {
  const change = changes
    .filter(
      (change) =>
        change.directory &&
        change.before?.key &&
        ['move', 'rename', 'delete'].includes(change.operation) &&
        spaceLocationContains(change.before, location),
    )
    .sort((a, b) => b.before!.key.length - a.before!.key.length)[0];
  return !change
    ? location
    : change.after
      ? {
          rootId: change.after.rootId,
          key: change.after.key + location.key.slice(change.before!.key.length),
        }
      : undefined;
}
const windowDisplayFields = [
  ...spaceWorkViewGroups.flatMap((group) => [...spaceWorkViewFields[group]]),
  'workViewBarOpen', 'displayBarOpen', 'searchBarOpen', 'codePreviewWrap',
  'generationMode', 'generationRatio', 'generationJobsMinimized',
] as const;

interface SpaceBrowsingState {
  primary: boolean;
  id: string;
  folder: SpaceLocation;
  expanded: SpaceLocation[];
  display: Partial<SpaceViewSettings>;
}

export class SpaceViewStateStore {
  private stored: SpaceViewState;
  private browsing?: SpaceBrowsingState;
  onConfigurationChanged?: (workViewsChanged: boolean) => void;
  private get state(): SpaceViewState { return this.shared?.state ?? this.stored; }
  private get owner(): SpaceViewStateStore { return this.shared ?? this; }
  private cachedCatalogue?: Pick<SpaceWorkViewState, 'definitions' | 'selectedId'>;
  private cachedExtensions?: { state: SpaceViewState; catalogue: readonly CorePluginExtension[]; rows: SpaceExtensionRow[] };
  constructor(
    private storage: StateStorage,
    private refreshForSave?: () => void,
    private shared?: SpaceViewStateStore,
  ) {
    this.stored = shared?.state ?? this.read();
  }
  openWindow(primary: boolean, id = this.catalogue().selectedId, folder = this.get().folder) {
    const shared = this.owner;
    if (!shared.catalogue().definitions.some((item) => item.visible && item.id === id))
      throw Object.assign(Error('STALE'), { code: 'STALE' });
    const view = new SpaceViewStateStore(shared.storage, shared.refreshForSave, shared);
    view.browsing = { primary, id, folder: { ...folder }, expanded: primary ? shared.get().expanded : [], display: {} };
    view.readDisplay(id);
    return view;
  }
  private readDisplay(id: string) {
    const saved = this.owner.presentation(id);
    this.browsing!.display = Object.fromEntries(windowDisplayFields.map((field) => [field, saved[field]]));
  }
  private read(): SpaceViewState {
    const value = this.storage.read();
    if (value === undefined) return structuredClone(defaultSpaceViewState);
    if (!validSpaceViewState(value)) throw Error('Invalid space view state');
    return {
      ...structuredClone(defaultSpaceViewState),
      ...structuredClone(value),
      // In older layouts work views shared the display bar. Missing bar flags meant open.
      workViewBarOpen: value.workViewBarOpen ?? value.displayBarOpen ?? true,
      displayBarOpen: value.displayBarOpen ?? true,
      searchBarOpen: value.searchBarOpen ?? true,
    };
  }
  reload() {
    if (this.shared) { this.shared.reload(); return; }
    this.stored = this.read();
    this.cachedCatalogue = undefined;
  }
  get() {
    const { workViews: _workViews, mode: _mode, ...common } = this.state;
    const window = this.browsing;
    return structuredClone(window && !window.primary ? { ...common, folder: window.folder, expanded: window.expanded } : common);
  }
  catalogue(): Pick<SpaceWorkViewState, 'definitions' | 'selectedId'> {
    if (this.shared && this.browsing) {
      const window = this.browsing;
      const { definitions, selectedId } = this.shared.catalogue();
      const id = window.primary ? selectedId : window.id;
      const active = definitions.some((item) => item.visible && item.id === id) ? id : allSpaceWorkView;
      if (active !== window.id) {
        window.id = active;
        this.readDisplay(active);
      }
      return { definitions, selectedId: active };
    }
    if (this.cachedCatalogue) return this.cachedCatalogue;
    const { definitions, selectedId } = this.state.workViews ?? defaultSpaceWorkViews;
    return (this.cachedCatalogue = {
      definitions: structuredClone(
        definitions.map((definition) =>
          definition.id === allSpaceWorkView
            ? { ...definition, save: defaultSpaceWorkViewOptions }
            : definition,
        ),
      ),
      selectedId: definitions.some(
        (definition) => definition.visible && definition.id === selectedId,
      )
        ? selectedId
        : allSpaceWorkView,
    });
  }
  selectedWorkView() {
    const { definitions, selectedId } = this.catalogue();
    return definitions.find((definition) => definition.id === selectedId)!;
  }
  windowPlacement() {
    if (!this.browsing || this.browsing.primary) return;
    const view = this.selectedWorkView();
    if (view.rememberWindowBounds) return this.state.workViews?.layouts[view.id]?.window;
  }
  saveWindowPlacement(window: WindowState) {
    if (!this.browsing || this.browsing.primary) return;
    const view = this.selectedWorkView();
    const current = this.state.workViews;
    if (!view.rememberWindowBounds || !current) return;
    const layout = current.layouts[view.id];
    if (!isDeepStrictEqual(window, layout?.window))
      this.saveWorkViews({ ...current, layouts: { ...current.layouts, [view.id]: { ...layout, window } } });
  }
  presentation(id = this.catalogue().selectedId): SpaceViewSettings {
    const common = this.get();
    if (this.browsing && id === this.catalogue().selectedId) return { ...common, ...structuredClone(this.browsing.display) };
    const definition = this.catalogue().definitions.find((item) => item.id === id);
    const layout = this.state.workViews?.layouts[id];
    const settings = { ...common };
    if (definition && layout) {
      for (const group of spaceWorkViewGroups)
        if (definition.save[group])
          Object.assign(
            settings,
            spaceWorkViewFieldsFrom(defaultSpaceViewState, group),
            structuredClone(layout[group]),
          );
      for (const itemId of layout.inherited ?? []) {
        const item = spaceWorkViewItemById.get(itemId)!;
        if (definition.save[item.group]) copyWorkViewItem(settings, item, common);
      }
    }
    return settings;
  }
  workViewValues(id: string): WorkViewValues {
    return {
      id,
      common: structuredClone(workViewCommonValues(this.state)),
      layout: structuredClone(
        id === allSpaceWorkView ? {} : (this.state.workViews?.layouts[id] ?? {}),
      ),
    };
  }
  extensionEnabled(extension: Pick<CorePluginExtension, 'id' | 'defaultEnabled'>) {
    return this.state.extensionEnabled?.[extension.id] ?? extension.defaultEnabled;
  }
  extensionRows(catalogue: readonly CorePluginExtension[]): SpaceExtensionRow[] {
    const cached = this.cachedExtensions;
    if (cached?.state === this.state && cached.catalogue === catalogue && cached.rows.length === catalogue.length)
      return cached.rows;
    const byId = new Map(catalogue.map((entry) => [entry.id, entry]));
    const ordered = (this.state.extensionOrder ?? []).flatMap((id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      byId.delete(id);
      return [entry];
    });
    const rows = [...ordered, ...byId.values()].map((entry) => ({
      id: entry.id,
      nameKey: entry.nameKey,
      descriptionKey: entry.descriptionKey,
      enabled: this.extensionEnabled(entry),
      ...(entry.unavailableReason && { unavailableReason: entry.unavailableReason }),
      kinds: entry.kinds,
      icon: entry.icon,
      fileExtensions: entry.fileExtensions,
      thumbnail: entry.thumbnail,
      ...(entry.settings && {
        settings: entry.settings,
        settingValues: Object.fromEntries(
          entry.settings.fields.map((field) => [field.id, this.extensionSettingValue(entry.id, field)]),
        ),
      }),
      disabledSuffixes: this.state.extensionDisabledSuffixes?.[entry.id] ?? [],
      disabledThumbnailSuffixes: this.state.extensionDisabledThumbnailSuffixes?.[entry.id] ?? [],
    }));
    this.cachedExtensions = { state: this.state, catalogue, rows };
    return rows;
  }
  orderExtensions(catalogue: readonly CorePluginExtension[], order: string[], expected: string[]) {
    this.refreshForSave?.();
    this.reload();
    const current = this.extensionRows(catalogue).map((entry) => entry.id);
    if (!isDeepStrictEqual(current, expected)) this.conflict();
    const known = new Set(current);
    if (
      !validSpaceExtensionOrder(order) ||
      order.length !== known.size ||
      !order.every((id) => known.has(id))
    )
      throw Error('INVALID_EXTENSION_ORDER');
    if (isDeepStrictEqual(current, order)) return;
    // Keep slots reserved for extensions that have been removed from this catalogue.
    let index = 0;
    const extensionOrder = (this.state.extensionOrder ?? []).map((id) =>
      known.has(id) ? order[index++] : id,
    );
    extensionOrder.push(...order.slice(index));
    this.save({ ...this.get(), extensionOrder });
  }
  setExtensionSuffix(extension: CorePluginExtension, suffix: string, enabled: boolean, expected: boolean, kind: SpaceAssociationKind = 'file') {
    if ((kind !== 'file' && kind !== 'thumbnail') || !associationSuffixes(extension, kind).includes(suffix) || typeof enabled !== 'boolean' || typeof expected !== 'boolean')
      throw Error('INVALID_EXTENSION_ASSOCIATION');
    this.refreshForSave?.();
    this.reload();
    const field = kind === 'file' ? 'extensionDisabledSuffixes' : 'extensionDisabledThumbnailSuffixes';
    const settings = { ...this.state[field] };
    const disabled = settings[extension.id] ?? [];
    const current = !disabled.includes(suffix);
    if (current !== expected) this.conflict();
    if (current === enabled) return;
    const next = enabled ? disabled.filter((item) => item !== suffix) : [...disabled, suffix];
    if (next.length) settings[extension.id] = next;
    else delete settings[extension.id];
    this.save({ ...this.get(), [field]: settings });
  }
  extensionSettingValue(moduleId: string, field: ExtensionSetting) {
    const saved = this.state.extensionSettings?.[moduleId]?.[field.id];
    return typeof saved === 'boolean' ? saved : field.defaultValue;
  }
  setExtensionSetting(extension: CorePluginExtension, key: string, enabled: boolean, expected: boolean) {
    const field = extension.settings?.fields.find((item) => item.id === key);
    if (!field || typeof enabled !== 'boolean' || typeof expected !== 'boolean')
      throw Error('INVALID_EXTENSION_SETTING');
    this.refreshForSave?.();
    this.reload();
    const current = this.extensionSettingValue(extension.id, field);
    if (current !== expected) this.conflict();
    if (current === enabled) return;
    const settings = this.state.extensionSettings;
    this.save({
      ...this.get(),
      extensionSettings: {
        ...settings,
        [extension.id]: { ...settings?.[extension.id], [key]: enabled },
      },
    });
  }
  setExtensionEnabled(extension: CorePluginExtension, enabled: boolean, expectedEnabled: boolean) {
    this.refreshForSave?.();
    this.reload();
    const current = this.extensionEnabled(extension);
    if (current !== expectedEnabled) this.conflict();
    if (current === enabled) return;
    this.save({
      ...this.get(),
      extensionEnabled: { ...this.state.extensionEnabled, [extension.id]: enabled },
    });
  }
  private commit(next: SpaceViewState) {
    if (!validSpaceViewState(next))
      throw Object.assign(Error('Invalid space view state'), { code: 'INVALID_VIEW' });
    if (this.shared) { this.shared.commit(next); return; }
    this.storage.write(next);
    if (
      next.workViews?.definitions !== this.state.workViews?.definitions ||
      next.workViews?.selectedId !== this.state.workViews?.selectedId
    )
      this.cachedCatalogue = undefined;
    const previous = this.stored;
    this.stored = next;
    if (this.onConfigurationChanged) {
      const workViewsChanged = !isDeepStrictEqual(previous.workViews?.definitions, next.workViews?.definitions);
      if (workViewsChanged || (['treeDragLocked', 'textJobMode', 'imageJobMode', 'soundJobMode', 'extensionEnabled', 'extensionSettings', 'extensionOrder', 'extensionDisabledSuffixes', 'extensionDisabledThumbnailSuffixes'] as const)
        .some((key) => !isDeepStrictEqual(previous[key], next[key]))) this.onConfigurationChanged(workViewsChanged);
    }
  }
  save(next: SpaceViewSettings) {
    const window = this.browsing;
    if (window && !window.primary) {
      const { folder, expanded, ...settings } = next;
      const shared = this.owner.get();
      const { folder: savedFolder, expanded: savedExpanded, ...savedSettings } = shared;
      if (!isDeepStrictEqual(settings, savedSettings))
        this.owner.commit({ ...settings, folder: savedFolder, expanded: savedExpanded, workViews: this.state.workViews });
      window.folder = structuredClone(folder);
      window.expanded = structuredClone(expanded);
      return;
    }
    this.commit({ ...next, workViews: this.state.workViews });
  }
  updatePresentation(
    patch: Partial<SpaceViewSettings>,
    target?: SpaceWorkViewScope,
    columnsEdited?: readonly SpaceWorkViewItemId[],
  ) {
    const scope = target ?? this.selectedWorkView();
    if (this.shared && this.browsing) {
      if (scope.id !== this.catalogue().selectedId) this.conflict();
      const local = this.presentation(scope.id);
      const shared = this.shared.presentation(scope.id);
      const persisted = { ...patch };
      if (columnsEdited) {
        for (const id of columnsEdited) {
          const item = spaceWorkViewItemById.get(id)!;
          copyWorkViewItem(shared, item, patch);
          Object.assign(persisted, { [item.field]: shared[item.field] });
        }
      }
      if (patch.sort && patch.sort !== local.sort) persisted.secondarySort = { sort: local.sort, direction: local.direction };
      if (!this.browsing.primary) {
        delete persisted.folder;
        delete persisted.expanded;
      }
      if (Object.keys(persisted).length) this.shared.updatePresentation(persisted, scope, columnsEdited);
      if (patch.folder) this.browsing.folder = { ...patch.folder };
      if (patch.expanded) this.browsing.expanded = structuredClone(patch.expanded);
      for (const key of windowDisplayFields) {
        if (Object.hasOwn(patch, key)) Object.assign(this.browsing.display, { [key]: structuredClone(patch[key]) });
      }
      if (Object.hasOwn(persisted, 'secondarySort')) this.browsing.display.secondarySort = persisted.secondarySort;
      return;
    }
    const definition = this.catalogue().definitions.find((item) => item.id === scope.id);
    if (!definition || !validSpaceWorkViewOptions(scope.save)) this.conflict();

    const previous = this.presentation(scope.id);
    const next = { ...previous, ...patch };
    if (next.sort !== previous.sort && !Object.hasOwn(patch, 'secondarySort')) {
      next.secondarySort = { sort: previous.sort, direction: previous.direction };
      patch = { ...patch, secondarySort: next.secondarySort };
    }
    const common = this.get();
    const commonPatch = { ...patch };
    const stored = this.state.workViews;
    let layout = stored?.layouts[scope.id];
    let layoutChanged = false;
    for (const group of spaceWorkViewGroups) {
      const fields = spaceWorkViewFields[group];
      if (!fields.some((key) => Object.hasOwn(patch, key))) continue;
      if (definition.save[group] !== scope.save[group]) this.conflict();
      if (!scope.save[group]) continue;
      const snapshot = spaceWorkViewFieldsFrom(next, group);
      layout = { ...layout, [group]: snapshot };
      if (layout.inherited?.length) {
        const inherited = new Set(layout.inherited);
        for (const itemId of inherited) {
          const item = spaceWorkViewItemById.get(itemId)!;
          if (item.group !== group) continue;
          const touched =
            item.id === 'sort'
              ? ['sort', 'direction', 'secondarySort'].some((key) => Object.hasOwn(patch, key))
              : Object.hasOwn(patch, item.field);
          const columnChanged =
            !item.column ||
            (columnsEdited
              ? columnsEdited.includes(item.id)
              : readWorkViewValue(item, next) !== readWorkViewValue(item, previous));
          if (touched && columnChanged) inherited.delete(item.id);
          else copyWorkViewItem(snapshot, item);
        }
        if (inherited.size) layout.inherited = [...inherited];
        else delete layout.inherited;
      }
      layoutChanged = true;
      for (const key of fields) delete commonPatch[key];
    }
    const workViews =
      layoutChanged && stored && layout
        ? { ...stored, layouts: { ...stored.layouts, [scope.id]: layout } }
        : stored;
    this.commit({ ...common, ...commonPatch, workViews });
  }
  selectWorkView(id: string) {
    const { definitions, selectedId } = this.catalogue();
    if (!definitions.some((definition) => definition.visible && definition.id === id))
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    if (selectedId === id) return;
    if (this.browsing) {
      if (this.browsing.primary) this.owner.selectWorkView(id);
      this.browsing.id = id;
      this.readDisplay(id);
      return;
    }
    this.saveWorkViews({ ...(this.state.workViews ?? defaultSpaceWorkViews), selectedId: id });
  }
  editWorkView(
    input: SpaceWorkViewInput,
    expected?: SpaceWorkViewDefinition,
    resets?: WorkViewReset[],
  ) {
    return this.writeWorkView(input, expected, false, resets);
  }
  duplicateWorkView(input: SpaceWorkViewInput, source: SpaceWorkViewDefinition) {
    if (!source) throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    return this.writeWorkView(input, source, true);
  }
  private writeWorkView(
    input: SpaceWorkViewInput,
    expected?: SpaceWorkViewDefinition,
    duplicate = false,
    resets?: WorkViewReset[],
  ) {
    if (expected?.id === allSpaceWorkView && (duplicate || resets !== undefined ||
      input?.name !== undefined || input?.extensions?.length !== 0 || input.displayFolder !== undefined ||
      input.displayRootIds !== undefined || input.allExtensions !== undefined ||
      !isDeepStrictEqual(input.save, defaultSpaceWorkViewOptions)))
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    this.refreshWorkViews();
    const current = this.state.workViews ?? defaultSpaceWorkViews;
    const previous = expected && current.definitions.find(({ id }) => id === expected.id);
    const effective = previous?.id === allSpaceWorkView ? { ...previous, save: defaultSpaceWorkViewOptions } : previous;
    if (expected && (!previous || !isDeepStrictEqual(effective, expected))) this.conflict();
    const id = !duplicate && previous ? previous.id : `view-${randomUUID()}`;
    if (
      !input ||
      !validSpaceWorkViewOptions(input.save) ||
      (input.rememberWindowBounds !== undefined && typeof input.rememberWindowBounds !== 'boolean') ||
      (input.displayFolder !== undefined && (!validSpaceLocation(input.displayFolder) ||
        !isDeepStrictEqual(input.displayFolder, previous?.displayFolder))) ||
      (input.displayRootIds !== undefined && (input.displayFolder !== undefined || !validSpaceDisplayRootIds(input.displayRootIds))) ||
      (input.allExtensions !== undefined && typeof input.allExtensions !== 'boolean') ||
      (input.name !== undefined && typeof input.name !== 'string') ||
      !Array.isArray(input.extensions) ||
      !input.extensions.every((value) => typeof value === 'string')
    )
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    const name = input.name?.trim() || undefined;
    const extensions = normalizeSpaceWorkViewExtensions(input.extensions);
    if (!extensions || (!name && !isBuiltInSpaceWorkView(id)))
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    const updated: SpaceWorkViewDefinition = {
      id,
      extensions,
      visible: duplicate ? true : (previous?.visible ?? true),
      save: input.save,
    };
    if (name !== undefined) updated.name = name;
    if (input.displayFolder) updated.displayFolder = { ...input.displayFolder };
    if (input.displayRootIds) updated.displayRootIds = input.displayRootIds.slice().sort();
    if (input.allExtensions) updated.allExtensions = true;
    if (input.rememberWindowBounds) updated.rememberWindowBounds = true;
    const definitions = current.definitions.slice();
    const position = previous ? definitions.indexOf(previous) : definitions.length;
    definitions.splice(position + (duplicate ? 1 : 0), previous && !duplicate ? 1 : 0, updated);
    // Include saved groups that are currently off, so re-enabling uses the same snapshot.
    const layout = structuredClone(current.layouts[previous?.id ?? id] ?? {});
    if (duplicate) delete layout.window;
    if (resets !== undefined) {
      if (!previous || duplicate || !Array.isArray(resets))
        throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
      const inherited = new Set(layout.inherited);
      for (const reset of resets) {
        const item = spaceWorkViewItemById.get(reset?.id);
        if (!item) throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
        const fields = layout[item.group];
        if (
          !fields ||
          inherited.has(item.id) ||
          !isDeepStrictEqual(readWorkViewValue(item, fields), reset.expected)
        )
          this.conflict();
        copyWorkViewItem(fields, item);
        inherited.add(item.id);
      }
      if (inherited.size) layout.inherited = [...inherited];
    }
    const common = this.get();
    for (const group of spaceWorkViewGroups)
      if (updated.save[group] && !layout[group]) {
        Object.assign(layout, { [group]: spaceWorkViewFieldsFrom(common, group) });
      }
    this.saveWorkViews({ ...current, definitions, layouts: { ...current.layouts, [id]: layout } });
    if (this.browsing?.id === id && previous) {
      const effective = this.owner.presentation(id);
      for (const group of spaceWorkViewGroups) {
        if (previous.save[group] !== updated.save[group])
          Object.assign(this.browsing.display, spaceWorkViewFieldsFrom(effective, group));
      }
      for (const reset of resets ?? []) copyWorkViewItem(this.browsing.display, spaceWorkViewItemById.get(reset.id)!, effective);
    }
    return id;
  }
  deleteWorkView(expected: SpaceWorkViewDefinition) {
    if (!expected || isBuiltInSpaceWorkView(expected.id))
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    this.refreshWorkViews();
    const current = this.state.workViews ?? defaultSpaceWorkViews;
    const item = current.definitions.find((definition) => definition.id === expected.id);
    if (!item || !isDeepStrictEqual(item, expected)) this.conflict();
    const layouts = { ...current.layouts };
    delete layouts[item.id];
    this.saveWorkViews({
      definitions: current.definitions.filter((definition) => definition.id !== item.id),
      layouts,
      selectedId: current.selectedId === item.id ? allSpaceWorkView : current.selectedId,
    });
  }
  showWorkView(id: string, visible: boolean, expectedVisible: boolean) {
    this.refreshWorkViews();
    const current = this.state.workViews ?? defaultSpaceWorkViews;
    const item = current.definitions.find((definition) => definition.id === id);
    if (!item || item.visible !== expectedVisible) this.conflict();
    if (typeof visible !== 'boolean' || (id === allSpaceWorkView && !visible))
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    const definitions = current.definitions.map((definition) =>
      definition.id === id ? { ...definition, visible } : definition,
    );
    const selectedId =
      !visible && current.selectedId === id ? allSpaceWorkView : current.selectedId;
    this.saveWorkViews({ ...current, selectedId, definitions });
  }
  orderWorkViews(ids: string[], expected: string[]) {
    this.refreshWorkViews();
    const current = this.state.workViews ?? defaultSpaceWorkViews;
    const byId = new Map(current.definitions.map((definition) => [definition.id, definition]));
    if (!isDeepStrictEqual([...byId.keys()], expected)) this.conflict();
    if (
      !Array.isArray(ids) ||
      new Set(ids).size !== byId.size ||
      ids.length !== byId.size ||
      !ids.every((id) => byId.has(id))
    )
      throw Object.assign(Error('INVALID_VIEW'), { code: 'INVALID_VIEW' });
    this.saveWorkViews({ ...current, definitions: ids.map((id) => byId.get(id)!) });
  }
  private refreshWorkViews() {
    this.refreshForSave?.();
    this.reload();
  }
  private saveWorkViews(workViews: SpaceWorkViewState) {
    this.owner.commit({ ...this.owner.get(), workViews });
  }
  private conflict(): never {
    throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
  }
  reveal(folder: SpaceLocation) {
    const expanded = new Map(
      this.get().expanded.map((location) => [spaceLocationIdentity(location), location]),
    );
    for (let location = folder; ; location = spaceParentLocation(location)) {
      expanded.set(spaceLocationIdentity(location), location);
      if (!location.key) break;
    }
    const next = [...expanded.values()];
    if (JSON.stringify(next) !== JSON.stringify(this.get().expanded))
      this.save({ ...this.get(), expanded: next });
  }
  apply(changes: readonly SpacePathChange[]) {
    const relevant = changes.filter(
      (change) =>
        change.directory &&
        change.before !== undefined &&
        ['move', 'rename', 'delete'].includes(change.operation),
    );
    if (!relevant.length) return;
    for (const change of relevant)
      if (
        !validSpaceLocation(change.before) ||
        !change.before.key ||
        (change.after && (!validSpaceLocation(change.after) || !change.after.key))
      )
        throw Error('Invalid space change');
    const next = this.get();
    const removed = relevant
      .filter((change) => spaceLocationContains(change.before!, next.folder))
      .sort((a, b) => b.before!.key.length - a.before!.key.length)[0];
    next.folder =
      rebaseSpaceLocation(next.folder, relevant) ?? spaceParentLocation(removed.before!);
    const expanded = next.expanded
      .map((location) => rebaseSpaceLocation(location, relevant))
      .filter((location): location is SpaceLocation => !!location);
    next.expanded = [
      ...new Map(expanded.map((location) => [spaceLocationIdentity(location), location])).values(),
    ];
    if (this.browsing && !this.browsing.primary) { this.save(next); return; }
    const workViews = this.state.workViews;
    if (workViews && workViews.definitions.some((item) => item.displayFolder)) {
      const definitions = workViews.definitions.map((item) => {
        if (!item.displayFolder) return item;
        const folder = rebaseSpaceLocation(item.displayFolder, relevant);
        return folder && folder !== item.displayFolder ? { ...item, displayFolder: folder } : item;
      });
      this.commit({ ...next, workViews: { ...workViews, definitions } });
    } else this.save(next);
  }
}
