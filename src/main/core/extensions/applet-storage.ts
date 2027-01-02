import fs from 'node:fs';
import path from 'node:path';
import { hostText } from '../../../shared/i18n';
import { safeDirectory, sameDirectoryPath } from '../storage/asset-directories';
import { deviceName } from '../settings/device-settings';

const windowsReservedName = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const forbiddenKeys = ['__proto__', 'constructor', 'prototype'];

export function validStorageKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9._-]{1,100}$/.test(value) &&
    value !== '.' &&
    value !== '..' &&
    !/[. ]$/.test(value) &&
    !windowsReservedName.test(value) &&
    !forbiddenKeys.includes(value)
  );
}

export function validStorageOwner(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-z0-9][a-z0-9.-]{0,100}$/.test(value) &&
    !/[. ]$/.test(value) &&
    !windowsReservedName.test(value) &&
    !forbiddenKeys.includes(value)
  );
}

function assertSafeFile(file: string): boolean {
  try {
    const stat = fs.lstatSync(file);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      !sameDirectoryPath(fs.realpathSync(file), file)
    )
      throw Error(hostText('services.registeredImages.redirectedDirectory'));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export function appletStorageFile(
  root: string,
  owner: string,
  key: string,
  scope: unknown,
  machine: string,
) {
  if (scope !== undefined && scope !== 'device' && scope !== 'shared')
    throw Error('Invalid Storage scope');
  if (!validStorageOwner(owner) || !validStorageKey(key)) throw Error('Invalid Storage key');
  return scope === 'shared'
    ? path.join(root, 'storage', owner, 'shared', key + '.json')
    : path.join(root, 'storage', owner, 'devices', deviceName(machine), key + '.json');
}

export function safeAppletStorageFile(
  root: string,
  owner: string,
  key: string,
  scope: unknown,
  machine: string,
  create = false,
): string | undefined {
  const expected = appletStorageFile(root, owner, key, scope, machine);
  const relative = path.relative(root, path.dirname(expected)).split(path.sep).join('/');
  let directory: string;
  try {
    directory = safeDirectory(root, relative, create);
  } catch (error) {
    if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const file = path.join(directory, key + '.json');
  const exists = assertSafeFile(file);
  if (!create && !exists) return undefined;
  return file;
}

export function safeAppletSecretFile(
  dataRoot: string,
  owner: string,
  key: string,
  create = false,
): string | undefined {
  if (!validStorageOwner(owner) || !validStorageKey(key))
    throw Error(hostText('services.hostApi.invalidKey'));
  let directory: string;
  try {
    directory = safeDirectory(dataRoot, `secrets/${owner}`, create);
  } catch (error) {
    if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const file = path.join(directory, key + '.dat');
  const exists = assertSafeFile(file);
  if (!create && !exists) return undefined;
  return file;
}
