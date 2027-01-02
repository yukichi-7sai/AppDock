import fs from 'node:fs';
import type {
  AppletCatalogEntry,
  CatalogEdition,
  CatalogRelease,
} from '../../../shared/applet-catalog';
import { parseVersion, validAppletFolder, validRepository } from '../../../shared/versions';
import { validPlatforms } from '../../../shared/platform-support';
import { atomicWrite } from '../settings/settings';

export type Cached<T> = { fetchedAt: number; value: T };
export type ReleaseValue = CatalogRelease | 'unpublished';
export interface CachedRepository {
  release?: Cached<ReleaseValue>;
  development?: Cached<CatalogEdition>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function readEdition(record: unknown, repository: string): Cached<ReleaseValue> | undefined;
function readEdition(record: unknown): Cached<CatalogEdition> | undefined;
function readEdition(
  record: unknown,
  repository?: string,
): Cached<ReleaseValue | CatalogEdition> | undefined {
  if (
    !isRecord(record) ||
    typeof record.fetchedAt !== 'number' ||
    !Number.isSafeInteger(record.fetchedAt) ||
    record.fetchedAt < 0
  )
    return;
  const value = record.value;
  if (repository && value === 'unpublished') return record as unknown as Cached<ReleaseValue>;
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(value.id) ||
    typeof value.displayName !== 'string' ||
    !value.displayName.trim() ||
    (value.platforms !== undefined && !validPlatforms(value.platforms)) ||
    typeof value.date !== 'string' ||
    !Number.isFinite(Date.parse(value.date)) ||
    typeof value.version !== 'string' ||
    (value.minimumHostVersion !== undefined && typeof value.minimumHostVersion !== 'string') ||
    (value.description !== undefined && typeof value.description !== 'string') ||
    (value.tagline !== undefined && typeof value.tagline !== 'string')
  )
    return;
  try {
    parseVersion(value.version);
    if (value.minimumHostVersion !== undefined) parseVersion(value.minimumHostVersion);
  } catch {
    return;
  }
  if (repository) {
    const prefix = `https://github.com/${repository}/releases/tag/`;
    if (
      value.unavailable !== undefined ||
      typeof value.source !== 'string' ||
      !value.source.toLowerCase().startsWith(prefix.toLowerCase()) ||
      !/^[a-z0-9][a-z0-9._+-]*$/i.test(value.source.slice(prefix.length))
    )
      return;
  }
  return record as unknown as Cached<ReleaseValue | CatalogEdition>;
}

export function parsePublishedCollection(repository: string, index: unknown): AppletCatalogEntry[] {
  if (!isRecord(index) || index.schemaVersion !== 1 || !Array.isArray(index.applets))
    throw Error('Invalid public Applet catalog');
  const folders = new Set<string>();
  const ids = new Set<string>();
  return index.applets.map((item) => {
    if (
      !isRecord(item) ||
      !validAppletFolder(item.path) ||
      folders.has(item.path) ||
      typeof item.id !== 'string' ||
      ids.has(item.id) ||
      item.tag !== item.path + '-v' + item.version
    )
      throw Error('Invalid or duplicate public Applet');
    const {
      path,
      id,
      displayName,
      description,
      tagline,
      platforms,
      version,
      minimumHostVersion,
      publishedAt,
      tag,
    } = item;
    const release = {
      id,
      displayName,
      description,
      tagline,
      platforms,
      version,
      minimumHostVersion,
      date: publishedAt,
      source: `https://github.com/${repository}/releases/tag/${tag}`,
    };
    const checked = readEdition({ fetchedAt: 0, value: release }, repository);
    if (!checked || typeof checked.value !== 'object') throw Error('Invalid public Applet edition');
    folders.add(path);
    ids.add(id);
    return {
      repository: repository + '/' + path,
      release: checked.value,
      development: 'unpublished',
    };
  });
}

export class AppletCatalogCache {
  readonly entries = new Map<string, CachedRepository>();
  readonly collections = new Map<string, { index: unknown; entries: AppletCatalogEntry[] }>();
  dirty = false;
  private loaded = false;

  constructor(
    private readonly file: string | undefined,
    private readonly warn?: () => void,
  ) {}

  load() {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.file) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (data?.schemaVersion !== 2) return;
      for (const [repository, index] of Object.entries(data.collections ?? {})) {
        if (!validRepository(repository)) continue;
        try {
          this.collections.set(repository.toLowerCase(), {
            index,
            entries: parsePublishedCollection(repository, index),
          });
        } catch {
          this.warn?.();
        }
      }
      for (const [repository, record] of Object.entries(data.repositories ?? {})) {
        if (!validRepository(repository) || !record || typeof record !== 'object') continue;
        const release = 'release' in record ? readEdition(record.release, repository) : undefined;
        const development = 'development' in record ? readEdition(record.development) : undefined;
        if (release || development)
          this.entries.set(repository.toLowerCase(), { release, development });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.warn?.();
    }
  }

  save() {
    if (!this.dirty || !this.file) return;
    try {
      atomicWrite(
        this.file,
        JSON.stringify({
          schemaVersion: 2,
          repositories: Object.fromEntries(this.entries),
          collections: Object.fromEntries(
            [...this.collections].map(([key, value]) => [key, value.index]),
          ),
        }),
      );
      this.dirty = false;
    } catch {
      this.warn?.();
    }
  }
}
