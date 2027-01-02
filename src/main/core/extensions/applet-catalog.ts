import fs from 'node:fs';
import path from 'node:path';
import type { ExtensionManifest } from '../../../shared/contracts';
import { validPlatforms } from '../../../shared/platform-support';
import {
  AppletCatalogCache,
  parsePublishedCollection,
  type Cached,
  type ReleaseValue,
} from './applet-catalog-cache';
import type { AppletCatalogEntry, CatalogRelease } from '../../../shared/applet-catalog';
import { appletDisplayName } from '../../../shared/applet-display-name';
import { compareVersions, parseVersion, validRepository } from '../../../shared/versions';
import { orderedReads } from '../storage/ordered-io';
import {
  UpdateHttpError,
  readGithubPackage,
  readUpdateJson,
  readUpdateText,
  type Fetcher,
} from '../../platform/windows/updates/portable-updates';

type Installed = readonly Pick<ExtensionManifest, 'id' | 'updateRepository'>[];

function distinctApplets(entries: AppletCatalogEntry[], installed: Installed) {
  const seen = new Set(installed.map((applet) => applet.id));
  return entries.filter((entry) => {
    const ids = [entry.release, entry.development].flatMap((value) =>
      typeof value === 'object' ? [value.id] : [],
    );
    if (ids.some((id) => seen.has(id))) return false;
    for (const id of ids) seen.add(id);
    return true;
  });
}

export function readAppletRoster(file: string, seed: string): string[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || file === seed) throw error;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(seed, file, fs.constants.COPYFILE_EXCL);
    } catch (copyError) {
      const code = (copyError as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS')
        return readAppletRoster(seed, seed);
      if (code !== 'EEXIST') throw copyError;
    }
    text = fs.readFileSync(file, 'utf8');
  }
  const { applets: list, collections = [] } = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (
    !Array.isArray(list) ||
    !list.every(validRepository) ||
    !Array.isArray(collections) ||
    !collections.every(validRepository)
  )
    throw Error('Invalid applets.json');
  const repositories = new Map<string, string>();
  for (const repository of list) repositories.set(repository.toLowerCase(), repository);
  for (const repository of collections)
    repositories.set(repository.toLowerCase() + '/*', repository + '/*');
  return [...repositories.values()];
}

export class AppletCatalog {
  private readonly pending = new Map<string, Promise<AppletCatalogEntry>>();
  private readonly pendingCollections = new Map<string, Promise<void>>();
  private readonly rateLimits = new Map<string, string>();
  private readonly refreshFailures = new Set<string>();
  revision = 0;
  private readonly cache: AppletCatalogCache;
  private readonly repositories: () => string[];
  private readonly now: () => number;
  private readonly fetcher: Fetcher;
  private readonly platform?: NodeJS.Platform;

  constructor(
    private readonly hostVersion: string,
    options: {
      fetcher?: Fetcher;
      platform?: NodeJS.Platform;
      repositories: () => string[];
      file?: string;
      now?: () => number;
      warn?: () => void;
    },
  ) {
    this.platform = options.platform;
    this.repositories = options.repositories;
    this.now = options.now ?? Date.now;
    this.cache = new AppletCatalogCache(options.file, options.warn);
    this.fetcher = options.fetcher ?? fetch;
  }

  private candidates(installed: Installed) {
    const ids = new Set(installed.map((applet) => applet.id));
    const sources = new Set(installed.map((applet) => applet.updateRepository?.toLowerCase()));
    const remaining = this.repositories().filter(
      (repo) => !repo.endsWith('/*') && !sources.has(repo.toLowerCase()),
    );
    if (remaining.length) this.cache.load();
    return remaining.filter((repo) => {
      const record = this.cache.entries.get(repo.toLowerCase());
      return ![record?.release?.value, record?.development?.value].some(
        (value) => typeof value === 'object' && ids.has(value.id),
      );
    });
  }

  private displayRelease(value?: ReleaseValue): AppletCatalogEntry['release'] {
    if (!value) return 'error';
    if (this.platform === 'darwin' && typeof value === 'object' &&
        value.platforms && !value.platforms.includes('darwin'))
      return { ...value, unavailable: 'platform' };
    if (
      typeof value === 'object' &&
      !value.unavailable &&
      value.minimumHostVersion &&
      compareVersions(value.minimumHostVersion, this.hostVersion) > 0
    )
      return { ...value, unavailable: 'host' };
    return value;
  }

  private collectionRepositories() {
    return this.repositories()
      .filter((repo) => repo.endsWith('/*'))
      .map((repo) => repo.slice(0, -2));
  }

