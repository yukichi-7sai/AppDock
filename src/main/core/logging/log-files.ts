import fs from 'node:fs';
import path from 'node:path';
import type { LogEntry } from '../../../shared/contracts';
import type { LogFilters, LogScope } from '../../../shared/host-pages';
import type { LogFileEntry, LogFileInfo } from '../../../shared/log-view';
import { logSourceGroup, sameLogCountFilters, sessionLogName } from '../../../shared/log-view';
import {
  auditEntityText,
  auditSummary,
  isAuditDetail,
  speechSourceText,
} from '../../../shared/audit-log';

interface FileRecord {
  info: LogFileInfo;
  file: string;
  root: string;
  identity: string;
}
export const logPageSize = 200;
const identity = (stat: fs.Stats) => `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
const cancelled = (signal: AbortSignal) => signal.throwIfAborted();

/** Bounded block reads; only one potentially long JSON record spans blocks. */
async function* lines(file: string, end: number, signal: AbortSignal) {
  const handle = await fs.promises.open(file, 'r');
  try {
    let position = Math.min(end, (await handle.stat()).size);
    let pending: Buffer = Buffer.alloc(0);
    let trailing = true;
    while (position > 0) {
      cancelled(signal);
      const size = Math.min(64 * 1024, position);
      position -= size;
      const block = Buffer.allocUnsafe(size);
      const { bytesRead } = await handle.read(block, 0, size, position);
      if (bytesRead !== size) throw Error('LOG_FILE_CHANGED');
      const buffer = pending.length ? Buffer.concat([block, pending]) : block;
      let boundary = buffer.length;
      for (let i = buffer.length - 1; i >= 0; i--) {
        if (buffer[i] !== 10) continue;
        if (trailing)
          trailing = false; // The suffix may be an incomplete write.
        else yield { offset: position + i + 1, bytes: buffer.subarray(i + 1, boundary) };
        boundary = i;
      }
      pending = Buffer.from(buffer.subarray(0, boundary));
    }
    if (!trailing && pending.length) yield { offset: 0, bytes: pending };
  } finally {
    await handle.close();
  }
}
function parse(bytes: Buffer): LogEntry | undefined {
  if (!bytes.length) return;
  try {
    const row = JSON.parse(bytes.toString('utf8'));
    if (
      typeof row?.time !== 'string' ||
      !Number.isFinite(Date.parse(row.time)) ||
      typeof row.level !== 'string' ||
      typeof row.source !== 'string' ||
      typeof row.message !== 'string' ||
      (row.category !== undefined && !['normal', 'audit'].includes(row.category))
    )
      return;
    return {
      time: row.time,
      level: row.level,
      source: row.source,
      message: row.message,
      category: row.category ?? 'normal',
      ...(row.category === 'audit' && row.audit !== undefined
        ? isAuditDetail(row.audit)
          ? { audit: row.audit }
          : { auditUnavailable: true }
        : {}),
    };
  } catch {
    return;
  }
}
export function matchesLog(
  entry: LogEntry,
  filters: LogFilters,
  scope: LogScope,
  applets: ReadonlySet<string>,
) {
  return (
    (scope.type === 'applet'
      ? entry.source === scope.id
      : !filters.source || entry.source === filters.source) &&
    (!filters.sourceGroup ||
      filters.sourceGroup === 'all' ||
      logSourceGroup(entry.source, applets) === filters.sourceGroup) &&
    matchesLogContent(entry, filters)
  );
}

function matchesLogContent(entry: LogEntry, filters: LogFilters) {
  return (
    (filters.level === 'all' ||
      (filters.level === 'standard' ? entry.level !== 'debug' : entry.level === filters.level)) &&
    (filters.category === 'all' ||
      (filters.category === 'audit'
        ? entry.category === 'audit'
        : entry.category !== 'audit' || entry.level === 'warn' || entry.level === 'error')) &&
    (!filters.actor ||
      auditEntityText(entry.audit?.actor).toLowerCase().includes(filters.actor.toLowerCase()) ||
      (entry.audit?.reportedSpeechSource &&
        speechSourceText(entry.audit.reportedSpeechSource)
          .toLowerCase()
          .includes(filters.actor.toLowerCase()))) &&
    (!filters.operation ||
      entry.audit?.operation.name.toLowerCase().includes(filters.operation.toLowerCase())) &&
    (!filters.target ||
      (entry.audit?.targets ?? [])
        .map(auditEntityText)
        .join(' ')
        .toLowerCase()
        .includes(filters.target.toLowerCase()) ||
      auditEntityText(entry.audit?.destination)
        .toLowerCase()
        .includes(filters.target.toLowerCase())) &&
    (!filters.status || entry.audit?.status === filters.status) &&
    (!filters.traceId || entry.audit?.traceId === filters.traceId) &&
    (!filters.text ||
      `${entry.source} ${entry.message} ${entry.audit ? JSON.stringify(entry.audit) : ''}`
        .toLowerCase()
        .includes(filters.text.toLowerCase()))
  );
}

/** IDs are catalog capabilities, never paths supplied by a renderer. No payload survives release(). */
export class LogFiles {
  listingFailed = false;
  private files = new Map<string, FileRecord>();
  private inventory?: {
    id: string;
    identity: string;
    size: number;
    modified: number;
    newest: number;
    sources: Set<string>;
    invalid: number;
    valid: number;
    countFilters?: LogFilters;
    counts?: Map<string, number>;
  };
  constructor(
    readonly roots: { shared: string; fallback?: string },
    readonly device: string,
  ) {}
  async list(signal: AbortSignal): Promise<LogFileInfo[]> {
    const found = new Map<string, FileRecord>();
    let listingFailed = false;
    const add = async (directory: string, device: string, prefix: string) => {
      let entries: fs.Dirent[];
      let root: string;
      try {
        entries = await fs.promises.readdir(directory, { withFileTypes: true });
        root = await fs.promises.realpath(directory);
      } catch (e) {
        cancelled(signal);
        if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? ''))
          listingFailed = true;
        return;
      }
      for (const entry of entries) {
        cancelled(signal);
        if (!entry.isFile() || !/\.log(?:\.\d+)?$/.test(entry.name)) continue;
        const file = path.join(directory, entry.name);
        try {
          const stat = await fs.promises.lstat(file);
          if (!stat.isFile() || stat.isSymbolicLink()) continue;
          const id = `${prefix}/${encodeURIComponent(entry.name)}`;
          found.set(id, {
            info: { id, device, name: entry.name, modified: stat.mtimeMs, size: stat.size },
            file,
            root,
            identity: identity(stat),
          });
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') listingFailed = true;
        }
      }
    };
    const parent = path.dirname(this.roots.shared);
    try {
      const devices = await fs.promises.readdir(parent, { withFileTypes: true });
      for (const device of devices)
        if (device.isDirectory() && !device.isSymbolicLink())
          await add(
            path.join(parent, device.name),
            device.name,
            `shared/${encodeURIComponent(device.name)}`,
          );
    } catch (e) {
      cancelled(signal);
      if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? ''))
        listingFailed = true;
    }
    if (this.roots.fallback) await add(this.roots.fallback, `${this.device} / local`, 'local');
    cancelled(signal);
    this.files = found;
    this.listingFailed = listingFailed;
    return [...found.values()]
      .map(({ info }) => info)
      .sort(
        (a, b) =>
          (a.device === b.device
            ? 0
            : a.device === this.device
              ? -1
              : b.device === this.device
                ? 1
                : a.device.localeCompare(b.device)) ||
          Number(sessionLogName.test(b.name)) - Number(sessionLogName.test(a.name)) ||
          b.name.localeCompare(a.name),
      );
  }
  currentId(directory: string, name: string) {
    return directory === this.roots.fallback
      ? `local/${encodeURIComponent(name)}`
      : `shared/${encodeURIComponent(this.device)}/${encodeURIComponent(name)}`;
  }
  private async resolve(id: string) {
    const record = this.files.get(id);
    if (!record) throw Error('LOG_FILE_MISSING');
    const stat = await fs.promises.lstat(record.file);
    const real = await fs.promises.realpath(record.file);
    if (!stat.isFile() || stat.isSymbolicLink() || path.dirname(real) !== record.root)
      throw Error('LOG_FILE_UNAVAILABLE');
    return { ...record, file: real, stat };
  }
  async directory(id: string) {
    return path.dirname((await this.resolve(id)).file);
  }
  async filePath(id: string) {
    return (await this.resolve(id)).file;
  }
  async sources(id: string, signal: AbortSignal, countFilters?: LogFilters) {
    const file = await this.resolve(id);
    const key = identity(file.stat);
    let previous = this.inventory;
    if (
      !previous ||
      previous.id !== id ||
      previous.identity !== key ||
      !sameLogCountFilters(previous.countFilters, countFilters) ||
      file.stat.size < previous.size ||
      (file.stat.size === previous.size && file.stat.mtimeMs !== previous.modified)
    )
      previous = undefined;
    const next = {
      id,
      identity: key,
      size: file.stat.size,
      modified: file.stat.mtimeMs,
      newest: previous?.newest ?? -1,
      sources: new Set(previous?.sources),
      invalid: previous?.invalid ?? 0,
      valid: previous?.valid ?? 0,
      countFilters,
      counts: countFilters ? new Map(previous?.counts) : undefined,
    };
    if (!previous || file.stat.size !== previous.size) {
      for await (const line of lines(file.file, file.stat.size, signal)) {
        if (previous && line.offset <= previous.newest) break;
        next.newest = Math.max(next.newest, line.offset);
        const row = parse(line.bytes);
        if (row) {
          next.valid++;
          next.sources.add(row.source);
          if (countFilters && next.counts && matchesLogContent(row, countFilters))
            next.counts.set(row.source, (next.counts.get(row.source) ?? 0) + 1);
        } else if (line.bytes.length) next.invalid++;
      }
    }
    cancelled(signal);
    const after = await fs.promises.stat(file.file);
    if (
      identity(after) !== key ||
      after.size < file.stat.size ||
      (after.size === file.stat.size && after.mtimeMs !== file.stat.mtimeMs)
    )
      throw Error('LOG_FILE_CHANGED');
    cancelled(signal);
    this.inventory = next;
    return { sources: [...next.sources], invalid: next.invalid, valid: next.valid, counts: next.counts };
  }
  async page(
    id: string,
    filters: LogFilters,
    scope: LogScope,
    applets: ReadonlySet<string>,
    before: number | undefined,
    signal: AbortSignal,
  ) {
    const file = await this.resolve(id);
    if (before !== undefined && before > file.stat.size) throw Error('LOG_FILE_CHANGED');
    const entries: LogFileEntry[] = [];
    let more = false;
    for await (const line of lines(file.file, before ?? file.stat.size, signal)) {
      const row = parse(line.bytes);
      if (!row || !matchesLog(row, filters, scope, applets)) continue;
      if (entries.length === logPageSize) {
        more = true;
        break;
      }
      entries.push({
        ...row,
        ...(row.audit ? { audit: auditSummary(row.audit) } : {}),
        offset: line.offset,
      });
    }
    cancelled(signal);
    const after = await fs.promises.stat(file.file);
    if (
      identity(after) !== identity(file.stat) ||
      after.size < file.stat.size ||
      (after.size === file.stat.size && after.mtimeMs !== file.stat.mtimeMs)
    )
      throw Error('LOG_FILE_CHANGED');
    return {
      entries,
      more,
      identity: identity(file.stat),
      end: before ?? file.stat.size,
      size: file.stat.size,
    };
  }
  async detail(
    id: string,
    offset: number,
    eventId: string,
    scope: LogScope,
    signal: AbortSignal,
  ): Promise<LogFileEntry> {
    const file = await this.resolve(id);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= file.stat.size)
      throw Error('LOG_FILE_CHANGED');
    const handle = await fs.promises.open(file.file, 'r');
    try {
      if (offset) {
        const previous = Buffer.alloc(1);
        await handle.read(previous, 0, 1, offset - 1);
        if (previous[0] !== 10) throw Error('LOG_FILE_CHANGED');
      }
      const chunks: Buffer[] = [];
      let position = offset;
      while (position < file.stat.size) {
        cancelled(signal);
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, file.stat.size - position));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
        if (!bytesRead) break;
        const boundary = chunk.subarray(0, bytesRead).indexOf(10);
        chunks.push(chunk.subarray(0, boundary < 0 ? bytesRead : boundary));
        if (boundary >= 0) {
          const row = parse(Buffer.concat(chunks));
          const after = await handle.stat();
          if (
            identity(after) !== identity(file.stat) ||
            after.size < file.stat.size ||
            (after.size === file.stat.size && after.mtimeMs !== file.stat.mtimeMs) ||
            !row?.audit ||
            row.audit.eventId !== eventId ||
            !matchesLog(
              row,
              { source: '', level: 'all', category: 'all', text: '' },
              scope,
              new Set(),
            )
          )
            throw Error('LOG_FILE_CHANGED');
          cancelled(signal);
          return { ...row, offset };
        }
        position += bytesRead;
      }
      throw Error('LOG_FILE_CHANGED');
    } finally {
      await handle.close();
    }
  }
  async related(
    id: string,
    traceId: string,
    scope: LogScope,
    signal: AbortSignal,
    before?: number,
  ) {
    const page = await this.page(
      id,
      { source: '', level: 'all', category: 'audit', text: '', traceId },
      scope,
      new Set(),
      before,
      signal,
    );
    return {
      entries: page.entries.map((entry) => ({ fileId: id, entry })),
      cursor: page.more ? page.entries.at(-1)?.offset : undefined,
    };
  }
  release() {
    this.files.clear();
    this.inventory = undefined;
  }
}
