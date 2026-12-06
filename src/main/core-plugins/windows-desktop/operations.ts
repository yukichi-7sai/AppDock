import { win32 } from 'node:path';
import type { HostSettings } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import type { DesktopAction } from '../../../shared/core-plugins/windows-desktop';
import { isPlatformCommand, type PlatformCommandId } from '../../../shared/platform-commands';
import { AutomationError } from '../../core/appdock-api';
import type { InputInvocation } from '../../core/command-contexts';
import type { ExecutionPermission } from '../../core/execution-permissions';
import { WindowsNotificationState } from './notification-state';
import { WindowsKeyRecording } from './key-recording';
import { WindowsInputPalette } from './input-palette';
import { readInstalledFonts } from './installed-fonts';
import type { InputCaptureManager } from '../../core/gestures';

const windowsKeys: Record<PlatformCommandId, string> = {
  'appdock.edit.copy': 'Ctrl+C',
  'appdock.edit.cut': 'Ctrl+X',
  'appdock.edit.paste': 'Ctrl+V',
  'appdock.edit.select-all': 'Ctrl+A',
  'appdock.edit.undo': 'Ctrl+Z',
  'appdock.tab.close': 'Ctrl+F4',
  'appdock.tab.previous': 'Ctrl+Shift+Tab',
  'appdock.tab.next': 'Ctrl+Tab',
};

export interface DesktopServices {
  inputCapture(): InputCaptureManager | undefined;
  syncHotKeys(): Promise<unknown>;
  nativeHostDirectory: string;
  send(
    method: string,
    params: Record<string, unknown>,
    invocation?: InputInvocation,
  ): Promise<unknown>;
  launch(
    config: Record<string, unknown>,
    invocation: InputInvocation,
    authorized: () => boolean,
  ): Promise<unknown>;
  allowed(permission: ExecutionPermission, invocation: InputInvocation): boolean;
  settings(): HostSettings;
  toggleAutoLock(): void;
  idleSeconds(): number;
  failed(operation: string, error: unknown): void;
}

/** Only the enabled idle lock needs polling. Display reservations are independent one-shot timers. */
export class WindowsDesktopOperations {
  private display?: ReturnType<typeof setTimeout>;
  private idle?: ReturnType<typeof setInterval>;
  private idleMinutes = 0;
  private started = 0;
  private lockRequested = false;
  private readonly lifetime = new AbortController();
  private readonly adapterExecutable: string;
  private installedFonts?: ReturnType<typeof readInstalledFonts>;
  readonly notificationState: WindowsNotificationState;
  readonly keyRecording: WindowsKeyRecording;
  readonly inputPalette: WindowsInputPalette;
  constructor(private readonly services: DesktopServices) {
    this.inputPalette = new WindowsInputPalette(services.inputCapture);
    this.keyRecording = new WindowsKeyRecording(services.inputCapture, services.syncHotKeys);
    this.adapterExecutable = win32.join(
      services.nativeHostDirectory,
      'windows-adapter',
      'AppDock.WindowsAdapter.exe',
    );
    this.notificationState = new WindowsNotificationState(this.adapterExecutable);
  }

  listFonts() {
    return (this.installedFonts ??= readInstalledFonts(this.adapterExecutable, this.lifetime.signal)
      .catch((error: unknown) => {
        if (!this.lifetime.signal.aborted) this.services.failed('fonts.list', error);
        throw Error(hostText('appearance.fonts.loadFailed'));
      })
      .finally(() => {
        this.installedFonts = undefined;
      }));
  }

  configure() {
    const settings = this.services.settings();
    const minutes = settings.desktopAutoLockEnabled ? settings.desktopAutoLockMinutes : 0;
    if (minutes === this.idleMinutes || this.lifetime.signal.aborted) return;
    clearInterval(this.idle);
    this.idleMinutes = minutes;
    this.started = performance.now();
    this.lockRequested = false;
    if (minutes) this.idle = setInterval(() => this.checkIdle(), 1000);
  }

  private scheduled(method: string) {
    void this.services
      .send(method, {}, { signal: this.lifetime.signal })
      .catch((error: unknown) => {
        if (!this.lifetime.signal.aborted) this.services.failed(method, error);
      });
  }
  private checkIdle() {
    let seconds: number;
    try {
      seconds = this.services.idleSeconds();
    } catch (error) {
      this.services.failed('desktop.idle', error);
      return;
    }
    if (seconds < this.idleMinutes * 60) {
      this.lockRequested = false;
      return;
    }
    if (this.lockRequested || performance.now() - this.started < this.idleMinutes * 60_000) return;
    this.lockRequested = true;
    this.scheduled('desktop.lock');
  }

  execute(action: DesktopAction | PlatformCommandId, invocation: InputInvocation = {}) {
    const allow = (permission: ExecutionPermission) =>
      this.services.allowed(permission, invocation);
    invocation.signal?.throwIfAborted();
    const config = fixedLaunch(action);
    if (config) return this.services.launch(config, invocation, () => allow('runProcesses'));
    if (!allow('sendInput'))
      throw new AutomationError('API_DISABLED', hostText('services.index.inputPermission'));
    if (isPlatformCommand(action))
      return this.services.send('input.sendKeys', { keys: windowsKeys[action] }, invocation);
    switch (action) {
      case 'display-off':
      case 'cancel-display-off':
        clearTimeout(this.display);
        if (action === 'display-off')
          this.display = setTimeout(
            () => this.scheduled('desktop.displayOff'),
            this.services.settings().desktopDisplayOffSeconds * 1000,
          );
        return;
      case 'toggle-auto-lock':
        return this.services.toggleAutoLock();
      case 'rdp-minimize':
      case 'rdp-restore':
      case 'rdp-toggle':
        return this.services.send(
          'desktop.processWindow',
          { config: { processName: 'mstsc', action: action.slice(4) } },
          invocation,
        );
      case 'open-folder':
        return this.services.send('desktop.openFolder', {}, invocation);
      case 'lock-windows':
        return this.services.send('desktop.lock', {}, invocation);
      default:
        return this.services.send('desktop.window', { action }, invocation);
    }
  }

  close() {
    this.lifetime.abort();
    clearTimeout(this.display);
    clearInterval(this.idle);
  }
}

function fixedLaunch(action: DesktopAction | PlatformCommandId): Record<string, unknown> | undefined {
  switch (action) {
    case 'launch-terminal':
      return { mode: 'powershell', script: "Start-Process -FilePath 'wt.exe' -ErrorAction Stop" };
    case 'show-shutdown-dialog':
      return {
        mode: 'powershell',
        script: '(New-Object -ComObject Shell.Application).ShutdownWindows()',
      };
    case 'shutdown-windows':
    case 'restart-windows':
    case 'sign-out-windows':
      return {
        mode: 'executable',
        executable: win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'shutdown.exe'),
        arguments:
          action === 'sign-out-windows'
            ? ['/l']
            : [action === 'shutdown-windows' ? '/s' : '/r', '/t', '0'],
      };
  }
}
