import { commandSetCommandId, type CommandSet } from './command-sets';
import type { ManagementPresentation } from './system-management';

export interface SetPreview {
  title: string;
  keys: string;
  category?: string;
}
export interface CatalogSetCommand extends SetPreview {
  commandId?: string;
}
export interface PublishedSet {
  id: string;
  title: string;
  description?: string;
  path: string;
  updatedAt: string;
  sha256: string;
  commands: SetPreview[];
}
export interface PublishedCatalog {
  schemaVersion: 1;
  revision: string;
  sets: PublishedSet[];
}
export interface CatalogSetRow {
  id: string;
  title: string;
  description?: string;
  commands: CatalogSetCommand[];
  file?: string;
  installedDate?: string;
  publishedDate?: string;
  status: 'available' | 'local' | 'current' | 'update' | 'unavailable' | 'conflict';
  managed: boolean;
  modified: boolean;
  loaded: boolean;
  assignments: number;
  token: string;
}
export interface CatalogPageRequest {
  id: string;
  kind: 'command-sets';
  route: 'system-management';
}
export interface CatalogPageModel {
  id: string;
  kind: 'command-sets';
  revision: number;
  rows: CatalogSetRow[];
  hasCatalog: boolean;
  management: ManagementPresentation & { history: { current: number; retained: number[] } };
}
export type CatalogOperation = 'install' | 'remove';
export interface CatalogConfirmation {
  nonce: string;
  title: string;
  file: string;
  assignments: number;
  modified: boolean;
  operation: CatalogOperation;
}
export type CatalogPageAction = { id: string; type: 'command-sets' } & (
  | { action: 'refresh' | 'open-directory' }
  | { action: 'open-center'; setId: string; commandId?: string }
  | { action: 'prepare'; setId: string; operation: CatalogOperation; token: string }
  | { action: 'apply'; nonce: string }
);
export const previewCommands = (set: CommandSet): SetPreview[] =>
  set.commands.map(({ title, keys, category }) => ({ title, keys, category }));
export const loadedCommands = (set: CommandSet): CatalogSetCommand[] =>
  set.commands.map(({ id, title, keys, category }) => ({
    commandId: commandSetCommandId(set.id, id),
    title,
    keys,
    category,
  }));
