import fs from 'node:fs';
import { rowDigest, type BatchRow, type BatchWrite } from './kv-batch-row';
import path from 'node:path';
import * as sqlite from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

export type CacheKey = { namespace: string; version: number; key: string; revision: string | null };
export type Touch = CacheKey & { used: number };
export type CacheOperation =
  | ({ kind: 'get' } & CacheKey)
  | ({ kind: 'set'; json: string } & Touch)
  | { kind: 'getMany'; namespace: string; version: number; keys: string[] }
  | { kind: 'setMany'; namespace: string; version: number; rows: BatchWrite[]; used: number }
  | { kind: 'touch'; rows: Touch[] }
  | { kind: 'prune'; before: number }
  | { kind: 'size' | 'clear' | 'close' };

const dir = workerData as string;
const file = path.join(dir, 'cache.sqlite3');
const files = [file, file + '-journal', file + '-wal', file + '-shm'];
const marker = path.join(dir, '.clearing');
let connection: sqlite.DatabaseSync | undefined;
const statements = new Map<string, sqlite.StatementSync>();

function checkedStat(target: string, directory = false) {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (stat && !(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1))
    throw Object.assign(Error('Unexpected cache file type'), { code: 'INVALID_CACHE_PATH' });
  return stat;
}

function discard(db: sqlite.DatabaseSync) {
  try {
    close(db);
  } catch {
    // Preserve the error that made the connection unusable.
  }
}

function transaction<T>(db: sqlite.DatabaseSync, begin: 'BEGIN' | 'BEGIN IMMEDIATE', run: () => T) {
  db.exec(begin);
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      if (db.isTransaction) db.exec('ROLLBACK');
    } catch {
      if (connection === db) discard(db);
    }
    throw error;
  }
}

function open(create: boolean) {
  if (connection) return connection;
  if (!checkedStat(dir, true)) {
    if (!create) return;
    try {
      fs.mkdirSync(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !checkedStat(dir, true))
        throw error;
    }
  }
  if (checkedStat(marker)) throw Error('CACHE_CLEAR_INCOMPLETE');
  const exists = checkedStat(file);
  for (const sidecar of files.slice(1)) checkedStat(sidecar);
  if (!create && !exists) return;
  // Electron embeds Node 24. The development toolchain also supports the newer class name.
  const Database =
    sqlite.DatabaseSync ??
    (sqlite as typeof sqlite & { Database: typeof sqlite.DatabaseSync }).Database;
  const db = new Database(file);
  try {
    const ready = transaction(db, create ? 'BEGIN IMMEDIATE' : 'BEGIN', () => {
      const version = db.prepare('PRAGMA user_version').get()?.user_version;
      if (version === 1) return true;
      if (
        version !== 0 ||
        db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get() ||
        db.prepare('PRAGMA application_id').get()?.application_id !== 0
      )
        throw Error('UNSUPPORTED_CACHE_VERSION');
      // An interrupted first write can leave an empty file. Reads leave it untouched.
      if (!create) return false;
      db.exec(`CREATE TABLE kv(namespace TEXT NOT NULL, format_version INTEGER NOT NULL, key TEXT NOT NULL,
          revision TEXT, value_json TEXT NOT NULL, last_used_at INTEGER NOT NULL,
          PRIMARY KEY(namespace,format_version,key)) WITHOUT ROWID;
        CREATE INDEX kv_last_used ON kv(last_used_at);
        PRAGMA user_version=1;`);
      return true;
    });
    if (!ready) {
      db.close();
      return;
    }
    connection = db;
    return db;
  } catch (error) {
    discard(db);
    throw error;
  }
}

function statement(sql: string, create = false) {
  const existing = statements.get(sql);
  if (existing) return existing;
  const prepared = open(create)?.prepare(sql);
  if (prepared) statements.set(sql, prepared);
  return prepared;
}

function close(db = connection) {
  if (db === connection) {
    statements.clear();
    connection = undefined;
  }
  db?.close();
}

const matchKey = 'namespace=? AND format_version=? AND key=? AND revision IS ?';
function readBatchRow(namespace: string, version: number, key: string) {
  return statement(
    'SELECT revision,value_json AS json FROM kv WHERE namespace=? AND format_version=? AND key=?',
  )?.get(namespace, version, key) as BatchRow | undefined;
}

function saveRow(namespace: string, version: number, key: string, row: BatchRow, used: number) {
  statement(
    `INSERT INTO kv(namespace,format_version,key,revision,value_json,last_used_at)
     VALUES(?,?,?,?,?,?) ON CONFLICT(namespace,format_version,key) DO UPDATE SET
     revision=excluded.revision,value_json=excluded.value_json,last_used_at=excluded.last_used_at`,
    true,
  )!.run(namespace, version, key, row.revision, row.json, used);
}

function execute(op: CacheOperation): unknown {
  switch (op.kind) {
    case 'getMany':
      if (!open(false)) return Array(op.keys.length).fill(undefined);
      return op.keys.map((key) => readBatchRow(op.namespace, op.version, key));
    case 'setMany': {
      const db = open(true)!;
      return transaction(db, 'BEGIN IMMEDIATE', () =>
        op.rows.map((row) => {
          if (rowDigest(readBatchRow(op.namespace, op.version, row.key)) !== row.expected)
            return 'skipped';
          saveRow(op.namespace, op.version, row.key, row, op.used);
          return 'saved';
        }),
      );
    }
    case 'size':
      if (!checkedStat(dir, true)) return 0;
      return files.reduce((bytes, name) => bytes + (checkedStat(name)?.size ?? 0), 0);
    case 'clear':
      close();
      if (!checkedStat(dir, true)) return;
      for (const name of files) checkedStat(name);
      if (!checkedStat(marker)) fs.writeFileSync(marker, '', { flag: 'wx' });
      for (const name of files) fs.rmSync(name, { force: true });
      fs.unlinkSync(marker);
      return;
    case 'close':
      close();
      return;
    case 'get':
      return statement('SELECT value_json FROM kv WHERE ' + matchKey)?.get(
        op.namespace,
        op.version,
        op.key,
        op.revision,
      )?.value_json;
    case 'set':
      return saveRow(op.namespace, op.version, op.key, op, op.used);
    case 'touch': {
      const db = open(false);
      if (!db) return;
      const update = statement('UPDATE kv SET last_used_at=max(last_used_at,?) WHERE ' + matchKey)!;
      return transaction(db, 'BEGIN', () => {
        for (const row of op.rows)
          update.run(row.used, row.namespace, row.version, row.key, row.revision);
      });
    }
    case 'prune':
      return Number(
        statement(
          `DELETE FROM kv WHERE (namespace,format_version,key) IN
           (SELECT namespace,format_version,key FROM kv WHERE last_used_at<=? LIMIT 256)`,
        )?.run(op.before).changes ?? 0,
      );
  }
}

parentPort!.on('message', ({ id, op }: { id: number; op: CacheOperation }) => {
  try {
    parentPort!.postMessage({ id, value: execute(op) });
  } catch (error) {
    const cause = error as NodeJS.ErrnoException & { errcode?: number };
    parentPort!.postMessage({
      id,
      error: cause.code ?? (/^[A-Z_]+$/.test(cause.message) ? cause.message : 'CACHE_IO_FAILED'),
      sqliteCode: cause.errcode,
    });
  }
});
