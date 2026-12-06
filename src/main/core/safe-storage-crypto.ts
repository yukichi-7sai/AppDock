import { hostText } from '../../shared/i18n';

export interface SafeStorageBackend {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export type SafeStorageUnavailableKind = 'key' | 'credential';

export interface Base64SafeStorageCipher {
  encrypt(value: string): string;
  decrypt(value: string): string;
}

export interface BufferSafeStorageCipher {
  encrypt(text: string): Buffer;
  decrypt(bytes: Buffer): string;
}

function unavailableMessage(kind: SafeStorageUnavailableKind): string {
  return kind === 'key'
    ? hostText('services.index.keyEncryptionUnavailable')
    : hostText('services.index.credentialProtectionUnavailable');
}

export function createBase64SafeStorageCipher(
  storage: SafeStorageBackend,
  unavailableKind: SafeStorageUnavailableKind = 'credential',
): Base64SafeStorageCipher {
  return {
    encrypt(value) {
      if (!storage.isEncryptionAvailable()) throw Error(unavailableMessage(unavailableKind));
      return storage.encryptString(value).toString('base64');
    },
    decrypt(value) {
      return storage.decryptString(Buffer.from(value, 'base64'));
    },
  };
}

export function createBufferSafeStorageCipher(
  storage: SafeStorageBackend,
  unavailableKind: SafeStorageUnavailableKind = 'credential',
): BufferSafeStorageCipher {
  return {
    encrypt(text) {
      if (!storage.isEncryptionAvailable()) throw Error(unavailableMessage(unavailableKind));
      return storage.encryptString(text);
    },
    decrypt(bytes) {
      return storage.decryptString(bytes);
    },
  };
}
