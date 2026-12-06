import { hostText } from './i18n';
import { validFolderSourceName, validFolderSourcePath } from './folder-source-validation';

export type FolderSourceAccess = 'read-only' | 'read-write';
export interface FolderSource {
  id: string;
  name: string;
  path: string;
  access: FolderSourceAccess;
  showInTree: boolean;
}
export type FolderSources = FolderSource[];
export type FolderSourceOptions = Pick<FolderSource, 'name' | 'access' | 'showInTree'>;
export interface SpaceFolderSettings {
  folderSources: FolderSources;
  standardFolder?: Omit<FolderSourceOptions, 'name'> & { name?: string; index: number };
}
export function parseSpaceFolderSettings(value: Record<string, unknown>): SpaceFolderSettings {
  const folderSources = parseFolderSources(value.folderSources);
  const standard = value.standardFolder as SpaceFolderSettings['standardFolder'];
  if (standard === undefined) return { folderSources };
  if (
    !standard || typeof standard !== 'object' || Array.isArray(standard) ||
    Object.keys(standard).some((key) => !['name', 'access', 'showInTree', 'index'].includes(key)) ||
    (standard.name !== undefined && !validFolderSourceName(standard.name)) ||
    !['read-only', 'read-write'].includes(standard.access) ||
    typeof standard.showInTree !== 'boolean' ||
    !Number.isSafeInteger(standard.index) ||
    standard.index < 0 ||
    standard.index > folderSources.length
  )
    throw Error(hostText('folderSources.invalid'));
  return { folderSources, standardFolder: structuredClone(standard) };
}
export const validFolderSourceId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);
export function sameFolderSource(a: FolderSource, b: FolderSource) {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.path === b.path &&
    a.access === b.access &&
    a.showInTree === b.showInTree
  );
}
export interface FolderSourceSnapshot extends FolderSource {
  state: 'loading' | 'ready' | 'disconnected' | 'unavailable';
  generation: string;
}
export function parseFolderSources(value: unknown): FolderSources {
  if (value === undefined) return [];
  const invalid = () => Error(hostText('folderSources.invalid'));
  if (!Array.isArray(value)) throw invalid();
  const ids = new Set<string>(),
    paths = new Set<string>();
  for (const row of value) {
    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      Object.keys(row).some(
        (key) => !['id', 'name', 'path', 'access', 'showInTree'].includes(key),
      ) ||
      !validFolderSourceId(row.id) ||
      ids.has(row.id) ||
      !validFolderSourceName(row.name) ||
      !validFolderSourcePath(row.path) ||
      !['read-only', 'read-write'].includes(row.access) ||
      typeof row.showInTree !== 'boolean'
    )
      throw invalid();
    const key = row.path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    if (paths.has(key)) throw invalid();
    ids.add(row.id);
    paths.add(key);
  }
  return structuredClone(value);
}
