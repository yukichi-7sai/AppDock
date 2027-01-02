import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import {
  logFailureDiagnostic,
  observeNativeStderr,
  type FailureContext,
} from '../../core/logging/failure-diagnostics';

export interface SpaceNativeItem {
  kind: 'copy' | 'move' | 'rename' | 'delete' | 'new-folder';
  source: string | null;
  destination: string | null;
  directory: boolean;
  hresult: number;
  completed: boolean;
}
export interface SpaceNativeResult {
  hresult: number;
  aborted: boolean;
  items: SpaceNativeItem[];
}
export interface SpaceClipboardState {
  files: string[];
  preferred: number;
  available: boolean;
}
export interface SpaceUndoState {
  available: boolean;
  title: string;
  invoked?: boolean;
}
export interface SpaceNativeTransport {
  request<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
}

function reportNativeResult(value: unknown, context: FailureContext) {
  if (!value || typeof value !== 'object') return;
  const result = value as Partial<SpaceNativeResult>;
  const failedItems = Array.isArray(result.items)
    ? result.items.filter((item) => item.hresult < 0)
    : [];
  if ((typeof result.hresult !== 'number' || result.hresult >= 0) && !failedItems.length) return;
  logFailureDiagnostic(
    'space',
    'space.result',
    {
      hresult: result.hresult,
      errors: failedItems.map((item) => ({ hresult: item.hresult })),
    },
    { ...context, cancelled: result.aborted === true },
  );
}

