import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { safeDirectory } from '../../core/storage/asset-directories';
import { atomicReplaceSync } from '../../core/storage/atomic-replace';

export class SpaceGenerationUserError extends Error {}

export interface StoredResult {
  id: string;
  mimeType: string;
  byteLength: number;
  hash: string;
  pending?: true;
}
export interface GenerationRecord<T = unknown> {
  version: 1;
  id: string;
  kind: 'image' | 'sound' | 'text';
  data: T;
  results: StoredResult[];
  deletedResults?: string[];
  retired?: boolean;
}
export interface GenerationCopy {
  id: string;
  file: string;
  hash: string;
}
export function assertIndependentGenerationPath(file: string, storeDirectory: string) {
  // GenerationStore rejects redirected roots. Its known absolute path also works while its volume is offline.
  const relative = path.relative(path.resolve(storeDirectory), fs.realpathSync(file));
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
    throw Error('Expected an independent generation file');
}
export function readGenerationCopy(copy: GenerationCopy, outsideDirectory: string) {
  assertIndependentGenerationPath(copy.file, outsideDirectory);
  const fd = fs.openSync(copy.file, 'r');
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    if (!before.isFile()) throw Error('Expected a generation file');
    const bytes = fs.readFileSync(fd);
    const after = fs.lstatSync(copy.file, { bigint: true });
    if (
      !after.isFile() ||
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      hash(bytes) !== copy.hash
    )
      throw Error('Generation file changed');
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}
const validId = (id: string) => /^[a-f0-9-]{36}$/.test(id);
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Local recovery data has no expiry. No cleanup operation may remove the only copy. */
export class GenerationStore {
  readonly issues: string[] = [];
  constructor(readonly directory: string) {}
  recordIssue(message: string) {
    if (!this.issues.includes(message)) this.issues.push(message);
  }
  private folder(id?: string) {
    if (id !== undefined && !validId(id)) throw Error('Invalid generation record ID');
    return safeDirectory(this.directory, id ?? '', true);
  }
  private checked(file: string) {
    const stat = fs.lstatSync(file);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      fs.realpathSync(file).toLowerCase() !== path.resolve(file).toLowerCase()
    )
      throw Error('Unsafe generation recovery file');
    return file;
  }
  private write(file: string, bytes: Buffer) {
    const previous = fs.existsSync(file) ? fs.readFileSync(this.checked(file)) : undefined;
    const temp = path.join(path.dirname(file), `.${randomUUID()}.partial`);
    const fd = fs.openSync(temp, 'wx');
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // A failed replacement leaves the complete partial file available for rescue.
    atomicReplaceSync(temp, file, () => {
      safeDirectory(
        this.directory,
        path.relative(this.directory, path.dirname(file)).split(path.sep).join('/'),
      );
      const current = fs.existsSync(file) ? fs.readFileSync(this.checked(file)) : undefined;
      if (previous === undefined ? current !== undefined : !current?.equals(previous))
        throw Error('Generation recovery record changed during write');
    });
  }
  preflight() {
    if (this.issues.length) throw Error('Generation recovery storage needs attention');
    const file = path.join(this.folder(), `.${randomUUID()}.probe`);
    this.write(file, Buffer.from('ready'));
    fs.unlinkSync(file);
  }
  /** Called only after the host verifies a safe handoff or explicit result deletion. */
  discard(record: GenerationRecord) {
    const folder = this.folder(record.id);
    const known = new Set(['manifest.json', ...record.results.map((result) => result.id + '.bin')]);
    const listKnownFiles = () =>
      fs.readdirSync(folder).map((name) => {
        if (!known.has(name))
          throw Error('Uncommitted recovery data must be rescued before removing the job');
        return this.checked(path.join(folder, name));
      });
    // Validate before retiring so uncommitted recovery data is never marked retired or removed.
    listKnownFiles();
    const previous = record.retired;
    record.retired = true;
    try {
      this.save(record);
    } catch (error) {
      record.retired = previous;
      throw error;
    }
    // Re-read after retirement save so manifest.json created during retirement is always unlinked,
    // and remove manifest.json last so an interrupted cleanup can finish on restart.
    const files = listKnownFiles();
    for (const file of files.sort(
      (a, b) =>
        Number(path.basename(a) === 'manifest.json') - Number(path.basename(b) === 'manifest.json'),
    )) {
      this.folder(record.id);
      this.checked(file);
      fs.unlinkSync(file);
    }
    fs.rmdirSync(folder);
    for (let i = this.issues.length - 1; i >= 0; i--)
      if (this.issues[i].includes(record.id)) this.issues.splice(i, 1);
  }
  /** Persist deletion intent before removing bytes so a crash cannot resurrect a result. */
  deleteResults(record: GenerationRecord, ids: string[]) {
    if (ids.some((id) => !validId(id))) throw Error('Invalid generation result ID');
    const previous = record.deletedResults;
    record.deletedResults = [...new Set([...(previous ?? []), ...ids])];
    try {
      this.save(record);
    } catch (error) {
      record.deletedResults = previous;
      throw error;
    }
    for (const id of record.deletedResults) {
      const file = path.join(this.folder(record.id), id + '.bin');
      if (fs.existsSync(file)) fs.unlinkSync(this.checked(file));
    }
  }
  save<T>(record: GenerationRecord<T>) {
    this.write(
      path.join(this.folder(record.id), 'manifest.json'),
      Buffer.from(JSON.stringify(record)),
    );
  }
  preserve<T>(record: GenerationRecord<T>, id: string, mimeType: string, bytes: Buffer) {
    if (!validId(id)) throw Error('Invalid generation result ID');
    const digest = hash(bytes);
    let result = record.results.find((item) => item.id === id);
    if (
      result &&
      (result.hash !== digest || result.mimeType !== mimeType || result.byteLength !== bytes.length)
    )
      throw Error('Generation result identity changed');
    if (!result) {
      result = { id, mimeType, byteLength: bytes.length, hash: digest, pending: true };
      record.results.push(result);
    }
    if (!result.pending) {
      this.read(record, id);
      return result;
    }
    // A pending binary belongs to this immutable result. A failed write can be
    // resumed from its verified prefix without truncating any recovery bytes.
    this.save(record);
    const file = path.join(this.folder(record.id), id + '.bin');
    const existing = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
    const fd = existing ? fs.openSync(this.checked(file), 'r+') : fs.openSync(file, 'wx');
    try {
      const opened = fs.fstatSync(fd, { bigint: true });
      if (
        !opened.isFile() ||
        opened.nlink > 1n ||
        opened.size > BigInt(bytes.length) ||
        (existing && (existing.dev !== opened.dev || existing.ino !== opened.ino))
      )
        throw Error('Generation recovery file changed');
      const prefix = existing ? fs.readFileSync(fd) : Buffer.alloc(0);
      if (!prefix.equals(bytes.subarray(0, prefix.length)))
        throw Error('Generation recovery file changed');
      fs.writeFileSync(fd, bytes.subarray(prefix.length));
      fs.fsyncSync(fd);
      const linked = fs.lstatSync(file, { bigint: true });
      if (
        linked.ino !== opened.ino ||
        linked.dev !== opened.dev ||
        linked.size !== BigInt(bytes.length)
      )
        throw Error('Generation recovery file changed');
    } finally {
      fs.closeSync(fd);
    }
    delete result.pending;
    try {
      this.save(record);
    } catch (error) {
      result.pending = true;
      throw error;
    }
    return result;
  }
  read(record: GenerationRecord, id: string) {
    const source = this.source(record, id);
    const bytes = fs.readFileSync(source.file);
    if (bytes.length !== source.byteLength || hash(bytes) !== source.hash)
      throw Error('Generation result integrity check failed');
    return bytes;
  }
  /** Resolve a retained result without reading its contents. Consumers validate the open handle. */
  source(record: GenerationRecord, id: string) {
    if (record.deletedResults?.includes(id)) throw Error('Generation result was deleted');
    const result = record.results.find((item) => item.id === id);
    if (!result || result.pending || !validId(id)) throw Error('Missing generation result');
    return { ...result, file: this.checked(path.join(this.folder(record.id), id + '.bin')) };
  }
  load<T>(kind?: GenerationRecord['kind']): GenerationRecord<T>[] {
    return this.manifests<T>().filter((record) => {
      try {
        return this.restore(record) && (kind === undefined || record.kind === kind);
      } catch {
        this.recordIssue('Recovery record requires inspection: ' + record.id);
        return false;
      }
    });
  }
  /** Read ownership metadata before allowing any recovery writes for a record. */
  manifests<T>(): GenerationRecord<T>[] {
    const records: GenerationRecord<T>[] = [];
    let names: string[];
    try {
      names = fs.readdirSync(this.folder());
    } catch {
      this.recordIssue('Recovery storage is unavailable');
      return records;
    }
    for (const id of names) {
      if (id.startsWith('.') && id.endsWith('.probe')) continue;
      try {
        if (!validId(id)) throw Error('Unrecognized recovery entry');
        const folder = safeDirectory(this.directory, id);
        const value = JSON.parse(
          fs.readFileSync(this.checked(path.join(folder, 'manifest.json')), 'utf8'),
        );
        if (
          value.version !== 1 ||
          value.id !== id ||
          !['image', 'sound', 'text'].includes(value.kind) ||
          !value.data ||
          (value.retired !== undefined && typeof value.retired !== 'boolean') ||
          (value.deletedResults !== undefined &&
            (!Array.isArray(value.deletedResults) ||
              value.deletedResults.some((id: string) => !validId(id)))) ||
          !Array.isArray(value.results) ||
          value.results.some(
            (r: StoredResult) =>
              !validId(r.id) ||
              typeof r.mimeType !== 'string' ||
              !Number.isSafeInteger(r.byteLength) ||
              r.byteLength < 0 ||
              (r.pending !== undefined && r.pending !== true) ||
              !/^[a-f0-9]{64}$/.test(r.hash),
          )
        )
          throw Error('Invalid recovery manifest');
        records.push(value);
      } catch {
        this.recordIssue('Recovery record requires inspection: ' + id);
      }
    }
    return records;
  }
  restore(record: GenerationRecord) {
    if (record.retired) {
      this.discard(record);
      return false;
    }
    if (record.deletedResults !== undefined) this.deleteResults(record, []);
    for (const result of record.results) {
      if (!result.pending || record.deletedResults?.includes(result.id)) continue;
      try {
        const file = path.join(this.folder(record.id), result.id + '.bin');
        const stat = fs.lstatSync(file, { throwIfNoEntry: false });
        if (!stat) continue;
        this.checked(file);
        // Recovery can be read-only. The next normal checkpoint records a verified result.
        if (stat.size === result.byteLength && hash(fs.readFileSync(file)) === result.hash)
          delete result.pending;
      } catch {
        this.recordIssue('Recovery file requires inspection: ' + record.id + '/' + result.id);
      }
    }
    const known = new Set(['manifest.json', ...record.results.map((result) => result.id + '.bin')]);
    if (fs.readdirSync(safeDirectory(this.directory, record.id)).some((file) => !known.has(file)))
      this.recordIssue('Uncommitted recovery files require inspection: ' + record.id);
    return true;
  }
}
