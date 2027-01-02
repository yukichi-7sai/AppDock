import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import type { DataFolderChoice, DataFolderInfo, DataFolderPlan } from '../../../shared/data-folder';
import { atomicWriteFileSync } from './atomic-replace';
import {
  copyDataFolder,
  copyMarker,
  dataFolderEntries,
  finishDataCopy,
  verifyDataCopy,
} from './data-folder-copy';
import {
  collectOriginalFiles,
  overwriteDataFolder,
  type OriginalFile,
} from './data-folder-overwrite';
import { parseSettings } from '../../../shared/settings-schema';
import { discardInvalidStoredAssets } from '../settings/settings-optional-assets';
import { withoutGenerationSettings } from '../../core-plugins/generation-ai/generation-settings';
import {
  canCreateInitialData,
  createInitialData,
  initialDataDirectory,
  initialDataRecoveryId,
} from './initial-data';

type Candidate = Omit<DataFolderPlan, 'backupPath'> & { choice: DataFolderChoice; source: string };
type Pending = Omit<Candidate, 'action'> & { verified?: boolean } & (
    { action: Candidate['action'] } | { action: 'overwrite'; originals: OriginalFile[] }
  );
interface LocationRecord {
  version: 1;
  active: DataFolderChoice;
  pending?: Pending;
}
const portable = { mode: 'portable' } as const;
type Failure =
  | 'unavailable'
  | 'invalidRecord'
  | 'notAppDock'
  | 'changed'
  | 'overlap'
  | 'incomplete'
  | 'isolated';
const fail = (reason: Failure) => Error(hostText(`dataFolder.${reason}`));
const same = (a: string, b: string) => path.relative(a, b) === '';
function within(parent: string, child: string) {
  const rel = path.relative(parent, child);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}
function overlaps(a: string, b: string) {
  return within(a, b) || within(b, a);
}
// Resolve existing ancestors too: the destination itself can be a new directory.
function physical(file: string): string {
  if (fs.lstatSync(file, { throwIfNoEntry: false })) return fs.realpathSync.native(file);
  const parent = path.dirname(file);
  if (parent === file) throw fail('unavailable');
  return path.join(physical(parent), path.basename(file));
}
function absolute(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    path.isAbsolute(value) &&
    !value.includes('\0') &&
    (process.platform !== 'win32' ||
      /^(?:[a-z]:[\\/]|[\\/]{2}(?![?.][\\/])[^\\/]+[\\/][^\\/]+)/i.test(value))
  );
}
function choice(value: unknown): DataFolderChoice {
  if (value && typeof value === 'object' && 'mode' in value) {
    if (value.mode === 'portable' || value.mode === 'roaming') return { mode: value.mode };
    if (value.mode === 'custom' && 'path' in value && absolute(value.path))
      return { mode: 'custom', path: path.resolve(value.path) };
  }
  throw fail('invalidRecord');
}
function checkSettings(directory: string) {
  const file = path.join(directory, 'settings.json');
  try {
    if (fs.lstatSync(file).isFile()) {
      const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      parseSettings(withoutGenerationSettings(discardInvalidStoredAssets(raw)));
      return;
    }
  } catch {
    /* An unrelated or incomplete folder must not become the active data. */
  }
  throw fail('notAppDock');
}

function checkWritable(directory: string) {
  // Windows access(W_OK) alone cannot detect a directory ACL that denies creation.
  const probe = path.join(directory, '.appdock-' + randomUUID() + '.tmp');
  const fd = fs.openSync(probe, 'wx');
  fs.closeSync(fd);
  fs.unlinkSync(probe);
}

export class DataFolderLocation {
  private readonly file: string;
  private active: DataFolderChoice = portable;
  private candidate?: Candidate;
  private previous?: Buffer;

