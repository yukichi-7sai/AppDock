import type { readManifest } from './extensions';

export type AppletChange = {
  kind: string;
  operation?: string;
  id: string;
  version: string;
  destination: string;
  source?: string;
  sha256?: string;
  previousSha256?: string;
};

export interface AppletPackageAdapter {
  temporary(): Promise<string>;
  validateSource(source: string): void;
  validate(folder: string): ReturnType<typeof readManifest>;
  extract(zip: string, root: string, signal: AbortSignal): Promise<void>;
  queue(work: string, items: AppletChange[], operationId: string): void;
}
