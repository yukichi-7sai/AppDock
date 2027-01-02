import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import { atomicReplaceSync } from './atomic-replace';
import {
  claimDataCopy,
  copyMarker,
  dataFolderEntries,
  fingerprint,
  publishStagedFile,
} from './data-folder-copy';

export type OriginalFile = [relative: string, sha256: string];
const conflict = () => Error(hostText('dataFolder.copyConflict'));
const stat = (file: string) => fs.lstatSync(file, { throwIfNoEntry: false });
const temporaryName = (id: string) => `.appdock-${id}.tmp`;

interface Entry {
  relative: string;
  from: string;
  to: string;
  directory: boolean;
  exists: boolean;
}

// Visit only the names in the active folder. Files belonging only to the destination stay there.
function* entries(source: string, destination: string, id: string, parent = ''): Generator<Entry> {
  const names = dataFolderEntries(path.join(source, parent));
  if (!parent) {
    if (names.some((name) => [copyMarker, temporaryName(id)].includes(name.toLowerCase())))
      throw conflict();
    names.sort((a, b) => Number(a === 'settings.json') - Number(b === 'settings.json'));
  }
  for (const name of names) {
    const relative = path.join(parent, name);
    const from = path.join(source, relative);
    const to = path.join(destination, relative);
    const input = fs.lstatSync(from);
    const output = stat(to);
    const directory = input.isDirectory();
    if (!directory && !input.isFile()) throw Error(hostText('dataFolder.unsupportedEntry'));
    if (output && !(directory ? output.isDirectory() : output.isFile())) throw conflict();
    yield { relative, from, to, directory, exists: !!output };
    if (directory) yield* entries(source, destination, id, relative);
  }
}

/** Capture the conflicting destination files when the user confirms. Stream the reads off the UI thread. */
export async function collectOriginalFiles(source: string, destination: string, id: string) {
  const originals: OriginalFile[] = [];
  for (const entry of entries(source, destination, id)) {
    if (entry.directory || !entry.exists) continue;
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(entry.to)) hash.update(chunk);
    originals.push([entry.relative, hash.digest('hex')]);
  }
  return originals;
}

function ensureDirectory(directory: string) {
  const info = stat(directory);
  if (info && !info.isDirectory()) throw conflict();
  if (!info) fs.mkdirSync(directory);
}

function checkedHash(file: string) {
  const info = stat(file);
  if (info && !info.isFile()) throw conflict();
  return info ? fingerprint(file) : undefined;
}

function removeTemporary(file: string) {
  const info = stat(file);
  if (!info) return;
  if (!info.isFile()) throw conflict();
  fs.unlinkSync(file);
}

// Stage on the target volume. Never truncate an original or a completed backup.
function installFile(from: string, to: string, temp: string, wanted: string, previous?: string) {
  fs.copyFileSync(from, temp, fs.constants.COPYFILE_EXCL);
  try {
    if (fingerprint(temp) !== wanted) throw conflict();
    const input = fs.statSync(from);
    fs.utimesSync(temp, input.atime, input.mtime);
    if (previous === undefined) publishStagedFile(temp, to);
    else
      atomicReplaceSync(temp, to, () => {
        if (checkedHash(to) !== previous) throw conflict();
      });
  } finally {
    removeTemporary(temp);
  }
}

/** Idempotent while the PC-local record and destination marker identify this operation. */
export function overwriteDataFolder(
  source: string,
  destination: string,
  backup: string,
  id: string,
  originals: OriginalFile[],
) {
  const approved = new Map(originals);
  const temp = path.join(destination, temporaryName(id));
  if (!stat(path.join(destination, copyMarker)) && stat(temp)) throw conflict();
  // Refuse stale confirmations before changing any destination files. A retry can also
  // encounter the desired bytes where an earlier attempt has already completed a file.
  for (const entry of entries(source, destination, id)) {
    if (entry.directory) continue;
    const observed = checkedHash(entry.to);
    if (observed !== approved.get(entry.relative) && observed !== fingerprint(entry.from))
      throw conflict();
  }
  claimDataCopy(destination, id, true);
  removeTemporary(temp);
  const session = path.dirname(backup);
  ensureDirectory(path.dirname(session));
  ensureDirectory(session);
  ensureDirectory(backup);
  const backupTemp = path.join(session, 'pending.tmp');
  removeTemporary(backupTemp);
  for (const entry of entries(source, destination, id)) {
    if (entry.directory) {
      ensureDirectory(entry.to);
      continue;
    }
    const wanted = fingerprint(entry.from);
    const previous = checkedHash(entry.to);
    if (previous === wanted) continue;
    if (previous !== approved.get(entry.relative)) throw conflict();
    if (previous !== undefined) {
      let parent = backup;
      for (const part of entry.relative.split(path.sep).slice(0, -1)) {
        parent = path.join(parent, part);
        ensureDirectory(parent);
      }
      const original = path.join(backup, entry.relative);
      const saved = checkedHash(original);
      if (saved === undefined) {
        installFile(entry.to, original, backupTemp, previous);
        if (checkedHash(original) !== previous) throw conflict();
      } else if (saved !== previous) throw conflict();
    }
    installFile(entry.from, entry.to, temp, wanted, previous);
  }
}
