import type * as Domain from '../../shared/space-page';
import type { SpaceEntry as LocatedEntry, SpaceLocation } from '../../shared/space';
import {
  spaceLocationId,
  spaceLocationFromId,
  spaceLocationContains,
  spaceParentLocation,
  spaceName as relativeName,
} from '../../shared/space';

/** Widgets use stable string IDs. Filesystem and persisted locations always stay structured. */
type WidgetLocations<T> = T extends import('../../shared/space').SpaceWorkViewInput ? T : T extends SpaceLocation
  ? keyof T extends keyof SpaceLocation
    ? string
    : { [K in keyof T]: WidgetLocations<T[K]> }
  : T extends (infer V)[]
    ? WidgetLocations<V>[]
    : T extends object
      ? { [K in keyof T]: WidgetLocations<T[K]> }
      : T;
export type SpaceEntry = LocatedEntry;

export function spaceDuration(duration: number) {
  const seconds = Math.floor(duration / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(hours ? 2 : 1, '0');
  return (hours ? hours + ':' : '') + minutes + ':' + String(seconds % 60).padStart(2, '0');
}

export function spaceDimensions(width: number, height: number) {
  return width + ' × ' + height;
}

export function spaceModifiedDate(milliseconds: number) {
  const time = new Date(milliseconds);
  if (!Number.isFinite(time.getTime())) return '';
  const two = (value: number) => String(value).padStart(2, '0');
  const year = String(time.getFullYear()).padStart(4, '0');
  return (
    year +
    '/' +
    two(time.getMonth() + 1) +
    '/' +
    two(time.getDate()) +
    ' ' +
    time.getHours() +
    ':' +
    two(time.getMinutes())
  );
}

export function spaceFrameRate(rate: number, language: string) {
  return rate.toLocaleString(language, { maximumFractionDigits: 3 }) + ' fps';
}

export function spaceSampleRate(rate: number, language: string) {
  const khz = rate >= 1000;
  return (
    (khz ? rate / 1000 : rate).toLocaleString(language, { maximumFractionDigits: 3 }) +
    (khz ? ' kHz' : ' Hz')
  );
}

export type SpaceSelection = Domain.SpaceSelection;
export type SpaceOperation = WidgetLocations<Domain.SpaceOperation>;
export type SpacePageModel = WidgetLocations<Domain.SpacePageModel>;
export type SpaceDropLayout = {
  request?: string;
  bounds: Domain.SpaceRectangle;
  extensionToolbar?: Domain.SpaceRectangle;
  targets?: Domain.SpaceDropLayout['targets'];
  regions: { key: string; bounds: Domain.SpaceRectangle }[];
};
export type SpacePageAction =
  | Exclude<WidgetLocations<Domain.SpacePageAction>, { command: 'drop-layout' }>
  | {
      id: string;
      type: 'space';
      revision: number;
      command: 'drop-layout';
      layout: SpaceDropLayout;
    };

export const spaceParent = (id: string) =>
  spaceLocationId(spaceParentLocation(spaceLocationFromId(id)));
export const spaceName = (id: string) => relativeName(spaceLocationFromId(id).key);
export const spaceContains = (parent: string, id: string) =>
  spaceLocationContains(spaceLocationFromId(parent), spaceLocationFromId(id));
export const spaceIsRoot = (id: string) => !spaceLocationFromId(id).key;
export const spaceRelativeKey = (id: string) => spaceLocationFromId(id).key;
export const spaceRootId = (id: string) => spaceLocationFromId(id).rootId;
export const spaceContainingFolder = (id: string, current: string) => {
  const base = spaceRelativeKey(current);
  return spaceRelativeKey(spaceParent(id)).slice(base ? base.length + 1 : 0) || '.';
};
// The update stream preserves unchanged row objects, including across reordering.
function cached<T extends object, V>(project: (source: T) => V) {
  const values = new WeakMap<T, V>();
  return (source: T): V => {
    if (!values.has(source)) values.set(source, project(source));
    return values.get(source)!;
  };
}
export const presentSpaceEntry = cached((entry: LocatedEntry): SpaceEntry => ({
  ...entry,
  key: spaceLocationId(entry),
}));
const presentEntries = cached((entries: LocatedEntry[]) => entries.map(presentSpaceEntry));
const presentTree = cached((tree: Domain.SpacePageModel['content']['tree']) =>
  tree.map((folder) => ({
    ...folder,
    key: spaceLocationId(folder),
    entries: presentEntries(folder.entries),
  })),
);
export function presentSpaceModel(model: Domain.SpacePageModel): SpacePageModel {
  const content = model.content;
  return {
    ...model,
    content: {
      ...content,
      view: {
        ...content.view,
        folder: spaceLocationId(content.view.folder),
        expanded: content.view.expanded.map(spaceLocationId),
      },
      entries: presentEntries(content.entries),
      folder: {
        ...content.folder,
        key: spaceLocationId(content.folder),
      },
      tree: presentTree(content.tree),
    },
  };
}
const entryLocation = (entry: Domain.SpaceSelection[number]) => ({
  ...entry,
  ...spaceLocationFromId(entry.key),
});
export function spaceDomainAction(action: SpacePageAction): Domain.SpacePageAction {
  switch (action.command) {
    case 'query':
      return { ...action, folder: action.folder === undefined ? undefined : spaceLocationFromId(action.folder) };
    case 'view':
      return {
        ...action,
        patch: {
          ...action.patch,
          ...(action.patch.folder === undefined
            ? {}
            : { folder: spaceLocationFromId(action.patch.folder) }),
        },
      } as Domain.SpacePageAction;
    case 'expand':
      return { ...action, key: spaceLocationFromId(action.key) };
    case 'edit-open':
      return {
        ...action,
        edit: {
          ...action.edit,
          destination: spaceLocationFromId(action.edit.destination),
          selection: action.edit.selection.map(entryLocation),
        },
      };
    case 'edit-commit':
      return { ...action, destination: spaceLocationFromId(action.destination) };
    case 'file-operation': {
      const operation = action.operation;
      return {
        ...action,
        operation: {
          ...operation,
          ...('selection' in operation
            ? { selection: operation.selection.map(entryLocation) }
            : {}),
          ...('destination' in operation && operation.destination !== undefined
            ? { destination: spaceLocationFromId(operation.destination) }
            : {}),
        },
      } as Domain.SpacePageAction;
    }
    case 'open':
    case 'reveal':
    case 'thumbnail':
      return { ...action, entry: entryLocation(action.entry) };
    case 'extension-action':
      return {
        ...action,
        call: { ...action.call, entry: action.call.entry && entryLocation(action.call.entry) },
      };
    case 'drop-layout':
      return {
        ...action,
        layout: {
          ...action.layout,
          regions: action.layout.regions.map(({ key, bounds }) => ({
            location: spaceLocationFromId(key),
            bounds,
          })),
        },
      };
    case 'details-metadata':
    case 'copy-paths':
    case 'copy-image':
      return { ...action, entries: action.entries.map(entryLocation) };
    default:
      return action;
  }
}
