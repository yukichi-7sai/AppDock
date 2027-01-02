import type { BrowserWindow } from 'electron';

/** Tracks native body dialogs so host chrome actions respect modal input blocking. */
export class HostModalLayer {
  private state: 'none' | 'open' | 'confirm' = 'none';
  private native = new Set<symbol>();
  private enabledBeforeNative = true;
  constructor(
    private window: BrowserWindow,
    private changed?: () => void,
  ) {
    const reset = () => this.setState('none');
    window.webContents.on('did-start-loading', reset);
    window.webContents.on('render-process-gone', reset);
    window.once('closed', () => {
      const blocked = this.native.size > 0;
      this.native.clear();
      reset();
      if (blocked) this.changed?.();
    });
  }
  get isActive() {
    return this.state !== 'none' || this.native.size > 0;
  }
  get isNativeActive() {
    return this.native.size > 0;
  }
  /** Native file dialogs own input until their operation settles, including reloads. */
  acquireNative() {
    const token = Symbol();
    if (!this.native.size && !this.window.isDestroyed()) {
      this.enabledBeforeNative = this.window.isEnabled();
      this.window.setEnabled(false);
    }
    this.native.add(token);
    this.changed?.();
    return () => {
      if (!this.native.delete(token)) return;
      if (!this.native.size && !this.window.isDestroyed() && this.enabledBeforeNative)
        this.window.setEnabled(true);
      this.changed?.();
    };
  }
  get hasConfirm() {
    return this.state === 'confirm';
  }
  setState(state: 'none' | 'open' | 'confirm') {
    if (this.state === state) return;
    this.state = state;
    this.changed?.();
  }
}
