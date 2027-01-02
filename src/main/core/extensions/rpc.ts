import { hostText } from '../../../shared/i18n';
import { EventEmitter } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { captureAuditLink, withAuditLink } from '../logging/audit-log';
import type { AuditLink } from '../../../shared/audit-log';
import { logFailureDiagnostic } from '../logging/failure-diagnostics';
const writeChunkBytes = 64 * 1024;
export const RPC_TIMEOUT_MS = 15000;
/** Legacy single-frame results may consume state only after their frame was written. */
export class RpcDelivery {
  constructor(
    readonly value: unknown,
    readonly written: () => void,
  ) {}
}
interface Pending {
  method?: string;
  link?: AuditLink;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}
class JsonLinePeer extends EventEmitter {
  requestIdentity?: () => string | undefined;
  input: Readable;
  output: Writable;
  handler: (method: string, params: unknown) => Promise<unknown>;
  pending: Map<string, Pending>;
  sequence: number;
  private fragments: string[] = [];
  private writes = Promise.resolve();
  timeout: number;
  closed: boolean;
  constructor(
    input: Readable,
    output: Writable,
    handler: (method: string, params: unknown) => Promise<unknown>,
    timeout = RPC_TIMEOUT_MS,
    private readonly transformInbound?: (message: unknown) => unknown,
  ) {
    super();
    this.input = input;
    this.output = output;
    this.handler = handler;
    this.pending = new Map();
    this.sequence = 0;
    this.timeout = timeout;
    this.closed = false;
    input.setEncoding('utf8');
    input.on('data', (chunk) => this.consume(chunk));
    input.on('end', () => this.close(Object.assign(Error('RPC_EOF'), { code: 'RPC_EOF' })));
    input.on('error', (error) => this.close(error));
    output.on('error', (error) => this.close(error));
  }
  consume(chunk: string) {
    let start = 0;
    let newline: number;
    while ((newline = chunk.indexOf('\n', start)) !== -1) {
      this.fragments.push(chunk.slice(start, newline));
      const line = this.fragments.join('');
      this.fragments = [];
      start = newline + 1;
      if (line.trim()) this.dispatch(line);
    }
    if (start < chunk.length) this.fragments.push(chunk.slice(start));
  }
  async dispatch(line: string) {
    let parsedMsg: unknown;
    try {
      parsedMsg = JSON.parse(line);
      if (
        !parsedMsg ||
        typeof parsedMsg !== 'object' ||
        Array.isArray(parsedMsg) ||
        (parsedMsg as Record<string, unknown>).jsonrpc !== '2.0'
      )
        throw new Error(hostText('services.rpc.versionRequired'));
      if (this.transformInbound) parsedMsg = this.transformInbound(parsedMsg);
      if (!parsedMsg || typeof parsedMsg !== 'object' || Array.isArray(parsedMsg))
        throw new Error(hostText('services.rpc.versionRequired'));
    } catch (e) {
      logFailureDiagnostic('rpc', 'rpc.protocol', e, { level: 'warn' });
      this.emit('protocolError', e);
      return;
    }
    const msg = parsedMsg as Record<string, unknown>;
    const rpcId = typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : undefined;
    if (typeof msg.method === 'string') {
      try {
        const result = await this.handler(msg.method, msg.params ?? {});
        if (msg.id !== undefined && !this.closed) {
          if (result instanceof RpcDelivery)
            this.send({ jsonrpc: '2.0', id: msg.id, result: result.value }, () => {
              if (!this.closed) result.written();
            });
          else this.send({ jsonrpc: '2.0', id: msg.id, result: result ?? null });
        }
      } catch (e) {
        logFailureDiagnostic('rpc', 'rpc.handler', e, {
          operation: msg.method,
          rpcRequestId: rpcId,
          level: 'debug',
        });
        if (msg.id !== undefined && !this.closed) {
          try {
            this.send({
              jsonrpc: '2.0',
              id: msg.id,
              error: { code: -32000, message: e instanceof Error ? e.message : String(e) },
            });
          } catch {
            this.close();
          }
        }
      }
    } else {
      const pending = typeof msg.id === 'string' ? this.pending.get(msg.id) : undefined;
      if (!pending || typeof msg.id !== 'string') return;
      clearTimeout(pending.timer);
      this.pending.delete(msg.id);
      if (Object.hasOwn(msg, 'error')) {
        const detail: Record<string, unknown> =
          msg.error !== null && typeof msg.error === 'object' && !Array.isArray(msg.error)
            ? (msg.error as Record<string, unknown>)
            : { message: msg.error };
        const message =
          typeof detail.message === 'string' && detail.message.trim()
            ? detail.message
            : hostText('services.rpc.invalidError');
        const error = Object.defineProperties(new Error(message), {
          code: { value: detail.code, writable: true, configurable: true },
          data: { value: detail.data, writable: true, configurable: true },
        });
        withAuditLink(pending.link, () =>
          logFailureDiagnostic('rpc', 'rpc.response', error, {
            operation: pending.method,
            rpcRequestId: rpcId,
            level: 'debug',
          }),
        );
        pending.reject(error);
      } else pending.resolve(msg.result);
    }
  }
  send(msg: unknown, written?: () => void, beforeWrite?: () => boolean) {
    if (this.closed || this.output.destroyed) throw new Error(hostText('services.rpc.closed'));
    const identity = this.requestIdentity?.();
    if (
      identity &&
      msg &&
      typeof msg === 'object' &&
      'method' in msg &&
      typeof msg.method === 'string' &&
      msg.method.startsWith('host.')
    ) {
      const message = msg as { params?: object };
      msg = { ...msg, params: { ...message.params, $executionId: identity } };
    }
    const line = Buffer.from(JSON.stringify(msg) + '\n');
    this.writes = this.writes
      .then(async () => {
        // Cancel a frame only before its first byte. Once started, finish framing
        // even if the caller's pending request has expired.
        if (this.closed || (beforeWrite && !beforeWrite())) return;
        for (let offset = 0; offset < line.length; offset += writeChunkBytes) {
          if (this.closed) return;
          await new Promise<void>((resolve, reject) => {
            this.output.write(line.subarray(offset, offset + writeChunkBytes), (error) =>
              error ? reject(error) : resolve(),
            );
          });
        }
        if (!this.closed) written?.();
      })
      .catch((error) => {
        if (!this.closed) this.fail(error instanceof Error ? error : new Error(String(error)));
      });
  }
  request<T = unknown>(method: string, params: unknown = {}, timeout = this.timeout): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = `host-${++this.sequence}`;
      let submitted = false;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const error = Object.assign(
          new Error(
            hostText(submitted ? 'services.rpc.timeoutSubmitted' : 'services.rpc.timeout', {
              method: String(method),
            }),
          ),
          { code: 'RPC_TIMEOUT', submitted },
        );
        logFailureDiagnostic('rpc', 'rpc.timeout', error, {
          operation: method,
          rpcRequestId: id,
          submitted,
          level: 'warn',
        });
        reject(error);
      }, timeout);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
        method,
        link: captureAuditLink(),
      });
      try {
        this.send(
          { jsonrpc: '2.0', id, method, params },
          undefined,
          () => (submitted = this.pending.has(id)),
        );
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  /** Explicitly cancellable provider work has no implicit wall-clock deadline. */
  requestCancellable<T = unknown>(
    method: string,
    params: unknown,
    signal: AbortSignal,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.closed) return reject(new Error(hostText('services.rpc.disconnected')));
      if (signal.aborted)
        return reject(
          Object.assign(new Error(hostText('services.providers.cancelled')), { submitted: false }),
        );
      const id = `host-${++this.sequence}`;
      let submitted = false;
      const cleanup = () => {
        signal.removeEventListener('abort', abort);
        this.pending.delete(id);
      };
      const abort = () => {
        cleanup();
        reject(
          Object.assign(
            new Error(
              hostText(submitted ? 'services.rpc.cancelSubmitted' : 'services.providers.cancelled'),
            ),
            { submitted },
          ),
        );
      };
      this.pending.set(id, {
        method,
        link: captureAuditLink(),
        resolve: (value) => {
          cleanup();
          resolve(value as T);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      signal.addEventListener('abort', abort, { once: true });
      try {
        this.send(
          { jsonrpc: '2.0', id, method, params },
          undefined,
          () => (submitted = this.pending.has(id)),
        );
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }
  fail(e: Error) {
    this.emit('protocolError', e);
    this.close(e);
  }
  close(cause?: unknown) {
    if (this.closed) return;
    this.closed = true;
    this.fragments = [];
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      if (cause)
        withAuditLink(p.link, () =>
          logFailureDiagnostic('rpc', 'rpc.disconnected', cause, {
            operation: p.method,
            rpcRequestId: id,
            level: 'debug',
          }),
        );
      p.reject(new Error(hostText('services.rpc.disconnected'), { cause }));
    }
    this.pending.clear();
    this.emit('closed');
  }
}
export { JsonLinePeer };
