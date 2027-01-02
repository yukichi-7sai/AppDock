import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { validSpaceKey, spaceLocationContains, type SpaceLocation, type SpaceEntry } from '../../../shared/space';
import {
  isSpaceHtmlName,
  spaceHtmlPreviewPath,
  spaceHtmlPreviewUrl,
} from '../../../shared/space-extensions';
import type { SpaceFiles } from './space-files';

const host = 'appdock://host';
const contentTypes = new Map([
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
  ['.css', 'text/css'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon'],
  ['.bmp', 'image/bmp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.otf', 'font/otf'],
]);

function target(url: URL) {
  const [id, ...parts] = url.pathname.slice(spaceHtmlPreviewPath.length).split('/');
  try {
    const decoded = parts.map(decodeURIComponent);
    if (decoded.some((part) => !part || part.includes('/'))) return;
    const key = decoded.join('/');
    if (key && validSpaceKey(key)) return { id, key };
  } catch {
    // An invalid URL never identifies a file.
  }
}

function missing() {
  return new Response(null, { status: 404 });
}

type Preview = {
  entry: SpaceEntry;
  files: SpaceFiles;
  active(): boolean;
  allowExternalResources(): boolean;
  controller: AbortController;
  folder?: SpaceLocation;
};

export class SpaceHtmlSources {
  private previews = new Map<string, Preview>();

  open(options: Omit<Preview, 'controller'>) {
    const { files, entry, folder } = options;
    const id = randomUUID();
    const controller = new AbortController();
    const prefix = `${host}${spaceHtmlPreviewPath}${id}/`;
    const preview = { ...options, controller };
    this.previews.set(id, preview);
    return {
      baseUrl: prefix,
      url: prefix + entry.key.split('/').map(encodeURIComponent).join('/'),
      navigate: async (value: string) => {
        const url = spaceHtmlPreviewUrl(value);
        const next = url && target(url);
        if (!next || next.id !== id || !isSpaceHtmlName(next.key) || !preview.active()) return;
        const location = { rootId: entry.rootId, key: next.key };
        if (folder && !spaceLocationContains(folder, location)) return;
        const file = await files.resolve(location);
        if (!(await fs.lstat(file)).isFile() || !preview.active()) return;
        return url.href;
      },
      close: () => {
        this.previews.delete(id);
        controller.abort();
      },
    };
  }

  async response(request: Request): Promise<Response> {
    const url = spaceHtmlPreviewUrl(request.url);
    const file = url && target(url);
    const preview = file && this.previews.get(file.id);
    const mime = file && contentTypes.get(path.extname(file.key).toLowerCase());
    if (request.method !== 'GET' || !preview || !file || !mime || !preview.active())
      return missing();

    const { files, entry } = preview;
    const location = { rootId: entry.rootId, key: file.key };
    if (preview.folder && isSpaceHtmlName(file.key) && !spaceLocationContains(preview.folder, location)) return missing();
    const signal = AbortSignal.any([request.signal, preview.controller.signal]);
    let handle: Awaited<ReturnType<typeof fs.open>> | undefined;
    try {
      const filename = await files.resolve(location);
      if (!(await fs.lstat(filename)).isFile()) return missing();
      handle = await fs.open(filename, 'r');
      await files.resolve(location);
      const actual = await fs.lstat(filename, { bigint: true });
      const opened = await handle.stat({ bigint: true });
      if (!actual.isFile() || opened.dev !== actual.dev || opened.ino !== actual.ino)
        return missing();
      if (file.key === entry.key) await files.verify(entry, false, handle);
      if (signal.aborted || !preview.active()) return missing();

      const prefix = `${host}${spaceHtmlPreviewPath}${file.id}/`;
      const httpsSource = preview.allowExternalResources() ? ' https:' : '';
      const stream = Readable.toWeb(
        handle.createReadStream({ signal }),
      ) as ReadableStream<Uint8Array>;
      const response = new Response(stream, {
        headers: {
          'Content-Type': mime,
          'X-Content-Type-Options': 'nosniff',
          'X-DNS-Prefetch-Control': 'off',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': [
            "default-src 'none'",
            "script-src 'none'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
            "frame-ancestors 'self'",
            'sandbox allow-same-origin',
            `style-src 'unsafe-inline' ${prefix}${httpsSource}`,
            `img-src data: ${prefix}${httpsSource}`,
            `font-src data: ${prefix}${httpsSource}`,
          ].join('; '),
        },
      });
      handle = undefined;
      return response;
    } catch {
      return missing();
    } finally {
      await handle?.close();
    }
  }
}

export const spaceHtmlSources = new SpaceHtmlSources();
