import { moveBarItem, titlebarSides, type BarItem } from './bar-layout';
import type { TitlebarLayout } from './titlebar';
export function moveTitlebarItem(
  layout: TitlebarLayout,
  id: string,
  from: string,
  to: string,
  before?: string,
) {
  return moveBarItem(layout, titlebarSides, id, from, to, before);
}
export function replaceTitlebarItem(
  layout: TitlebarLayout,
  id: string,
  replacement: (item: BarItem) => BarItem[],
) {
  const replace = (item: BarItem): BarItem[] =>
    item.id === id
      ? replacement(item)
      : [item.children ? { ...item, children: item.children.flatMap(replace) } : item];
  return { left: layout.left.flatMap(replace), right: layout.right.flatMap(replace) };
}
export function removeTitlebarItem(layout: TitlebarLayout, id: string) {
  return replaceTitlebarItem(layout, id, (row) =>
    (row.children ?? []).map((item) => ({ ...item, ...(row.hidden && { hidden: true }) })),
  );
}
