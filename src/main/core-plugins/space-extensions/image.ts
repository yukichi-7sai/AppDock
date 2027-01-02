import { randomUUID } from 'node:crypto';
import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { sameSpaceLocation, spacePreviewVisible, validSpaceLocation, type SpaceEntry } from '../../../shared/space';
import { isGifName, spaceFileSuffix, type ExtensionCall } from '../../../shared/space-extensions';
import type { ExtensionDefinition } from './registry';
import type { SpaceMedia } from '../space/space-media';
import { decodeRegisteredImageFile } from '../../core/media/image-file-decoder';
import { spaceImageOptions } from '../../core/media/image-file';

const reducedImage = async (file: string, edge: number, name: string, active: () => boolean) =>
  (await decodeRegisteredImageFile(file, edge, name, active, undefined, spaceImageOptions)).thumbnail;

export const imageThumbnail: ExtensionDefinition = {
  ...spaceExtensionCatalog['image-thumbnail'],
  create: () => ({
    thumbnail: ({ entry, file, edge, active }) => reducedImage(file, edge, entry.name, active),
  }),
};

type ImageRead = {
  entry: SpaceEntry;
  token: string;
  source?: Awaited<ReturnType<SpaceMedia['previewOriginal']>>;
};
type PreviewSurface = 'pane' | 'dialog';

