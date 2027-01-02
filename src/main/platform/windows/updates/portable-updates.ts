import { hostText, updaterWindowMessages } from '../../../../shared/i18n';
import { physicalFs } from '../../electron/physical-fs';
import { httpFetch, logHttpJsonError } from '../../../core/runtime/http-client';
import { orderedReads } from '../../../core/storage/ordered-io';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { executeNativeHelper as execute, nativeMessages } from '../native-messages';
import { compareVersions, parseVersion } from '../../../../shared/versions';
import {
  githubRepositorySource,
  repositoryAssetUrl,
  repositoryUpdateUrl,
  validateUpdateSource,
} from '../../../../shared/update-sources';
import { readManifest } from '../../../core/extensions/extensions';
import type { UpdateResult, UpdateState, UpdateSettings } from '../../../../shared/contracts';
import type { AppletPackageAdapter, AppletChange } from '../../../core/extensions/applet-package-adapter';
import type { AppletPackagePlan } from '../../../../shared/applet-packages';

const fs = physicalFs.promises;
const { createReadStream } = physicalFs;
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface UpdateTarget {
  id: string;
  name: string;
  version: string;
  source: string;
  destination: string;
  kind: 'host' | 'applet';
}
export interface Feed {
  schemaVersion: 1;
  kind: 'host' | 'applet';
  id: string;
  version: string;
  minimumHostVersion?: string;
  release?: { tag: string; publishedAt: string };
  payload: { file: string; sha256: string; size: number; format: 'exe' | 'zip'; url?: string };
}
interface Candidate {
  target: UpdateTarget;
  feed?: Feed;
  payload?: string;
  directory?: string;
  version: string;
}
const json = (bytes: Buffer) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
function rateLimitMessage(headers?: Headers) {
  const retry = headers?.get('retry-after')?.trim();
  const reset = headers?.get('x-ratelimit-reset')?.trim();
  const now = Date.now();
  const at = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? '');
  const time = new Date(at > now ? at : reset && /^\d+$/.test(reset) ? Number(reset) * 1000 : NaN);
  return time.getTime() > now
    ? hostText('services.portableUpdates.rateLimitedUntil', { time: time.toLocaleString() })
    : hostText('services.portableUpdates.rateLimited');
}

export class UpdateHttpError extends Error {
  constructor(readonly status: number, headers?: Headers) {
    super(status === 429 ? rateLimitMessage(headers) : hostText('services.portableUpdates.httpError', { status: String(status) }));
  }
}
class UnpublishedRelease extends Error {
  constructor() {
    super(hostText('services.portableUpdates.releaseUnpublished'));
  }
}
class HostUpdateRequired extends Error {
  constructor(
    readonly minimumHostVersion: string,
    readonly targetId?: string,
  ) {
    super(hostText('services.portableUpdates.hostUpdateRequired'));
  }
}
export function safeRelative(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length < 512 &&
    !/[\\:\x00-\x1f]/.test(value) &&
    !value.startsWith('/') &&
    value
      .split('/')
      .every(
        (part) =>
          !!part &&
          part !== '.' &&
          part !== '..' &&
          !/[. ]$/.test(part) &&
          !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part),
      )
  );
}
class DownloadIdleTimeout extends Error {
  override name = 'TimeoutError';
  constructor(timeoutMs: number) {
    super(hostText('services.portableUpdates.downloadIdle', { seconds: timeoutMs / 1000 }));
  }
}
/** Metadata retains its short overall deadline. Packages instead time out
 * only while waiting for progress, not while writing already received bytes. */
export async function* readSource(
  location: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
  timeoutMs = 10000,
  resetOnProgress = false,
): AsyncGenerator<Uint8Array> {
  const timeout = new AbortController();
  const combined = AbortSignal.any([timeout.signal, ...(signal ? [signal] : [])]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const disarm = () => clearTimeout(timer);
  const arm = () => {
    disarm();
    timer = setTimeout(
      () =>
        timeout.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
      timeoutMs,
    );
    timer.unref();
  };
  combined.throwIfAborted();
  arm();
  try {
    let stream: AsyncIterable<Uint8Array>;
    if (!/^https?:/i.test(location)) {
      const stat = await fs.stat(location);
      combined.throwIfAborted();
      if (!stat.isFile()) throw Error(hostText('services.portableUpdates.invalidFile'));
      stream = createReadStream(location, { signal: combined });
    } else {
      const response = await httpFetch('updates', fetcher, location, {
        signal: combined,
        redirect: 'follow',
      });
      if (!response.ok) throw new UpdateHttpError(response.status, response.headers);
      if (new URL(response.url || location).protocol !== new URL(location).protocol)
        throw Error(hostText('services.portableUpdates.protocolChanged'));
      if (!response.body) throw Error(hostText('services.portableUpdates.emptyPayload'));
      stream = response.body as unknown as AsyncIterable<Uint8Array>;
      if (resetOnProgress) arm();
    }
    for await (const chunk of stream) {
      combined.throwIfAborted();
      if (resetOnProgress && !chunk.byteLength) continue;
      if (resetOnProgress) disarm();
      yield chunk;
      combined.throwIfAborted();
      if (resetOnProgress) arm();
    }
    combined.throwIfAborted();
  } catch (error) {
    // A transport can report only AbortError, even when our idle timer fired.
    if (resetOnProgress && timeout.signal.aborted && combined.reason === timeout.signal.reason)
      throw new DownloadIdleTimeout(timeoutMs);
    throw error;
  } finally {
    disarm();
  }
}
async function readContent(location: string, fetcher: Fetcher, signal?: AbortSignal) {
  const chunks: Buffer[] = [];
  for await (const chunk of readSource(location, fetcher, signal)) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}
async function receiveFile(
  location: string,
  destination: string,
  fetcher: Fetcher,
  signal: AbortSignal,
  progress: (received: number) => void = () => {},
  expectedSize?: number,
  sizeExceededMessage?: string,
) {
  const file = await fs.open(destination, 'wx');
  const hash = createHash('sha256');
  let size = 0;
  let completed = false;
  try {
    for await (const chunk of readSource(location, fetcher, signal, 120000, true)) {
      if (expectedSize !== undefined && size + chunk.length > expectedSize)
        throw Error(sizeExceededMessage ?? hostText('services.portableUpdates.distributionHash'));
      for (let offset = 0; offset < chunk.length; offset += 64 * 1024) {
        signal.throwIfAborted();
        await file.writeFile(chunk.subarray(offset, offset + 64 * 1024));
      }
      hash.update(chunk);
      size += chunk.length;
      progress(size);
    }
    await file.sync();
    completed = true;
    return { size, sha256: hash.digest('hex') };
  } finally {
    await file.close();
    if (!completed) await fs.rm(destination, { force: true }).catch(() => {});
  }
}
function validateFeed(value: unknown, target: Pick<UpdateTarget, 'id' | 'kind'>): Feed {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(hostText('services.portableUpdates.targetMismatch'));
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== 1 || record.kind !== target.kind || record.id !== target.id)
    throw Error(hostText('services.portableUpdates.targetMismatch'));
  if (typeof record.version !== 'string')
    throw Error(hostText('services.portableUpdates.invalidPayload'));
  parseVersion(record.version);
  if (record.minimumHostVersion !== undefined) {
    if (typeof record.minimumHostVersion !== 'string')
      throw Error(hostText('services.portableUpdates.invalidPayload'));
    parseVersion(record.minimumHostVersion);
  }
  const p = record.payload;
  if (
    !p ||
    typeof p !== 'object' ||
    Array.isArray(p) ||
    typeof (p as Record<string, unknown>).file !== 'string' ||
    !safeRelative((p as Record<string, unknown>).file as string) ||
    typeof (p as Record<string, unknown>).sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test((p as Record<string, unknown>).sha256 as string) ||
    typeof (p as Record<string, unknown>).size !== 'number' ||
    !Number.isSafeInteger((p as Record<string, unknown>).size) ||
    ((p as Record<string, unknown>).size as number) <= 0 ||
    typeof (p as Record<string, unknown>).format !== 'string' ||
    !(target.kind === 'host' ? ['exe', 'zip'] : ['zip']).includes(
      (p as Record<string, unknown>).format as string,
    )
  )
    throw Error(hostText('services.portableUpdates.invalidPayload'));
  const payload = p as Record<string, unknown>;
  if (payload.url !== undefined) {
    let url: URL;
    if (typeof payload.url !== 'string')
      throw Error(hostText('services.portableUpdates.invalidPayload'));
    try {
      url = new URL(payload.url);
    } catch {
      throw Error(hostText('services.portableUpdates.invalidPayload'));
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash)
      throw Error(hostText('services.portableUpdates.invalidPayload'));
  }
  return value as Feed;
}
export async function readUpdateJson(location: string, fetcher: Fetcher, signal?: AbortSignal) {
  const bytes = await readContent(location, fetcher, signal);
  const value = json(bytes);
  if (/^https?:/i.test(location)) logHttpJsonError('updates', 200, value);
  return value;
}

