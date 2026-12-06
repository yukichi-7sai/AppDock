const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const retiredRibbonIds = new Set([
  'image-library',
  'sound-library',
  'text-library',
  'jobs',
  'notifications',
  'logs',
  'command-center',
  'gesture-assignments',
  'command-sets',
]);

/** Remove only retired built-in destinations; user-created ribbon groups stay intact. */
export function discardRetiredRibbonItems(value: unknown): unknown {
  if (!object(value)) return value;
  const next = { ...value };
  const keep = (row: unknown) => !object(row) || !retiredRibbonIds.has(row.id as string);
  for (const side of ['top', 'bottom'])
    if (Array.isArray(next[side])) {
      next[side] = next[side]
        .filter(keep)
        .map((row) =>
          object(row) && Array.isArray(row.children)
            ? { ...row, children: row.children.filter(keep) }
            : row,
        );
    }
  return next;
}

export function discardObsoleteBarLayouts(value: unknown): unknown {
  if (!object(value)) return value;
  const next = { ...value };
  if (
    object(next.ribbon) &&
    !Object.hasOwn(next.ribbon, 'top') &&
    ([
      'order',
      'hidden',
      'separators',
      'groups',
      'buttons',
      'itemOverrides',
      'separatorTitles',
    ].some((key) => Object.hasOwn(next.ribbon as object, key)) ||
      (Array.isArray(next.ribbon.bottom) &&
        next.ribbon.bottom.some((row) => typeof row === 'string')))
  )
    delete next.ribbon;
  if (
    object(next.titlebar) &&
    (['groups', 'items', 'hidden'].some((key) => Object.hasOwn(next.titlebar as object, key)) ||
      [next.titlebar.left, next.titlebar.right].some(
        (side) => Array.isArray(side) && side.some((row) => typeof row === 'string'),
      ))
  )
    delete next.titlebar;
  if (object(next.hostPages)) {
    const pages = { ...next.hostPages };
    for (const page of ['ribbon', 'titlebar']) {
      const current = pages[page];
      if (object(current) && object(current.configuration))
        pages[page] = {
          ...current,
          configuration: discardObsoleteBarLayouts(current.configuration),
        };
    }
    next.hostPages = pages;
  }
  return next;
}
export function discardRetiredSettings(value: unknown): unknown {
  value = discardObsoleteBarLayouts(value);
  if (!object(value)) return value;
  const next = { ...value };
  for (const key of ['imageLibrary', 'soundLibrary', 'textLibrary']) delete next[key];
  if (Object.hasOwn(next, 'ribbon')) next.ribbon = discardRetiredRibbonItems(next.ribbon);
  return next;
}