export const imagePreview: ExtensionDefinition = {
  ...spaceExtensionCatalog['image-preview'],
  create(ctx, active) {
    let preview: { token: string; entries: SpaceEntry[]; selectedOnly: boolean } | undefined;
    let viewer: ReturnType<NonNullable<typeof ctx.showImages>> | undefined;
    let preparing = false;
    const setPreparing = (value: boolean) => {
      if (preparing === value) return;
      preparing = value;
      ctx.changed();
    };
    const imageReads: Partial<Record<PreviewSurface, ImageRead>> = {};
    const endImageRead = (surface: PreviewSurface) => {
      const read = imageReads[surface];
      delete imageReads[surface];
      void read?.source?.close().catch(() => {});
    };
    const isSelected = (entry: SpaceEntry) =>
      ctx
        .selected()
        .some((item) => sameSpaceLocation(item, entry) && item.generation === entry.generation);
    const readImage = async (
      surface: PreviewSurface,
      entry: SpaceEntry,
      token: string,
      current: () => boolean,
    ) => {
      endImageRead(surface);
      const read: ImageRead = { entry, token };
      imageReads[surface] = read;
      const valid = () => active() && imageReads[surface] === read && current();
      try {
        const source = await ctx.media!.previewOriginal(entry, valid);
        if (valid()) {
          read.source = source;
          return { source: source.url };
        }
        await source.close();
        return { ok: false };
      } catch (error) {
        if (!valid()) return { ok: false };
        throw error;
      } finally {
        if (imageReads[surface] === read && !read.source) endImageRead(surface);
      }
    };
    const endReads = () => {
      endImageRead('pane');
      endImageRead('dialog');
    };
    const dialogAction = (call: ExtensionCall) =>
      !!preview &&
      call.token === preview.token &&
      ['read', 'present', 'close'].includes(call.operation);
    return {
      snapshot: () => ({ preparing }),
      dialogOpen: () => !!preview,
      dialogAction,
      passiveAction: (call) => ['read-pane', 'read-static', 'close-pane'].includes(call?.operation),
      leaveFolder() {
        viewer?.close();
        endReads();
      },
      filesChanged() {
        for (const surface of ['pane', 'dialog'] as const) {
          const read = imageReads[surface];
          if (!read) continue;
          void ctx.files.verify(read.entry).catch(() => {
            if (imageReads[surface] !== read) return;
            endImageRead(surface);
            if (surface === 'dialog') viewer?.close();
          });
        }
      },
      dispose() {
        viewer?.close();
        preview = undefined;
        endReads();
      },
      async act(call) {
        if (call.operation === 'close-pane') {
          if (imageReads.pane && call.token === imageReads.pane.token) endImageRead('pane');
          return;
        }
        if (call.operation === 'read-pane' || call.operation === 'read-static') {
          if (!validSpaceLocation(call.entry)) return { ok: false };
          const entry = ctx
            .selected()
            .find(
              (item) =>
                sameSpaceLocation(item, call.entry!) && item.generation === call.entry!.generation,
            );
          if (!entry || entry.directory || entry.media !== 'image') return { ok: false };
          const suffix = spaceFileSuffix(entry.name);
          const valid = () => {
            const view = ctx.view.presentation();
            return active() && spacePreviewVisible(view) && isSelected(entry) &&
              !view.extensionDisabledSuffixes?.['image-preview']?.includes(suffix);
          };
          if (!valid()) return { ok: false };
          if (call.operation === 'read-pane') {
            if (!ctx.media || typeof call.token !== 'string' || !isGifName(entry.name)) return { ok: false };
            return readImage('pane', entry, call.token, valid);
          }
          await ctx.files.verify(entry);
          const file = await ctx.files.resolve(entry);
          const source = await reducedImage(file, 1024, entry.name, valid);
          await ctx.files.verify(entry);
          return valid() ? { source } : { ok: false };
        }
        if (call.operation === 'open') {
          if (ctx.busy() || ctx.dialogOpen() || !validSpaceLocation(call.entry))
            return { ok: false };
          const visible = ctx.visible();
          if (!visible.some((item) => sameSpaceLocation(item, call.entry!))) throw Error('STALE');
          const selected = ctx.selected();
          const selectedOnly =
            selected.length > 1 && selected.some((item) => sameSpaceLocation(item, call.entry!));
          const entry = await ctx.read(call.entry!, true);
          if (!active() || ctx.dialogOpen() || ctx.busy()) return { ok: false };
          if (entry.directory || entry.media !== 'image') throw Error('UNSUPPORTED_PREVIEW');
          ctx.stopPlayback();
          const entries = visible
            .filter(
              (item) =>
                !item.directory &&
                item.media === 'image' &&
                (!selectedOnly || selected.some((member) => sameSpaceLocation(member, item))),
            )
            .map((item) => (sameSpaceLocation(item, entry) ? entry : item));
          preview = { token: randomUUID(), entries, selectedOnly };
          if (!selectedOnly) ctx.select(entry);
          return { previewToken: preview.token, entries, selectedOnly };
        }
        if (!preview || !dialogAction(call)) return { ok: false };
        if (call.operation === 'close') {
          viewer?.close();
          preview = undefined;
          endImageRead('dialog');
          return;
        }
        const session = preview;
        if (call.operation === 'present') {
          const index = call.index;
          if (!ctx.showImages || viewer || index === undefined || !Number.isInteger(index) || !session.entries[index])
            return { ok: false };
          const window = ctx.showImages({
            entries: session.entries, index,
            read: async (entry) => {
              if (!ctx.media) throw Error('UNSUPPORTED_PREVIEW');
              const result = await readImage('dialog', entry, session.token, () => preview === session);
              return result.source;
            },
            select(entry) {
              if (!session.selectedOnly) ctx.select(entry);
              ctx.changed();
            },
            preparing: setPreparing,
            diagnostic: ctx.diagnostic,
          });
          viewer = window;
          try {
            return { index: await window.closed };
          } finally {
            if (preview === session) preview = undefined;
            viewer = undefined;
            setPreparing(false);
            endImageRead('dialog');
          }
        }
        const entry = session.entries.find(
          (item) =>
            validSpaceLocation(call.entry) &&
            sameSpaceLocation(item, call.entry) &&
            item.generation === call.entry.generation,
        );
        if (!entry || !ctx.media) throw Error('STALE');
        return readImage('dialog', entry, session.token, () => preview === session);
      },
    };
  },
};
