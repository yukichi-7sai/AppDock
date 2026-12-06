import { randomUUID } from 'node:crypto';
import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { spaceLocationId, spacePreviewVisible, validSpaceLocation, type SpaceEntry } from '../../../shared/space';
import type { SpaceAudioModel } from '../../../shared/space-extensions';
import type { SpaceMedia } from '../../core/space-media';
import type { ExtensionDefinition } from './registry';

type AudioRead = {
  model: SpaceAudioModel;
  entry?: SpaceEntry;
  source?: Awaited<ReturnType<SpaceMedia['previewAudio']>>;
};

export const audioPreview: ExtensionDefinition = {
  ...spaceExtensionCatalog['audio-preview'],
  create(ctx, active) {
    let current: AudioRead | undefined;
    const close = () => {
      const source = current?.source;
      current = undefined;
      void source?.close().catch(() => {});
    };
    const selected = (entry: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>) =>
      spacePreviewVisible(ctx.view.presentation()) &&
      ctx
        .selected()
        .some(
          (item) =>
            spaceLocationId(item) === spaceLocationId(entry) &&
            item.generation === entry.generation,
        );
    return {
      snapshot: () => current?.model,
      passiveAction: (call) => ['read', 'close', 'stop'].includes(call.operation),
      stopPlayback: close,
      leaveFolder() {
        if (!current?.model.persistent) close();
      },
      dispose: close,
      filesChanged() {
        const read = current;
        if (read?.entry)
          void ctx.files.verify(read.entry).catch(() => {
            if (current === read) {
              close();
              ctx.changed();
            }
          });
      },
      async act(call) {
        if (call.operation === 'close' || call.operation === 'stop') {
          if (
            current?.model.token === call.token &&
            (call.operation === 'stop' || !current?.model.persistent)
          )
            close();
          return;
        }
        if (call.operation === 'activate') {
          if (!current?.source || current.model.token !== call.token) return { ok: false };
          ctx.stopPlayback('audio-preview');
          current.model = { ...current.model, persistent: true, start: false };
          return;
        }
        const start = call.operation === 'play';
        if (
          (!start && call.operation !== 'read') ||
          !call.entry ||
          !validSpaceLocation(call.entry) ||
          !ctx.media ||
          (!start &&
            (current?.model.persistent || typeof call.token !== 'string' || !selected(call.entry)))
        )
          return { ok: false };
        if (start) ctx.stopPlayback('audio-preview');
        close();
        const read: AudioRead = {
          model: {
            token: start ? randomUUID() : call.token!,
            file: spaceLocationId(call.entry),
            generation: call.entry.generation,
            persistent: start,
            start,
          },
        };
        current = read;
        const live = () => active() && current === read;
        if (start) ctx.changed();
        try {
          const entry = await ctx.read(call.entry, !start);
          if (!live() || (!start && !selected(entry))) return { ok: false };
          if (entry.directory || entry.media !== 'sound') throw Error('UNSUPPORTED_PREVIEW');
          read.entry = entry;
          const source = await ctx.media.previewAudio(entry, live);
          if (!live() || (!start && !selected(entry))) {
            await source.close();
            return { ok: false };
          }
          read.source = source;
          read.model = { ...read.model, source: source.url };
          return { source: source.url };
        } catch (error) {
          if (live()) throw error;
          return { ok: false };
        } finally {
          if (current === read && !read.source) {
            close();
            ctx.changed();
          }
        }
      },
    };
  },
};
