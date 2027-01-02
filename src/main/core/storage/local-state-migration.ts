import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicWriteFileSync } from './atomic-replace';

// This directory is owned by bootstrap, not Chromium or a migrated profile.
export const localBootstrapName = '.bootstrap';
const reserved = new Set(['profiles', localBootstrapName]);
type Entry = { name: string; digest: string };
type Migration = {
  version: 1;
  source: string;
  phase: 'copying' | 'publishing' | 'complete';
  entries?: Entry[];
};

export class LocalStateMigrationError extends Error {
  constructor(readonly code: 'sourceUnavailable' | 'conflict' | 'invalid' | 'failed') {
    super(code);
  }
}
function stat(file: string) {
  const value = fs.lstatSync(file, { throwIfNoEntry: false });
  if (value && ((!value.isDirectory() && !value.isFile()) || value.isSymbolicLink()))
    throw new LocalStateMigrationError('invalid');
  return value;
}
function directory(file: string) {
  const value = stat(file);
  if (value && !value.isDirectory()) throw new LocalStateMigrationError('invalid');
  return !!value;
}
function names(root: string) {
  return fs.readdirSync(root).sort();
}
function currentNames(root: string) {
  return names(root).filter((name) => !reserved.has(name.toLowerCase()));
}
function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    !!name &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/:\0]/.test(name) &&
    !reserved.has(name.toLowerCase())
  );
}
function ignored(relative: string) {
  // The old Electron singleton's live handle is never copied into the new profile.
  return relative.replaceAll('\\', '/').toLowerCase() === 'chromium/lockfile';
}
function digest(file: string) {
  const hash = createHash('sha256');
  const visit = (entry: string, relative: string) => {
    const info = stat(entry);
    if (!info) throw new LocalStateMigrationError('conflict');
    hash.update(JSON.stringify([relative, info.isDirectory() ? 'directory' : 'file']));
    if (info.isDirectory()) {
      for (const name of names(entry)) visit(path.join(entry, name), path.join(relative, name));
    } else {
      const fd = fs.openSync(entry, 'r');
      const buffer = Buffer.allocUnsafe(64 * 1024);
      try {
        let length: number;
        while ((length = fs.readSync(fd, buffer, 0, buffer.length, null)))
          hash.update(buffer.subarray(0, length));
      } finally {
        fs.closeSync(fd);
      }
    }
  };
  visit(file, '');
  return hash.digest('hex');
}
function copy(source: string, destination: string, relative: string) {
  if (ignored(relative)) return;
  const info = stat(source);
  if (!info) throw new LocalStateMigrationError('conflict');
  if (info.isDirectory()) {
    fs.mkdirSync(destination);
    for (const name of names(source))
      copy(path.join(source, name), path.join(destination, name), path.join(relative, name));
  } else {
    fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    if (digest(source) !== digest(destination)) throw new LocalStateMigrationError('conflict');
  }
}
function save(file: string, value: Migration) {
  stat(file);
  atomicWriteFileSync(file, JSON.stringify(value) + '\n', () => {
    stat(file);
  });
}
function read(file: string): Migration | undefined {
  if (!stat(file)) return;
  try {
    const value: Migration = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      value.version !== 1 ||
      !['copying', 'publishing', 'complete'].includes(value.phase) ||
      typeof value.source !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.source) ||
      (value.phase === 'publishing' &&
        (!Array.isArray(value.entries) ||
          value.entries.some(
            (entry) => !validName(entry.name) || !/^[a-f0-9]{64}$/.test(entry.digest),
          ) ||
          new Set(value.entries.map((entry) => entry.name.toLowerCase())).size !==
            value.entries.length))
    )
      throw Error();
    return value;
  } catch {
    throw new LocalStateMigrationError('invalid');
  }
}

