import { applicationRoot } from '../../platform/paths';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import {
  copyDataFolder,
  copyMarker,
  dataFolderEntries,
  finishDataCopy,
  verifyDataCopy,
} from './data-folder-copy';

// The same relative location in the checkout and in resources/app.asar.
export const initialDataDirectory = path.join(applicationRoot, 'resources/data');
const recoveryIdFile = '.appdock-recovery-id';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function readId(file: string, prefix = '') {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isFile() && stat.size === prefix.length + 36) {
    const value = fs.readFileSync(file, 'utf8');
    const id = value.slice(prefix.length);
    if (value.startsWith(prefix) && uuid.test(id)) return id;
  }
  if (!prefix) throw Error(hostText('dataFolder.invalidRecoveryId'));
}

export function initialDataRecoveryId(directory: string) {
  return readId(path.join(directory, recoveryIdFile));
}

function pendingInitialCopy(directory: string) {
  return readId(path.join(directory, copyMarker), 'initial-');
}

export function canCreateInitialData(directory: string) {
  const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
  return (
    !stat ||
    (stat.isDirectory() &&
      (dataFolderEntries(directory).length === 0 || !!pendingInitialCopy(directory)))
  );
}

function copyContents(source: string, destination: string) {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === '.keep') continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(to);
      copyContents(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    } else {
      throw Error(hostText('dataFolder.unsupportedEntry'));
    }
  }
}

/** Stage the whole template. An explicitly selected empty directory keeps its permissions. */
export function createInitialData(directory: string, source: string, freshRecovery = false) {
  const existing = fs.lstatSync(directory, { throwIfNoEntry: false });
  if (existing && (!freshRecovery || !canCreateInitialData(directory)))
    throw Error(hostText('dataFolder.freshNeedsEmpty'));
  // A writable selected folder may have a read-only parent. Only a new folder needs
  // its stage on the destination volume for the final directory rename.
  const parent = existing ? os.tmpdir() : path.dirname(directory);
  fs.mkdirSync(parent, { recursive: true });
  const staging = fs.mkdtempSync(path.join(parent, '.appdock-initial-'));
  try {
    copyContents(source, staging);
    const recoveryId = freshRecovery ? (pendingInitialCopy(directory) ?? randomUUID()) : undefined;
    if (recoveryId)
      fs.writeFileSync(path.join(staging, recoveryIdFile), recoveryId, { flag: 'wx' });
    if (existing && recoveryId) {
      const operation = 'initial-' + recoveryId;
      copyDataFolder(staging, directory, operation);
      verifyDataCopy(staging, directory);
      finishDataCopy(directory, operation);
    } else {
      if (fs.lstatSync(directory, { throwIfNoEntry: false }))
        throw Error(hostText('dataFolder.changed'));
      fs.renameSync(staging, directory);
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
