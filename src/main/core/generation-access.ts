/** Ownership is issued by the host, never taken from tool arguments. */
export function generationMcpOrigin(owner: string) {
  return owner === 'mcp' || owner.startsWith('mcp:') || owner.includes('|mcp:');
}
export function generationConfigurationSignature(value: unknown) {
  const strip = (c: unknown) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return c;
    const { mcpEnabled: _grant, ...rest } = c as Record<string, unknown>;
    return rest;
  };
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.connections))
      return JSON.stringify({ ...v, connections: v.connections.map(strip) });
  }
  return JSON.stringify(strip(value));
}