export async function readUpdateText(location: string, fetcher: Fetcher, signal?: AbortSignal) {
  return (await readContent(location, fetcher, signal)).toString('utf8');
}

export async function readGithubPackage(
  repository: string,
  tag: string | undefined,
  fetcher: Fetcher,
  signal?: AbortSignal,
  expected?: Pick<UpdateTarget, 'id' | 'kind'>,
) {
  const location = tag
    ? repositoryAssetUrl(repository, tag, 'update.json')
    : repositoryUpdateUrl(repository);
  let candidate: Awaited<ReturnType<typeof readPackageFeed>>;
  try {
    candidate = await readPackageFeed(location, fetcher, signal, expected);
  } catch (error) {
    if (error instanceof UpdateHttpError && error.status === 404 && !tag) return undefined;
    throw error;
  }
  const release = candidate.feed.release;
  const folder = repository.split('/')[2];
  if (folder && (candidate.feed.kind !== 'applet' || (tag ?? release?.tag) !== folder + '-v' + candidate.feed.version))
    throw Error(hostText('services.portableUpdates.invalidPayload'));
  if (
    !tag &&
    (typeof release?.tag !== 'string' ||
      !/^[a-z0-9][a-z0-9._+-]*$/i.test(release.tag) ||
      typeof release.publishedAt !== 'string' ||
      !Number.isFinite(Date.parse(release.publishedAt)) ||
      typeof candidate.feed.payload.url !== 'string')
  )
    throw Error(hostText('services.portableUpdates.feedMissing'));
  const payload = repositoryAssetUrl(repository, tag ?? release!.tag, candidate.feed.payload.file);
  const actualUrl = new URL(candidate.payload);
  const expectedUrl = new URL(payload);
  const repositoryPath = (url: URL) =>
    url.pathname
      .split('/')
      .map((part, index) => (index === 1 || index === 2 ? part.toLowerCase() : part))
      .join('/');
  if (
    actualUrl.origin !== expectedUrl.origin ||
    repositoryPath(actualUrl) !== repositoryPath(expectedUrl) ||
    actualUrl.search ||
    actualUrl.hash ||
    actualUrl.username ||
    actualUrl.password ||
    (tag && release && release.tag !== tag)
  )
    throw Error(hostText('services.portableUpdates.invalidPayload'));
  return { ...candidate, release };
}

async function resolveFeedSource(
  source: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
  expected?: Pick<UpdateTarget, 'id' | 'kind'>,
) {
  // Both callers validate the source before resolving a directory or feed.
  let location = source;
  const github = githubRepositorySource(source);
  if (github) {
    const candidate = await readGithubPackage(
      github.repository,
      github.tag,
      fetcher,
      signal,
      expected,
    );
    if (!candidate) throw new UnpublishedRelease();
    return candidate;
  } else if (/^https?:/i.test(source)) {
    if (source.endsWith('/')) location = new URL('update.json', source).href;
  } else if ((await fs.stat(source)).isDirectory()) location = path.join(source, 'update.json');
  return readPackageFeed(location, fetcher, signal, expected);
}

