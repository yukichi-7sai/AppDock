import { hostText } from '../../../shared/i18n';
import type { McpToolDefinition, McpToolModuleState } from '../../../shared/mcp-tool-modules';
import { AutomationError } from '../../core/automation/appdock-api';
import type { InputInvocation, McpInvocationOrigin } from '../../core/commands/command-contexts';
import { compileJsonSchema } from '../../core/automation/json-schema';

export type McpModuleProvider = { kind: 'host' | 'applet'; id: string };
export interface McpToolModule {
  id: string;
  provider: McpModuleProvider;
  title: string;
  description: string;
  apiProfile?: 'speech';
  available?(): boolean;
  unavailableReason?(): string | undefined;
  requiredCorePlugins?(): import('../../../shared/core-plugins/catalog').CorePluginState[] | undefined;
  tools: (McpToolDefinition & {
    execute(
      input: Record<string, unknown>,
      context: InputInvocation,
    ): Record<string, unknown> | Promise<Record<string, unknown>>;
  })[];
}

/** Only trusted host registration supplies providers and invocation identities. */
export class McpToolModuleRegistry {
  private listeners = new Set<() => void>();
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  changed() {
    for (const listener of this.listeners) listener();
  }
  remove(provider: McpModuleProvider) {
    let changed = false;
    for (const [id, module] of this.modules)
      if (module.provider.kind === provider.kind && module.provider.id === provider.id) {
        this.modules.delete(id);
        for (const tool of module.tools) this.tools.delete(tool.name);
        changed = true;
      }
    if (changed) this.changed();
  }
  owner(id: string) {
    const provider = this.modules.get(id)?.provider;
    return provider && { ...provider };
  }
  enabledForCall(id: string) {
    const module = this.modules.get(id);
    return !!module && this.available(module);
  }
  replace(provider: McpModuleProvider, values: McpToolModule[]) {
    const next = new McpToolModuleRegistry(this.enabled);
    next.modules = new Map(this.modules);
    next.tools = new Map(this.tools);
    next.remove(provider);
    for (const value of values) next.register(provider, value);
    this.modules = next.modules;
    this.tools = next.tools;
    this.changed();
  }
  private modules = new Map<string, McpToolModule>();
  private tools = new Map<
    string,
    {
      module: McpToolModule;
      definition: McpToolDefinition;
      execute: McpToolModule['tools'][number]['execute'];
      input: ReturnType<typeof compileJsonSchema>;
      output: ReturnType<typeof compileJsonSchema>;
    }
  >();
  constructor(private enabled: (id: string) => boolean) {}

  register(provider: McpModuleProvider, value: McpToolModule) {
    if (
      provider.kind !== value.provider.kind ||
      provider.id !== value.provider.id ||
      this.modules.has(value.id) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value.id) ||
      ['__proto__', 'constructor', 'prototype'].includes(value.id) ||
      !value.tools.length
    )
      throw Error('Invalid or duplicate MCP module provider');
    const module = { ...value, provider: { ...provider }, tools: [...value.tools] };
    const names = new Set<string>();
    const entries = value.tools.map(({ execute, ...tool }) => {
      if (
        !/^[a-zA-Z0-9_.-]{1,128}$/.test(tool.name) ||
        this.tools.has(tool.name) ||
        names.has(tool.name) ||
        typeof execute !== 'function' ||
        tool.inputSchema.type !== 'object' ||
        tool.outputSchema.type !== 'object'
      )
        throw Error('Invalid or duplicate MCP tool');
      names.add(tool.name);
      const definition = structuredClone(tool);
      return {
        module,
        definition,
        execute,
        input: compileJsonSchema(definition.inputSchema),
        output: compileJsonSchema(definition.outputSchema),
      };
    });
    this.modules.set(module.id, module);
    for (const entry of entries) this.tools.set(entry.definition.name, entry);
    this.changed();
  }
  states(listening: boolean): McpToolModuleState[] {
    const states = new Map<string, McpToolModuleState>();
    for (const module of this.modules.values()) {
      const requirements = this.requirements(module);
      const unavailableReason = requirements.running
        ? module.unavailableReason?.()
        : hostText('settings.appletInformation.dependenciesBlocked');
      states.set(module.id, {
        id: module.id,
        title: module.title,
        description: module.description,
        enabled: requirements.running && this.enabled(module.id),
        ...(!requirements.canEnable && { enableBlocked: true }),
        available: !unavailableReason && (module.available?.() ?? true),
        ...(unavailableReason && { unavailableReason }),
        provider: { ...module.provider },
        publishedTools: [],
      });
    }
    if (listening) {
      for (const { module, definition } of this.publishedEntries()) {
        const { name, title, description, annotations } = definition;
        states.get(module.id)!.publishedTools.push({
          name,
          title,
          description,
          access: annotations?.readOnlyHint === true ? 'read' : 'write',
        });
      }
    }
    return [...states.values()];
  }
  hasModule(id: string) {
    return this.modules.has(id);
  }
  private requirements(module: McpToolModule) {
    const plugins = module.requiredCorePlugins?.();
    const running = plugins?.every((plugin) => plugin.status === 'active') ?? true;
    return { running, canEnable: running && (plugins?.every((plugin) => plugin.savedEnabled) ?? true) };
  }
  canSetEnabled(id: string, enabled: boolean) {
    const module = this.modules.get(id);
    if (!module) return false;
    const requirements = this.requirements(module);
    return enabled ? requirements.canEnable : requirements.running;
  }
  private available(module: McpToolModule) {
    return this.enabled(module.id) && this.requirements(module).running &&
      !module.unavailableReason?.() && (module.available?.() ?? true);
  }
  private *publishedEntries() {
    for (const entry of this.tools.values()) {
      if (this.available(entry.module)) yield entry;
    }
  }
  list(): McpToolDefinition[] {
    return Array.from(this.publishedEntries(), ({ definition }) => structuredClone(definition));
  }
  moduleId(name: string) {
    return this.tools.get(name)?.module.id;
  }
  async call(
    name: string,
    input: unknown,
    context: InputInvocation & { origin: McpInvocationOrigin },
  ) {
    const tool = this.tools.get(name);
    if (!tool)
      throw new AutomationError('NOT_FOUND', hostText('services.automationMcp.unsupportedTool'));
    if (!this.available(tool.module))
      throw new AutomationError('API_DISABLED', hostText('services.mcpToolModules.disabled'));
    if (!tool.input(input))
      throw new AutomationError('INVALID_ARGUMENT', hostText('services.appdockApi.argumentSchema'));
    // No await between the final gate and synchronous speech acceptance.
    const result = await tool.execute(input as Record<string, unknown>, {
      ...context,
      origin: { ...context.origin, moduleId: tool.module.id, apiProfile: tool.module.apiProfile },
      apiCaller: { kind: 'mcp' },
    });
    if (!tool.output(result))
      throw new AutomationError('INTERNAL_ERROR', hostText('services.automationMcp.failed'));
    return result;
  }
}
