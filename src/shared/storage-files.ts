export type StorageFileScope = 'device' | 'shared' | 'configuration';
export type ResolvedStorageFileScope = 'device' | 'shared';
export interface StorageTextSnapshot {
  text: string | null;
  revision: string;
  scope: ResolvedStorageFileScope;
}
export interface StorageFileWriteResult {
  revision: string;
  scope: ResolvedStorageFileScope;
}
export interface StorageFilesApi {
  readText(name: string, scope?: StorageFileScope): Promise<StorageTextSnapshot>;
  writeText(
    name: string,
    text: string,
    expectedRevision: string,
    scope?: StorageFileScope,
  ): Promise<StorageFileWriteResult>;
  delete(
    name: string,
    expectedRevision: string,
    scope?: StorageFileScope,
  ): Promise<StorageFileWriteResult>;
  onScopeChanged(
    handler: (scope: ResolvedStorageFileScope) => unknown | Promise<unknown>,
  ): () => void;
}
