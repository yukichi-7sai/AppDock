import fs from 'node:fs';
import type { CredentialCipher } from '../../platform/contracts';
import { safeAppletSecretFile } from '../extensions/applet-storage';
import { atomicWrite } from '../settings/settings';

/** Serialize operations on the same file, including Windows case aliases. */
export class AppletSecrets {
  private operations = new Map<string, Promise<void>>();
  constructor(
    private root: string,
    private cipher: CredentialCipher & { ensureAvailable(): Promise<void> },
  ) {}

  async access(
    owner: string,
    key: string,
    method: 'host.secrets.set' | 'host.secrets.get' | 'host.secrets.delete',
    value: unknown,
    check: () => void,
  ) {
    const identity = owner + '/' + key.toLowerCase();
    const previous = this.operations.get(identity) ?? Promise.resolve();
    const task = previous.then(async () => {
      check();
      const writing = method === 'host.secrets.set';
      const sealed = writing ? await this.cipher.encrypt(value as string) : undefined;
      if (!writing) await this.cipher.ensureAvailable();
      check();
      const file = safeAppletSecretFile(this.root, owner, key, writing);
      if (method === 'host.secrets.get') {
        const result = file ? await this.cipher.decrypt(fs.readFileSync(file, 'utf8')) : null;
        check();
        return result;
      }
      if (method === 'host.secrets.delete') {
        if (file) fs.unlinkSync(file);
      } else atomicWrite(file!, sealed!);
      return null;
    });
    const done = task.then(
      () => {},
      () => {},
    );
    this.operations.set(identity, done);
    try {
      return await task;
    } finally {
      if (this.operations.get(identity) === done) this.operations.delete(identity);
    }
  }
}
