import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  settingAssetFile,
  type SettingAssetMedia,
  type SettingAssetRef,
} from '../../../shared/setting-assets';
import { fileHash, sameFileHash } from '../storage/file-content';
import { safeDirectoryAsync } from '../storage/asset-directories';
import { AssetReadCancelled, AssetReadConflict } from '../storage/asset-read-errors';
import { hostText } from '../../../shared/i18n';

export interface SettingAssetMetadata {
  width: number;
  height: number;
  durationMs?: number;
}
export type SettingAssetValidator = (
  file: string,
  name: string,
  active: () => boolean,
) => Promise<SettingAssetMetadata>;

/** Immutable setting-owned files. No catalogue, external root or group is consulted. */
export class SettingAssetFiles {
  readonly directory: string;
  private metadata = new Map<string, SettingAssetMetadata>();
  private listeners = new Set<() => void>();
  private stopped = false;
  private known = new Set<string>();
  constructor(
    assetsRoot: string,
    readonly media: SettingAssetMedia,
    private validate: SettingAssetValidator,
  ) {
    this.directory = path.join(
      assetsRoot,
      media === 'image' ? 'assigned-images' : 'assigned-sounds',
    );
  }
  reference(value: unknown): value is SettingAssetRef {
    return (
      !!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 1 &&
      settingAssetFile((value as SettingAssetRef).file, this.media)
    );
  }
  file(name: string) {
    if (!settingAssetFile(name, this.media))
      throw Error(hostText('services.registeredImages.invalidReference'));
    return path.join(this.directory, name.slice('@assigned/'.length));
  }
  onChanged(callback: () => void) {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }
  private check(active: () => boolean) {
    if (this.stopped || !active())
      throw new AssetReadCancelled(hostText('services.registeredImages.changed'));
  }
  private async signature(file: string) {
    const stat = await fs.lstat(file);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      !stat.size ||
      (await fs.realpath(file)).toLowerCase() !== path.resolve(file).toLowerCase()
    )
      throw Error(hostText('services.registeredImages.unsafeFile'));
    return { key: [stat.size, stat.mtimeMs, stat.ctimeMs].join(':'), bytes: stat.size };
  }
  async importFile(source: string, writable: () => void, active = () => true) {
    this.check(active);
    writable();
    // Resolve only the path explicitly chosen by the user, never a renderer-supplied path.
    const actual = await fs.realpath(source);
    const before = await this.signature(actual);
    const name = path.basename(source);
    const extension = path.extname(name).toLowerCase();
    if (!settingAssetFile('@assigned/' + '0'.repeat(64) + extension, this.media))
      throw Error(hostText('services.registeredImages.invalidReference'));
    const hash = await fileHash(actual, active);
    this.check(active);
    await safeDirectoryAsync(this.directory, '', true);
    const temp = path.join(this.directory, '.' + randomUUID() + '.tmp');
    try {
      await fs.copyFile(actual, temp, fs.constants.COPYFILE_EXCL);
      this.check(active);
      if (
        !(await sameFileHash(temp, hash)) ||
        !(await sameFileHash(actual, hash)) ||
        (await this.signature(actual)).key !== before.key
      )
        throw new AssetReadConflict(hostText('services.registeredImages.changed'));
      // Validate the private copy so replacement of the source cannot change verified bytes.
      const metadata = await this.validate(temp, name, () => !this.stopped && active());
      this.check(active);
      if (!(await sameFileHash(temp, hash)))
        throw new AssetReadConflict(hostText('services.registeredImages.changed'));
      const ref = { file: '@assigned/' + hash + extension };
      const target = this.file(ref.file);
      writable();
      await safeDirectoryAsync(this.directory, '');
      this.check(active);
      try {
        await fs.link(temp, target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        await this.signature(target);
        if (!(await sameFileHash(target, hash)))
          throw new AssetReadConflict(hostText('services.registeredImages.changed'));
      }
      this.metadata.set(ref.file, metadata);
      this.known.add(ref.file);
      for (const listener of this.listeners) listener();
      return { ref, name };
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }
  async readFile(
    ref: unknown,
    generation?: string,
    options: { active?(): boolean; cachePreview?: boolean } = {},
  ) {
    if (!this.reference(ref)) throw Error(hostText('services.registeredImages.invalidReference'));
    const active = options.active ?? (() => true);
    this.check(active);
    await safeDirectoryAsync(this.directory, '');
    const file = this.file(ref.file),
      before = await this.signature(file);
    const hash = ref.file.slice('@assigned/'.length).split('.')[0];
    if (generation !== undefined && generation !== hash)
      throw new AssetReadConflict(hostText('services.registeredImages.changed'));
    if (!(await sameFileHash(file, hash)))
      throw new AssetReadConflict(hostText('services.registeredImages.changed'));
    this.check(active);
    if (!this.metadata.has(ref.file))
      this.metadata.set(
        ref.file,
        await this.validate(file, ref.file, () => !this.stopped && active()),
      );
    this.check(active);
    if ((await this.signature(file)).key !== before.key || !(await sameFileHash(file, hash)))
      throw new AssetReadConflict(hostText('services.registeredImages.changed'));
    return { ref, file, hash, generation: hash, thumbnail: '', size: before.bytes };
  }
  entry(ref: SettingAssetRef) {
    return this.metadata.get(ref.file);
  }
  availableReferences() {
    return [...this.known].sort().map((file) => ({ file }));
  }
  async prepareReferences(files: string[]) {
    for (const file of files) if (settingAssetFile(file, this.media)) this.known.add(file);
    try {
      await this.references();
    } catch {
      // Optional candidate discovery must not prevent startup; use still validates each file.
    }
  }
  async references() {
    try {
      await safeDirectoryAsync(this.directory, '');
      const refs = (await fs.readdir(this.directory))
        .filter((name) => settingAssetFile('@assigned/' + name, this.media))
        .sort()
        .map((name) => ({ file: '@assigned/' + name }));
      for (const ref of refs) this.known.add(ref.file);
      return refs;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }
  stop() {
    this.stopped = true;
    this.metadata.clear();
    this.listeners.clear();
  }
}
