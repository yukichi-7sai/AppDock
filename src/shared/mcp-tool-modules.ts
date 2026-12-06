export type McpToolModuleSettings = Record<string, { enabled: boolean }>;
export interface McpToolModuleState {
  id: string;
  title: string;
  description: string;
  enabled: boolean;
  available: boolean;
  unavailableReason?: string;
  enableBlocked?: boolean;
  publishedTools: {
    name: string;
    title: string;
    description: string;
    access: 'read' | 'write';
  }[];
  provider?: { kind: 'host' | 'applet'; id: string };
}
export interface AppletMcpModuleDeclaration {
  id: string;
  title: string;
  description: string;
  apiProfile: 'speech';
  settingsKeys: string[];
  /** Receive first; run the Applet handler independently of the MCP response. */
  responseMode?: 'result' | 'accepted';
  tools: McpToolDefinition[];
}
export interface AppletMcpToolRequest {
  executionId: string;
  moduleId: string;
  name: string;
  input: Record<string, unknown>;
  settings: {
    revision: string;
    value: Record<string, unknown>;
    storageScope?: 'shared' | 'device';
  };
}
export function parseAppletMcpModules(value: unknown): AppletMcpModuleDeclaration[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw Error('Invalid MCP module declarations');
  const ids = new Set<string>(),
    names = new Set<string>();
  const identifier = (id: unknown) =>
    typeof id === 'string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) &&
    !['__proto__', 'constructor', 'prototype'].includes(id);
  return value.map((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !identifier(item.id) ||
      ids.has(item.id) ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      typeof item.description !== 'string' ||
      item.apiProfile !== 'speech' ||
      (item.responseMode !== undefined && !['result', 'accepted'].includes(item.responseMode)) ||
      !Array.isArray(item.settingsKeys) ||
      item.settingsKeys.some((key: unknown) => !identifier(key)) ||
      new Set(item.settingsKeys).size !== item.settingsKeys.length ||
      !Array.isArray(item.tools) ||
      !item.tools.length
    )
      throw Error('Invalid MCP module declaration');
    ids.add(item.id);
    for (const tool of item.tools) {
      if (
        !tool ||
        typeof tool.name !== 'string' ||
        !/^[a-zA-Z0-9_.-]{1,128}$/.test(tool.name) ||
        names.has(tool.name) ||
        typeof tool.title !== 'string' ||
        typeof tool.description !== 'string' ||
        tool.inputSchema?.type !== 'object' ||
        tool.outputSchema?.type !== 'object' ||
        (item.responseMode === 'accepted' &&
          (tool.outputSchema.properties?.accepted?.const !== true ||
            !Array.isArray(tool.outputSchema.required) ||
            tool.outputSchema.required.length !== 1 ||
            tool.outputSchema.required[0] !== 'accepted'))
      )
        throw Error('Invalid MCP tool declaration');
      names.add(tool.name);
    }
    return structuredClone(item);
  });
}
export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; [key: string]: unknown };
  outputSchema: { type: 'object'; [key: string]: unknown };
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export function parseMcpToolModules(value: unknown): McpToolModuleSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid MCP tool modules');
  const result: McpToolModuleSettings = {};
  for (const [id, state] of Object.entries(value)) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) ||
      ['__proto__', 'constructor', 'prototype'].includes(id) ||
      !state ||
      typeof state !== 'object' ||
      Array.isArray(state) ||
      Object.keys(state).some((key) => key !== 'enabled') ||
      typeof state.enabled !== 'boolean'
    )
      throw Error('Invalid MCP tool module setting');
    result[id] = { enabled: state.enabled };
  }
  return result;
}
