import { settingSoundReference } from '../../../shared/setting-assets';
import { SettingAssetFiles } from './setting-asset-files';
import type { SettingAssetPicker } from './setting-asset-picker';
import { inspectSoundFile } from '../media/sound-file';
import { AudioPreview } from '../media/audio-preview';
import { hostText } from '../../../shared/i18n';

export interface SettingSoundSelection {
  file: string;
  name: string;
}
export interface SettingSoundAccess {
  pick(current?: string, alive?: () => boolean): Promise<SettingSoundSelection | null>;
  pickFile(alive?: () => boolean): Promise<string | null>;
  resolve(file: string): Promise<string>;
}
export class SettingSoundAssets implements SettingSoundAccess {
  readonly files: SettingAssetFiles;
  readonly preview: AudioPreview;
  constructor(
    assetsRoot: string,
    private picker: SettingAssetPicker,
    changed: () => void,
    failed: () => void,
  ) {
    this.files = new SettingAssetFiles(assetsRoot, 'sound', async (file, name) => ({
      width: 0,
      height: 0,
      durationMs: await inspectSoundFile(file, name),
    }));
    this.preview = new AudioPreview(this.files, changed, failed);
  }
  async pick(_current = '', alive = () => true) {
    const selected = await this.picker.pick(this.files, alive);
    return selected ? { file: '@library/' + selected.ref.file, name: selected.name } : null;
  }
  async pickFile(alive = () => true) {
    const selected = await this.pick('', alive);
    return selected && alive() ? this.resolve(selected.file) : null;
  }
  async read(file: string) {
    if (!settingSoundReference(file)) throw Error(hostText('audio.invalidFile'));
    return this.files.readFile({ file: file.slice('@library/'.length) });
  }
  async resolve(file: string) {
    return (await this.read(file)).file;
  }
  close() {
    this.picker.cancel();
    this.preview.stop();
    this.files.stop();
  }
}
