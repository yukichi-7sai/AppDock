import { createHash, verify } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { compareVersions } from '../../../shared/versions';
import { installedLoginItem } from './login-item';
import { readGithub, type GithubSource } from './github-update';

type Source = string | GithubSource;
const run = promisify(execFile);
const bundle = 'AppDock.at365.app';
const feed = 'AppDock.at365-mac-arm64.json';
export function updateTarget(exe: string, home: string, trial: string | undefined, argv: string[]) {
  const parent = path.resolve(exe, '../../../..');
  if (installedLoginItem(exe, home, !!trial)) return { parent, args: [] as string[] };
  if (
    !trial ||
    path.basename(trial) !== 'Trial' ||
    exe !== path.join(trial, '../.runtime', bundle, 'Contents/MacOS/AppDock.at365')
  )
    return;
  const args = [
    '--test-profile=' + trial,
    '--test-local-state=' + path.join(trial, 'local'),
    '--test-no-global-input',
  ];
  if (args.every((arg) => argv.includes(arg))) return { parent, args };
}

export function parseManifest(text: string, key: string, current: string) {
  const { payload, signature } = JSON.parse(text);
  if (
    typeof payload !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))
  )
    throw Error('signature');
  const { schema, target, version, size, sha256 } = JSON.parse(payload);
  if (
    schema !== 1 ||
    target !== 'at365.appdock-mac-arm64' ||
    typeof version !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > 512 * 1024 * 1024 ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(sha256)
  )
    throw Error('manifest');
  if (compareVersions(version, current) <= 0) return;
  return { version, size, sha256, file: 'AppDock.at365-' + version + '-mac-arm64.zip' };
}
type Release = NonNullable<ReturnType<typeof parseManifest>>;

async function* read(source: Source, name: string, limit: number, version?: string) {
  if (typeof source !== 'string') return yield* readGithub(source, name, limit, version);
  const handle = await fs.open(
    path.join(source, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw Error('size');
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      limit -= chunk.length;
      if (limit < 0) throw Error('size');
      yield chunk as Buffer;
    }
  } finally {
    await handle.close();
  }
}
export async function check(source: Source, key: string, current: string) {
  const chunks = [];
  for await (const chunk of read(source, feed, 16384)) chunks.push(chunk);
  return parseManifest(Buffer.concat(chunks).toString(), key, current);
}

export async function copyArchive(source: Source, release: Release, zip: string) {
  const hash = createHash('sha256');
  let length = 0;
  async function* chunks() {
    for await (const chunk of read(source, release.file, release.size, release.version)) {
      hash.update(chunk);
      length += chunk.length;
      yield chunk;
    }
  }
  // Finish opening and closing even when the first request fails immediately.
  const output = await fs.open(zip, 'wx', 0o600);
  try {
    await output.writeFile(chunks());
  } finally {
    await output.close();
  }
  if (length !== release.size || hash.digest('hex') !== release.sha256) throw Error('archive');
}

export async function stage(source: Source, release: Release, key: string, work: string) {
  const zip = path.join(work, 'update.zip');
  await copyArchive(source, release, zip);
  await run('/usr/bin/ditto', ['-x', '-k', zip, work]);
  await fs.unlink(zip);
  const app = path.join(work, bundle);
  if (!(await fs.lstat(app)).isDirectory()) throw Error('bundle');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  const field = async (name: string) =>
    (
      await run('/usr/bin/plutil', ['-extract', name, 'raw', path.join(app, 'Contents/Info.plist')])
    ).stdout.trim();
  if (
    (await field('CFBundleIdentifier')) !== 'at365.appdock' ||
    (await field('CFBundleShortVersionString')) !== release.version ||
    (await field('CFBundleExecutable')) !== 'AppDock.at365' ||
    (await fs.readFile(path.join(app, 'Contents/Resources/update-public.pem'), 'utf8')) !== key
  )
    throw Error('identity');
  await fs.access(path.join(app, 'Contents/Resources/AppDockUpdate'), constants.X_OK);
  const exe = await fs.open(path.join(app, 'Contents/MacOS/AppDock.at365'));
  try {
    const header = Buffer.alloc(8);
    await exe.read(header);
    if (header.toString('hex') !== 'cffaedfe0c000001') throw Error('architecture');
  } finally {
    await exe.close();
  }
}