  private published(installed: Installed) {
    this.cache.load();
    const ids = new Set(installed.map((applet) => applet.id));
    const entries: AppletCatalogEntry[] = [];
    let needsRefresh = false;
    for (const repository of this.collectionRepositories()) {
      const key = repository.toLowerCase();
      const collection = this.cache.collections.get(key);
      const refreshFailed = this.refreshFailures.has(key);
      if (!collection || refreshFailed) needsRefresh = true;
      if (!collection && refreshFailed)
        entries.push({ repository, release: 'error', development: 'unpublished', refreshFailed });
      for (const row of collection?.entries ?? []) {
        if (typeof row.release !== 'object' || ids.has(row.release.id)) continue;
        ids.add(row.release.id);
        entries.push({ ...row, release: this.displayRelease(row.release), refreshFailed });
      }
    }
    return { entries, needsRefresh };
  }

  private async refreshCollection(repository: string, signal?: AbortSignal) {
    const key = repository.toLowerCase();
    this.rateLimits.delete(key);
    try {
      const index = await readUpdateJson(
        `https://raw.githubusercontent.com/${repository}/HEAD/applets.json`,
        this.fetcher,
        signal,
      );
      const entries = parsePublishedCollection(repository, index);
      signal?.throwIfAborted();
      this.cache.collections.set(key, { index, entries });
      this.cache.dirty = true;
      this.refreshFailures.delete(key);
    } catch (error) {
      signal?.throwIfAborted();
      if (
        error instanceof UpdateHttpError &&
        error.status === 404 &&
        !this.cache.collections.get(key)?.entries.length
      ) {
        this.cache.collections.set(key, { index: { schemaVersion: 1, applets: [] }, entries: [] });
        this.cache.dirty = true;
        this.refreshFailures.delete(key);
        return;
      }
      if (error instanceof UpdateHttpError && error.status === 429)
        this.rateLimits.set(key, error.message);
      this.refreshFailures.add(key);
    }
  }

  private lastCounts?: { key: string; catalog?: number };

  // Other management pages need only totals. Never refresh the network on navigation.
  counts(installed: Installed) {
    const key = JSON.stringify([
      this.revision,
      installed.map(({ id, updateRepository }) => [id, updateRepository]),
    ]);
    if (this.lastCounts?.key !== key) {
      try {
        const { entries, needsRefresh } = this.snapshot(installed);
        const available = entries.filter(
          ({ release, development }) => typeof release === 'object' || typeof development === 'object',
        ).length;
        const unknown = !available && (needsRefresh || entries.length > 0);
        this.lastCounts = { key, catalog: unknown ? undefined : available };
      } catch {
        // A broken roster must not prevent unrelated management pages from opening.
        this.lastCounts = { key };
      }
    }
    return { installed: installed.length, catalog: this.lastCounts.catalog };
  }

  snapshot(installed: Installed) {
    const result = this.published(installed);
    const entries = result.entries;
    let needsRefresh = result.needsRefresh;
    for (const repository of this.candidates(installed)) {
      const key = repository.toLowerCase();
      const record = this.cache.entries.get(key);
      if (!record?.release || !record.development) needsRefresh = true;
      if (record || this.refreshFailures.has(key))
        entries.push({
          repository,
          release: this.displayRelease(record?.release?.value),
          development: record?.development?.value ?? 'error',
          ...(this.refreshFailures.has(key) ? { refreshFailed: true } : {}),
        });
    }
    const rateLimit = this.rateLimits.values().next().value;
    return { entries: distinctApplets(entries, installed), needsRefresh, ...(rateLimit && { rateLimit }) };
  }

  async list(installed: Installed = [], signal?: AbortSignal) {
    const entries: AppletCatalogEntry[] = [];

    try {
      signal?.throwIfAborted();
      this.cache.load();
      for (const repository of this.collectionRepositories()) {
        const key = repository.toLowerCase();
        const pending =
          this.pendingCollections.get(key) ??
          this.refreshCollection(repository, signal).finally(() =>
            this.pendingCollections.delete(key),
          );
        this.pendingCollections.set(key, pending);
        await pending;
        signal?.throwIfAborted();
      }
      entries.push(...this.published(installed).entries);
      for await (const result of orderedReads(this.candidates(installed), 4, (repository) => {
        signal?.throwIfAborted();
        const key = repository.toLowerCase();
        const pending = this.pending.get(key);
        if (pending) return pending;
        const work = this.refresh(repository, signal).finally(() => this.pending.delete(key));
        this.pending.set(key, work);
        return work;
      })) {
        signal?.throwIfAborted();
        if (result.status === 'rejected') throw result.reason;
        entries.push(result.value);
      }
      return distinctApplets(entries, installed);
    } finally {
      this.cache.save();
      this.revision++;
    }
  }

