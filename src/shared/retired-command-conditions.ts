const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Drop retired scopes; discard the removed exe flag without changing other row data. */
export function discardRetiredConditions(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.flatMap((row) => {
    if (!object(row) || !object(row.when)) return [row];
    if (row.when.scope === 'owner' || row.when.scope === 'pages') return [];
    if (row.when.scope === 'exe' && 'excludeDesktop' in row.when) {
      const { excludeDesktop: _removed, ...when } = row.when;
      return [{ ...row, when }];
    }
    return [row];
  });
}

/** Only known command containers are inspected; Applet settings and other data stay opaque. */
export function discardStoredRetiredConditions(value: Record<string, unknown>) {
  const next = { ...value };
  if (next.keybindings !== undefined) next.keybindings = discardRetiredConditions(next.keybindings);
  for (const field of ['gestures', 'touchpadGestures']) {
    const section = next[field];
    if (object(section) && section.bindings !== undefined)
      next[field] = { ...section, bindings: discardRetiredConditions(section.bindings) };
  }
  const triggers = next.triggerStacks;
  if (object(triggers) && triggers.version === 1 && Array.isArray(triggers.items))
    next.triggerStacks = {
      ...triggers,
      items: triggers.items.map((stack) =>
        object(stack) ? { ...stack, entries: discardRetiredConditions(stack.entries) } : stack,
      ),
    };
  const custom = next.customCommands;
  if (object(custom) && custom.version === 2 && Array.isArray(custom.items))
    next.customCommands = {
      ...custom,
      items: custom.items.map((item) =>
        object(item) && item.typeId === 'appdock.commands.stack' && object(item.config)
          ? {
              ...item,
              config: { ...item.config, entries: discardRetiredConditions(item.config.entries) },
            }
          : item,
      ),
    };
  return next;
}