async function readPackageFeed(
  location: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
  expected?: Pick<UpdateTarget, 'id' | 'kind'>,
) {
  const raw = await readUpdateJson(location, fetcher, signal);
  if (
    !expected &&
    (typeof raw?.id !== 'string' ||
      !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(raw.id) ||
      !safeRelative(raw.id))
  )
    throw Error(hostText('services.portableUpdates.appletIdMissing'));
  const feed = validateFeed(
    raw,
    expected ?? { kind: raw.kind === 'host' ? 'host' : 'applet', id: raw.id },
  );
  const payload =
    feed.payload.url ??
    (/^https?:/i.test(location)
      ? new URL(feed.payload.file, location).href
      : path.join(path.dirname(location), feed.payload.file));
  return { feed, payload, version: feed.version };
}
async function copyTree(
  source: string,
  destination: string,
  signal: AbortSignal,
  progress: (bytes: number) => void,
  budget = { bytes: 0, files: 0, bounded: false },
) {
  signal.throwIfAborted();
  const stat = await fs.lstat(source);
  if (stat.isSymbolicLink()) throw Error(hostText('services.portableUpdates.sourceLink'));
  if (stat.isDirectory()) {
    await fs.mkdir(destination, { recursive: true });
    for (const entry of await fs.readdir(source)) {
      if (budget.bounded && entry === '.transactions') throw Error(hostText('services.portableUpdates.invalidFilename'));
      if (!safeRelative(entry)) throw Error(hostText('services.portableUpdates.invalidFilename'));
      // Generated update packages are distribution metadata, not installed Applet files.
      if (entry === 'update.json' || entry === 'update.zip') continue;
      await copyTree(
        path.join(source, entry),
        path.join(destination, entry),
        signal,
        progress,
        budget,
      );
    }
  } else {
    if (!stat.isFile()) throw Error(hostText('services.portableUpdates.sourceLimit'));
    budget.files++;
    budget.bytes += stat.size;
    if (budget.bounded && (budget.files > 10000 || budget.bytes > 512 * 1024 * 1024))
      throw Error(hostText('services.portableUpdates.sourceLimit'));
    await fs.copyFile(source, destination);
    signal.throwIfAborted();
    progress(budget.bytes);
  }
}
async function fileSha256(file: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const hash = createHash('sha256');
  const stream = createReadStream(file, signal ? { signal } : undefined);
  for await (const chunk of stream) {
    signal?.throwIfAborted();
    hash.update(chunk);
  }
  signal?.throwIfAborted();
  return hash.digest('hex');
}
export async function treeHash(directory: string, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  if ((await fs.lstat(directory)).isSymbolicLink())
    throw Error(hostText('services.portableUpdates.destinationLink'));
  const files: string[] = [];
  async function walk(current: string) {
    for (const entry of await fs.readdir(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw Error(hostText('services.portableUpdates.preparedLink'));
      if (entry.isDirectory()) await walk(file);
      else if (!entry.isFile()) throw Error(hostText('services.portableUpdates.preparedLink'));
      else files.push(path.relative(directory, file).replace(/\\/g, '/'));
    }
  }
  await walk(directory);
  const hash = createHash('sha256');
  for await (const result of orderedReads(files.sort(), 4, async (file) => {
    const digest = await fileSha256(path.join(directory, file), signal);
    return `${file}\0${digest}\n`;
  })) {
    if (result.status === 'rejected') throw result.reason;
    hash.update(result.value);
  }
  signal?.throwIfAborted();
  return hash.digest('hex');
}
export class PortableUpdates {
  private packagePlans = new Map<
    string,
    {
      preview: AppletPackagePlan;
      owner?: symbol;
      temporary: string;
      target: UpdateTarget;
      staged?: string;
      sha256: string;
    }
  >();
  private packagePreview?: { owner?: symbol };
  private packageOperation?: {
    id: string;
    status: 'preparing' | 'handed-off' | 'failed' | 'completed';
    result?: { ok: boolean; message: string };
  };
  recordPackageResult(result: { operationId?: unknown; ok?: unknown; message?: unknown }) {
    if (typeof result.operationId === 'string' && /^[a-f0-9-]{36}$/i.test(result.operationId))
      this.packageOperation = {
        id: result.operationId,
        status: 'completed',
        result: { ok: result.ok === true, message: String(result.message ?? '') },
      };
  }
  packageStatus(id: unknown) {
    if (typeof id !== 'string')
      throw Error(hostText('services.portableUpdates.invalidOperationId'));
    if (this.state.completion?.operationId === id)
      return { id, status: 'completed', result: this.state.completion };
    return this.packageOperation?.id === id
      ? { ...this.packageOperation }
      : { id, status: this.packagePlans.has(id) ? 'prepared' : 'unknown' };
  }
  get packagesAvailable() {
    return (this.supported || !!this.options.appletPackages) && !!this.options.executable;
  }
  get appletState(): UpdateState {
    return this.options.appletPackages ? { ...this.state, supported: true } : this.state;
  }
  private temporary() {
    return this.options.appletPackages?.temporary() ?? fs.mkdtemp(path.join(os.tmpdir(), 'AppDock-update-'));
  }
  canManageApplet(id: string) {
    const target = this.options.targets().find((t) => t.kind === 'applet' && t.id === id);
    return (
      this.packagesAvailable &&
      !!target &&
      path.resolve(path.dirname(target.destination)).toLowerCase() ===
        path.resolve(this.options.baseDirectory, 'extensions').toLowerCase()
    );
  }
  state: UpdateState = { busy: false, phase: '', results: [] };
  private controller?: AbortController;
  private lastCheckedHostSource?: string;
  private checking = false;
  private nextCheckAt = 0;
  cancel(): boolean {
    if (!this.state.busy || !this.state.cancellable || !this.controller) return false;
    this.state.cancellable = false;
    this.state.phase = hostText('services.portableUpdates.cancelling');
    this.controller.abort();
    this.options.changed();
    return true;
  }
  constructor(
    private options: {
      supported?: boolean;
      appletPackages?: AppletPackageAdapter;
      targets(): UpdateTarget[];
      settings(): UpdateSettings;
      hostVersion: string;
      helper: string;
      executable: string;
      restartArgs: string[];
      baseDirectory: string;
      stateDirectory?: string;
      cleanupPending?: boolean;
      fetcher?: Fetcher;
      changed(): void;
      checkCatalog?(signal: AbortSignal): Promise<void>;
      checkDeferred?(message: string): void;
      notified?(
        notice: NonNullable<UpdateState['notice']>,
        safeMessage: string,
        attention?: boolean,
      ): void;
      confirm(names: string[], mode?: 'host-first'): Promise<boolean>;
      shutdown(): void;
      prepareShutdown?(): Promise<boolean>;
      cancelShutdown?(): void;
      processIds(): number[];
      log(message: string): void;
      validateApplet?(folder: string): void;
    },
  ) {
    if (!this.supported) this.state.supported = false;
  }
  private get supported() {
    return this.options.supported ?? process.platform === 'win32';
  }
  private requireSupport() {
    if (!this.supported && !this.options.appletPackages) throw Error(hostText('corePlugins.unavailable'));
  }
  private get fetcher() {
    return this.options.fetcher ?? fetch;
  }
  private update(result: UpdateResult) {
    this.state.results = [...this.state.results.filter((item) => item.id !== result.id), result];
    this.options.changed();
  }
  private async candidate(
    target: UpdateTarget,
    hostVersion: string,
  ): Promise<Candidate | undefined> {
    const source = target.source.trim();
    if (this.options.appletPackages) this.options.appletPackages.validateSource(source);
    else validateUpdateSource(source);
    if (!source) return;
    if (
      !/^https?:|^github:/i.test(source) &&
      (await fs.stat(source)).isDirectory() &&
      target.kind === 'applet' &&
      !(await fs.stat(path.join(source, 'update.json')).catch(() => null))
    ) {
      const manifest = json(
        await readContent(
          path.join(source, 'extension.json'),
          this.fetcher,
          this.controller?.signal,
        ),
      );
      if (manifest.id !== target.id || manifest.apiVersion !== 1)
        throw Error(hostText('services.portableUpdates.sourceIdMismatch'));
      parseVersion(manifest.version);
      if (
        manifest.minimumHostVersion &&
        compareVersions(manifest.minimumHostVersion, hostVersion) > 0
      )
        throw new HostUpdateRequired(manifest.minimumHostVersion);
      return { target, directory: source, version: manifest.version };
    }
    const candidate = await resolveFeedSource(
      source,
      this.fetcher,
      this.controller?.signal,
      target,
    );
    if (
      candidate.feed.minimumHostVersion &&
      compareVersions(candidate.feed.minimumHostVersion, hostVersion) > 0
    )
      throw new HostUpdateRequired(candidate.feed.minimumHostVersion);
    return { target, ...candidate };
  }
  private async checkTarget(
    target: UpdateTarget,
    hostVersion = this.options.hostVersion,
  ): Promise<{ result: UpdateResult; candidate?: Candidate; requiredHostVersion?: string }> {
    if (target.kind === 'host') this.lastCheckedHostSource = target.source;
    const github =
      target.source.match(/^github:(.+)$/i) ??
      target.source.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)(?:\/releases.*)?$/i);
    const base = {
      id: target.id,
      name: target.name,
      currentVersion: target.version,
      checkedAt: new Date().toISOString(),
      releaseUrl: github ? `https://github.com/${github[1].split('/').slice(0, 2).join('/')}/releases` : undefined,
    };
    try {
      const candidate = await this.candidate(target, hostVersion);
      if (!candidate) return { result: { ...base, status: 'unsupported' } };
      const comparison = compareVersions(candidate.version, target.version);
      const installable =
        comparison > 0 || (comparison === 0 && this.options.settings().allowSameVersion);
      return {
        candidate,
        result: {
          ...base,
          status: comparison > 0 ? 'available' : 'current',
          latestVersion: candidate.version,
          installable,
        },
      };
    } catch (error) {
      this.controller?.signal.throwIfAborted();
      return {
        result: {
          ...base,
          status:
            error instanceof UnpublishedRelease
              ? 'unpublished'
              : error instanceof HostUpdateRequired
                ? 'incompatible'
                : 'error',
          message: String(error).replace(/^Error: /, ''),
        },
        requiredHostVersion:
          error instanceof HostUpdateRequired ? error.minimumHostVersion : undefined,
      };
    }
  }
  private begin(phase: string) {
    if (this.state.busy || this.packagePlans.size)
      throw Error(hostText('services.portableUpdates.pendingDialog'));
    this.controller = new AbortController();
    this.state.busy = true;
    this.state.cancellable = true;
    this.state.progress = undefined;
    this.state.completion = undefined;
    this.state.notice = undefined;
    this.state.phase = phase;
    this.options.changed();
  }
  private notice(
    kind: NonNullable<UpdateState['notice']>['kind'],
    message: string,
    safeMessage = kind === 'error' ? hostText('services.portableUpdates.operationFailed') : message,
    attention = false,
  ) {
    this.state.notice = { id: randomUUID(), kind, message };
    try {
      this.options.notified?.(this.state.notice, safeMessage, attention);
    } catch {
      /* Preserve update outcome. */
    }
  }
  private checkedNotice(results: UpdateResult[], notifyCurrent = false) {
    const available = results.filter((result) => result.status === 'available');
    const failed = results.filter((result) => result.status === 'error');
    const incompatible = results.some((result) => result.status === 'incompatible');
    const skipped = results.filter(
      (result) => result.status === 'unsupported' || result.status === 'unpublished',
    );
    const updates =
      available.length === 1
        ? hostText('services.portableUpdates.availableSingle', {
            name: String(available[0].name),
            version: String(available[0].latestVersion),
          })
        : hostText('services.portableUpdates.availableCount', { count: String(available.length) });
    if (available.length)
      this.notice(
        'available',
        skipped.length
          ? hostText('services.portableUpdates.updatesWithSkipped', {
              updates,
              count: skipped.length,
            })
          : updates,
        skipped.length
          ? hostText('services.portableUpdates.availableWithSkipped', {
              count: available.length,
              skipped: skipped.length,
            })
          : hostText('services.portableUpdates.availableCount', { count: available.length }),
      );
    if (failed.length) {
      const failure = hostText('services.portableUpdates.checkFailures', {
        count: failed.length,
        name: String(failed[0].name),
        message: failed[0].message ?? hostText('services.portableUpdates.checkSource'),
      });
      this.notice(
        'error',
        available.length
          ? hostText('services.portableUpdates.updatesWithFailure', { updates, failure })
          : failure,
      );
    } else if (incompatible) {
      const message = hostText('services.portableUpdates.hostUpdateRequired');
      this.notice('info', message, message, true);
    } else if (available.length) return;
    else if (!notifyCurrent) return;
    else if (skipped.length)
      this.notice(
        'info',
        hostText('services.portableUpdates.noUpdatesWithSkipped', {
          count: String(skipped.length),
        }),
      );
    else
      this.notice(
        'info',
        results.length
          ? hostText('services.portableUpdates.upToDate')
          : hostText('services.portableUpdates.noTargets'),
      );
  }
  async checkHostOnAboutOpen(): Promise<void> {
    if (!this.supported || !this.options.settings().checkHostOnAboutOpen || this.state.busy || this.packagePlans.size)
      return;
    const host = this.options.targets().find((target) => target.kind === 'host');
    if (!host?.source.trim()) return;
    const checkedAt = this.state.results.find((result) => result.id === host.id)?.checkedAt;
    const checked = checkedAt ? Date.parse(checkedAt) : NaN;
    if (
      this.lastCheckedHostSource === host.source &&
      Number.isFinite(checked) &&
      Date.now() - checked < 60 * 60 * 1000
    )
      return;
    await this.check([host.id]);
  }
  async check(ids?: string[], silent = false): Promise<UpdateState> {
    this.requireSupport();
    if (this.checking) {
      if (!silent)
        this.options.checkDeferred?.(hostText('services.portableUpdates.checkAlreadyRunning'));
      return structuredClone(this.state);
    }
    const seconds = Math.ceil((this.nextCheckAt - Date.now()) / 1000);
    if (seconds > 0) {
      if (!silent)
        this.options.checkDeferred?.(
          hostText('services.portableUpdates.checkCooldown', { seconds }),
        );
      return structuredClone(this.state);
    }
    this.begin(hostText('services.portableUpdates.checking'));
    this.checking = true;
    try {
      const results: UpdateResult[] = [];
      const selected = ids && new Set(ids);
      const targets = this.options.targets().filter((t) =>
        (!this.options.appletPackages || t.kind === 'applet') && (!selected || selected.has(t.id)));
      const signal = this.controller!.signal;
      const busySources = new Map<string, Promise<void>>();
      for await (const checked of orderedReads(targets, 4, (target) => {
        // Several installed entries may point at the same feed. Don't issue competing reads.
        const source = target.source.trim();
        const previous = busySources.get(source);
        const start = () => {
          signal.throwIfAborted();
          return this.checkTarget(target);
        };
        const check = previous ? previous.then(start) : start();
        const done = check.then(
          () => {},
          () => {},
        );
        busySources.set(source, done);
        void done.then(() => {
          if (busySources.get(source) === done) busySources.delete(source);
        });
        return check;
      })) {
        signal.throwIfAborted();
        if (checked.status === 'rejected') throw checked.reason;
        const { result } = checked.value;
        results.push(result);
        this.update(result);
      }
      if (!silent) this.checkedNotice(results);
      signal.throwIfAborted();
      await this.options.checkCatalog?.(signal);
      signal.throwIfAborted();
      this.state.phase = '';
    } catch (error) {
      if (!this.controller?.signal.aborted) {
        this.notice('error', String(error).replace(/^Error: /, ''));
        throw error;
      }
      this.state.phase = hostText('services.portableUpdates.checkCancelled');
      if (!silent) this.notice('info', this.state.phase);
    } finally {
      // A completed, failed or cancelled check all count toward the shared click guard.
      // No delayed check is queued; the next explicit/automatic request must try again.
      this.nextCheckAt = Date.now() + 60_000;
      this.checking = false;
      this.state.busy = false;
      this.state.cancellable = false;
      this.controller = undefined;
      this.options.changed();
    }
    return structuredClone(this.state);
  }
  async install(scope: string): Promise<UpdateState> {
    this.requireSupport();
    if (this.options.appletPackages && (scope === 'host' || scope === 'all'))
      throw Error(hostText('corePlugins.unavailable'));
    if (this.options.cleanupPending) {
      const message = hostText('services.index.updateCleanupPending');
      this.state.phase = message;
      this.notice('info', message);
      this.options.changed();
      return structuredClone(this.state);
    }
    this.begin(hostText('services.portableUpdates.preparing'));
    const signal = this.controller!.signal;
    let temporary: string | undefined;
    let handedOff = false;
    try {
      const targets = this.options
        .targets()
        .filter(
          (t) => scope === 'all' || (scope === 'applets' ? t.kind === 'applet' : t.id === scope),
        );
      if (this.options.appletPackages && targets.some((t) => t.kind !== 'applet' || !this.canManageApplet(t.id)))
        throw Error(hostText('services.portableUpdates.targetMismatch'));
      // Keep confirmation order stable; Applet validation runs in the currently running host.
      if (scope === 'all')
        targets.sort((a, b) => Number(b.kind === 'host') - Number(a.kind === 'host'));
      if (!targets.length) throw Error(hostText('services.portableUpdates.noTargetsForApply'));
      if (!this.options.executable)
        throw Error(hostText('services.portableUpdates.portableRequired'));
      const candidates: Candidate[] = [];
      const results: UpdateResult[] = [];
      const hostVersion = this.options.hostVersion;
      const requiredHostVersions: string[] = [];
      for (const target of targets) {
        signal.throwIfAborted();
        const checked = await this.checkTarget(target, hostVersion);
        results.push(checked.result);
        this.update(checked.result);
        if (target.kind === 'applet' && checked.requiredHostVersion)
          requiredHostVersions.push(checked.requiredHostVersion);
        if (checked.candidate && checked.result.installable) {
          candidates.push(checked.candidate);
        }
      }
      const hostFirst = scope === 'all' && requiredHostVersions.length > 0;
      if (hostFirst) {
        const host = candidates.find((candidate) => candidate.target.kind === 'host');
        if (
          !host ||
          requiredHostVersions.some((minimum) => compareVersions(host.version, minimum) < 0)
        ) {
          this.checkedNotice(results.filter((result) => result.status === 'error'));
          this.state.phase = hostText('services.portableUpdates.hostUpdateFirstInstructions');
          this.notice('info', this.state.phase, this.state.phase, true);
          return { ...structuredClone(this.state), busy: false, cancellable: false };
        }
        // Reuse the checked host package and the normal validation/handoff after one approval.
        candidates.splice(0, candidates.length, host);
      }
      if (!candidates.length) {
        this.state.phase = hostText('services.portableUpdates.noApplicableUpdates');
        this.checkedNotice(results, true);
        return { ...structuredClone(this.state), busy: false, cancellable: false };
      }
      signal.throwIfAborted();
      this.state.cancellable = false;
      this.state.phase = hostText('services.portableUpdates.awaitingConfirmation');
      this.options.changed();
      if (
        !(await this.options.confirm(
          candidates.map((c) => `${c.target.name} ${c.target.version} → ${c.version}`),
          hostFirst ? 'host-first' : undefined,
        ))
      ) {
        this.state.phase = hostText('services.portableUpdates.cancelled');
        const message = hostFirst
          ? hostText('services.portableUpdates.hostUpdateFirstInstructions')
          : this.state.phase;
        this.notice('info', message, message, hostFirst);
        return { ...structuredClone(this.state), busy: false, cancellable: false };
      }
      signal.throwIfAborted();
      this.state.cancellable = true;
      temporary = await this.temporary();
      const helper = path.join(temporary, 'AppDock.Updater.exe');
      if (!this.options.appletPackages) await fs.copyFile(this.options.helper, helper);
      const items: {
        kind: string;
        id: string;
        version: string;
        source: string;
        destination: string;
        sha256?: string;
        operation?: string;
        previousSha256?: string;
      }[] = [];
      for (const [index, candidate] of candidates.entries()) {
        signal.throwIfAborted();
        this.state.phase = hostText('services.portableUpdates.downloading', {
          name: String(candidate.target.name),
        });
        this.state.progress = {
          id: candidate.target.id,
          name: candidate.target.name,
          index: index + 1,
          count: candidates.length,
          receivedBytes: 0,
          totalBytes: candidate.feed?.payload.size,
        };
        this.options.changed();
        let lastNotice = 0;
        const report = (receivedBytes: number) => {
          this.state.progress!.receivedBytes = receivedBytes;
          if (Date.now() - lastNotice >= 100 || receivedBytes === this.state.progress!.totalBytes) {
            lastNotice = Date.now();
            this.options.changed();
          }
        };
        const staged = path.join(temporary, `payload-${index}`);
        if (candidate.directory) await copyTree(candidate.directory, staged, signal, report,
          { bytes: 0, files: 0, bounded: !!this.options.appletPackages });
        else {
          if (this.options.appletPackages && candidate.feed!.payload.size > 512 * 1024 * 1024)
            throw Error(hostText('services.portableUpdates.sourceLimit'));
          const archive = candidate.feed!.payload.format === 'exe' ? staged : `${staged}.zip`;
          const received = await receiveFile(
            candidate.payload!,
            archive,
            this.fetcher,
            signal,
            report,
            candidate.feed!.payload.size,
            hostText('services.portableUpdates.hashMismatch', {
              name: String(candidate.target.name),
            }),
          );
          this.state.phase = hostText('services.portableUpdates.verifying', {
            name: String(candidate.target.name),
          });
          this.options.changed();
          if (
            received.size !== candidate.feed!.payload.size ||
            received.sha256 !== candidate.feed!.payload.sha256.toLowerCase()
          )
            throw Error(
              hostText('services.portableUpdates.hashMismatch', {
                name: String(candidate.target.name),
              }),
            );
          if (candidate.feed!.payload.format !== 'exe') {
            if (this.options.appletPackages)
              await this.options.appletPackages.extract(archive, staged, signal);
            else await execute(
              helper,
              [candidate.target.kind === 'host' ? '--extract-host' : '--extract', archive, staged],
              {
                windowsHide: true,
                timeout: 120000,
                signal,
              },
            );
          }
        }
        if (candidate.target.kind === 'applet') {
          const m = json(
            await readContent(
              path.join(staged, 'extension.json'),
              this.fetcher,
              this.controller?.signal,
            ),
          );
          if (
            m.id !== candidate.target.id ||
            m.version !== candidate.version ||
            m.apiVersion !== 1 ||
            !safeRelative(m.entry)
          )
            throw Error(hostText('services.portableUpdates.manifestMismatch'));
          if (!['node', 'native', 'dotnet'].includes(m.runtime))
            throw Error(hostText('services.portableUpdates.invalidRuntime'));
          if (m.minimumHostVersion && compareVersions(m.minimumHostVersion, hostVersion) > 0)
            throw new HostUpdateRequired(m.minimumHostVersion, candidate.target.id);
          await fs.access(path.join(staged, m.entry));
          if (this.options.appletPackages) this.options.appletPackages.validate(staged);
          else readManifest(staged);
        } else if (candidate.feed!.payload.format === 'zip') {
          const plan = await execute(
            helper,
            ['--plan-host', staged, this.options.baseDirectory, candidate.version],
            {
              windowsHide: true,
              timeout: 120000,
              maxBuffer: Infinity,
              signal,
            },
          );
          items.push(...JSON.parse(plan.stdout));
          continue;
        } else {
          const handle = await fs.open(staged, 'r');
          const header = Buffer.alloc(2);
          let bytesRead = 0;
          try {
            ({ bytesRead } = await handle.read(header, 0, 2, 0));
          } finally {
            await handle.close();
          }
          if (bytesRead < 2 || header[0] !== 0x4d || header[1] !== 0x5a)
            throw Error(hostText('services.portableUpdates.exeRequired'));
        }
        items.push({
          kind: candidate.target.kind,
          id: candidate.target.id,
          version: candidate.version,
          source: staged,
          destination: candidate.target.destination,
          sha256:
            candidate.target.kind === 'host'
              ? candidate.feed!.payload.sha256
              : await treeHash(staged, signal),
        });
      }
      signal.throwIfAborted();
      this.state.cancellable = false;
      this.state.progress = undefined;
      this.state.phase = hostText('services.portableUpdates.preparingRestart');
      this.options.changed();
      const jobItems = await Promise.all(
        items.map(async (item) =>
          item.operation
            ? item
            : {
                ...item,
                operation: 'update',
                previousSha256:
                  item.kind === 'host'
                    ? await fileSha256(item.destination)
                    : await treeHash(item.destination),
              },
        ),
      );
      if (this.options.prepareShutdown && !(await this.options.prepareShutdown())) {
        this.state.phase = hostText('services.portableUpdates.cancelledUnchanged');
        return structuredClone(this.state);
      }
      await this.handoff(temporary, jobItems);
      handedOff = true;
      this.state.phase = hostText('services.portableUpdates.applying');
      this.options.changed();
      this.options.shutdown();
      return structuredClone(this.state);
    } catch (error) {
      if (signal.aborted) {
        this.state.phase = hostText('services.portableUpdates.cancelledUnchanged');
        this.notice('info', this.state.phase);
      } else if (error instanceof DownloadIdleTimeout) {
        this.state.phase = error.message;
        this.notice('error', error.message, error.message);
        throw error;
      } else if (error instanceof HostUpdateRequired) {
        const result = this.state.results.find((item) => item.id === error.targetId);
        if (result)
          this.update({
            ...result,
            status: 'incompatible',
            installable: false,
            message: error.message,
          });
        this.state.phase = error.message;
        this.notice('info', error.message, error.message, true);
      } else {
        this.state.phase = String(error).replace(/^Error: /, '');
        this.notice('error', this.state.phase);
        throw error;
      }
    } finally {
      if (!handedOff) {
        this.options.cancelShutdown?.();
        if (temporary) await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
        this.state.busy = false;
        this.state.cancellable = false;
        this.state.progress = undefined;
        this.controller = undefined;
        this.options.changed();
      }
    }
    return structuredClone(this.state);
  }
  cancelPackagePreview(owner?: symbol) {
    return this.packagePreview && this.packagePreview.owner === owner ? this.cancel() : false;
  }
  async discardPackagePlan(id: unknown, appletId?: string, owner?: symbol) {
    if (typeof id !== 'string') return;
    const plan = this.packagePlans.get(id);
    if (!plan || plan.owner !== owner) return;
    this.assertUninstallScope(plan.preview, appletId);
    this.packagePlans.delete(id);
    await fs.rm(plan.temporary, { recursive: true, force: true });
  }
  async discardPackagePlans(owner?: symbol) {
    this.cancelPackagePreview(owner);
    await Promise.all(
      [...this.packagePlans.keys()].map((id) => this.discardPackagePlan(id, undefined, owner)),
    );
  }
  private finishPreview() {
    this.packagePreview = undefined;
    this.controller = undefined;
    this.state.busy = false;
    this.state.cancellable = false;
    this.state.phase = '';
    this.state.progress = undefined;
    this.options.changed();
  }
  private async assertNewApplet(id: string) {
    if (
      !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(id) ||
      !safeRelative(id) ||
      id === 'appdock.default-shell'
    )
      throw Error(hostText('services.portableUpdates.invalidInstallId'));
    const root = path.join(this.options.baseDirectory, 'extensions');
    if (
      this.options.targets().some((t) => t.id === id) ||
      (await fs.lstat(path.join(root, id)).catch(() => null))
    )
      throw Error(hostText('services.portableUpdates.alreadyInstalled'));
    for (const dir of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!dir.isDirectory() || dir.name === '.transactions') continue;
      const file = path.join(root, dir.name, 'extension.json');
      const m = await readContent(file, this.fetcher)
        .then(json)
        .catch(() => undefined);
      if (m?.id === id) throw Error(hostText('services.portableUpdates.duplicateInstallFolder'));
    }
  }
  async prepareAppletInstall(
    input: unknown,
    owner?: symbol,
  ): Promise<AppletPackagePlan | undefined> {
    this.requireSupport();
    if (this.options.cleanupPending) throw Error(hostText('services.index.updateCleanupPending'));
    if (!this.packagesAvailable)
      throw Error(hostText('services.portableUpdates.portableInstallRequired'));
    if (typeof input !== 'string' || !input.trim())
      throw Error(hostText('services.portableUpdates.sourceRequired'));
    const source = input.trim();
    if (this.options.appletPackages) this.options.appletPackages.validateSource(source);
    else validateUpdateSource(source);
    if (this.state.busy) throw Error(hostText('services.portableUpdates.packageBusy'));
    this.begin(hostText('services.portableUpdates.retrievingApplet'));
    this.packagePreview = { owner };
    const signal = this.controller!.signal;
    let temporary: string | undefined;
    try {
      signal.throwIfAborted();
      let directory: string | undefined;
      if (!/^https?:|^github:/i.test(source)) {
        const sourceStat = await fs.lstat(source);
        if (sourceStat.isSymbolicLink())
          throw Error(hostText('services.portableUpdates.distributionLink'));
        if (
          sourceStat.isDirectory() &&
          !(await fs.lstat(path.join(source, 'update.json')).catch(() => undefined))
        )
          directory = source;
      }
      const candidate = directory
        ? undefined
        : await resolveFeedSource(source, this.fetcher, signal);
      if (candidate && candidate.feed.kind !== 'applet')
        throw Error(hostText('services.portableUpdates.targetMismatch'));
      // Read compatibility before using this host's full manifest schema.
      const original = directory
        ? json(await readContent(path.join(directory, 'extension.json'), this.fetcher, signal))
        : candidate!.feed;
      if (directory && original.apiVersion !== 1)
        throw Error(hostText('services.portableUpdates.distributionManifest'));
      parseVersion(original.version);
      await this.assertNewApplet(original.id);
      if (
        original.minimumHostVersion &&
        compareVersions(original.minimumHostVersion, this.options.hostVersion) > 0
      )
        throw new HostUpdateRequired(original.minimumHostVersion);
      if (directory) readManifest(directory);
      temporary = await this.temporary();
      const helper = path.join(temporary, 'AppDock.Updater.exe');
      if (!this.options.appletPackages) await fs.copyFile(this.options.helper, helper);
      const staged = path.join(temporary, 'payload');
      if (directory) await copyTree(directory, staged, signal, () => {},
        { bytes: 0, files: 0, bounded: !!this.options.appletPackages });
      else {
        if (this.options.appletPackages && candidate!.feed.payload.size > 512 * 1024 * 1024)
          throw Error(hostText('services.portableUpdates.sourceLimit'));
        const archive = path.join(temporary, 'package.zip');
        const received = await receiveFile(
          candidate!.payload,
          archive,
          this.fetcher,
          signal,
          () => {},
          candidate!.feed.payload.size,
          hostText('services.portableUpdates.distributionHash'),
        );
        if (
          received.size !== candidate!.feed.payload.size ||
          received.sha256 !== candidate!.feed.payload.sha256.toLowerCase()
        )
          throw Error(hostText('services.portableUpdates.distributionHash'));
        if (this.options.appletPackages) await this.options.appletPackages.extract(archive, staged, signal);
        else await execute(helper, ['--extract', archive, staged], {
          windowsHide: true,
          timeout: 120000,
          signal,
        });
      }
      const stagedManifest = json(
        await readContent(path.join(staged, 'extension.json'), this.fetcher, signal),
      );
      if (
        stagedManifest.apiVersion !== 1 ||
        stagedManifest.id !== original.id ||
        stagedManifest.version !== original.version ||
        !safeRelative(stagedManifest.entry)
      )
        throw Error(hostText('services.portableUpdates.distributionManifest'));
      if (
        stagedManifest.minimumHostVersion &&
        compareVersions(stagedManifest.minimumHostVersion, this.options.hostVersion) > 0
      )
        throw new HostUpdateRequired(stagedManifest.minimumHostVersion);
      const m = this.options.appletPackages?.validate(staged) ?? readManifest(staged);
      this.options.validateApplet?.(staged);
      signal.throwIfAborted();
      const preview: AppletPackagePlan = {
        planId: randomUUID(),
        operation: 'install',
        id: m.id,
        name: m.displayName ?? m.name,
        version: m.version,
        runtime: m.runtime,
        minimumHostVersion: m.minimumHostVersion,
        updateSource: m.updateRepository ? `github:${m.updateRepository}` : '',
      };
      const target: UpdateTarget = {
        id: m.id,
        name: preview.name,
        version: m.version,
        source,
        kind: 'applet',
        destination: path.join(this.options.baseDirectory, 'extensions', m.id),
      };
      const sha256 = await treeHash(staged, signal);
      signal.throwIfAborted();
      this.packagePlans.set(preview.planId, {
        owner,
        preview,
        temporary,
        target,
        staged,
        sha256,
      });
      temporary = undefined;
      return preview;
    } catch (error) {
      if (!signal.aborted) {
        if (!(error instanceof HostUpdateRequired)) throw error;
        this.notice('info', error.message, error.message, true);
      }
      return undefined;
    } finally {
      if (temporary) await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
      this.finishPreview();
    }
  }
  async prepareAppletUninstall(id: unknown, owner?: symbol): Promise<AppletPackagePlan> {
    this.requireSupport();
    if (this.options.cleanupPending) throw Error(hostText('services.index.updateCleanupPending'));
    if (typeof id !== 'string' || !this.canManageApplet(id))
      throw Error(hostText('services.portableUpdates.uninstallForbidden'));
    if (this.state.busy) throw Error(hostText('services.portableUpdates.packageBusy'));
    this.begin(hostText('services.portableUpdates.checkingRemoval'));
    this.packagePreview = { owner };
    const signal = this.controller!.signal;
    let temporary: string | undefined;
    try {
      signal.throwIfAborted();
      const target = this.options.targets().find((t) => t.id === id)!;
      const manifest = readManifest(target.destination);
      if (manifest.id !== target.id || manifest.version !== target.version)
        throw Error(hostText('services.portableUpdates.targetChanged'));
      const sha256 = await treeHash(target.destination, signal);
      temporary = await this.temporary();
      if (!this.options.appletPackages) await fs.copyFile(this.options.helper, path.join(temporary, 'AppDock.Updater.exe'));
      const preview: AppletPackagePlan = {
        planId: randomUUID(),
        operation: 'uninstall',
        id,
        name: target.name,
        version: target.version,
      };
      signal.throwIfAborted();
      this.packagePlans.set(preview.planId, {
        owner,
        preview,
        target: { ...target },
        temporary,
        sha256,
      });
      temporary = undefined;
      return preview;
    } finally {
      if (temporary) await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
      this.finishPreview();
    }
  }
  private assertUninstallScope(plan: AppletPackagePlan, appletId?: string) {
    if (appletId !== undefined && (plan.id !== appletId || plan.operation !== 'uninstall'))
      throw Error(hostText('services.portableUpdates.uninstallForbidden'));
  }
  async applyAppletPackage(id: unknown, appletId?: string, owner?: symbol) {
    this.requireSupport();
    if (typeof id !== 'string') throw Error(hostText('services.portableUpdates.invalidPlan'));
    const plan = this.packagePlans.get(id);
    if (!plan || plan.owner !== owner) throw Error(hostText('services.portableUpdates.stalePlan'));
    this.assertUninstallScope(plan.preview, appletId);
    if (this.state.busy) throw Error(hostText('services.portableUpdates.packageBusy'));
    this.packagePlans.delete(id);
    this.begin(hostText('services.portableUpdates.preparingRestart'));
    this.packageOperation = { id, status: 'preparing' };
    let handedOff = false;
    try {
      const { preview, target } = plan;
      if (preview.operation === 'install') {
        await this.assertNewApplet(target.id);
        this.options.validateApplet?.(plan.staged!);
        if ((await treeHash(plan.staged!)) !== plan.sha256)
          throw Error(hostText('services.portableUpdates.preparedChanged'));
      } else {
        if (
          !this.canManageApplet(target.id) ||
          (await treeHash(target.destination)) !== plan.sha256
        )
          throw Error(hostText('services.portableUpdates.removalTargetChanged'));
      }
      this.state.cancellable = false;
      if (this.options.prepareShutdown && !(await this.options.prepareShutdown())) {
        this.packageOperation = { id, status: 'failed' };
        return structuredClone(this.state);
      }
      await this.handoff(
        plan.temporary,
        [
          {
            operation: preview.operation,
            kind: 'applet',
            id: target.id,
            version: target.version,
            destination: target.destination,
            source: plan.staged,
            sha256: plan.staged ? plan.sha256 : undefined,
            previousSha256: preview.operation === 'uninstall' ? plan.sha256 : undefined,
          },
        ],
        2,
        id,
      );
      handedOff = true;
      this.packageOperation = { id, status: 'handed-off' };
      this.options.shutdown();
      return structuredClone(this.state);
    } catch (error) {
      this.packageOperation = { id, status: 'failed' };
      this.notice('error', hostText('services.portableUpdates.packageFailed'));
      throw error;
    } finally {
      if (!handedOff) {
        this.options.cancelShutdown?.();
        await fs.rm(plan.temporary, { recursive: true, force: true }).catch(() => {});
        this.finishPreview();
      }
    }
  }
  private async handoff(
    temporary: string,
    items: AppletChange[],
    schemaVersion = 2,
    operationId: string = randomUUID(),
  ) {
    const helper = path.join(temporary, 'AppDock.Updater.exe');
    if (this.options.appletPackages) return this.options.appletPackages.queue(temporary, items, operationId);
    const expandedItems: unknown[] = [...items];
    for (const item of items as { kind: string; operation: string; source?: string }[]) {
      if (item.kind !== 'applet' || item.operation === 'uninstall') continue;
      const plan = await execute(
        helper,
        ['--plan-applet-translations', item.source!, this.options.baseDirectory],
        {
          windowsHide: true,
          timeout: 120000,
          maxBuffer: Infinity,
        },
      );
      expandedItems.push(...JSON.parse(plan.stdout));
    }
    const job = {
      schemaVersion,
      operationId,
      showProgress: true,
      progressMessages: updaterWindowMessages(),
      nativeMessages: nativeMessages(),
      baseDirectory: this.options.baseDirectory,
      executable: this.options.executable,
      args: this.options.restartArgs,
      processIds: this.options.processIds(),
      items: expandedItems,
      stateDirectory: this.options.stateDirectory,
      result: path.join(
        this.options.stateDirectory || path.join(this.options.baseDirectory, 'data'),
        'update-result.json',
      ),
    };
    const jobPath = path.join(temporary, 'job.json');
    await fs.writeFile(jobPath, JSON.stringify(job));
    const child = spawn(helper, ['--apply', jobPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    let committed = false;
    try {
      let failure: Error | undefined;
      child.once('error', (error) => {
        failure = error;
      });
      for (let attempt = 0; attempt < 100; attempt++) {
        if (failure) throw failure;
        if (await fs.stat(`${jobPath}.ready`).catch(() => null)) break;
        if (child.exitCode !== null || attempt === 99)
          throw Error(hostText('services.portableUpdates.updaterStartFailed'));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      // Commit only after the helper validated the entire job. No payload may be applied before this marker.
      await fs.writeFile(`${jobPath}.commit`, 'apply');
      committed = true;
      child.unref();
    } finally {
      if (!committed && child.exitCode === null && child.signalCode === null) {
        try {
          child.kill();
        } catch {
          /* Process already exited. */
        }
      }
    }
  }
  scheduleStartup(
    smoke: boolean,
    notify: (results: UpdateResult[]) => void,
  ): ReturnType<typeof setTimeout> | undefined {
    if (!this.supported) return;
    const settings = this.options.settings();
    const ids = this.options
      .targets()
      .filter((t) =>
        t.kind === 'host' ? settings.checkHostOnStartup : settings.checkAppletsOnStartup,
      )
      .map((t) => t.id);
    if (smoke || !ids.length) return;
    return setTimeout(() => {
      const current = this.options.settings();
      const currentIds = this.options
        .targets()
        .filter((target) =>
          target.kind === 'host' ? current.checkHostOnStartup : current.checkAppletsOnStartup,
        )
        .map((target) => target.id);
      void this.check(currentIds, true)
        .then(() => {
          if (this.options.settings().notifyOnStartup)
            notify(
              this.state.results.filter(
                (r) => r.status === 'available' && currentIds.includes(r.id!),
              ),
            );
        })
        .catch((error) => this.options.log(String(error)));
    }, settings.startupDelaySeconds * 1000);
  }
}
