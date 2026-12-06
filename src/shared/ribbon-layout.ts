import { hostText } from './i18n';
import {
  parseRibbon,
  ribbonItemKind,
  validGroupId,
  validRibbonId,
  validSeparatorId,
  validRibbonButtonId,
  defaultRibbon,
} from './applet-pages';
import {
  barEntries,
  barGroups,
  indexBarLayout,
  ribbonSides,
  moveBarItem,
  type BarItem,
} from './bar-layout';
import { sameSetting } from './settings-defaults';
import { orderRibbon } from './ribbon-items';
import type { RibbonLayout, RibbonPlacement, RibbonItem } from './ribbon';

export class RibbonLayoutError extends Error {
  constructor(
    readonly code: 'INVALID_ARGUMENT' | 'NOT_FOUND',
    message = hostText('services.sharedRibbonLayout.invalidArguments'),
  ) {
    super(message);
  }
}
const invalid: () => never = () => {
  throw new RibbonLayoutError('INVALID_ARGUMENT');
};
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => keys.includes(k));
export const ribbonIndex = (layout: RibbonLayout) => indexBarLayout(layout, ribbonSides);
export const ribbonRow = (layout: RibbonLayout, id: string) => ribbonIndex(layout).rows.get(id);
export const ribbonParent = (layout: RibbonLayout, id: string, index = ribbonIndex(layout)) =>
  index.parents.get(id);
function defaultPlacement(item?: RibbonItem): RibbonPlacement {
  return item?.contribution?.defaultPlacement ?? item?.defaultPlacement ?? 'top';
}
export function ribbonPlacement(
  layout: RibbonLayout,
  id: string,
  items: RibbonItem[] = [],
  index = ribbonIndex(layout),
): RibbonPlacement {
  return index.placements.get(id) ?? defaultPlacement(items.find((item) => item.id === id));
}
export function ribbonPresentation(
  layout: RibbonLayout,
  item: RibbonItem,
  index = ribbonIndex(layout),
) {
  const row = index.rows.get(item.id);
  return {
    title: row?.title || item.title,
    iconOnly: item.group
      ? row?.displayStyle === 'icon' || !row?.title
      : row?.displayStyle
        ? row.displayStyle === 'icon'
        : (item.contribution?.iconOnly ?? false),
  };
}
export function ribbonRoots(layout: RibbonLayout, items: RibbonItem[]) {
  const children = new Set(
    barGroups(layout, ribbonSides).flatMap((g) => g.children!.map((v) => v.id)),
  );
  return orderRibbon(
    items,
    [...layout.top, ...layout.bottom].map((v) => v.id),
  ).filter((i) => !children.has(i.id));
}
export function ribbonRetainedIds(layout: RibbonLayout, items: RibbonItem[]) {
  const known = new Set(items.map((i) => i.id));
  return barEntries(layout, ribbonSides)
    .filter((row) => (row.kind === 'builtin' || row.kind === 'applet') && !known.has(row.id))
    .map((v) => v.id);
}

