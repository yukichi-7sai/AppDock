import { audioMime } from '../../../shared/audio-formats';
import { spaceDetailsMedia, type SpaceEntry, type SpaceEntryDetails } from '../../../shared/space';
import type { SpaceFiles } from './space-files';
import { decodeRegisteredImageFile } from '../../core/media/image-file-decoder';
import { soundHeader, inspectSoundMetadata } from '../../core/media/sound-file';
import { inspectImageFile, spaceImageOptions } from '../../core/media/image-file';
import { originalImageSources } from '../../core/media/image-file-source';

/** Read-only adapters: Space files are never registered or copied into a legacy library. */
export class SpaceMedia {
  constructor(private files: SpaceFiles) {}

  async previewAudio(entry: SpaceEntry, active: () => boolean) {
    const file = await this.files.verify(entry);
    await this.files.resolve(entry);
    if (!active()) throw Error('PAGE_CLOSED');
    return originalImageSources.open(
      file,
      audioMime(entry.name),
      undefined,
      active,
      async (handle) => {
        await this.files.verify(entry, false, handle);
        const header = Buffer.alloc(12);
        const { bytesRead } = await handle.read(header, 0, header.length, 0);
        soundHeader(header.subarray(0, bytesRead), entry.name);
        await this.files.verify(entry, false, handle);
      },
    );
  }

  async previewOriginal(entry: SpaceEntry, active: () => boolean) {
    const file = await this.files.verify(entry);
    await this.files.resolve(entry);
    if (!active()) throw Error('PAGE_CLOSED');
    const suffix = entry.name.slice(entry.name.lastIndexOf('.') + 1).toLowerCase();
    const mime = suffix === 'svg' ? 'image/svg+xml' : 'image/' + (suffix === 'jpg' ? 'jpeg' : suffix);
    return originalImageSources.open(file, mime, undefined, active, async (handle) => {
      await this.files.verify(entry, false, handle);
      await inspectImageFile(handle, entry.name, spaceImageOptions);
      await this.files.verify(entry, false, handle);
    });
  }
  async metadata(entry: SpaceEntry, signal: AbortSignal): Promise<SpaceEntryDetails> {
    const active = () => !signal.aborted;
    signal.throwIfAborted();
    const media = spaceDetailsMedia(entry);
    if (media === 'video') {
      const { inspectSpaceVideo } = await import('./space-video-metadata.js');
      return inspectSpaceVideo(this.files, entry, signal);
    }
    const file = await this.files.verify(entry);
    await this.files.resolve(entry);
    let details: SpaceEntryDetails = { state: 'not-applicable' };
    if (media === 'sound') {
      const sound = await inspectSoundMetadata(file, entry.name, signal, true);
      if (!Number.isFinite(sound.duration) || sound.duration <= 0)
        throw Error('Invalid audio duration');
      details = { state: 'ready', ...sound };
    } else if (media === 'image') {
      let { width, height } = await inspectImageFile(file, entry.name, {
        ...spaceImageOptions,
        dimensionsOnly: true,
        signal,
      });
      if (!width || !height) {
        // Static SVGs need the existing isolated decoder to resolve intrinsic dimensions.
        ({ width, height } = await decodeRegisteredImageFile(
          file,
          64,
          entry.name,
          active,
          undefined,
          spaceImageOptions,
        ));
      }
      details = { state: 'ready', width, height };
    }
    await this.files.verify(entry);
    signal.throwIfAborted();
    return details;
  }
}
