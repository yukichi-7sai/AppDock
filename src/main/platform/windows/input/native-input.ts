import { hostText } from '../../../../shared/i18n';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { JsonLinePeer } from '../../../core/extensions/rpc';
import { nativeRpcMessage } from '../native-messages';
import { AutomationError } from '../../../core/automation/appdock-api';
import type { InputInvocation } from '../../../core/commands/command-contexts';
import { inputDiagnostic } from './input-diagnostics';
import { logFailureDiagnostic, observeNativeStderr } from '../../../core/logging/failure-diagnostics';

/** A lazy native worker without a keyboard/mouse hook. No shell command is constructed. */
export class NativeInput {
  private child?: ChildProcessWithoutNullStreams;
  private peer?: JsonLinePeer;
  private stopped = false;
  private active = new Map<string, Record<string, unknown>>();
  constructor(
    private executable: string,
    private diagnostic: (message: string, level?: 'debug' | 'info') => void = () => {},
    private elevatedSpawn?: () => ChildProcessWithoutNullStreams,
  ) {}
  async send(
    method: string,
    params: Record<string, unknown>,
    appletId: string,
    invocation: InputInvocation = {},
  ) {
    const started = performance.now();
    const id = randomUUID();
    const context = {
      id,
      appletId,
      requestId: invocation.inputRequestId,
      session: invocation.session,
      commandId: invocation.commandChain?.at(-1),
      source: invocation.source,
      expectedWindow: invocation.window,
    };
    const trace = (stage: string, reason?: string) =>
      inputDiagnostic(this.diagnostic, {
        ...context,
        component: 'input-bridge',
        stage,
        reason,
        elapsedMs: Math.round(performance.now() - started),
      });
    if (this.stopped || invocation.signal?.aborted) {
      trace('cancelled', this.stopped ? 'host-stopped' : 'already-aborted');
      throw new AutomationError('CANCELLED', hostText('services.nativeInput.cancelled'));
    }
    const workerStarted = !this.peer || this.peer.closed;
    if (!this.peer || this.peer.closed) {
      const child =
        this.elevatedSpawn?.() ??
        spawn(this.executable, ['--send-only'], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      const peer = new JsonLinePeer(
        child.stdout,
        child.stdin,
        async (method, rawPayload) => {
          const payload =
            rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
              ? (rawPayload as Record<string, unknown>)
              : {};
          if (method === 'input.diagnostic') {
            const active = typeof payload.id === 'string' ? this.active.get(payload.id) : undefined;
            if (active)
              inputDiagnostic(
                (message) =>
                  this.diagnostic(
                    message,
                    payload.component === 'sender' && payload.status === 'cancelled'
                      ? 'info'
                      : 'debug',
                  ),
                { ...payload, ...active },
              );
            return;
          }
          throw Error('Unknown input event');
        },
        undefined,
        nativeRpcMessage,
      );
      this.child = child;
      this.peer = peer;
      observeNativeStderr(child.stderr, 'input', 'input');
      let cleaned = false;
      const closed = (cause: unknown) => {
        if (cleaned) return;
        cleaned = true;
        const current = this.child === child || this.peer === peer;
        if (current && !this.stopped)
          logFailureDiagnostic('input', 'worker.connection', cause, {
            worker: 'input',
            level: 'warn',
          });
        if (this.peer === peer) this.peer = undefined;
        if (this.child === child) this.child = undefined;
        peer.close(cause);
        if (child.exitCode === null && !child.killed) {
          try {
            child.kill();
          } catch {
            /* Process already exited. */
          }
        }
      };
      child.once('error', closed);
      child.once('exit', (exitCode, signal) =>
        closed({
          code: 'NATIVE_EXIT',
          exitCode,
          signal,
        }),
      );
      peer.once('closed', () => closed({ code: 'RPC_CLOSED' }));
    }
    const peer = this.peer;
    let cancelled = false;
    const cancel = (reason: string) => {
      if (cancelled) return;
      cancelled = true;
      trace('cancel-requested', reason);
      if (!peer.closed)
        peer.send({ jsonrpc: '2.0', method: 'input.cancel', params: { id, reason } });
    };
    this.active.set(id, context);
    const abort = () => cancel('invocation-aborted');
    invocation.signal?.addEventListener('abort', abort, { once: true });
    inputDiagnostic(this.diagnostic, {
      ...context,
      component: 'input-bridge',
      stage: 'requested',
      workerStarted,
    });
    try {
      const result = await peer.request<{
        ok: boolean;
        code: string;
        message: string;
        stage?: string;
        submitted?: boolean;
        sentCount?: number;
        eventCount?: number;
      }>(
        method,
        {
          ...params,
          id,
          window: invocation.window ?? '0',
          ...(method.startsWith('desktop.') ? { process: invocation.process } : {}),
          gesture: invocation.source === 'gesture',
        },
        5000,
      );
      if (!result.ok) {
        if (result.code !== 'CANCELLED')
          logFailureDiagnostic('input', 'input.execute', result, {
            worker: 'input',
            nativeStage: result.stage,
            operation: method,
            requestId: invocation.inputRequestId,
            session: invocation.session,
            submitted: result.submitted,
            sentCount: result.sentCount,
            eventCount: result.eventCount,
            level: result.code === 'INVALID_ARGUMENT' ? 'debug' : 'error',
          });
        throw new AutomationError(result.code, result.message);
      }
      return { completion: method.startsWith('desktop.') ? 'handlerReturned' : 'inputSubmitted', effectVerified: false };
    } catch (e) {
      if (e instanceof AutomationError) {
        trace(e.code === 'CANCELLED' ? 'cancelled' : 'failed', e.code);
        throw e;
      }
      trace('failed', 'worker-connection-failed');
      logFailureDiagnostic('input', 'input.connection', e, {
        worker: 'input',
        operation: method,
        requestId: invocation.inputRequestId,
        session: invocation.session,
      });
      cancel('request-failed');
      throw new AutomationError('INPUT_FAILED', hostText('services.nativeInput.connectionFailed'));
    } finally {
      invocation.signal?.removeEventListener('abort', abort);
      this.active.delete(id);
    }
  }
  close() {
    for (const context of this.active.values())
      inputDiagnostic(this.diagnostic, {
        ...context,
        component: 'input-bridge',
        stage: 'cancelled',
        reason: 'host-stopped',
      });
    this.stopped = true;
    this.peer?.close();
    this.child?.kill();
    this.peer = undefined;
    this.child = undefined;
  }
}
