import { screen, shell, type BrowserWindow, type Point } from 'electron';
import { hostText } from '../../../shared/i18n';
import type { InputCaptureManager } from '../../platform/windows/input/gestures';
import type {
  InputPaletteEvents,
  InputPalettePlatform,
  PaletteContent,
  PaletteHistory,
  PasteResult,
} from '../../core/workspace/input-palette-platform';

export class WindowsInputPalette implements InputPalettePlatform {
  constructor(private readonly input: () => InputCaptureManager | undefined) {}

  private get captureHost() {
    const capture = this.input();
    if (!capture) throw Error(hostText('services.index.inputNotReady'));
    return capture;
  }

  subscribe(events: InputPaletteEvents) {
    const capture = this.captureHost;
    capture.inputPalette = events;
    return () => {
      if (capture.inputPalette === events) capture.inputPalette = undefined;
    };
  }

  private async paletteRequest<T>(method: string, params: Record<string, unknown>) {
    return this.captureHost.paletteRequest<T>(method, params);
  }

  async capture(session: string, expected?: string) {
    const target = await this.paletteRequest<(Point & { window: string }) | null>(
      'capture',
      { session, window: expected ?? '0' },
    );
    return target && { window: target.window, anchor: screen.screenToDipPoint(target) };
  }

  history(session: string) {
    return this.paletteRequest<PaletteHistory | null>('history', { session });
  }

  setPopup(session: string, popup: BrowserWindow, count: number, horizontal: boolean) {
    return this.paletteRequest<boolean>('show', {
      session,
      popup: popup.getNativeWindowHandle().readBigUInt64LE().toString(),
      count,
      horizontal,
    });
  }

  confirm(session: string) {
    return this.paletteRequest<boolean>('confirm', { session });
  }

  async paste(session: string, content: PaletteContent, current: () => boolean): Promise<PasteResult> {
    if ('text' in content) {
      const { text } = content;
      if (!text) return 'cancelled';
      // Bound each native RPC frame, preserving surrogate pairs. Commit a single clipboard item.
      for (let start = 0; start < text.length;) {
        if (!current()) return 'cancelled';
        let end = Math.min(text.length, start + 65536);
        if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
        if (!(await this.paletteRequest<boolean>('append', { session, text: text.slice(start, end) })))
          return 'cancelled';
        start = end;
      }
    }
    if (!current()) return 'cancelled';
    return this.paletteRequest<PasteResult>('paste', {
      session,
      ...('item' in content ? { item: content.item } : { history: content.includeHistory }),
    });
  }

  close(session: string) {
    return this.paletteRequest('close', { session });
  }

  openClipboardSettings() {
    return shell.openExternal('ms-settings:clipboard');
  }
}
