import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { appletStorageFile } from '../extensions/applet-storage';
import { safeDirectory, sameDirectoryPath } from './asset-directories';
import { atomicWrite, SettingsConflictError } from '../settings/settings';
import { hostText } from '../../../shared/i18n';
import type { ResolvedStorageFileScope, StorageTextSnapshot } from '../../../shared/storage-files';

const revision = (bytes: Buffer | undefined) =>
  bytes === undefined ? 'missing' : createHash('sha256').update(bytes).digest('hex');
class StorageFileConflictError extends SettingsConflictError {
  readonly code = 'CONFLICT';
}
export class StorageFiles {
  constructor(
    private root: string,
    private machine: string,
  ) {}
  private file(owner: string, name: unknown, scope: ResolvedStorageFileScope, create = false) {
    if (
      typeof name !== 'string' ||
      !name ||
      name === '.' ||
      name === '..' ||
      /[<>:"/\\|?*\x00-\x1f]/.test(name) ||
      /[. ]$/.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
    )
      throw Error('Invalid Storage file name');
    const base = path.dirname(appletStorageFile(this.root, owner, 'files', scope, this.machine));
    const relative = path.relative(this.root, path.join(base, 'files')).split(path.sep).join('/');
    const directory = safeDirectory(this.root, relative, create);
    return path.join(directory, name);
  }
  private bytes(owner: string, name: unknown, scope: ResolvedStorageFileScope) {
    try {
      const file = this.file(owner, name, scope);
      const stat = fs.lstatSync(file);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        !sameDirectoryPath(fs.realpathSync(file), file)
      )
        throw Error(hostText('services.registeredImages.redirectedDirectory'));
      return fs.readFileSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }
  read(owner: string, name: unknown, scope: ResolvedStorageFileScope): StorageTextSnapshot {
    const bytes = this.bytes(owner, name, scope);
    return {
      text:
        bytes === undefined
          ? null
          : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      revision: revision(bytes),
      scope,
    };
  }
  write(
    owner: string,
    name: unknown,
    text: unknown,
    expectedRevision: unknown,
    scope: ResolvedStorageFileScope,
  ) {
    if (typeof text !== 'string') throw Error('Invalid Storage text');
    const bytes = Buffer.from(text, 'utf8');
    if (new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) !== text)
      throw Error('Invalid UTF-8 Storage text');
    const previous = this.bytes(owner, name, scope);
    this.assertRevision(previous, expectedRevision);
    const file = this.file(owner, name, scope, true);
    try {
      atomicWrite(file, bytes, { previous });
    } catch (error) {
      if (error instanceof SettingsConflictError) throw new StorageFileConflictError(error.message);
      throw error;
    }
    return { revision: revision(bytes), scope };
  }
  delete(owner: string, name: unknown, expectedRevision: unknown, scope: ResolvedStorageFileScope) {
    const previous = this.bytes(owner, name, scope);
    this.assertRevision(previous, expectedRevision);
    if (previous !== undefined) fs.unlinkSync(this.file(owner, name, scope));
    return { revision: 'missing', scope };
  }
  private assertRevision(previous: Buffer | undefined, expectedRevision: unknown) {
    if (typeof expectedRevision !== 'string' || expectedRevision !== revision(previous))
      throw new StorageFileConflictError(hostText('services.settings.changedBeforeSave'));
  }
}
