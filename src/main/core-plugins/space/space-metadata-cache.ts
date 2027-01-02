import type { SpaceEntry, SpaceEntryDetails } from '../../../shared/space';
import type { SpaceFiles } from './space-files';
import type { SpaceMedia } from './space-media';
import type { KvCache } from '../../core/storage/kv-cache';

// A decoder can supply useful track information even when its duration probe fails.
export const incompleteSpaceMetadata = new WeakSet<object>();
function valid(value: unknown): value is SpaceEntryDetails {
  if (!value || typeof value !== 'object' || incompleteSpaceMetadata.has(value)) return false;
  const row = value as Record<string, unknown>;
  const fields = Object.entries(row).filter(
    ([key, field]) => key !== 'state' && field !== undefined,
  );
  if (row.state !== 'ready' || !fields.length) return false;
  const numbers = ['width', 'height', 'duration', 'frameRate', 'sampleRate'];
  return fields.every(([key, v]) => {
    if (numbers.includes(key))
      return typeof v === 'number' && Number.isFinite(v) && (key === 'duration' ? v >= 0 : v > 0);
    if (key === 'dimensionsNotApplicable') return v === true;
    return (key === 'audioCodec' || key === 'videoCodec') && typeof v === 'string' && v.length > 0;
  });
}

export function spaceMetadataReader(
  cache: KvCache,
  files: SpaceFiles,
  media: SpaceMedia,
  pageId: string,
) {
  // SpaceDetails owns the page memory and queue. Bind only its cache misses to the shared service.
  const scope = cache.namespace({ namespace: 'space.file-metadata', version: 1, valid });
  async function verify(entry: SpaceEntry, signal: AbortSignal) {
    const file = await files.verify(entry);
    await files.resolve(entry);
    signal.throwIfAborted();
    return file;
  }
  return {
    async read(entry: SpaceEntry, signal: AbortSignal) {
      if (!cache.writable) return media.metadata(entry, signal);
      const generation = cache.generation;
      const file = await verify(entry, signal);
      const result = await scope.getOrLoad(
        file,
        async (active) => {
          const details = await media.metadata(entry, active);
          await verify(entry, active);
          return details;
        },
        {
          revision: entry.fileRevision,
          signal,
          runId:
            entry.link || !entry.fileRevision || generation !== cache.generation
              ? pageId
              : undefined,
        },
      );
      await verify(entry, signal);
      return result;
    },
    used(entry: SpaceEntry) {
      if (!entry.link && entry.fileRevision) scope.touch(files.absolute(entry), entry.fileRevision);
    },
    dispose: () => scope.dispose(),
  };
}
