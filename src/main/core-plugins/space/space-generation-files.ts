import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { SpaceLocation } from '../../../shared/space';
import { generationFilename, maxFilenameLength } from '../../../shared/generation-filename';
import type { SpaceFiles } from './space-files';

export interface SpaceGenerationDestination extends SpaceLocation {
  rootPath: string;
  directory: string;
  identity: string;
}
export interface SpaceGenerationWrite {
  name: string;
  identity: string;
  hash: string;
  pending?: boolean;
}
const identity = (stat: import('node:fs').BigIntStats) => `${stat.dev}:${stat.ino}`;
const samePath = (a: string, b: string) =>
  path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const changed = () =>
  Object.assign(Error('GENERATION_TARGET_CHANGED'), { code: 'GENERATION_TARGET_CHANGED' });

/** Destination identity is captured before registration, independently of the visible folder. */
export class SpaceGenerationFiles {
  constructor(private source: () => SpaceFiles) {}
  private get files() {
    return this.source();
  }
  async capture(location: SpaceLocation): Promise<SpaceGenerationDestination> {
    const root = this.files.root(location);
    const directory = await this.files.resolve(location, true, true);
    const stat = await fs.stat(directory, { bigint: true });
    if (!stat.isDirectory() || this.files.root(location).generation !== root.generation)
      throw changed();
    return { ...location, rootPath: root.path, directory, identity: identity(stat) };
  }
  async check(destination: SpaceGenerationDestination, write = true) {
    const root = this.files.root(destination);
    if (!samePath(root.path, destination.rootPath)) throw changed();
    const directory = await this.files.resolve(destination, true, write);
    const stat = await fs.stat(directory, { bigint: true });
    if (
      !samePath(directory, destination.directory) ||
      !stat.isDirectory() ||
      identity(stat) !== destination.identity ||
      this.files.root(destination).generation !== root.generation
    )
      throw changed();
    return directory;
  }
  private async inspect(destination: SpaceGenerationDestination, intent: SpaceGenerationWrite) {
    const directory = await this.check(destination, false);
    if (path.basename(intent.name) !== intent.name) throw changed();
    const file = path.join(directory, intent.name);
    const handle = await fs.open(file, 'r');
    try {
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || identity(stat) !== intent.identity) throw changed();
      const bytes = await handle.readFile();
      if (hash(bytes) !== intent.hash) throw changed();
      await this.check(destination, false);
      const linked = await fs.lstat(file, { bigint: true });
      if (
        !linked.isFile() ||
        identity(linked) !== intent.identity ||
        linked.size !== stat.size ||
        linked.mtimeNs !== stat.mtimeNs
      )
        throw changed();
      return { file, bytes };
    } finally {
      await handle.close();
    }
  }
  async saved(destination: SpaceGenerationDestination, intent: SpaceGenerationWrite) {
    return (await this.inspect(destination, intent)).file;
  }
  async read(destination: SpaceGenerationDestination, intent: SpaceGenerationWrite) {
    return (await this.inspect(destination, intent)).bytes;
  }
  async clearStage(destination: SpaceGenerationDestination, stage: SpaceGenerationWrite) {
    if (!/^\.[a-f0-9-]{36}\.partial$/.test(stage.name)) throw changed();
    const directory = await this.check(destination);
    const file = path.join(directory, stage.name);
    const stat = await fs.lstat(file, { bigint: true });
    if (!stat.isFile() || identity(stat) !== stage.identity) throw changed();
    await fs.unlink(file);
  }
  async save(
    destination: SpaceGenerationDestination,
    stem: string,
    extension: string,
    automatic: boolean,
    bytes: Buffer,
    journal: {
      intent?: SpaceGenerationWrite;
      prepare(value: SpaceGenerationWrite | undefined): void;
      staged?: SpaceGenerationWrite;
      stage?(value: SpaceGenerationWrite): void;
    },
  ) {
    if (journal.intent) {
      try {
        await this.saved(destination, journal.intent);
        return journal.intent;
      } catch (error) {
        // A crash before the atomic link leaves no destination. An existing changed file is never overwritten.
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT' && !journal.intent.pending) {
          const { name } = journal.intent;
          if (
            !automatic ||
            (code !== 'ENAMETOOLONG' && code !== 'EINVAL') ||
            Buffer.byteLength(name) <= maxFilenameLength
          )
            throw error;
          // A NAS can reject a former automatic name before reporting whether it exists.
          const entries = await fs.readdir(await this.check(destination));
          if (entries.some((entry) => entry.toLowerCase() === name.toLowerCase())) throw error;
        }
        await this.check(destination);
        journal.prepare(undefined);
      }
    }
    const directory = await this.check(destination);
    let stage = journal.staged;
    if (stage) {
      if (!/^\.[a-f0-9-]{36}\.partial$/.test(stage.name)) throw changed();
      try {
        await this.saved(destination, stage);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'GENERATION_TARGET_CHANGED' && hash(bytes) === stage.hash) {
          // We hold the complete original. Only retire our own interrupted stage.
          await this.clearStage(destination, stage);
        } else if (code !== 'ENOENT') throw error;
        stage = undefined;
      }
    }
    if (!stage) {
      const name = `.${randomUUID()}.partial`;
      const handle = await fs.open(path.join(directory, name), 'wx');
      try {
        stage = {
          name,
          identity: identity(await handle.stat({ bigint: true })),
          hash: hash(bytes),
        };
        journal.stage?.(stage);
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    const temporary = path.join(directory, stage.name);
    try {
      const existing = new Set((await fs.readdir(directory)).map((name) => name.toLowerCase()));
      for (let serial = 0; ; serial++) {
        const name = generationFilename(stem, extension, serial, automatic);
        if (existing.has(name.toLowerCase())) continue;
        await this.check(destination);
        const intent = { name, identity: stage.identity, hash: stage.hash };
        journal.prepare(intent);
        try {
          const target = path.join(directory, name);
          try {
            await fs.link(temporary, target);
          } catch (error) {
            if (
              !['EPERM', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP', 'EINVAL'].includes(
                (error as NodeJS.ErrnoException).code ?? '',
              )
            )
              throw error;
            // FAT and some network volumes cannot link. Reserve exclusively; a crash leaves
            // a journaled partial copy that retry preserves and avoids, never overwrites.
            await this.check(destination);
            const copy = await fs.open(target, 'wx');
            try {
              intent.identity = identity(await copy.stat({ bigint: true }));
              journal.prepare({ ...intent, pending: true });
              await copy.writeFile(bytes);
              await copy.sync();
            } finally {
              await copy.close();
            }
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            journal.prepare(undefined);
            continue;
          }
          throw error;
        }
        await this.saved(destination, intent);
        journal.prepare(intent);
        await this.files.refresh(destination);
        return intent;
      }
    } finally {
      if (!journal.stage) await this.clearStage(destination, stage).catch(() => {});
    }
  }
}
