import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { hostText } from '../../../shared/i18n';

// Other installations must not adopt the new folder until all its files are present.
export const copyMarker = '.appdock-data-copy';
const conflict = () => Error(hostText('dataFolder.copyConflict'));

// Finder maintains per-directory view preferences independently at each location.
export function dataFolderEntries(directory: string) {
  const names = fs.readdirSync(directory);
  if (process.platform !== 'darwin') return names;
  return names.filter(
    (name) =>
      name !== '.DS_Store' ||
      !fs.lstatSync(path.join(directory, name), { throwIfNoEntry: false })?.isFile(),
  );
}

export function fingerprint(file: string) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const chunk = Buffer.allocUnsafe(256 * 1024);
  try {
    let size: number;
    while ((size = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0)
      hash.update(chunk.subarray(0, size));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function publishCopy(from: string, to: string, stage: string, input: fs.Stats) {
  fs.copyFileSync(from, stage, fs.constants.COPYFILE_EXCL);
  if (fingerprint(stage) !== fingerprint(from)) throw conflict();
  fs.utimesSync(stage, input.atime, input.mtime);
  publishStagedFile(stage, to);
}

/** Publish a completed stage on the same volume, refusing an existing destination. */
export function publishStagedFile(stage: string, to: string) {
  try {
    fs.linkSync(stage, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw conflict();
    if (
      process.platform !== 'win32' ||
      !['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EINVAL', 'ENOSYS'].includes(code ?? '')
    )
      throw error;
    // FAT and some shares cannot link. File.Move on the destination volume
    // publishes the complete stage and refuses a concurrently created target.
    try {
      execFileSync(
        path.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32/WindowsPowerShell/v1.0/powershell.exe',
        ),
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "$ErrorActionPreference='Stop'; [IO.File]::Move($env:APPDOCK_COPY_STAGE,$env:APPDOCK_COPY_TARGET)",
        ],
        {
          windowsHide: true,
          env: { ...process.env, APPDOCK_COPY_STAGE: stage, APPDOCK_COPY_TARGET: to },
          stdio: 'pipe',
        },
      );
    } catch (moveError) {
      if (fs.lstatSync(to, { throwIfNoEntry: false })) throw conflict();
      throw moveError;
    }
    return;
  }
  fs.unlinkSync(stage);
}

function visit(
  source: string,
  destination: string,
  stage: string | undefined,
  root: boolean,
  allowExtra: boolean,
) {
  const names = dataFolderEntries(source);
  const allowed = new Set(names);
  if (!allowExtra) {
    for (const name of dataFolderEntries(destination)) {
      if (root && name === copyMarker) continue;
      if (!allowed.has(name)) throw conflict();
    }
  }
  // A synchronised copy will receive its shared settings after the payload.
  if (root) {
    if (allowed.has(copyMarker)) throw conflict();
    names.sort((a, b) => Number(a === 'settings.json') - Number(b === 'settings.json'));
  }
  for (const name of names) {
    const from = path.join(source, name);
    const to = path.join(destination, name);
    const input = fs.lstatSync(from);
    const output = fs.lstatSync(to, { throwIfNoEntry: false });
    if (input.isDirectory()) {
      if (!output && stage) fs.mkdirSync(to);
      else if (!output?.isDirectory()) throw conflict();
      visit(from, to, stage, false, allowExtra);
    } else if (input.isFile()) {
      if (!output && stage) {
        publishCopy(from, to, stage, input);
      } else if (!output?.isFile() || (!stage && fingerprint(from) !== fingerprint(to)))
        throw conflict();
    } else {
      throw Error(hostText('dataFolder.unsupportedEntry'));
    }
  }
}

/** The PC-local transaction may resume its own marker. Other copies must wait. */
export function claimDataCopy(destination: string, id: string, allowExisting: boolean) {
  const marker = path.join(destination, copyMarker);
  const markerStat = fs.lstatSync(marker, { throwIfNoEntry: false });
  if (markerStat) {
    if (!markerStat.isFile() || fs.readFileSync(marker, 'utf8') !== id) throw conflict();
  } else {
    if (!allowExisting && dataFolderEntries(destination).length) throw conflict();
    fs.writeFileSync(marker, id, { flag: 'wx' });
  }
}

/** Called with the single-instance lock, before services open the source. */
export function copyDataFolder(source: string, destination: string, id: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw conflict();
  const temporary = `.appdock-${id}.tmp`;
  if (fs.readdirSync(source).some((name) => name.toLowerCase() === temporary.toLowerCase()))
    throw conflict();
  fs.mkdirSync(destination, { recursive: true });
  claimDataCopy(destination, id, false);
  const stage = path.join(destination, temporary);
  const interrupted = fs.lstatSync(stage, { throwIfNoEntry: false });
  if (interrupted) {
    if (!interrupted.isFile()) throw conflict();
    fs.unlinkSync(stage);
  }
  visit(source, destination, stage, true, false);
}

export function verifyDataCopy(source: string, destination: string, allowExtra = false) {
  visit(source, destination, undefined, true, allowExtra);
}

export function finishDataCopy(destination: string, id: string) {
  const marker = path.join(destination, copyMarker);
  const stat = fs.lstatSync(marker, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || fs.readFileSync(marker, 'utf8') !== id) throw conflict();
  fs.unlinkSync(marker);
}
