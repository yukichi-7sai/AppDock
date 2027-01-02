import { createHash, randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import type { AppletMcpModuleDeclaration } from '../../../shared/mcp-tool-modules';
import { appletEnabled } from '../../../shared/applet-state';
import { AutomationError } from '../../core/automation/appdock-api';
import type { ExtensionManager, ExtensionInstance } from '../../core/extensions/extensions';
import type { McpToolModuleRegistry, McpToolModule } from './mcp-tool-modules';
import type { InputInvocation } from '../../core/commands/command-contexts';
import { compileJsonSchema } from '../../core/automation/json-schema';
import { speechArchiveOptions } from '../../../shared/tts-sequences';

/** Manifest metadata and host execution identities are the only sources of authority. */
export class AppletMcpTools {
  private registered = new Map<string, { instance: ExtensionInstance; signature: string }>();
  private availability = '';
  private pending: (() => Promise<void>)[] = [];
  private draining = false;
  assertSettingOwner(appletId: string, moduleId: string) {
    const e = this.manager.items.get(appletId);
    const provider = this.registry.owner(moduleId);
    if (
      !e?.manifest.mcpToolModules?.some((module) => module.id === moduleId) ||
      provider?.kind !== 'applet' ||
      provider.id !== appletId
    )
      throw new AutomationError('API_DISABLED', hostText('services.appdockApi.permission'));
  }
  constructor(
    private manager: ExtensionManager,
    private registry: McpToolModuleRegistry,
    private failed: (id: string) => void = () => {},
    private backgroundFailed: (id: string, eventId: string, error: unknown) => void = () => {},
    private speechNotice: () => import('../../../shared/i18n').HostTextKey | undefined = () => undefined,
  ) {}

  private snapshot(e: ExtensionInstance, declaration: AppletMcpModuleDeclaration) {
    const stored = this.manager.settings.value.extensions[e.manifest.id]?.settings ?? {};
    const value: Record<string, unknown> = {};
    for (const key of declaration.settingsKeys) {
      const definition = e.manifest.settings?.find((item) => item.key === key);
      if (!definition || definition.secret)
        throw new AutomationError('API_DISABLED', hostText('services.appdockApi.permission'));
      value[key] = structuredClone(stored[key] ?? definition.default ?? null);
    }
    const storageScope =
      e.fileStorageScope === undefined
        ? undefined
        : this.manager.settings.appletConfigurationScope(e.manifest.id);
    return {
      value,
      ...(storageScope === undefined ? {} : { storageScope }),
      revision: createHash('sha256')
        .update(JSON.stringify(storageScope === undefined ? value : [value, storageScope]))
        .digest('hex'),
    };
  }
  reconcile() {
    for (const id of this.registered.keys())
      if (!this.manager.items.has(id)) {
        this.registry.remove({ kind: 'applet', id });
        this.registered.delete(id);
      }
    for (const e of this.manager.items.values()) {
      const declarations = e.manifest.mcpToolModules ?? [];
      const signature = JSON.stringify([declarations, e.manifest.requiredCorePlugins, e.runtimeSession]);
      const previous = this.registered.get(e.manifest.id);
      if (previous?.instance === e && previous.signature === signature) continue;
      const provider = { kind: 'applet' as const, id: e.manifest.id };
      try {
        if (
          declarations.some(
            (declaration) =>
              declaration.responseMode === 'accepted' &&
              declaration.tools.some(
                (definition) => !compileJsonSchema(definition.outputSchema)({ accepted: true }),
              ),
          )
        )
          throw new Error('Receive-only MCP tools must allow the acceptance response');
        const modules: McpToolModule[] = declarations.map((declaration) => ({
          id: declaration.id,
          title: declaration.title,
          description: declaration.description,
          provider,
          apiProfile: declaration.apiProfile,
          ...(e.manifest.requiredCorePlugins?.length && {
            requiredCorePlugins: () => this.manager.requiredCorePluginStates(e),
          }),
          unavailableReason: () => {
            const notice = declaration.apiProfile === 'speech' && this.speechNotice();
            return notice ? hostText(notice) : undefined;
          },
          available: () =>
            e.state === 'running' &&
            !!e.peer &&
            !e.peer.closed &&
            appletEnabled(this.manager.settings.value, e.manifest.id),
          tools: declaration.tools.map((definition) => ({
            ...definition,
            execute: (input, context) => {
              const received = declaration.responseMode === 'accepted';
              const run = this.prepare(e, declaration, definition.name, input, context, received);
              if (!received) return run();
              const eventId = randomUUID();
              this.pending.push(async () => {
                try {
                  const result = await run();
                  if (result?.accepted !== true)
                    throw new AutomationError(
                      'INTERNAL_ERROR',
                      hostText('services.automationMcp.failed'),
                    );
                } catch (error) {
                  try {
                    this.backgroundFailed(e.manifest.id, eventId, error);
                  } catch {
                    // A failed reporting sink must not stop later received requests.
                  }
                }
              });
              if (!this.draining) {
                this.draining = true;
                setImmediate(() => void this.drain());
              }
              return { accepted: true };
            },
          })),
        }));
        this.registry.replace(provider, modules);
      } catch {
        this.registry.remove(provider);
        this.failed(e.manifest.id);
      }
      this.registered.set(e.manifest.id, { instance: e, signature });
    }
    const availability = JSON.stringify(
      [...this.manager.items.values()].map((e) => [e.manifest.id, e.state, e.runtimeSession]),
    );
    if (availability !== this.availability) {
      this.availability = availability;
      this.registry.changed();
    }
  }
  private async drain() {
    try {
      while (this.pending.length) await this.pending.shift()!();
    } finally {
      this.draining = false;
    }
  }
  private prepare(
    e: ExtensionInstance,
    declaration: AppletMcpModuleDeclaration,
    name: string,
    input: Record<string, unknown>,
    context: InputInvocation,
    received: boolean,
  ): () => Promise<Record<string, unknown>> {
    const peer = e.peer,
      generation = e.runtimeSession;
    const snapshot = this.snapshot(e, declaration);
    const requestInput = { ...input };
    let acknowledged = false;
    const preparation: NonNullable<InputInvocation['mcpPreparation']> = {
      speechArchive: speechArchiveOptions(
        e.manifest,
        this.manager.settings.value.extensions[e.manifest.id]?.settings,
      ),
      validate: () => {
        if (
          !peer ||
          peer.closed ||
          e.peer !== peer ||
          e.runtimeSession !== generation ||
          e.state !== 'running' ||
          (!acknowledged &&
            (!this.registry.enabledForCall(declaration.id) || context.signal?.aborted))
        )
          throw new AutomationError('API_DISABLED', hostText('services.mcpToolModules.disabled'));
        if (!acknowledged && this.snapshot(e, declaration).revision !== snapshot.revision)
          throw new AutomationError('CONFLICT', hostText('services.commandContexts.targetExpired'));
      },
    };
    preparation.validate();
    acknowledged = received;
    const invocation = received ? { ...context, signal: undefined } : context;
    return async () => {
      try {
        preparation.validate();
        return await this.manager.executions.run(
          e.manifest.id,
          { ...invocation, mcpPreparation: preparation },
          async (executionId) => {
            const signal = this.manager.executions.get(e.manifest.id, executionId).signal!;
            const cancel = () => {
              try {
                peer!.send({
                  jsonrpc: '2.0',
                  method: 'command.cancel',
                  params: { session: executionId },
                });
              } catch {}
            };
            signal.addEventListener('abort', cancel, { once: true });
            try {
              const reply = await peer!.requestCancellable(
                'mcpTool.execute',
                {
                  executionId,
                  moduleId: declaration.id,
                  name,
                  input: requestInput,
                  settings: snapshot,
                },
                signal,
              );
              if (preparation.accepted) return { accepted: true };
              preparation.validate();
              const response = reply as
                | { ok?: boolean; error?: { code?: string }; value?: Record<string, unknown> }
                | undefined;
              if (!response?.ok)
                throw new AutomationError(
                  response?.error?.code ?? 'INTERNAL_ERROR',
                  hostText('services.automationMcp.failed'),
                );
              return response.value as Record<string, unknown>;
            } finally {
              signal.removeEventListener('abort', cancel);
            }
          },
        );
      } catch (error) {
        if (preparation.accepted) return { accepted: true };
        if (error instanceof AutomationError) throw error;
        throw new AutomationError('API_DISABLED', hostText('services.mcpToolModules.disabled'));
      }
    };
  }
}
