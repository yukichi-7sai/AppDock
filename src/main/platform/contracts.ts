export interface CredentialCipher {
  encrypt(value: string): Promise<string>;
  decrypt(value: string): Promise<string>;
}

export interface DirectoryWatcher {
  on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown;
  close(): void;
  ready?: Promise<void>;
}

export type DirectoryChanged = (event: string, filename: string | Buffer | null) => void;
