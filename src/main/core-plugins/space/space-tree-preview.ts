import {
  spaceFileExtension,
  spaceIdentity,
  spaceNameMatcher,
  spaceParent,
  spaceLocationId,
  type SpaceLocation,
  type SpaceEntry,
  type SpaceFolderSnapshot,
} from '../../../shared/space';

/** Keep expanded branches reachable from a displayed root. A collapsed selection can still be previewed. */
export function visibleSpaceBranches(
  branches: SpaceFolderSnapshot[],
  roots: SpaceLocation[],
  expanded: ReadonlySet<string>,
  selected: ReadonlyMap<string, string>,
): SpaceFolderSnapshot[] {
  const byId = new Map(branches.map((branch) => [spaceLocationId(branch), branch]));
  const result: SpaceFolderSnapshot[] = [];
  function visit(location: SpaceLocation, visible: boolean) {
    const id = spaceLocationId(location);
    const branch = byId.get(id);
    if (!branch || branch.state === 'unavailable') return;
    const open = visible && expanded.has(id);
    const retained = open ? branch.entries : branch.entries.filter((entry) =>
      !entry.directory && selected.get(spaceLocationId(entry)) === entry.generation);
    result.push(retained === branch.entries ? branch : { ...branch, entries: retained });
    for (const entry of branch.entries)
      if (entry.directory && entry.navigable && byId.has(spaceLocationId(entry))) visit(entry, open);
  }
  for (const root of roots) visit(root, true);
  return result;
}

/** Preserve the path to each match while the descendant scan is still producing batches. */
export function searchSpaceTree(
  listing: SpaceFolderSnapshot,
  extensions: ReadonlySet<string> | null,
  query: string,
  showHidden = false,
): SpaceFolderSnapshot[] {
  const matches = spaceNameMatcher(query);
  const directories = new Map<string, SpaceEntry>();
  const children = new Map<string, SpaceEntry[]>();
  const included = new Set<string>();
  for (const entry of listing.entries)
    if (entry.directory) directories.set(spaceIdentity(entry.key), entry);
  for (const entry of listing.entries) {
    if ((!showHidden && entry.hidden) || !matches(entry.name)) continue;
    if (!entry.directory && extensions && !extensions.has(spaceFileExtension(entry.name))) continue;
    for (let row: SpaceEntry | undefined = entry; row; ) {
      const id = spaceIdentity(row.key);
      if (included.has(id)) break;
      included.add(id);
      const parent = spaceParent(row.key);
      const rows = children.get(parent);
      if (rows) rows.push(row);
      else children.set(parent, [row]);
      row = directories.get(spaceIdentity(parent));
    }
  }
  return [...children].map(([key, entries]) => ({ ...listing, key, entries }));
}
