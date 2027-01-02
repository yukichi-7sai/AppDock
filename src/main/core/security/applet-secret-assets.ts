import fs from 'node:fs';
import path from 'node:path';
import {
  writeTransactionBytes,
  type SettingsAsset,
  type SettingsAssetRecovery,
} from '../settings/settings';
import { hostText } from '../../../shared/i18n';

export function appletSecretPath(root: string, owner: string, key: string) {
  if (
    !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(owner) ||
    !/^[a-zA-Z0-9._-]{1,100}$/.test(key) ||
    [owner, key].some((v) => ['__proto__', 'constructor', 'prototype', '.', '..'].includes(v))
  )
    throw Error(hostText('services.hostApi.invalidKey'));
  const directory = path.join(root, 'secrets', owner),
    file = path.join(directory, key + '.dat');
  for (const item of [root, path.join(root, 'secrets'), directory, file])
    if (fs.existsSync(item) && fs.lstatSync(item).isSymbolicLink())
      throw Error(hostText('services.hostApi.invalidKey'));
  return file;
}
export const secretBytes = (file: string): string | null => {
  try {
    return fs.readFileSync(file).toString('base64');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};
/** Only host-encrypted bytes enter the settings journal. */
export async function appletSecretAsset(
  root: string,
  owner: string,
  changes: { key: string; value: string | null }[],
  encrypt: import('../../platform/contracts').CredentialCipher['encrypt'],
): Promise<SettingsAsset> {
  if (new Set(changes.map((c) => c.key)).size !== changes.length)
    throw Error(hostText('services.hostApi.invalidKey'));
  const files = await Promise.all(
    changes.map(async (change) => {
      const file = appletSecretPath(root, owner, change.key),
        before = secretBytes(file);
      // Match the existing host.secrets file format: UTF-8 base64 ciphertext.
      // The journal independently encodes these complete file bytes as base64.
      const after =
        change.value === null
          ? null
          : Buffer.from(await encrypt(change.value), 'utf8').toString('base64');
      return { file, before, after, key: change.key };
    }),
  );
  const written: typeof files = [];
  return {
    recoveries: files.map(({ key, before, after }): SettingsAssetRecovery => ({
      scope: 'applet-secret',
      owner,
      key,
      before,
      after,
    })),
    commit() {
      for (const item of files) {
        writeTransactionBytes(item.file, item.after, item.before);
        written.push(item);
      }
    },
    rollback() {
      for (const item of written.slice().reverse())
        writeTransactionBytes(item.file, item.before, item.after);
    },
  };
}
