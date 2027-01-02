import type { BrowserWindow } from 'electron';
import type { DockApi } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import type { InputCaptureManager } from '../../platform/windows/input/gestures';

/** Reuse the input worker that owns the hooks. A send-key field reads DOM events instead. */
export class WindowsKeyRecording {
  readonly providerId = 'windows-desktop';
  domActive = false;

  constructor(
    private readonly input: () => InputCaptureManager | undefined,
    private readonly syncBindings: () => Promise<unknown>,
  ) {}

  get active() {
    return this.domActive || !!this.input()?.recordingActive;
  }

  async capture(
    request: Parameters<DockApi['setShortcutCapture']>[0],
    window: BrowserWindow | null,
  ) {
    const input = this.input();
    let handle = '';
    if (request.active) {
      if (!window || window.isDestroyed() || !window.isFocused())
        throw Error(hostText('services.index.foregroundRecording'));
      handle = window.getNativeWindowHandle().readBigUInt64LE().toString();
    }
    if (!input) {
      if (request.active) throw Error(hostText('services.index.inputNotReady'));
      return;
    }
    await input.record(request, handle);
    await this.syncBindings();
  }

  async setDomRecording(active: boolean) {
    this.domActive = active;
    await this.syncBindings();
  }

  async end() {
    if (!this.active) return;
    this.domActive = false;
    const input = this.input();
    if (input?.recordingActive) await input.endRecording();
    await this.syncBindings();
  }
}
