import fs from 'node:fs';
import path from 'node:path';
import { dialog, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { hostText } from '../../../shared/i18n';
import { createHash } from 'node:crypto';
import {
  assertIndependentGenerationPath,
  SpaceGenerationUserError,
  type GenerationCopy,
} from './generation-store';
import { generationFilename } from '../../../shared/generation-filename';

/** Commit each user-selected file before releasing its recovery copy. */
export async function rescueGeneration(
  results: { id: string; mimeType: string; bytes: Buffer; name?: string }[],
  saved: (copy: GenerationCopy) => void,
  privateDirectory: string,
  owner?: BrowserWindow,
) {
  const options: OpenDialogOptions = {
    title: hostText('generationJobs.export'),
    properties: ['openDirectory', 'createDirectory'],
  };
  const choice = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  if (choice.canceled || !choice.filePaths[0]) return undefined;
  try {
    assertIndependentGenerationPath(choice.filePaths[0], privateDirectory);
  } catch {
    throw new SpaceGenerationUserError(hostText('spaceGeneration.chooseExternalFolder'));
  }
  for (const result of results) {
    if (!/^[a-f0-9-]{36}$/.test(result.id) || !Buffer.isBuffer(result.bytes))
      throw new SpaceGenerationUserError(hostText('generationJobs.storageFailed'));
    const extension =
      (
        {
          'image/png': 'png',
          'image/jpeg': 'jpg',
          'image/webp': 'webp',
          'audio/wav': 'wav',
          'text/plain': 'txt',
          'text/markdown': 'md',
        } as Record<string, string>
      )[result.mimeType] ?? 'bin';
    const name = result.name ?? `generated-${result.id}.${extension}`;
    if (path.basename(name) !== name)
      throw new SpaceGenerationUserError(hostText('generationJobs.storageFailed'));
    const { name: stem, ext } = path.parse(name);
    let file: string,
      fd: number,
      serial = 0;
    for (;;) {
      file = path.join(choice.filePaths[0], generationFilename(stem, ext, serial++, true));
      try {
        fd = fs.openSync(file, 'wx');
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    const opened = fs.fstatSync(fd, { bigint: true });
    try {
      try {
        fs.writeFileSync(fd, result.bytes);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      const entry = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
      if (entry?.isFile() && entry.dev === opened.dev && entry.ino === opened.ino)
        fs.unlinkSync(file);
      throw error;
    }
    const copy = {
      id: result.id,
      file,
      hash: createHash('sha256').update(result.bytes).digest('hex'),
    };
    saved(copy);
  }
}
