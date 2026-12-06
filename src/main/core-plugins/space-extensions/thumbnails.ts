import type { SpaceEntry } from '../../../shared/space';
import type { ExtensionContext } from './registry';

export interface ThumbnailRequest {
  entry: SpaceEntry;
  file: string;
  edge: number;
  active(): boolean;
}

const validImage = (value: unknown): value is string =>
  typeof value === 'string' && /^data:image\/(?:png|jpeg|webp);base64,./.test(value);

export function mountThumbnailReader(
  id: string,
  version: number,
  generate: (request: ThumbnailRequest) => Promise<string | null>,
  { files, kvCache, pageId }: ExtensionContext,
) {
  // Store derived images on disk without accumulating every scrolled card in page memory.
  const cache = kvCache?.namespace<string | null>({ namespace: 'space.thumbnail.' + id, version, valid: validImage });
  return {
    async read(entry: SpaceEntry, edge: number, settings: string, current: () => boolean) {
      const verify = async () => {
        await files.verify(entry);
        const file = await files.resolve(entry);
        if (!current()) throw Error('STALE');
        return file;
      };
      const file = await verify();
      const load = async (signal?: AbortSignal) => {
        const active = () => current() && !signal?.aborted;
        const result = await generate({ entry, file, edge, active });
        await verify();
        signal?.throwIfAborted();
        if (result !== null && !validImage(result)) throw Error('INVALID_THUMBNAIL');
        return result;
      };
      if (!cache || !kvCache?.writable || entry.link) return load();
      const source = await cache.getOrLoad(JSON.stringify([entry.rootId, file, edge, settings]), load, {
        revision: entry.fileRevision ?? entry.generation,
        runId: entry.fileRevision ? undefined : pageId,
      });
      await verify();
      return source;
    },
    dispose: () => cache?.dispose(),
  };
}
