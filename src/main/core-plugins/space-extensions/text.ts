import fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { shell } from 'electron';
import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import {
  sameSpaceLocation,
  spacePreviewVisible,
  validSpaceLocation,
  type SpaceEntry,
} from '../../../shared/space';
import { spaceFileSuffix } from '../../../shared/space-extensions';
import { validSpaceCodeHighlight } from '../../../shared/space-code-highlight';
import { spaceCodeLanguage } from '../../../shared/space-text-formats';
import { readDetectedReference } from '../../core/media/text-reference';
import { spaceTextRevision } from '../space/space-text-file';
import type { ExtensionDefinition } from './registry';
import { createTextSave } from './text-editor';

export function textPreview(id: 'markdown-preview' | 'code-preview'): ExtensionDefinition {
  const definition = spaceExtensionCatalog[id];
  return {
    ...definition,
    create(ctx, active) {
      const save = id === 'code-preview' ? createTextSave(ctx) : undefined;
      const cache = ctx.kvCache;
      const colors = cache?.namespace({
        namespace: 'space.code-highlight',
        version: 1,
        valid: validSpaceCodeHighlight,
      });
      let sequence = 0;
      let document:
        | { token: string; entry: SpaceEntry; file: string; digest: string; epoch: number }
        | undefined;
      const release = () => {
        sequence++;
        document = undefined;
      };
      const selected = (ref: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>) =>
        ctx
          .selected()
          .find((entry) => sameSpaceLocation(entry, ref) && entry.generation === ref.generation);
      return {
        passiveAction: ({ operation }) =>
          operation === 'read' || operation === 'highlight-get' || operation === 'highlight-store',
        leaveFolder: release,
        dispose() {
          release();
          colors?.dispose();
        },
        async act(call) {
          const ref = call.entry;
          if (!validSpaceLocation(ref)) return { ok: false };
          const currentEntry = () => {
            const view = ctx.view.presentation();
            if (!active() || !spacePreviewVisible(view)) return;
            const entry = selected(ref);
            if (!entry || entry.directory) return;
            const suffix = spaceFileSuffix(entry.name);
            const suffixes: readonly string[] = definition.fileExtensions;
            if (
              suffixes.includes(suffix) &&
              !view.extensionDisabledSuffixes?.[id]?.includes(suffix)
            )
              return entry;
          };
          const entry = currentEntry();
          if (!entry) return { ok: false };
          if (call.operation === 'save' && save) return save(call, entry, currentEntry);
          if (call.operation === 'highlight-get' || call.operation === 'highlight-store') {
            const session = document;
            const live = () =>
              !!currentEntry() &&
              document === session &&
              cache?.writable &&
              cache.generation === session?.epoch;
            if (
              !colors ||
              !session ||
              session.token !== call.token ||
              !sameSpaceLocation(session.entry, entry) ||
              session.entry.generation !== entry.generation ||
              !live()
            )
              return { ok: false };
            const input = call.input as
              { build?: string; language?: string; block?: number; value?: unknown } | undefined;
            if (
              !input ||
              typeof input.build !== 'string' ||
              !/^highlight\.worker-[\w-]+\.js$/.test(input.build) ||
              typeof input.language !== 'string' ||
              spaceCodeLanguage(input.language) !== input.language ||
              !Number.isSafeInteger(input.block) ||
              input.block! < 0 ||
              (id === 'code-preview' &&
                (input.block !== 0 ||
                  input.language !== spaceCodeLanguage(spaceFileSuffix(entry.name))))
            )
              return { ok: false };
            const sameFile = async () => {
              try {
                if ((await ctx.files.resolve(entry)) !== session.file) return false;
                await ctx.files.verify(entry);
                return live();
              } catch {
                // A move or replacement during coloring simply invalidates this cache operation.
                return false;
              }
            };
            if (!(await sameFile())) return { ok: false };
            const key = JSON.stringify([session.file, id, input.block]);
            const revision = JSON.stringify([session.digest, input.language, input.build]);
            if (call.operation === 'highlight-store') {
              if (!validSpaceCodeHighlight(input.value)) return { ok: false };
              await colors.set(key, input.value, { revision });
              return {};
            }
            const cached = await colors.get(key, { revision });
            if (!cached.hit || !live()) return {};
            return (await sameFile()) ? { highlight: cached.value } : { ok: false };
          }
          if (
            id === 'markdown-preview' &&
            call.operation === 'open-external' &&
            typeof call.input === 'string'
          ) {
            const url = URL.parse(call.input);
            if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password)
              return { ok: false };
            await shell.openExternal(url.href);
            return;
          }
          if (call.operation !== 'read') return { ok: false };
          release();
          const request = sequence;
          const epoch = cache?.writable ? cache.generation : undefined;
          await ctx.files.verify(entry);
          const path = await ctx.files.resolve(entry);
          const file = await fs.open(path, 'r');
          try {
            await ctx.files.verify(entry, false, file);
            const bytes = await file.readFile();
            const editable =
              save &&
              !entry.link &&
              ctx.files.canWrite(entry) &&
              (await fs.access(path, fs.constants.W_OK).then(
                () => true,
                () => false,
              ));
            const editStat = editable ? await file.stat({ bigint: true }) : undefined;
            await ctx.files.verify(entry, false, file);
            if (!currentEntry() || request !== sequence) return { ok: false };
            const decoded = readDetectedReference(bytes);
            if (!decoded) return { ok: false };
            if (
              epoch !== undefined &&
              cache?.writable &&
              cache.generation === epoch &&
              (id === 'markdown-preview' || spaceCodeLanguage(spaceFileSuffix(entry.name)))
            ) {
              document = {
                token: randomUUID(),
                entry,
                file: path,
                digest: createHash('sha256').update(bytes).digest('hex'),
                epoch,
              };
            }
            return {
              text: decoded.text,
              token: document?.token,
              editToken: editStat?.isFile() ? spaceTextRevision(editStat, bytes) : undefined,
            };
          } finally {
            await file.close();
          }
        },
      };
    },
  };
}