  constructor(
    private base: string,
    private local: string,
    private roaming: string,
    private initialData = initialDataDirectory,
  ) {
    this.file = path.join(local, 'data-location.json');
  }
  directory(selected: DataFolderChoice) {
    if (selected.mode === 'custom') return selected.path;
    return selected.mode === 'portable'
      ? path.join(this.base, 'data')
      : path.join(this.roaming, 'at365', 'AppDock', 'data');
  }
  info(): DataFolderInfo {
    return {
      mode: this.active.mode,
      path: this.directory(this.active),
      canChange: !same(this.directory(portable), this.local),
    };
  }
  recoveryRoot() {
    if (!this.info().canChange) return this.local;
    const directory = this.directory(this.active);
    const generation = initialDataRecoveryId(directory);
    if (!generation && same(directory, this.directory(portable))) return this.local;
    const hash = createHash('sha256').update(path.resolve(directory).toLowerCase());
    if (generation) hash.update('\0' + generation);
    return path.join(this.local, 'data-folders', hash.digest('hex'));
  }
  private overwriteBackup(id: string) {
    return path.join(this.local, 'data-folder-backups', id, 'files');
  }
  private readBytes() {
    const stat = fs.lstatSync(this.file, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile()) throw fail('invalidRecord');
    return fs.readFileSync(this.file);
  }
  private read(): LocationRecord | undefined {
    this.previous = this.readBytes();
    if (!this.previous) return;
    let record;
    try {
      record = JSON.parse(this.previous.toString('utf8'));
    } catch {
      throw fail('invalidRecord');
    }
    if (record?.version !== 1) throw fail('invalidRecord');
    const active = choice(record.active);
    const pending = record.pending;
    if (pending === undefined) return { version: 1, active };
    if (!pending || typeof pending !== 'object') throw fail('invalidRecord');
    if (
      !/^[a-f0-9-]{36}$/.test(pending.id) ||
      !absolute(pending.path) ||
      !absolute(pending.source) ||
      !['copy', 'use', 'same', 'overwrite'].includes(pending.action) ||
      (pending.action === 'overwrite' &&
        (!Array.isArray(pending.originals) ||
          !pending.originals.every(
            (item: unknown) =>
              Array.isArray(item) &&
              item.length === 2 &&
              typeof item[0] === 'string' &&
              typeof item[1] === 'string' &&
              /^[a-f0-9]{64}$/.test(item[1]),
          ))) ||
      (pending.verified !== undefined && pending.verified !== true)
    )
      throw fail('invalidRecord');
    return { version: 1, active, pending: { ...pending, choice: choice(pending.choice) } };
  }
  private save(record: LocationRecord) {
    const next = Buffer.from(JSON.stringify(record, null, 2) + '\n');
    atomicWriteFileSync(this.file, next, () => {
      const current = this.readBytes();
      if (current ? !this.previous?.equals(current) : !!this.previous) throw fail('changed');
    });
    this.previous = next;
  }
  private checkBoundary(directory: string) {
    const target = physical(directory);
    const base = physical(this.base);
    if (
      same(target, path.parse(target).root) ||
      within(target, base) ||
      overlaps(target, physical(this.local)) ||
      ['resources', 'extensions', 'locales', 'configs', 'translations'].some((name) =>
        overlaps(target, physical(path.join(this.base, name))),
      )
    )
      throw fail('overlap');
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw fail('unavailable');
  }
  private classify(directory: string): DataFolderPlan['action'] {
    this.checkBoundary(directory);
    const source = this.directory(this.active);
    if (same(physical(source), physical(directory))) return 'same';
    if (overlaps(physical(source), physical(directory))) throw fail('overlap');
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat || dataFolderEntries(directory).length === 0) {
      this.checkBoundary(source);
      checkSettings(source);
      return 'copy';
    }
    if (fs.lstatSync(path.join(directory, copyMarker), { throwIfNoEntry: false }))
      throw fail('incomplete');
    checkSettings(directory);
    return 'use';
  }
  prepare(selected: DataFolderChoice): DataFolderPlan {
    if (!this.info().canChange) throw fail('isolated');
    const checked = choice(selected);
    const directory = this.directory(checked);
    const plan: Candidate = {
      id: randomUUID(),
      path: directory,
      action: this.classify(directory),
      choice: checked,
      source: this.directory(this.active),
    };
    this.candidate = plan;
    return {
      id: plan.id,
      path: directory,
      action: plan.action,
      ...(plan.action === 'use' && { backupPath: this.overwriteBackup(plan.id) }),
    };
  }
  async prepareOverwrite(id: unknown) {
    const plan = this.candidate;
    if (!plan || plan.id !== id || plan.action !== 'use' || this.classify(plan.path) !== 'use')
      throw fail('changed');
    this.checkBoundary(plan.source);
    checkSettings(plan.source);
    return collectOriginalFiles(plan.source, plan.path, plan.id);
  }
  schedule(id: unknown, originals?: OriginalFile[]) {
    const plan = this.candidate;
    if (
      !plan ||
      plan.id !== id ||
      this.classify(plan.path) !== plan.action ||
      (originals !== undefined && plan.action !== 'use')
    )
      throw fail('changed');
    const record = this.read();
    if (record?.pending || !same(this.directory(record?.active ?? portable), plan.source))
      throw fail('changed');
    const pending: Pending = originals ? { ...plan, action: 'overwrite', originals } : plan;
    this.save({ version: 1, active: this.active, pending });
    this.candidate = undefined;
  }
  /** Resolve only after acquiring the stable PC-local instance lock, before settings load. */
  start(): string {
    if (!this.info().canChange) return this.directory(portable);
    const record = this.read();
    this.active = record?.active ?? portable;
    const pending = record?.pending;
    if (pending) {
      const source = this.directory(this.active);
      const destination = this.directory(pending.choice);
      if (!same(source, pending.source) || !same(destination, pending.path)) throw fail('changed');
      this.checkBoundary(destination);
      if (pending.action === 'copy' || pending.action === 'overwrite') {
        if (overlaps(physical(source), physical(destination))) throw fail('overlap');
        this.checkBoundary(source);
        checkSettings(source);
        if (!pending.verified) {
          if (pending.action === 'overwrite') {
            checkSettings(destination);
            overwriteDataFolder(
              source,
              destination,
              this.overwriteBackup(pending.id),
              pending.id,
              pending.originals,
            );
          } else copyDataFolder(source, destination, pending.id);
        }
        verifyDataCopy(source, destination, pending.action === 'overwrite');
        checkSettings(destination);
        if (!pending.verified) this.save({ ...record, pending: { ...pending, verified: true } });
        finishDataCopy(destination, pending.id);
      } else {
        if (this.classify(destination) !== pending.action) throw fail('changed');
        checkWritable(destination);
      }
      fs.accessSync(destination, fs.constants.R_OK | fs.constants.W_OK);
      this.save({ version: 1, active: pending.choice });
      this.active = pending.choice;
    }
    const directory = this.directory(this.active);
    if (record) {
      this.checkBoundary(directory);
      if (!fs.lstatSync(directory, { throwIfNoEntry: false }))
        throw Error(hostText('dataFolder.missingAtStartup', { path: directory }));
    }
    const recovery = this.recoveryRoot();
    if (!record) {
      if (!fs.lstatSync(directory, { throwIfNoEntry: false })) {
        // Prior settings history belongs to recovery even when the portable folder is gone.
        if (fs.existsSync(path.join(recovery, 'settings-backups')))
          fs.mkdirSync(directory, { recursive: true });
        else createInitialData(directory, this.initialData);
      }
    } else {
      if (
        !dataFolderEntries(directory).length ||
        (!fs.existsSync(path.join(directory, 'settings.json')) &&
          !fs.existsSync(path.join(recovery, 'settings-backups', 'last-good.json')))
      )
        throw fail('unavailable');
    }
    if (fs.lstatSync(path.join(directory, copyMarker), { throwIfNoEntry: false }))
      throw fail('incomplete');
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    return directory;
  }
  canStartFresh(directory: string) {
    if (!absolute(directory)) return false;
    try {
      this.checkBoundary(directory);
      return canCreateInitialData(directory);
    } catch {
      return false;
    }
  }
  /** The native recovery dialog can select an existing folder or explicitly initialize one. */
  recover(directory: string, fresh = false) {
    if (!absolute(directory)) throw fail('unavailable');
    this.previous = this.readBytes();
    this.checkBoundary(directory);
    if (fresh) {
      if (!canCreateInitialData(directory)) throw Error(hostText('dataFolder.freshNeedsEmpty'));
      createInitialData(directory, this.initialData, true);
    }
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK);
    if (fs.lstatSync(path.join(directory, copyMarker), { throwIfNoEntry: false }))
      throw fail('incomplete');
    initialDataRecoveryId(directory);
    checkSettings(directory);
    checkWritable(directory);
    const selected = (['portable', 'roaming'] as const).find((mode) =>
      same(directory, this.directory({ mode })),
    );
    this.save({
      version: 1,
      active: selected ? { mode: selected } : { mode: 'custom', path: directory },
    });
  }
}
