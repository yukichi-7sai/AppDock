import type { SpaceEntry } from './space';
import type { SpacePageModel } from './space-page';

type Content = SpacePageModel['content'];
// Runs refer to consecutive rows in the acknowledged base revision, in display order.
type RowUpdate = SpaceEntry | [start: number, length: number];

export interface SpacePageDelta {
  kind: 'space-delta';
  id: string;
  baseRevision: number;
  revision: number;
  dark: boolean;
  content: Omit<Content, 'entries' | 'tree'>;
  tree?: Content['tree'];
  rows?: RowUpdate[];
}

export function spacePageDelta(base: SpacePageModel, next: SpacePageModel): SpacePageDelta {
  const { entries, tree, ...content } = next.content;
  const update: SpacePageDelta = {
    kind: 'space-delta',
    id: next.id,
    baseRevision: base.revision,
    revision: next.revision,
    dark: next.dark,
    content,
  };
  if (base.content.tree !== tree) update.tree = tree;
  if (base.content.entries !== entries) {
    const indices = new Map(base.content.entries.map((entry, index) => [entry, index]));
    const rows: RowUpdate[] = [];
    for (const entry of entries) {
      const index = indices.get(entry);
      const previous = rows.at(-1);
      if (index === undefined) rows.push(entry);
      else if (Array.isArray(previous) && previous[0] + previous[1] === index) previous[1]++;
      else rows.push([index, 1]);
    }
    update.rows = rows;
  }
  return update;
}

export function applySpacePageDelta(
  base: SpacePageModel,
  delta: SpacePageDelta,
): SpacePageModel | undefined {
  if (base.id !== delta.id || base.revision !== delta.baseRevision) return;
  let entries = base.content.entries;
  if (delta.rows) {
    entries = [];
    for (const row of delta.rows) {
      if (Array.isArray(row)) {
        const [start, count] = row;
        for (let i = start; i < start + count; i++) entries.push(base.content.entries[i]);
      } else entries.push(row);
    }
  }
  return {
    ...base,
    revision: delta.revision,
    dark: delta.dark,
    content: { ...delta.content, tree: delta.tree ?? base.content.tree, entries },
  };
}