/** Preserve the first placement's API/Codex identity when the executable moves. */
export function localStateInstanceId(root: string, baseDirectory: string) {
  const record = read(path.join(root, localBootstrapName, 'migration.json'));
  const identity =
    record?.source ??
    createHash('sha256').update(path.resolve(baseDirectory).toLowerCase()).digest('hex');
  return 'appdock_' + identity.slice(0, 16);
}

/** Called only while bootstrap owns this user's singleton. Original files are retained. */
export function migrateLocalState(root: string, legacy: string) {
  root = path.resolve(root);
  const bootstrap = path.join(root, localBootstrapName);
  const staging = path.join(bootstrap, 'staging');
  const journal = path.join(bootstrap, 'migration.json');
  if (!directory(root) || !directory(bootstrap)) throw new LocalStateMigrationError('invalid');
  let record = read(journal);
  if (record?.phase === 'complete') return;
  if (!record) {
    if (
      path.dirname(path.resolve(legacy)).toLowerCase() !==
        path.join(root, 'profiles').toLowerCase() ||
      !/^[a-f0-9]{64}$/.test(path.basename(legacy))
    )
      throw new LocalStateMigrationError('invalid');
    if (currentNames(root).length) {
      save(journal, { version: 1, source: path.basename(legacy), phase: 'complete' });
      return; // Existing destination always wins, without merging.
    }
    record = { version: 1, source: path.basename(legacy), phase: 'copying' };
    save(journal, record); // Pin the first launch even when that placement has no old profile.
  }
  directory(path.join(root, 'profiles'));
  const source = path.join(root, 'profiles', record.source);
  if (record.phase === 'copying') {
    if (currentNames(root).length) throw new LocalStateMigrationError('conflict');
    if (!directory(source)) {
      save(journal, { ...record, phase: 'complete' });
      return;
    }
    // Windows' singleton uses an exclusive handle. This handle both detects an old
    // running host and prevents it from acquiring the same lock while copying.
    const chromium = path.join(source, 'chromium');
    directory(chromium);
    fs.mkdirSync(chromium, { recursive: true });
    const lock = path.join(chromium, 'lockfile');
    stat(lock);
    let fd: number;
    try {
      fd = fs.openSync(lock, 'a+');
    } catch {
      throw new LocalStateMigrationError('sourceUnavailable');
    }
    try {
      if (directory(staging)) fs.rmSync(staging, { recursive: true });
      fs.mkdirSync(staging);
      const entries = names(source);
      if (entries.some((name) => !validName(name))) throw new LocalStateMigrationError('invalid');
      for (const name of entries) copy(path.join(source, name), path.join(staging, name), name);
      record = {
        ...record,
        phase: 'publishing',
        entries: entries.map((name) => ({ name, digest: digest(path.join(staging, name)) })),
      };
      save(journal, record);
    } finally {
      fs.closeSync(fd);
    }
  }
  if (record.phase === 'publishing') {
    const entries = record.entries!;
    if (currentNames(root).some((name) => !entries.some((entry) => entry.name === name)))
      throw new LocalStateMigrationError('conflict');
    // Validate every existing entry before publishing another; never replace bytes.
    for (const entry of entries) {
      const target = path.join(root, entry.name),
        staged = path.join(staging, entry.name);
      if (stat(target) && digest(target) !== entry.digest)
        throw new LocalStateMigrationError('conflict');
      if (stat(staged) && digest(staged) !== entry.digest)
        throw new LocalStateMigrationError('conflict');
      if (!stat(target) && !stat(staged)) throw new LocalStateMigrationError('conflict');
    }
    for (const entry of entries) {
      const target = path.join(root, entry.name),
        staged = path.join(staging, entry.name);
      if (!stat(target)) {
        if (stat(staged)!.isDirectory()) fs.renameSync(staged, target);
        else fs.linkSync(staged, target); // Atomic create, never overwrite an existing file.
      }
    }
    save(journal, { ...record, phase: 'complete' });
  }
  // Only our verified staging directory is discarded; profiles and published data remain.
  if (directory(staging)) fs.rmSync(staging, { recursive: true });
}
