import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { ExtensionManifest } from '../../../shared/contracts';
import { settingImageReference } from '../../../shared/setting-assets';
import type { ImagePickResult, RegisteredImageRef } from '../../../shared/registered-images';
import { SettingAssetFiles } from './setting-asset-files';
import type { SettingAssetPicker } from './setting-asset-picker';
import { decodeRegisteredImageFile } from '../media/image-file-decoder';
import { ownsImage } from '../media/image-ownership';
import { imageDirectory } from '../extensions/applet-image-cache';
import { fileHash, sameFileHash } from '../storage/file-content';
import { hostText } from '../../../shared/i18n';

/** All durable image consumers use retained files; the library is not a dependency. */
export class SettingImageAssets {
  readonly images: SettingAssetFiles;
  private generated = new Map<string, Set<string>>();
  private icons = new Map<string, Promise<string>>();
  constructor(
    assetsRoot: string,
    private picker: SettingAssetPicker,
  ) {
    this.images = new SettingAssetFiles(assetsRoot, 'image', (file, name, active) =>
      decodeRegisteredImageFile(file, 64, name, active),
    );
  }
  async pick(_current: unknown = null, alive = () => true): Promise<ImagePickResult> {
    const selected = await this.picker.pick(this.images, alive);
    return selected
      ? { cancelled: false, image: selected.ref, name: selected.name }
      : { cancelled: true };
  }
  async preview(ref: unknown, shape = 'square') {
    const saved = await this.images.readFile(ref);
    const decoded = await decodeRegisteredImageFile(
      saved.file,
      64,
      saved.ref.file,
      undefined,
      saved.hash,
    );
    return shape === 'circle' ? decoded.circle : decoded.thumbnail;
  }
  asset(ref: unknown, shape = 'square') {
    if (!settingImageReference(ref)) return undefined;
    const key = ref.file + ':' + shape;
    return {
      key,
      monochrome: /\.svg$/i.test(ref.file),
      load: () => {
        let pending = this.icons.get(key);
        if (!pending) {
          pending = this.preview(ref, shape).catch((error) => {
            this.icons.delete(key);
            throw error;
          });
          this.icons.set(key, pending);
        }
        return pending;
      },
    };
  }
  async copyToCache(
    manifest: ExtensionManifest,
    values: Record<string, unknown>,
    ref: unknown,
    dataRoot: string,
    variant: unknown = 'original',
    generation = '',
  ) {
    if (
      !settingImageReference(ref) ||
      !ownsImage(manifest, values, ref) ||
      !['original', 'thumbnail'].includes(String(variant))
    )
      throw Error(hostText('services.settingAssets.ownImageOnly'));
    const saved = await this.images.readFile(ref);
    const directory = imageDirectory(dataRoot, manifest.id);
    if ((await fs.realpath(directory)).toLowerCase() !== path.resolve(directory).toLowerCase())
      throw Error(hostText('services.settingAssets.redirectedCache'));
    const output =
      variant === 'thumbnail'
        ? Buffer.from((await this.preview(ref)).split(',')[1], 'base64')
        : undefined;
    const hash = output ? createHash('sha256').update(output).digest('hex') : saved.hash;
    const owner = manifest.id + ':' + generation;
    const prefix = createHash('sha256').update(owner).digest('hex').slice(0, 16);
    const file = path.join(
      directory,
      'registered-' +
        prefix +
        '-' +
        hash +
        (variant === 'thumbnail' ? '.png' : path.extname(ref.file)),
    );
    const temp = path.join(directory, '.' + randomUUID() + '.tmp');
    try {
      if (output) await fs.writeFile(temp, output, { flag: 'wx' });
      else await fs.copyFile(saved.file, temp, fs.constants.COPYFILE_EXCL);
      if ((await fileHash(temp)) !== hash || !(await sameFileHash(saved.file, saved.hash)))
        throw Error(hostText('services.registeredImages.changed'));
      try {
        await fs.link(temp, file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await sameFileHash(file, hash)))
          throw error;
      }
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
    const files = this.generated.get(owner) ?? new Set<string>();
    files.add(file);
    this.generated.set(owner, files);
    return file;
  }
  async release(owner: string) {
    const files = this.generated.get(owner);
    this.generated.delete(owner);
    for (const file of files ?? []) await fs.unlink(file).catch(() => {});
  }
  reconcile(active: Set<string>) {
    for (const owner of this.generated.keys()) if (!active.has(owner)) void this.release(owner);
  }
  close() {
    this.picker.cancel();
    this.images.stop();
    this.icons.clear();
    this.reconcile(new Set());
  }
}