  private async refresh(repository: string, signal?: AbortSignal): Promise<AppletCatalogEntry> {
    const key = repository.toLowerCase();
    const record = this.cache.entries.get(key) ?? {};
    this.rateLimits.delete(key);
    let refreshFailed = false;
    const read = async <T>(
      previous: Cached<T> | undefined,
      fetch: () => Promise<T>,
      store: (value: Cached<T>) => void,
      valid: (value: T) => boolean,
    ) => {
      try {
        const value = await fetch();
        if (valid(value)) {
          store({ fetchedAt: this.now(), value });
          this.cache.entries.set(key, record);
          this.cache.dirty = true;
          return value;
        }
        refreshFailed = true;
        return previous?.value ?? value;
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof UpdateHttpError && error.status === 429)
          this.rateLimits.set(key, error.message);
        refreshFailed = true;
        return previous?.value;
      }
    };
    const [releaseRead, developmentRead] = await Promise.allSettled([
      read(
        record.release,
        () => this.release(repository, signal),
        (value) => {
          record.release = value;
        },
        (value) => typeof value === 'string' || !value.unavailable,
      ),
      read(
        record.development,
        () => this.head(repository, signal),
        (value) => {
          record.development = value;
        },
        () => true,
      ),
    ]);
    signal?.throwIfAborted();
    if (releaseRead.status === 'rejected') throw releaseRead.reason;
    if (developmentRead.status === 'rejected') throw developmentRead.reason;
    const release = releaseRead.value;
    const development = developmentRead.value;
    if (refreshFailed) this.refreshFailures.add(key);
    else this.refreshFailures.delete(key);
    return {
      repository,
      release: this.displayRelease(release),
      development: development ?? 'error',
      refreshFailed,
    };
  }

  private async edition(repository: string, ref: string, date: string, signal?: AbortSignal) {
    if (typeof date !== 'string' || !Number.isFinite(Date.parse(date)))
      throw Error('Invalid catalog date');
    const manifest = await readUpdateJson(
      `https://raw.githubusercontent.com/${repository}/${encodeURIComponent(ref)}/extension.json`,
      this.fetcher,
      signal,
    );
    if (
      typeof manifest?.id !== 'string' ||
      !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(manifest.id) ||
      typeof manifest.name !== 'string' ||
      !manifest.name.trim() ||
      (manifest.displayName !== undefined && typeof manifest.displayName !== 'string') ||
      (manifest.platforms !== undefined && !validPlatforms(manifest.platforms))
    )
      throw Error('Invalid catalog manifest');
    parseVersion(manifest.version);
    if (manifest.minimumHostVersion !== undefined) parseVersion(manifest.minimumHostVersion);
    return {
      id: manifest.id as string,
      displayName: appletDisplayName(manifest),
      platforms: manifest.platforms,
      version: manifest.version as string,
      date,
      description: typeof manifest.description === 'string' ? manifest.description : undefined,
      tagline: typeof manifest.tagline === 'string' ? manifest.tagline : undefined,
      minimumHostVersion: manifest.minimumHostVersion as string | undefined,
    };
  }

  private async head(repository: string, signal?: AbortSignal) {
    const atom = await readUpdateText(
      `https://github.com/${repository}/commits.atom`,
      this.fetcher,
      signal,
    );
    const entry = atom.match(/<entry\b[^>]*>([\s\S]*?)<\/entry>/)?.[1];
    const sha = entry?.match(
      /<id>\s*tag:github\.com,2008:Grit::Commit\/([a-f\d]{40})\s*<\/id>/i,
    )?.[1];
    const date = entry?.match(/<updated>\s*([^<]+?)\s*<\/updated>/)?.[1];
    if (!sha || !date) throw Error('Invalid catalog commit');
    return this.edition(repository, sha, date, signal);
  }

  private async release(
    repository: string,
    signal?: AbortSignal,
  ): Promise<CatalogRelease | 'unpublished'> {
    const distribution = await readGithubPackage(
      repository,
      undefined,
      this.fetcher,
      signal,
      undefined,
    );
    if (!distribution) return 'unpublished';
    const { tag, publishedAt } = distribution.release!;
    const manifest = await this.edition(repository, tag, publishedAt, signal);
    const source = `https://github.com/${repository}/releases/tag/${tag}`;
    const feed = distribution?.feed;
    if (!feed || feed.id !== manifest.id || feed.version !== manifest.version)
      return { ...manifest, source, unavailable: 'package' };
    const minimumHostVersion = [manifest.minimumHostVersion, feed.minimumHostVersion]
      .filter((v): v is string => !!v)
      .sort(compareVersions)
      .at(-1);
    return { ...manifest, source, minimumHostVersion };
  }
}
