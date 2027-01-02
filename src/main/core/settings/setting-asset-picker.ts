import { dialog, type BrowserWindow } from 'electron';
import { audioExtensions } from '../../../shared/audio-formats';
import { hostText } from '../../../shared/i18n';
import type { SettingAssetFiles } from './setting-asset-files';

/** Native selection is an input to the asset store, not a catalogue import. */
export class SettingAssetPicker {
  private busy = false;
  private epoch = 0;
  constructor(
    private options: {
      window(): BrowserWindow | null;
      writable(): void;
      show?(): Promise<unknown>;
      select?(media: 'image' | 'sound', parent: BrowserWindow): Promise<string | null>;
    },
  ) {}
  cancel() {
    this.epoch++;
  }
  async pick(files: SettingAssetFiles, alive = () => true) {
    if (this.busy) throw Error(hostText('assets.pickerOpen'));
    const parent = this.options.window();
    if (!parent || parent.isDestroyed()) throw Error(hostText('assets.unavailable'));
    this.options.writable();
    const epoch = this.epoch;
    const live = () => epoch === this.epoch && !parent.isDestroyed() && alive();
    if (!live()) return null;
    this.busy = true;
    try {
      if (!parent.isVisible?.()) await this.options.show?.();
      if (!live()) return null;
      const source = this.options.select
        ? await this.options.select(files.media, parent)
        : await (async () => {
            const result = await dialog.showOpenDialog(parent, {
              title: hostText(
                files.media === 'image'
                  ? 'settings.registeredImagePicker.chooseImage'
                  : 'audio.files',
              ),
              properties: ['openFile'],
              filters: [
                {
                  name: hostText(
                    files.media === 'image'
                      ? 'settings.registeredImagePicker.image'
                      : 'audio.files',
                  ),
                  extensions:
                    files.media === 'image'
                      ? ['png', 'jpg', 'jpeg', 'webp', 'svg']
                      : audioExtensions,
                },
              ],
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          })();
      if (!source || !live()) return null;
      const selected = await files.importFile(source, this.options.writable, live);
      return live() ? selected : null;
    } finally {
      this.busy = false;
    }
  }
}