/** Apply GUI and external edits to an isolated draft, including discovered Applet contributions. */
export function editRibbon(
  layout: RibbonLayout,
  items: RibbonItem[],
  operation: unknown,
  defaults?: RibbonLayout,
): RibbonLayout {
  if (!operation || typeof operation !== 'object' || !('kind' in operation)) invalid();
  const op = operation as Record<string, unknown>;
  const keys = (...fields: string[]) => {
    if (!exact(op, ['kind', ...fields])) invalid();
  };
  const placement = (v: unknown): RibbonPlacement =>
    v === 'top' || v === 'bottom' ? v : invalid();
  if (op.kind === 'reset') {
    keys();
    return {
      ...structuredClone(defaults ?? defaultRibbon()),
      ...(layout.rightClickCommand && { rightClickCommand: layout.rightClickCommand }),
    };
  }
  let next = structuredClone(layout);
  const catalog = new Map(items.map((item) => [item.id, item]));
  const missing = (): never => {
    throw new RibbonLayoutError(
      'NOT_FOUND',
      hostText('services.sharedRibbonLayout.unregisteredItem'),
    );
  };
  const id = typeof op.id === 'string' ? op.id : '';
  const materializeSide = (side: RibbonPlacement) => {
    const index = ribbonIndex(next);
    for (const item of items)
      if (!index.rows.has(item.id) && defaultPlacement(item) === side)
        next[side].push({ id: item.id, kind: ribbonItemKind(item.id) });
  };
  const locate = (target: string, preservePosition = true): BarItem => {
    const saved = ribbonRow(next, target);
    if (saved) return saved;
    const source = catalog.get(target);
    if (!source) return missing();
    const side = defaultPlacement(source);
    if (preservePosition) {
      materializeSide(side);
      return ribbonRow(next, target)!;
    }
    const row = { id: target, kind: ribbonItemKind(target) };
    next[side].push(row);
    return row;
  };
  const siblings = (target: string) =>
    ribbonParent(next, target)?.children ?? next[ribbonPlacement(next, target, items)];
  const changes = (...fields: string[]) => {
    keys('id', 'changes');
    if (!exact(op.changes, fields) || !Object.keys(op.changes).length) return invalid();
    return op.changes;
  };
  const group = (target: unknown) => {
    if (!validGroupId(target)) return invalid();
    const row = ribbonRow(next, target) ?? missing();
    if (row.kind !== 'group') return invalid();
    return row;
  };
  const original = ribbonRow(layout, id);
  if (op.kind === 'addGroup' || op.kind === 'addButton' || op.kind === 'addSeparator') {
    const kind =
      op.kind === 'addGroup' ? 'group' : op.kind === 'addButton' ? 'command' : 'separator';
    const fields =
      kind === 'group'
        ? ['title', 'icon', 'displayStyle', 'iconOnly', 'expansion', 'color', 'image']
        : kind === 'command'
          ? ['title', 'commandId', 'icon', 'displayStyle', 'iconOnly', 'image']
          : [];
    keys('id', 'placement', ...fields);
    if (!validRibbonId(id) || ribbonItemKind(id) !== kind || original) invalid();
    if (kind !== 'separator' && (typeof op.title !== 'string' || !op.icon)) invalid();
    if (kind === 'command' && !(op.title as string).trim()) invalid();
    if (kind === 'group' && !['persistent', 'temporary'].includes(op.expansion as string))
      invalid();
    const side = placement(op.placement);
    materializeSide(side);
    next[side].push({
      id,
      kind,
      ...Object.fromEntries(fields.filter((k) => op[k] !== undefined).map((k) => [k, op[k]])),
      ...(kind === 'group' && { children: [] }),
    });
  } else if (op.kind === 'setRightClickCommand') {
    keys('commandId');
    if (!op.commandId) invalid();
    next.rightClickCommand = op.commandId as string;
  } else if (op.kind === 'update') {
    const c = changes('visible', 'placement');
    if (!catalog.has(id)) missing();
    if (c.visible !== undefined) {
      if (typeof c.visible !== 'boolean') invalid();
      if (c.visible === !!original?.hidden) {
        const row = locate(id);
        if (c.visible) delete row.hidden;
        else row.hidden = true;
      }
    }
    if (c.placement !== undefined) {
      const dest = placement(c.placement);
      if (ribbonParent(next, id)) invalid();
      const from = ribbonPlacement(next, id, items);
      if (dest !== from) {
        locate(id, false);
        materializeSide(dest);
        next = moveBarItem(next, ribbonSides, id, from, dest);
      }
    }
  } else if (
    op.kind === 'updateItem' ||
    op.kind === 'updateGroup' ||
    op.kind === 'updateSeparator' ||
    op.kind === 'updateButton'
  ) {
    const row = locate(id);
    const expected =
      op.kind === 'updateGroup'
        ? 'group'
        : op.kind === 'updateSeparator'
          ? 'separator'
          : op.kind === 'updateButton'
            ? 'command'
            : ribbonItemKind(id);
    if (
      row.kind !== expected ||
      (op.kind === 'updateItem' && !['builtin', 'applet'].includes(expected))
    )
      invalid();
    const fields = ['title', 'icon', 'displayStyle', 'iconOnly', 'image'];
    const c =
      expected === 'separator'
        ? changes('title')
        : expected === 'group'
          ? changes(...fields, 'expansion', 'color')
          : expected === 'command'
            ? changes(...fields, 'commandId')
            : changes(...fields, 'displayModeIcons');
    if (Object.hasOwn(c, 'iconOnly') && !Object.hasOwn(c, 'displayStyle')) delete row.displayStyle;
    Object.assign(row, c);
    if (
      expected === 'command' &&
      (!row.commandId ||
        (c.title !== undefined && (typeof row.title !== 'string' || !row.title.trim())))
    )
      invalid();
  } else if (
    op.kind === 'removeButton' ||
    op.kind === 'removeSeparator' ||
    op.kind === 'removeMissing' ||
    op.kind === 'ungroup'
  ) {
    keys('id');
    const row = original ?? missing();
    if (
      op.kind === 'removeMissing'
        ? catalog.has(id) || !['applet', 'builtin'].includes(row.kind)
        : row.kind !==
          (op.kind === 'ungroup' ? 'group' : op.kind === 'removeButton' ? 'command' : 'separator')
    )
      invalid();
    const list = siblings(id);
    list.splice(
      list.findIndex((item) => item.id === id),
      1,
      ...(row.children ?? []).map((item) => ({ ...item, ...(row.hidden && { hidden: true }) })),
    );
  } else if (op.kind === 'reorder' || op.kind === 'reorderChildren') {
    const child = op.kind === 'reorderChildren';
    keys(child ? 'id' : 'placement', 'ids');
    if (!Array.isArray(op.ids) || !op.ids.every(validRibbonId)) invalid();
    const ids = op.ids as string[];
    const side = child ? undefined : placement(op.placement);
    const list = child ? group(id).children! : next[side!];
    const index = ribbonIndex(next);
    const known = child
      ? list.map((v) => v.id)
      : ribbonRoots(next, items)
          .filter((v) => (index.placements.get(v.id) ?? defaultPlacement(v)) === side)
          .map((v) => v.id);
    const requested = new Set(ids);
    if (
      known.length !== ids.length ||
      requested.size !== ids.length ||
      known.some((v) => !requested.has(v))
    )
      invalid();
    if (known.every((v, i) => v === ids[i])) return layout;
    if (side) materializeSide(side);
    const rows = new Map(list.map((v) => [v.id, v]));
    let i = 0;
    list.splice(
      0,
      list.length,
      ...list.map((v) => (child || catalog.has(v.id) ? rows.get(ids[i++])! : v)),
    );
  } else if (op.kind === 'moveItem') {
    keys('id', 'parentId', 'beforeId', 'placement');
    const destination = op.parentId === null ? placement(op.placement) : group(op.parentId).id;
    if (op.parentId !== null && (validGroupId(id) || op.placement !== undefined)) invalid();
    const before = op.beforeId;
    if (before !== null && (!validRibbonId(before) || id === before)) invalid();
    const from = ribbonParent(next, id)?.id ?? ribbonPlacement(next, id, items);
    const index = ribbonIndex(next);
    const sourceIds =
      op.parentId === null
        ? [
            ...next[destination as RibbonPlacement].map((v) => v.id),
            ...ribbonRoots(next, items)
              .filter((v) => !index.rows.has(v.id) && defaultPlacement(v) === destination)
              .map((v) => v.id),
          ]
        : group(destination).children!.map((v) => v.id);
    if (before !== null && !sourceIds.includes(before as string)) invalid();
    if (
      from === destination &&
      sourceIds.includes(id) &&
      (sourceIds[sourceIds.indexOf(id) + 1] ?? null) === before
    )
      return layout;
    locate(id, false);
    if (op.parentId === null) materializeSide(destination as RibbonPlacement);
    next = moveBarItem(next, ribbonSides, id, from, destination, before as string | undefined);
  } else return invalid();
  try {
    next = parseRibbon(next);
    if (sameSetting(next, layout)) return layout;
    if (op.kind !== 'removeMissing')
      for (const row of barEntries(next, ribbonSides)) {
        const source = catalog.get(row.id);
        if (row.kind === 'applet' && source?.extensionId)
          row.lastKnownTitle =
            source.title
              .replace(/[\x00-\x1f\x7f]/g, '')
              .trim()
              .slice(0, 80) || row.lastKnownTitle;
      }
    return next;
  } catch (e) {
    throw new RibbonLayoutError('INVALID_ARGUMENT', String((e as Error).message));
  }
}
