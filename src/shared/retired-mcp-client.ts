const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const retiredOwner = 'at365.mcp-client';

/** Remove retired definitions and their references only from host-owned command containers. */
export function discardRetiredMcpClient<T>(value: T): T {
  if (!object(value)) return value;
  const next: Record<string, unknown> = { ...value };
  delete next.mcpClient;
  delete next.mcpServers;
  const removed = new Set<string>();
  if (
    object(next.customCommands) &&
    next.customCommands.version === 2 &&
    Array.isArray(next.customCommands.items)
  ) {
    next.customCommands = {
      ...next.customCommands,
      items: next.customCommands.items.filter((item: unknown) => {
        if (
          object(item) &&
          (item.typeId === 'appdock.mcp.call' ||
            (object(item.owner) && item.owner.id === retiredOwner))
        ) {
          if (typeof item.id === 'string') removed.add(`appdock.custom.${item.id}`);
          return false;
        }
        return true;
      }),
    };
  }
  const retired = (id: unknown) =>
    typeof id === 'string' &&
    (id === 'appdock.settings.mcp-client.open' ||
      id.startsWith('appdock.mcp.tool.') ||
      id.startsWith(`${retiredOwner}.`) ||
      removed.has(id));
  const commands = (data: unknown): unknown => {
    if (Array.isArray(data))
      return data
        .filter(
          (entry) =>
            !retired(entry) &&
            !(object(entry) && (retired(entry.command) || retired(entry.commandId))),
        )
        .map(commands);
    if (!object(data)) return data;
    return Object.fromEntries(
      Object.entries(data)
        .filter(([key]) => !retired(key))
        .map(([key, child]) => [key, commands(child)]),
    );
  };
  for (const key of [
    'keybindings',
    'shortcuts',
    'globalShortcutCommands',
    'trayCommands',
    'trayMenu',
    'pinnedCommands',
    'triggerStacks',
    'gestures',
    'touchpadGestures',
    'ribbon',
  ])
    if (next[key] !== undefined) next[key] = commands(next[key]);
  if (object(next.host)) {
    const host: Record<string, unknown> = { ...next.host };
    if (retired(host.trayClickCommand)) host.trayClickCommand = 'appdock.open';
    next.host = host;
  }
  if (
    object(next.customCommands) &&
    next.customCommands.version === 2 &&
    Array.isArray(next.customCommands.items)
  )
    next.customCommands = {
      ...next.customCommands,
      items: next.customCommands.items.map((item: unknown) =>
        object(item) && item.typeId === 'appdock.commands.stack' && object(item.config)
          ? { ...item, config: { ...item.config, entries: commands(item.config.entries) } }
          : item,
      ),
    };
  for (const key of ['extensions', 'collectionEnabled']) {
    const container = next[key];
    if (object(container)) {
      const copy: Record<string, unknown> = { ...container };
      delete copy[retiredOwner];
      next[key] = copy;
    }
  }
  for (const key of ['appletOrder', 'keybindingDefaultsInitialized', 'gestureDefaultsInitialized'])
    if (Array.isArray(next[key]))
      next[key] = next[key].filter((id: unknown) => id !== retiredOwner);
  if (object(next.hostPages)) {
    const hostPages: Record<string, unknown> = { ...next.hostPages };
    delete hostPages['mcp-client'];
    for (const [key, page] of Object.entries(hostPages))
      if (object(page) && page.configuration !== undefined)
        hostPages[key] = {
          ...page,
          configuration: discardRetiredMcpClient(page.configuration),
        };
    next.hostPages = hostPages;
  }
  return next as T;
}
