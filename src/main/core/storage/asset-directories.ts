import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { assetFilename } from '../../../shared/asset-names';
const safeRelativeFolder = (value: string) =>
  value === '' ||
  value.split('/').every((part) => assetFilename(part) && part.toLowerCase() !== '@assigned');
import { hostText } from '../../../shared/i18n';

/** Normalize both spellings: realpath may omit the trailing separator of a UNC root. */
export const sameDirectoryPath = (a: string, b: string) =>
  path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export function safeDirectory(root: string, relative: string, create = false) {
  if (!safeRelativeFolder(relative)) throw Error('Invalid image folder');
  const parts = relative ? relative.split('/') : [];
  let current = path.resolve(root);
  for (const part of ['', ...parts]) {
    if (part) current = path.join(current, part);
    if (create && !fs.existsSync(current)) {
      let ancestor = path.dirname(current);
      while (!fs.existsSync(ancestor) && path.dirname(ancestor) !== ancestor)
        ancestor = path.dirname(ancestor);
      if (
        fs.lstatSync(ancestor).isSymbolicLink() ||
        !sameDirectoryPath(fs.realpathSync(ancestor), ancestor)
      )
        throw Error(hostText('services.registeredImages.redirectedDirectory'));
      fs.mkdirSync(current, { recursive: !part });
    }
    const stat = fs.lstatSync(current);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      !sameDirectoryPath(fs.realpathSync(current), current)
    )
      throw Error(hostText('services.registeredImages.redirectedDirectory'));
  }
  return current;
}
export async function safeDirectoryAsync(root: string, relative: string, create = false) {
  if (!safeRelativeFolder(relative)) throw Error('Invalid image folder');
  let current = path.resolve(root);
  for (const part of ['', ...(relative ? relative.split('/') : [])]) {
    if (part) current = path.join(current, part);
    if (create) {
      try {
        await fsp.lstat(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        let ancestor = path.dirname(current);
        while (!(await fsp.stat(ancestor).catch(() => null))) {
          const next = path.dirname(ancestor);
          if (next === ancestor) throw error;
          ancestor = next;
        }
        if (!sameDirectoryPath(await fsp.realpath(ancestor), ancestor))
          throw Error(hostText('services.registeredImages.redirectedDirectory'));
        await fsp.mkdir(current, { recursive: !part });
      }
    }
    const stat = await fsp.lstat(current);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      !sameDirectoryPath(await fsp.realpath(current), current)
    )
      throw Error(hostText('services.registeredImages.redirectedDirectory'));
  }
  return current;
}
