import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sessionLogName } from '../../../shared/log-view';
import type { AuditDetail } from '../../../shared/audit-log';
import type { LogCategory, LogEntry } from '../../../shared/contracts';
import type { LogStorageState } from '../../../shared/host-pages';
export class HostLog {
  private mode: LogStorageState['mode'] = 'shared';
  private created = new Set<string>();
  private filePaths = new Map<string, string>();
  private listeners = new Set<() => void>();
  private cleanupFailed = false;
  private auditWriteFailures = 0;
  readonly fileName: string;
  directory: string;
  constructor(
    private sharedDirectory: string,
    private changed: () => void,
    private fallbackDirectory?: string,
    private retentionCount = 30,
    private debugEnabled: () => boolean = () => false,
  ) {
    this.directory = sharedDirectory;
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    this.fileName = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, '0')}-${randomUUID().slice(0, 8)}.log`;
    if (!Number.isSafeInteger(retentionCount) || retentionCount < 0)
      throw Error('Invalid log retention count');
  }
  storage(): LogStorageState {
    return {
      mode: this.mode,
      directory: this.directory,
      fileName: this.fileName,
      cleanupFailed: this.cleanupFailed,
      auditWriteFailures: this.auditWriteFailures,
    };
  }
  get directories() {
    return { shared: this.sharedDirectory, fallback: this.fallbackDirectory };
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private prune(directory: string) {
    if (!this.retentionCount) return;
    try {
      const files = fs
        .readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isFile() && sessionLogName.test(entry.name))
        .map((entry) => entry.name)
        .sort()
        .reverse();
      const old = files.filter((name) => name !== this.fileName);
      for (const name of old.slice(this.retentionCount - 1))
        fs.unlinkSync(path.join(directory, name));
    } catch {
      this.cleanupFailed = true;
    }
  }
  private append(directory: string, entry: LogEntry) {
    let file = this.filePaths.get(directory);
    if (!file) {
      file = path.join(directory, this.fileName);
      this.filePaths.set(directory, file);
    }
    const first = !this.created.has(directory);
    const line = JSON.stringify(entry) + '\n';
    if (first) {
      fs.mkdirSync(directory, { recursive: true });
      fs.appendFileSync(file, line, { encoding: 'utf8', flag: 'ax' });
      this.created.add(directory);
      this.prune(directory);
      return;
    }
    try {
      fs.appendFileSync(file, line, { encoding: 'utf8', flag: 'a' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      fs.mkdirSync(directory, { recursive: true });
      fs.appendFileSync(file, line, { encoding: 'utf8', flag: 'a' });
    }
  }
  audit = (level: string, source: string, message: string, audit?: AuditDetail) =>
    this.write(level, source, message, 'audit', audit);
  write = (
    level: string,
    source: string,
    message: string,
    category: LogCategory = 'normal',
    audit?: AuditDetail,
  ) => {
    if (level === 'debug' && !this.debugEnabled()) return;
    const entry = {
      time: new Date().toISOString(),
      level,
      category,
      source,
      message: String(message),
      ...(category === 'audit' && audit ? { audit } : {}),
    };
    const prevMode = this.mode;
    const prevDirectory = this.directory;
    const prevCleanupFailed = this.cleanupFailed;
    const prevAuditWriteFailures = this.auditWriteFailures;
    this.mode = 'failed';
    for (const [directory, mode] of [
      [this.sharedDirectory, 'shared'],
      [this.fallbackDirectory, 'local'],
    ] as const) {
      if (!directory) continue;
      try {
        this.append(directory, entry);
        this.directory = directory;
        this.mode = mode;
        break;
      } catch {
        // Retry the shared location on the next entry; never replay or move older logs.
        // Both destinations may fail without breaking Applet lifecycle or recursive logging.
      }
    }
    if (this.mode === 'failed' && category === 'audit') this.auditWriteFailures++;
    if (
      prevMode !== this.mode ||
      prevDirectory !== this.directory ||
      prevCleanupFailed !== this.cleanupFailed ||
      prevAuditWriteFailures !== this.auditWriteFailures
    )
      this.changed();
    for (const listener of this.listeners) listener();
  };
}
