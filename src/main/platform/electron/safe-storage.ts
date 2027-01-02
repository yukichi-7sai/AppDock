import { hostText } from '../../../shared/i18n';
import type { CredentialCipher } from '../contracts';

type Backend = Pick<
  Electron.SafeStorage,
  'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'
>;

/** Keep the existing UTF-8 base64 envelope for every host-owned secret. */
export function createCredentialCipher(
  storage: Backend,
  kind: 'key' | 'credential' | 'applet' = 'credential',
) {
  const unavailable = () =>
    Error(
      hostText(
        kind === 'key'
          ? 'services.index.keyEncryptionUnavailable'
          : kind === 'applet'
            ? 'services.hostApi.encryptionUnavailable'
            : 'services.index.credentialProtectionUnavailable',
      ),
    );
  async function ensureAvailable() {
    try {
      if (await storage.isAsyncEncryptionAvailable()) return;
    } catch {
      // Never include platform diagnostics or a secret in a renderer-facing error.
    }
    throw unavailable();
  }
  const cipher: CredentialCipher = {
    async encrypt(value) {
      await ensureAvailable();
      try {
        return (await storage.encryptStringAsync(value)).toString('base64');
      } catch {
        throw unavailable();
      }
    },
    async decrypt(value) {
      try {
        // Reads never rewrite data: revisions and journal entries identify the original bytes.
        return (await storage.decryptStringAsync(Buffer.from(value, 'base64'))).result;
      } catch {
        throw unavailable();
      }
    },
  };
  return { ...cipher, ensureAvailable };
}
