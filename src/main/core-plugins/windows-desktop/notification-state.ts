import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { JsonLinePeer } from '../../core/extensions/rpc';
import { logFailureDiagnostic, observeNativeStderr } from '../../core/logging/failure-diagnostics';
/** Lazy, hook-free query worker. It owns no notification content or lifetime. */
export class WindowsNotificationState {
  private child?: ChildProcessWithoutNullStreams;
  private peer?: JsonLinePeer;
  constructor(private executable: string) {}
  async accepts() {
    if (!this.peer || this.peer.closed) {
      this.close();
      const child = spawn(this.executable, ['--notification-state'], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const peer = new JsonLinePeer(child.stdout, child.stdin, async () => {
        throw Error('Unexpected notification event');
      });
      this.child = child;
      this.peer = peer;
      observeNativeStderr(child.stderr, 'notifications', 'notifications');
      const lost = (cause: unknown) => {
        if (this.child !== child) return;
        logFailureDiagnostic('notifications', 'worker.connection', cause, {
          worker: 'notifications',
          level: 'warn',
        });
        this.child = undefined;
        peer.close(cause);
      };
      child.on('error', lost);
      child.on('exit', (exitCode, signal) => lost({ code: 'NATIVE_EXIT', exitCode, signal }));
    }
    try {
      const value = await this.peer.request<{ accepts?: unknown; hresult?: unknown }>(
        'notifications.state',
        {},
        2000,
      );
      if (typeof value?.accepts !== 'boolean') throw Error('Invalid notification state');
      if (typeof value.hresult === 'number' && value.hresult < 0)
        throw Object.assign(Error('NOTIFICATION_QUERY_FAILED'), {
          code: 'NOTIFICATION_QUERY_FAILED',
          hresult: value.hresult,
        });
      return value.accepts;
    } catch (error) {
      logFailureDiagnostic('notifications', 'notifications.query', error, {
        worker: 'notifications',
      });
      throw error;
    }
  }
  close() {
    const child = this.child;
    this.child = undefined;
    this.peer?.close();
    child?.kill();
    this.peer = undefined;
  }
}
