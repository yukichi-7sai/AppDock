import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { sameSpaceLocation, spacePreviewVisible, validSpaceLocation, type SpaceEntry } from '../../../shared/space';
import { canPreviewSpaceVideo, type SpaceVideoModel } from '../../../shared/space-extensions';
import { openSpaceVideo } from '../../core/space-video-file';
import type { ExtensionDefinition } from './registry';

type VideoRead = SpaceVideoModel & {
  entry: SpaceEntry;
  source?: Awaited<ReturnType<typeof openSpaceVideo>>;
};

export const videoPreview: ExtensionDefinition = {
  ...spaceExtensionCatalog['video-preview'],
  create(ctx, active) {
    let current: VideoRead | undefined;
    const selected = (entry: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>) =>
      ctx
        .selected()
        .find((item) => sameSpaceLocation(item, entry) && item.generation === entry.generation);
    const live = (read: VideoRead) => active() && current === read;
    const valid = (read: VideoRead) =>
      live(read) && spacePreviewVisible(ctx.view.presentation()) && !!selected(read.entry);
    const stopPlayback = () => {
      if (current) current.stopVersion++;
    };
    const close = () => {
      const previous = current;
      current = undefined;
      void previous?.source?.close().catch(() => {});
    };
    return {
      snapshot: () => current && { token: current.token, stopVersion: current.stopVersion },
      passiveAction: (call) => ['read', 'close'].includes(call?.operation),
      leaveFolder: close,
      dispose: close,
      stopPlayback,
      filesChanged() {
        const read = current;
        if (read) {
          void ctx.files.verify(read.entry).catch(() => {
            if (current === read) {
              close();
              ctx.changed();
            }
          });
        }
      },
      async act(call) {
        if (call.operation === 'read') {
          if (!validSpaceLocation(call.entry) || !spacePreviewVisible(ctx.view.presentation()))
            return { ok: false };
          const entry = selected(call.entry);
          if (!entry || entry.directory || !canPreviewSpaceVideo(entry.name)) return { ok: false };
          if (typeof call.token !== 'string') return { ok: false };
          close();
          const read: VideoRead = { token: call.token, entry, stopVersion: 0 };
          current = read;
          try {
            const source = await openSpaceVideo(ctx.files, entry, () => live(read));
            if (valid(read)) {
              read.source = source;
              return { source: source.url };
            }
            await source.close();
            return { ok: false };
          } catch (error) {
            if (valid(read)) throw error;
            return { ok: false };
          } finally {
            if (current === read && !read.source) close();
          }
        }
        const read = current;
        if (!read || read.token !== call.token) return { ok: false };
        if (call.operation === 'close') close();
        else if (call.operation === 'play' && read.source && valid(read)) {
          ctx.stopPlayback('video-preview');
        } else return { ok: false };
      },
    };
  },
};
