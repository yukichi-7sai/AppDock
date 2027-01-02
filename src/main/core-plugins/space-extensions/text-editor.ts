import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hostText } from '../../../shared/i18n';
import type { SpaceEntry } from '../../../shared/space';
import type { ExtensionCall } from '../../../shared/space-extensions';
import { atomicReplaceSync } from '../../core/storage/atomic-replace';
import { spaceFileSignature } from '../space/space-directory';
import type { SpaceFiles } from '../space/space-files';
import { encodeSpaceText, spaceTextFile, spaceTextRevision } from '../space/space-text-file';
import type { ExtensionContext } from './registry';

const stale = () => Object.assign(Error('STALE'), { code: 'STALE' });
const problem = (kind: 'saveFailed' | 'readOnly' | 'conflict' | 'encoding') => ({
  ok: false,
  error: hostText(`space.textEditor.${kind}`),
  conflict: kind === 'conflict',
});

async function readForSave(files: SpaceFiles, entry: SpaceEntry) {
  const file = await files.verify(entry, true);
  const handle = await fs.promises.open(file, 'r');
  try {
    await files.verify(entry, true, handle);
    if (!(await handle.stat()).isFile()) throw stale();
    const bytes = await handle.readFile();
    const stat = await handle.stat({ bigint: true });
    await files.verify(entry, true, handle);
    return { file, stat, document: spaceTextFile(bytes), token: spaceTextRevision(stat, bytes) };
  } finally {
    await handle.close();
  }
}

async function writeFile(
  original: Awaited<ReturnType<typeof readForSave>>,
  bytes: Buffer,
  verify: () => Promise<void>,
  check: () => void,
  diagnostic: (error: unknown) => void,
) {
  const { file, stat } = original;
  const folder = path.dirname(file);
  const resolved = await fs.promises.realpath(folder);
  const checkTarget = () => {
    check();
    if (
      path.relative(resolved, fs.realpathSync(folder)) !== '' ||
      spaceFileSignature(fs.lstatSync(file, { bigint: true })) !== spaceFileSignature(stat)
    )
      throw stale();
    fs.accessSync(file, fs.constants.W_OK);
  };
  await verify();
  checkTarget();
  const staged = path.join(resolved, '.appdock-' + randomUUID() + '.tmp');
  const handle = await fs.promises.open(staged, 'wx', Number(stat.mode & 0o777n));
  let committed = false;
  try {
    let stagedStat: fs.BigIntStats;
    try {
      await handle.writeFile(bytes);
      await handle.sync();
      stagedStat = await handle.stat({ bigint: true });
    } finally {
      await handle.close();
    }
    await verify();
    atomicReplaceSync(staged, file, checkTarget);
    committed = true;
    const token = spaceTextRevision(stagedStat, bytes);
    try {
      const saved = fs.lstatSync(file, { bigint: true });
      if (saved.dev === stagedStat.dev && saved.ino === stagedStat.ino)
        return { token, signature: spaceFileSignature(saved) };
    } catch (error) {
      diagnostic(error);
    }
    return { token };
  } finally {
    if (!committed) await fs.promises.unlink(staged).catch(diagnostic);
  }
}

export function createTextSave(ctx: ExtensionContext) {
  let saving = false;
  return async (call: ExtensionCall, entry: SpaceEntry, current: () => SpaceEntry | undefined) => {
    if (
      entry.link ||
      saving ||
      ctx.busy() ||
      typeof call.input !== 'string' ||
      typeof call.token !== 'string'
    )
      return problem('saveFailed');
    saving = true;
    try {
      const source = await readForSave(ctx.files, entry);
      if (!current() || source.token !== call.token || !source.document) return problem('conflict');
      const bytes = encodeSpaceText(source.document, call.input);
      if (!bytes) return problem('encoding');
      const saved = await writeFile(
        source,
        bytes,
        async () => {
          await ctx.files.verify(entry, true);
        },
        () => {
          if (!current()) throw stale();
          if (!ctx.files.canWrite(entry))
            throw Object.assign(Error('READ_ONLY'), { code: 'READ_ONLY' });
        },
        ctx.diagnostic,
      );
      if (saved.signature)
        ctx.retainReplacedSelection(entry, entry.generation.split('|')[0] + '|' + saved.signature);
      await ctx.files.refreshEntry(entry).catch(ctx.diagnostic);
      return { editToken: saved.token };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'READ_ONLY') return problem('readOnly');
      if (['STALE', 'ENOENT', 'ENOTDIR', 'BOUNDARY'].includes(code ?? ''))
        return problem('conflict');
      ctx.diagnostic(error);
      return problem('saveFailed');
    } finally {
      saving = false;
    }
  };
}