/** A lazy, private helper; no socket, fixed operation deadline, or automatic retry. */
export class SpaceNativeBridge extends EventEmitter implements SpaceNativeTransport {
  private child?: ChildProcessWithoutNullStreams;
  private ready?: Promise<void>;
  private exited?: Promise<void>;
  private closing?: Promise<void>;
  private failure?: Error;
  private nextId = 0;
  private catalogVersion = 0;
  private catalogSignature = '';
  private pending = new Map<
    number,
    { command: string; resolve(value: unknown): void; reject(error: Error): void }
  >();
  constructor(
    private executable: string,
    private root: string,
    private roots: () => { roots: unknown[]; protectedPaths: string[] },
  ) {
    super();
  }
  get active() {
    return !!this.child;
  }
  private start(): Promise<void> {
    if (this.ready) return this.ready;
    this.failure = undefined;
    let accept!: () => void, reject!: (error: Error) => void;
    const ready = new Promise<void>((resolve, fail) => {
      accept = resolve;
      reject = fail;
    });
    this.ready = ready;
    const child = spawn(this.executable, [this.root, String(process.pid)], {
      windowsHide: true,
      stdio: 'pipe',
    });
    this.child = child;
    const lines = createInterface({ input: child.stdout });
    let failure: Error | undefined;
    let exited!: Promise<void>;
    const detach = () => {
      if (this.child === child) this.child = undefined;
      if (this.ready === ready) this.ready = undefined;
      if (this.exited === exited) this.exited = undefined;
    };
    const terminate = () => {
      lines.close();
      try {
        child.stdin.end();
      } catch {
        /* Stdin may already be closed or broken. */
      }
      if (child.exitCode === null && !child.killed) {
        try {
          child.kill();
        } catch {
          /* Process already exited. */
        }
      }
    };
    const fail = (error: Error, tearDown = false) => {
      const current = this.child === child;
      if (!failure && current && !this.closing)
        logFailureDiagnostic('space', 'worker.connection', error, {
          worker: 'space',
          level: 'warn',
        });
      failure ??= error;
      if (current) {
        this.failure ??= error;
        for (const request of this.pending.values()) request.reject(error);
        this.pending.clear();
      }
      reject(error);
      if (tearDown) {
        detach();
        terminate();
      }
    };
    child.once('error', (error) => fail(error, true));
    child.stdin.on('error', (error) => fail(error, true));
    exited = new Promise((resolve, rejectExit) =>
      child.once('close', (code, signal) => {
        lines.close();
        const current = this.child === child;
        const clean = code === 0 && !failure;
        const error =
          failure ??
          Object.assign(Error('NATIVE_EXIT'), { code: 'NATIVE_EXIT', exitCode: code, signal });
        fail(error, false);
        detach();
        if (clean) resolve();
        else rejectExit(error);
        if (current) this.emit('closed', code);
      }),
    );
    this.exited = exited;
    // Keep the eventual exit rejection observed even while the page is still open.
    void exited.catch(() => {});
    observeNativeStderr(child.stderr, 'space', 'space');
    lines.on('line', (line) => {
      if (this.child !== child) return;
      let message: {
        id?: number;
        ok?: boolean;
        result?: unknown;
        code?: string;
        hresult?: number;
        type?: string;
        [key: string]: unknown;
      };
      try {
        message = JSON.parse(line);
      } catch {
        fail(Object.assign(Error('NATIVE_PROTOCOL'), { code: 'NATIVE_PROTOCOL' }), true);
        return;
      }
      if (message.type === 'ready') {
        accept();
        return;
      }
      if (message.type === 'failed') {
        fail(
          Object.assign(Error(message.code), {
            code: message.code,
            hresult: message.hresult,
            diagnostic: message.diagnostic,
          }),
          true,
        );
        return;
      }
      if (message.id === undefined) {
        if (message.type === 'diagnostic') this.emit('diagnostic', message);
        reportNativeResult(message.result, { worker: 'space', operation: message.type });
        this.emit('event', message);
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.ok) {
        reportNativeResult(message.result, {
          worker: 'space',
          operation: pending.command,
          rpcRequestId: message.id,
        });
        pending.resolve(message.result);
      } else {
        const error = Object.assign(Error(message.code ?? 'NATIVE_OPERATION'), {
          code: message.code,
          hresult: message.hresult,
          diagnostic: message.diagnostic,
        });
        logFailureDiagnostic('space', 'space.operation', error, {
          worker: 'space',
          operation: pending.command,
          rpcRequestId: message.id,
          level: [
            'INVALID_OPERATION',
            'INVALID_PATH',
            'INVALID_NAME',
            'ROOT_PROTECTED',
            'INVALID_OWNER',
            'BUSY',
            'STOPPING',
            'STALE',
            'READ_ONLY',
            'BOUNDARY',
            'DISCONNECTED',
          ].includes(message.code ?? '')
            ? 'debug'
            : 'error',
        });
        pending.reject(error);
      }
    });
    return this.ready;
  }
  async request<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    if (this.closing && command !== 'stop' && command !== 'cancel')
      throw Object.assign(Error('STOPPING'), { code: 'STOPPING' });
    await this.start();
    if (this.failure) throw this.failure;
    const child = this.child;
    if (!child || child.exitCode !== null)
      throw Object.assign(Error('NATIVE_EXIT'), { code: 'NATIVE_EXIT' });
    const id = ++this.nextId;
    const roots = this.roots();
    const signature = JSON.stringify(roots);
    if (signature !== this.catalogSignature) {
      this.catalogSignature = signature;
      this.catalogVersion++;
    }
    const catalog = { ...roots, version: this.catalogVersion };
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { command, resolve: (value) => resolve(value as T), reject });
      child.stdin.write(JSON.stringify({ ...args, catalog, id, command }) + '\n', (error) => {
        if (error) {
          this.pending.delete(id);
          reject(error);
        }
      });
    });
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      if (!this.child) return;
      const child = this.child;
      const exited = this.exited;
      let failure: unknown;
      try {
        if (!this.failure) await this.request('stop');
      } catch (error) {
        failure = error;
      } finally {
        try {
          child.stdin.end();
        } catch {
          /* Ignore broken stdin during close. */
        }
      }
      await exited;
      if (failure) throw failure;
    })();
    return this.closing;
  }
}
