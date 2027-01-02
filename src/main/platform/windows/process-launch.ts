import { hostText } from '../../../shared/i18n';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { JsonLinePeer } from '../../core/extensions/rpc';
import { parseProcessLaunch } from '../../../shared/process-launch';
import type { InputInvocation } from '../../core/commands/command-contexts';
import { logFailureDiagnostic, observeNativeStderr } from '../../core/logging/failure-diagnostics';

export class ProcessLaunchError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
const fail = (code: string, message: string): never => {
  throw new ProcessLaunchError(code, message);
};
function quote(value: string) {
  return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}
export function processLaunchSpec(
  raw: unknown,
  appDirectory: string,
  systemRoot = process.env.SystemRoot,
) {
  const config = parseProcessLaunch(raw);
  if (
    config.mode !== 'executable' &&
    (!systemRoot || !path.win32.isAbsolute(systemRoot) || /[\x00-\x1f]/.test(systemRoot))
  )
    return fail('CONFIGURATION_REQUIRED', hostText('services.processLaunch.windowsEnvironment'));
  const file =
    config.mode === 'executable'
      ? config.executable
      : path.win32.join(
          systemRoot!,
          'System32',
          ...(config.mode === 'cmd'
            ? ['cmd.exe']
            : ['WindowsPowerShell', 'v1.0', 'powershell.exe']),
        );
  const args =
    config.mode === 'executable'
      ? config.arguments
      : config.mode === 'cmd'
        ? ['/d', '/s', '/c', '"' + config.command + '"']
        : [
            '-NoProfile',
            '-NonInteractive',
            '-EncodedCommand',
            Buffer.from(config.script, 'utf16le').toString('base64'),
          ];
  const cwd =
    config.workingDirectory ||
    (config.mode === 'executable' ? path.win32.dirname(file) : appDirectory);
  const length =
    quote(file).length +
    1 +
    args.map(config.mode === 'cmd' ? (value) => value : quote).join(' ').length;
  if (length >= 32767 || (config.mode === 'cmd' && length > 8191))
    return fail('INVALID_ARGUMENT', hostText('services.processLaunch.commandLength'));
  return { file, args, cwd, showConsole: config.showConsole, verbatim: config.mode === 'cmd' };
}
export class ProcessLaunchService {
  private closed = false;
  private child?: ChildProcessWithoutNullStreams;
  private peer?: JsonLinePeer;
  constructor(
    private appDirectory: string,
    private executable = path.resolve('.artifacts/dotnet-host/process/AppDock.ProcessHost.exe'),
    private platform: NodeJS.Platform = process.platform,
  ) {}
  private async worker() {
    let cleanup: ((cause: unknown) => void) | undefined;
    if (!this.peer || this.peer.closed) {
      const child = spawn(this.executable, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const peer = new JsonLinePeer(
        child.stdout,
        child.stdin,
        async () => {
          throw Error('Unknown process event');
        },
        5000,
      );
      this.child = child;
      this.peer = peer;
      observeNativeStderr(child.stderr, 'process', 'process');
      let cleaned = false;
      const closed = (cause: unknown) => {
        if (cleaned) return;
        cleaned = true;
        const current = this.child === child || this.peer === peer;
        if (current && !this.closed)
          logFailureDiagnostic('process', 'worker.connection', cause, {
            worker: 'process',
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
      cleanup = closed;
      child.once('error', closed);
      child.once('exit', (exitCode, signal) => closed({ code: 'NATIVE_EXIT', exitCode, signal }));
      peer.once('closed', () => closed({ code: 'RPC_CLOSED' }));
    }
    const peer = this.peer!;
    try {
      await peer.request('processes.ready');
      return peer;
    } catch (error) {
      if (this.peer === peer) {
        if (cleanup) cleanup(error);
        else peer.close(error);
      }
      throw error;
    }
  }
  async start(raw: unknown, context: InputInvocation = {}, authorized: () => boolean = () => true) {
    if (this.platform !== 'win32') return fail('UNAVAILABLE', hostText('corePlugins.unavailable'));
    let spec: ReturnType<typeof processLaunchSpec>;
    try {
      spec = processLaunchSpec(raw, this.appDirectory);
    } catch (error) {
      if (error instanceof ProcessLaunchError) throw error;
      return fail('INVALID_ARGUMENT', hostText('services.processLaunch.invalidRequest'));
    }
    const check = () => {
      if (this.closed) return fail('NOT_READY', hostText('services.processLaunch.closed'));
      if (context.signal?.aborted)
        return fail('CANCELLED', hostText('services.processLaunch.cancelled'));
      if (!authorized()) return fail('API_DISABLED', hostText('services.processLaunch.permission'));
    };
    check();
    let peer: JsonLinePeer;
    try {
      const [ready, file, cwd] = await Promise.all([
        this.worker(),
        fs.stat(spec.file),
        fs.stat(spec.cwd),
      ]);
      peer = ready;
      if (!file.isFile() || !cwd.isDirectory())
        return fail('INVALID_ARGUMENT', hostText('services.processLaunch.invalidPaths'));
    } catch (error) {
      check();
      if (error instanceof ProcessLaunchError) throw error;
      logFailureDiagnostic('process', 'process.prepare', error, { worker: 'process' });
      return fail('PROCESS_START_FAILED', hostText('services.processLaunch.environment'));
    }
    check();
    let result: { ok: boolean; processId?: number; diagnostic?: unknown };
    try {
      result = await peer.request('processes.start', spec);
    } catch (error) {
      logFailureDiagnostic('process', 'process.start', error, { worker: 'process' });
      return fail('OUTCOME_UNKNOWN', hostText('services.processLaunch.launchUnconfirmed'));
    }
    if (!result?.ok) {
      logFailureDiagnostic('process', 'process.start', result, { worker: 'process' });
      return fail('PROCESS_START_FAILED', hostText('services.processLaunch.launchFailed'));
    }
    return { completion: 'processStarted' as const, effectVerified: false as const };
  }
  close() {
    this.closed = true;
    this.peer?.close();
    this.child?.kill();
    this.peer = undefined;
    this.child = undefined;
  }
}
