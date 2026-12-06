import type { RibbonItemOverride, RibbonBuiltinIcon } from './ribbon';
import { parseRibbonColor, parseRibbonDisplayModeIcons, ribbonGroupIcons } from './ribbon';
import { validCommandId } from './command-id';
import { settingImageReference } from './setting-assets';
import { settingsObject } from './settings-defaults';
import { hostText } from './i18n';

export const ribbonDisplayStyles = ['icon', 'both'] as const;
export const titlebarDisplayStyles = ['icon', 'text', 'both'] as const;
export type BarDisplayStyle = (typeof titlebarDisplayStyles)[number];
export type RibbonDisplayStyle = (typeof ribbonDisplayStyles)[number];

export interface BarItem {
  id: string;
  kind: 'builtin' | 'applet' | 'command' | 'separator' | 'group';
  title?: string;
  hidden?: boolean;
  icon?: RibbonBuiltinIcon | null;
  image?: RibbonItemOverride['image'];
  displayStyle?: BarDisplayStyle;
  commandId?: string;
  children?: BarItem[];
  expansion?: 'persistent' | 'temporary';
  color?: string | null;
  displayModeIcons?: RibbonItemOverride['displayModeIcons'];
  lastKnownTitle?: string;
}

export type BarLayout<S extends string> = Record<S, BarItem[]>;
export const ribbonSides = ['top', 'bottom'] as const;
export const titlebarSides = ['left', 'right'] as const;
export function barEntries<S extends string>(layout: BarLayout<S>, sides: readonly S[]) {
  return sides.flatMap((side) => layout[side].flatMap((item) => [item, ...(item.children ?? [])]));
}
export function barGroups<S extends string>(layout: BarLayout<S>, sides: readonly S[]) {
  return sides.flatMap((side) => layout[side].filter((item) => item.kind === 'group'));
}

export function indexBarLayout<S extends string>(layout: BarLayout<S>, sides: readonly S[]) {
  const rows = new Map<string, BarItem>(),
    parents = new Map<string, BarItem>(),
    placements = new Map<string, S>();
  for (const side of sides)
    for (const root of layout[side]) {
      rows.set(root.id, root);
      placements.set(root.id, side);
      for (const child of root.children ?? []) {
        rows.set(child.id, child);
        parents.set(child.id, root);
        placements.set(child.id, side);
      }
    }
  return { rows, parents, placements };
}

/** Validate identity and ownership across both sides, including hidden group children. */
export function parseBarLayout<S extends string>(
  value: unknown,
  sides: readonly S[],
  validKind: (id: string, kind: BarItem['kind']) => boolean,
  validCommand: (id: unknown) => boolean,
  ribbon: boolean,
): BarLayout<S> {
  const invalid = (): never => {
    throw Error(hostText(ribbon ? 'settings.applet-pages.ribbonIds' : 'titlebar.invalidLayout'));
  };
  if (!settingsObject(value)) return invalid();
  const ids = new Set<string>();
  function rows(input: unknown, child: boolean): BarItem[] {
    if (!Array.isArray(input)) return invalid();
    return input.map((raw) => {
      if (
        !settingsObject(raw) ||
        typeof raw.id !== 'string' ||
        ids.has(raw.id) ||
        !validKind(raw.id, raw.kind as BarItem['kind'])
      )
        return invalid();
      ids.add(raw.id);
      const fields = { ...raw };
      if ('iconOnly' in fields) {
        if (typeof fields.iconOnly !== 'boolean' || 'displayStyle' in fields) return invalid();
        fields.displayStyle = fields.iconOnly ? 'icon' : 'both';
        delete fields.iconOnly;
      }
      const item = fields as unknown as BarItem;
      const allowed = new Set(['id', 'kind', 'title', 'hidden']);
      if (item.kind !== 'separator')
        for (const key of ['icon', 'image', 'displayStyle']) allowed.add(key);
      if (item.kind === 'command') allowed.add('commandId');
      if (item.kind === 'group') {
        allowed.add('children');
        if (ribbon) {
          allowed.add('expansion');
          allowed.add('color');
        }
      }
      if (item.kind === 'applet') allowed.add('lastKnownTitle');
      if (ribbon && item.id === 'ribbon-display-mode') allowed.add('displayModeIcons');
      if (
        Object.keys(item).some((key) => !allowed.has(key)) ||
        (item.hidden !== undefined && typeof item.hidden !== 'boolean') ||
        (item.displayStyle !== undefined &&
          (!titlebarDisplayStyles.includes(item.displayStyle) ||
            (ribbon && item.displayStyle === 'text'))) ||
        (item.icon != null && !ribbonGroupIcons.includes(item.icon)) ||
        (item.image != null && !settingImageReference(item.image)) ||
        (item.kind === 'command' &&
          (!validCommandId(item.commandId) || !validCommand(item.commandId)))
      )
        return invalid();
      for (const key of ['title', 'lastKnownTitle'] as const) {
        const text = item[key];
        if (text === undefined) continue;
        if (typeof text !== 'string' || /[\x00-\x1f\x7f]/.test(text) || text.trim().length > 80)
          return invalid();
        const trimmed = text.trim();
        if (trimmed || item.kind === 'group') item[key] = trimmed;
        else delete item[key];
      }
      if (item.kind === 'group') {
        if (child) return invalid();
        item.children = rows(item.children, true);
        if (item.expansion !== undefined && !['persistent', 'temporary'].includes(item.expansion))
          return invalid();
        if (item.color !== undefined) item.color = parseRibbonColor(item.color);
      }
      if (item.displayModeIcons !== undefined)
        item.displayModeIcons = parseRibbonDisplayModeIcons(item.displayModeIcons);
      return item;
    });
  }
  return Object.fromEntries(sides.map((side) => [side, rows(value[side], false)])) as BarLayout<S>;
}

export function moveBarItem<S extends string>(
  layout: BarLayout<S>,
  sides: readonly S[],
  id: string,
  from: string,
  to: string,
  before?: string,
) {
  const next = structuredClone(layout);
  const siblings = (place: string) =>
    sides.includes(place as S)
      ? next[place as S]
      : barGroups(next, sides).find((group) => group.id === place)?.children;
  const source = siblings(from),
    target = siblings(to);
  const index = source?.findIndex((item) => item.id === id) ?? -1;
  if (
    !source ||
    !target ||
    index < 0 ||
    id === before ||
    (source[index].kind === 'group' && !sides.includes(to as S))
  )
    return layout;
  const [item] = source.splice(index, 1);
  const position = before ? target.findIndex((row) => row.id === before) : -1;
  target.splice(position < 0 ? target.length : position, 0, item);
  return next;
}
