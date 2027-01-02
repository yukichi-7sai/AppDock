import { hostText } from '../../../shared/i18n';
import { randomUUID } from 'node:crypto';

export interface McpInvocationOrigin {
  kind: 'mcp';
  moduleId?: string;
  principal?: string;
  lease?: string;
  apiProfile?: 'speech';
}

export interface InputInvocation {
  audit?: import('../../../shared/audit-log').AuditLink;
  /** Internal correlation with the Applet API audit; never an API argument. */
  inputRequestId?: string;
  /** Known input target inherited through command search, used only by the input palette. */
  inputPaletteWindow?: string;
  /** Host-only ancestry, restored through the execution identity across Applet RPC. */
  commandChain?: readonly string[];
  /** Applet handlers in this call path; returning to one can deadlock its command queue. */
  commandApplets?: readonly string[];
  session?: string;
  process?: string;
  origin?: { kind: 'local' } | McpInvocationOrigin | { kind: 'applet'; appletId: string };
  /** Set by the host API, independently of the root invocation origin. */
  apiCaller?: { kind: 'local' } | { kind: 'mcp' } | { kind: 'applet'; appletId: string };
  signal?: AbortSignal;
  /** Host-owned preparation gate and acceptance ledger for Applet MCP tools. */
  mcpPreparation?: {
    validate(): void;
    speechArchive?: import('../../../shared/tts-sequences').SpeechArchiveOptions;
    accepted?: Record<string, unknown>;
  };
  window?: string;
  source?: string;
}
export class CommandCycleError extends Error {
  readonly code = 'SELF_CALL';
  constructor() {
    super(hostText('services.appdockApi.selfCall'));
  }
}
export function enterCommand(
  id: string,
  context: InputInvocation = {},
  appletId?: string,
): InputInvocation {
  const ancestors = context.commandChain ?? [];
  const applets = context.commandApplets ?? [];
  if (ancestors.includes(id) || (appletId && applets.includes(appletId)))
    throw new CommandCycleError();
  return {
    ...context,
    commandChain: Object.freeze([...ancestors, id]),
    commandApplets: appletId ? Object.freeze([...applets, appletId]) : applets,
  };
}
/** Host-issued call identities bind input to the actual command and its lifetime. */
export class CommandContexts {
  private pending = new Map<
    string,
    {
      appletId: string;
      audit?: import('../../../shared/audit-log').AuditLink;
      session?: string;
      controller: AbortController;
      window?: string;
      source?: string;
      valid?: () => boolean;
      origin?: InputInvocation['origin'];
      inputPaletteWindow?: string;
      commandChain?: InputInvocation['commandChain'];
      commandApplets?: InputInvocation['commandApplets'];
      mcpPreparation?: InputInvocation['mcpPreparation'];
    }
  >();
  async run<T>(
    appletId: string,
    invocation: InputInvocation | undefined,
    execute: (id: string) => Promise<T>,
    valid?: () => boolean,
  ): Promise<T> {
    const id = randomUUID();
    const entry = { appletId, ...invocation, valid, controller: new AbortController() };
    const cancel = () => entry.controller.abort();
    invocation?.signal?.addEventListener('abort', cancel, { once: true });
    if (invocation?.signal?.aborted) cancel();
    this.pending.set(id, entry);
    try {
      return await execute(id);
    } finally {
      invocation?.signal?.removeEventListener('abort', cancel);
      entry.controller.abort();
      this.pending.delete(id);
    }
  }
  get(appletId: string, id: unknown): InputInvocation {
    if (id === undefined || id === null) {
      if (
        [...this.pending.values()].some(
          (e) => e.appletId === appletId && e.origin && e.origin.kind !== 'local',
        )
      )
        throw Error(hostText('services.commandContexts.invocationRequired'));
      return {};
    }
    const entry = typeof id === 'string' ? this.pending.get(id) : undefined;
    if (!entry || entry.appletId !== appletId)
      throw Error(hostText('services.commandContexts.invocationExpired'));
    if (entry.valid && !entry.valid()) {
      entry.controller.abort();
      throw Error(hostText('services.commandContexts.targetExpired'));
    }
    return {
      signal: entry.controller.signal,
      audit: entry.audit,
      window: entry.window,
      source: entry.source,
      session: entry.session,
      origin: entry.origin,
      inputPaletteWindow: entry.inputPaletteWindow,
      commandChain: entry.commandChain,
      commandApplets: entry.commandApplets,
      mcpPreparation: entry.mcpPreparation,
    };
  }
  cancel(session: string) {
    for (const e of this.pending.values()) if (e.session === session) e.controller.abort();
  }
  stop(appletId: string) {
    for (const e of this.pending.values()) if (e.appletId === appletId) e.controller.abort();
  }
}
