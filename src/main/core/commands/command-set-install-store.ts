import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import { validCommandId } from '../../../shared/command-id';
import { commandSetInstallFileName } from '../../../shared/command-sets';
import { atomicWrite } from '../settings/settings';

export const setHash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
export const validSetId = (v: unknown): v is string =>
  validCommandId(v) && /^[a-z0-9][a-z0-9_-]*$/.test(v);
export const validDigest = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export const validDate = (v: unknown): v is string =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));

export interface SetReceipt {
  id: string;
  file: string;
  title: string;
  date: string;
  remoteHash: string;
  localHash: string;
}
interface Pending {
  id: string;
  file: string;
  after: SetReceipt | null;
}
interface Ledger {
  schemaVersion: 1;
  installed: SetReceipt[];
  pending?: Pending;
}

export function optionalBytes(file: string) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}
function ordinary(file: string, directory: boolean) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info && !(directory ? info.isDirectory() : info.isFile()))
    throw Error(hostText('setCatalog.unsafeFile'));
}
function validRelative(file: unknown): file is string {
  return (
    typeof file === 'string' &&
    file.toLowerCase() !== commandSetInstallFileName &&
    file.toLowerCase().endsWith('.json') &&
    file
      .split('/')
      .every(
        (part) =>
          part &&
          !/[\\:\x00-\x1f<>"|?*]/.test(part) &&
          !/[. ]$/.test(part) &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  );
}
function receipt(value: SetReceipt) {
  return (
    value &&
    validSetId(value.id) &&
    validRelative(value.file) &&
    typeof value.title === 'string' &&
    validDate(value.date) &&
    validDigest(value.remoteHash) &&
    validDigest(value.localHash)
  );
}

/** Keep install records beside the set files. The intent survives interruption between two writes. */
export class CommandSetInstallStore {
  private readonly file: string;
  private previous?: Buffer;
  private ledger: Ledger = { schemaVersion: 1, installed: [] };
  constructor(readonly directory: string) {
    this.file = path.join(directory, commandSetInstallFileName);
  }
  private checkDirectory() {
    ordinary(path.dirname(this.directory), true);
    ordinary(this.directory, true);
  }
  ensureDirectory() {
    this.checkDirectory();
    fs.mkdirSync(this.directory, { recursive: true });
    return this.directory;
  }
  resolve(relative: string) {
    if (!validRelative(relative)) throw Error(hostText('setCatalog.unsafeFile'));
    this.checkDirectory();
    const parts = relative.split('/');
    let target = this.directory;
    for (const [index, part] of parts.entries()) {
      target = path.join(target, part);
      ordinary(target, index < parts.length - 1);
    }
    return target;
  }
  read(file: string) {
    return optionalBytes(this.resolve(file));
  }
  get installed(): readonly SetReceipt[] {
    return this.ledger.installed;
  }
  load() {
    this.checkDirectory();
    ordinary(this.file, false);
    const raw = optionalBytes(this.file);
    let ledger: Ledger;
    try {
      ledger = raw ? JSON.parse(raw.toString('utf8')) : { schemaVersion: 1, installed: [] };
      const pending = ledger.pending;
      if (
        ledger.schemaVersion !== 1 ||
        !Array.isArray(ledger.installed) ||
        !ledger.installed.every(receipt) ||
        new Set(ledger.installed.map((r) => r.id)).size !== ledger.installed.length ||
        new Set(ledger.installed.map((r) => r.file.toLowerCase())).size !==
          ledger.installed.length ||
        (pending &&
          (!validRelative(pending.file) ||
            !validSetId(pending.id) ||
            (pending.after !== null &&
              (!receipt(pending.after) ||
                pending.after.id !== pending.id ||
                pending.after.file !== pending.file))))
      )
        throw Error();
    } catch {
      throw Error(hostText('setCatalog.ledgerError'));
    }
    this.ledger = ledger;
    this.previous = raw;
    if (ledger.pending) this.finish(ledger.pending);
  }
  private save(value: Ledger) {
    this.checkDirectory();
    ordinary(this.file, false);
    const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n');
    atomicWrite(this.file, bytes, { previous: this.previous });
    this.previous = bytes;
    this.ledger = value;
  }
  private finish(pending: Pending) {
    const current = this.read(pending.file);
    const hash = current ? setHash(current) : null;
    const after = pending.after?.localHash ?? null;
    const installed = this.ledger.installed.filter((r) => r.id !== pending.id);
    if (hash === after) {
      if (pending.after) installed.push(pending.after);
    } else {
      // An interrupted or externally edited file keeps its previous ownership.
      const previous = this.ledger.installed.find((r) => r.id === pending.id);
      if (previous) installed.push(previous);
    }
    this.save({ schemaVersion: 1, installed });
    return hash === after;
  }
  change(
    id: string,
    file: string,
    before: Buffer | undefined,
    after: SetReceipt | null,
    bytes?: Buffer,
  ) {
    const pending = { id, file, after };
    this.save({ ...this.ledger, pending });
    try {
      const target = this.resolve(file);
      const actual = optionalBytes(target);
      if (actual ? !before?.equals(actual) : before !== undefined)
        throw Error(hostText('setCatalog.stale'));
      if (!after) {
        if (actual) fs.unlinkSync(target);
      } else if (bytes && !bytes.equals(actual ?? Buffer.alloc(0))) {
        atomicWrite(target, bytes, { previous: before });
      }
    } catch (error) {
      this.finish(pending);
      throw error;
    }
    if (!this.finish(pending)) throw Error(hostText('setCatalog.stale'));
  }
}
