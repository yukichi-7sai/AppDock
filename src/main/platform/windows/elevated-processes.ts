import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { hostText } from '../../../shared/i18n';
import { windowsOperationTimeoutMs, type WindowsLaunch } from './launch';
import { logFailureDiagnostic, observeNativeStderr } from '../../core/logging/failure-diagnostics';
import { hostStartupTiming } from '../../core/logging/host-startup-timing';

interface BrokerReply {
  started?: boolean;
  ready?: boolean;
  elevated?: boolean;
  diagnostic?: unknown;
  code?: unknown;
}

/** One scheduled broker per host lifetime. Worker proxies retain the existing RPC streams. */
export class ElevatedProcesses {
  private readonly pipe = `appdock-operations-${process.pid}-${randomUUID()}`;
  private starting?: Promise<void>;
  private watcher?: ChildProcessWithoutNullStreams;
  private closed = false;
  constructor(
    private launch: WindowsLaunch,
    readonly requested: boolean,
    private readonly stopped?: (error: Error) => void,
  ) {
    launch.state.operationsRequested = requested;
  }
  private helper(args: string[]) {
    return spawn(this.launch.operationsExecutable, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
  private proxy(kind: string, folder?: string, language?: string) {
    return this.helper([
      '--proxy',
      String(process.pid),
      this.pipe,
      Buffer.from(JSON.stringify({ kind, folder, language })).toString('base64'),
    ]);
  }
  async start() {
    if (!this.requested || this.closed) return;
    this.starting ??= (async () => {
      try {
        let watch: ReturnType<ElevatedProcesses['watchOperations']> | undefined;
        await hostStartupTiming.phaseAsync('elevatedLaunch', async () => {
          const args = this.launch.operationsStartArguments(process.pid, this.pipe, true);
          if (!args) {
            await this.launch.startOperations(process.pid, this.pipe);
            return;
          }
          watch = this.watchOperations(args);
          const result = await watch.read(windowsOperationTimeoutMs);
          if (result.started !== true)
            throw Object.assign(Error('invalid task acknowledgement'), {
              code: 'BROKER_START_ACK_FAILED',
            });
        });
        if (this.closed) return;
        await hostStartupTiming.phaseAsync('elevatedReady', async () => {
          watch ??= this.watchOperations();
          const result = await watch.read();
          if (result.ready !== true || result.elevated !== true)
            throw Object.assign(Error('invalid broker acknowledgement'), {
              code: 'BROKER_ACK_FAILED',
              diagnostic: result.diagnostic ?? { hresult: result.code },
            });
          watch.checkConnected();
          if (!this.closed) this.launch.state.operationsRunning = true;
        });
      } catch (error) {
        this.watcher?.kill();
        if (this.closed) return;
        logFailureDiagnostic('launch', 'elevation.start', error, { worker: 'elevation' });
        this.launch.state.operationsRunning = false;
        this.launch.state.error = hostText('launch.errors.operationsUnavailable');
        throw Error(this.launch.state.error);
      }
    })();
    return this.starting;
  }
  private watchOperations(args?: string[]) {
    const probe = (this.watcher = args ? this.helper(args) : this.proxy('watch'));
    const lines = createInterface({ input: probe.stdout, crlfDelay: Infinity });
    const replies = lines[Symbol.asyncIterator]();
    let diagnostic: unknown;
    let disconnected: Error | undefined;
    observeNativeStderr(probe.stderr, 'launch', 'elevation', (cause) => {
      diagnostic = cause;
    });
    const closed = new Promise<never>((_, reject) => {
      const fail = (error: Error) => {
        if (disconnected) return;
        disconnected = error;
        reject(error);
        if (!this.closed && this.launch.state.operationsRunning) {
          logFailureDiagnostic('launch', 'elevation.disconnected', error, {
            worker: 'elevation',
            level: 'warn',
          });
          this.launch.state.operationsRunning = false;
          this.launch.state.error = hostText('launch.errors.operationsUnavailable');
          this.stopped?.(Error(this.launch.state.error));
        }
      };
      probe.once('error', (error) => {
        fail(error);
        lines.close();
      });
      // The final native diagnostic is available after stderr closes.
      probe.once('close', (exitCode, signal) =>
        fail(
          Object.assign(Error('broker unavailable'), {
            code: 'NATIVE_EXIT',
            exitCode,
            signal,
            diagnostic,
          }),
        ),
      );
    });
    void closed.catch(() => {});
    return {
      checkConnected() {
        if (disconnected) throw disconnected;
      },
      async read(timeout?: number): Promise<BrokerReply> {
        let timer: NodeJS.Timeout | undefined;
        try {
          // A task acknowledgement received before EOF still belongs to the launch phase.
          const reply = replies.next();
          const response = timeout
            ? await Promise.race([
                reply,
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => {
                    reject(
                      Object.assign(Error('task acknowledgement timed out'), { code: 'ETIMEDOUT' }),
                    );
                  }, timeout).unref();
                }),
              ])
            : await reply;
          if (response.done) return await closed;
          return JSON.parse(response.value) as BrokerReply;
        } finally {
          clearTimeout(timer);
        }
      },
    };
  }
  spawn(
    kind: 'input' | 'input-send' | 'applet',
    folder?: string,
    language?: string,
  ): ChildProcessWithoutNullStreams {
    if (this.closed || !this.launch.state.operationsRunning)
      throw Error(hostText('launch.errors.operationsUnavailable'));
    return this.proxy(kind, folder, language);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.launch.state.operationsRunning) {
      const stop = this.proxy('stop');
      stop.stdout.resume();
      stop.stderr.resume();
      stop.on('error', () => {});
    }
    this.watcher?.kill();
    this.launch.state.operationsRunning = false;
  }
}
