import type {
  AppletChange,
  AppletPackageAdapter,
} from '../../core/extensions/applet-package-adapter';
import { validateUpdateSource } from '../../../shared/update-sources';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { physicalFs } from '../electron/physical-fs';
import { hostText } from '../../../shared/i18n';
import { readManifest } from '../../core/extensions/extensions';
import { safeRelative, treeHash } from '../windows/updates/portable-updates';

const fs = physicalFs.promises;
const limit = 512 * 1024 * 1024;
type Entry = {
  path: string;
  type: string;
  externalFileAttributes: number;
  uncompressedSize: number;
  stream(): Readable;
};
function invalid(): never {
  throw Error(hostText('services.portableUpdates.distributionManifest'));
}
function changed(): never {
  throw Error(hostText('services.portableUpdates.preparedChanged'));
}
async function present(file: string) {
  try {
    return await fs.lstat(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}

// Only materialize regular files ourselves. ZIP paths never reach a system extractor.
export async function extractApplet(zip: string, root: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if ((await fs.stat(zip)).size > limit) invalid();
  const { files }: { files: Entry[] } = await require('unzipper').Open.file(zip);
  if (!files.length || files.length > 10000) invalid();
  await fs.mkdir(root, { mode: 0o700 });
  let total = 0;
  const names = new Set<string>();
  for (const entry of files) {
    signal.throwIfAborted();
    const dir = entry.type === 'Directory';
    const name = dir ? entry.path.replace(/\/$/, '') : entry.path;
    const key = name.normalize('NFC').toLowerCase();
    const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
    if (
      !safeRelative(name) ||
      names.has(key) ||
      key.includes('\ufffd') ||
      (mode && mode !== (dir ? 0o040000 : 0o100000)) ||
      entry.externalFileAttributes & 0x400 ||
      total + entry.uncompressedSize > limit
    )
      invalid();
    names.add(key);
    const file = path.join(root, name);
    await fs.mkdir(dir ? file : path.dirname(file), { recursive: true });
    if (dir) continue;
    let bytes = 0;
    await pipeline(
      entry.stream(),
      async function* (chunks) {
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > entry.uncompressedSize) invalid();
          yield chunk;
        }
      },
      physicalFs.createWriteStream(file, { flags: 'wx', mode: 0o600 }),
      { signal },
    );
    if (bytes !== entry.uncompressedSize) invalid();
    total += bytes;
  }
}

export function validateMacApplet(folder: string) {
  const m = readManifest(folder);
  if (
    m.runtime !== 'node' ||
    m.requestAdministrator ||
    (m.platforms && !m.platforms.includes('darwin'))
  )
    throw Error(hostText('macApplet.unsupported'));
  return m;
}

export class MacAppletPackages implements AppletPackageAdapter {
  private pending?: (stopped: boolean) => Promise<void>;
  private root: string;
  private receipt: string;
  constructor(
    base: string,
    local: string,
    private helper: string,
  ) {
    this.root = path.resolve(base, 'extensions');
    this.receipt = path.join(local, 'mac-applet-result.json');
  }
  validateSource(source: string) {
    validateUpdateSource(source, true);
    if (source && !/^(github:|https:\/\/|\/)/i.test(source))
      throw Error(hostText('macApplet.source'));
  }
  extract = extractApplet;
  validate = validateMacApplet;
  async temporary() {
    const txn = path.join(this.root, '.transactions');
    for (const dir of [this.root, txn]) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      if (!(await fs.lstat(dir)).isDirectory()) invalid();
    }
    return fs.mkdtemp(path.join(txn, 'mac-'));
  }
  queue(work: string, items: AppletChange[], operationId: string) {
    if (
      this.pending ||
      !items.length ||
      path.dirname(work) !== path.join(this.root, '.transactions')
    )
      invalid();
    for (const item of items) {
      if (
        item.kind !== 'applet' ||
        !['install', 'update', 'uninstall'].includes(item.operation ?? '') ||
        path.dirname(item.destination) !== this.root ||
        !safeRelative(path.basename(item.destination)) ||
        path.basename(item.destination).toLowerCase() === '.transactions' ||
        (item.operation !== 'uninstall' &&
          (!item.source || path.dirname(item.source) !== work || !item.sha256))
      )
        invalid();
    }
    this.pending = async (stopped) => {
      let ok = false;
      try {
        if (!stopped) changed();
        await this.apply(work, items);
        ok = true;
      } finally {
        const temp = this.receipt + '.' + operationId;
        await fs.writeFile(temp, JSON.stringify({ ok, operationId }), { mode: 0o600, flag: 'wx' });
        await fs.rename(temp, this.receipt);
      }
    };
  }
  async result() {
    if (!(await present(this.receipt))?.isFile()) return;
    const value = JSON.parse(await fs.readFile(this.receipt, 'utf8'));
    await fs.unlink(this.receipt);
    return {
      operationId: value.operationId,
      ok: value.ok === true,
      message: hostText(
        value.ok === true ? 'macApplet.completed' : 'services.index.updateApplyBody',
      ),
    };
  }
  get queued() {
    return !!this.pending;
  }
  async finish(stopped = true) {
    const job = this.pending;
    this.pending = undefined;
    await job?.(stopped);
  }
  // Run only after the host has stopped its Applets. Backups live outside discovery.
  private async apply(work: string, items: AppletChange[]) {
    const undo: Array<() => Promise<void>> = [];
    let retain = true;
    try {
      for (const dir of [this.root, path.dirname(work), work])
        if (!(await fs.lstat(dir)).isDirectory()) invalid();
      retain = false;
      for (const [i, item] of items.entries()) {
        const { destination, source } = item;
        if (source) {
          if ((await treeHash(source)) !== item.sha256) changed();
          const m = validateMacApplet(source);
          if (m.id !== item.id || m.version !== item.version) invalid();
        }
        if (item.operation !== 'install') {
          if (
            (await treeHash(destination)) !== item.previousSha256 ||
            readManifest(destination).id !== item.id
          )
            changed();
          if (source) {
            const exchange = async () => {
              await promisify(execFile)(this.helper, ['--exchange-applet', source, destination]);
            };
            await exchange();
            undo.push(exchange);
            if (
              (await treeHash(destination)) !== item.sha256 ||
              (await treeHash(source)) !== item.previousSha256
            )
              changed();
            continue;
          }
          const backup = path.join(work, 'previous-' + i);
          await fs.rename(destination, backup);
          undo.push(() => fs.rename(backup, destination));
        }
        if (source) {
          if (await present(destination)) changed();
          await fs.rename(source, destination);
          undo.push(() => fs.rename(destination, source));
          if ((await treeHash(destination)) !== item.sha256) changed();
        }
      }
    } catch (error) {
      for (const restore of undo.reverse())
        try {
          await restore();
        } catch {
          retain = true;
        }
      throw error;
    } finally {
      if (!retain) await fs.rm(work, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
