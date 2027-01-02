import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { assetFilename } from '../../../shared/asset-names';

const mediaTypes = new Map([
  ['.png', 'image/png'], ['.svg', 'image/svg+xml'], ['.webp', 'image/webp'],
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
]);

export function validAppletIconImage(value: unknown): value is string {
  return typeof value === 'string' && value.split('/').every(assetFilename) &&
    mediaTypes.has(path.extname(value).toLowerCase());
}

type IconSource = { id: string; folder: string; version: string; iconImage?: string };

export function appletIconImageUrl(source: IconSource) {
  return source.iconImage
    ? `appdock://applet-icons/${source.id}?${new URLSearchParams({ version: source.version, image: source.iconImage })}`
    : undefined;
}

/** Only the image declared by the installed Applet is addressable, including while it is stopped. */
export async function appletIconResponse(request: Request, source?: IconSource): Promise<Response> {
  const missing = () => new Response(null, { status: 404 });
  if (request.method !== 'GET' || !source || request.url !== appletIconImageUrl(source) ||
      !validAppletIconImage(source.iconImage)) return missing();
  const file = path.resolve(source.folder, source.iconImage);
  let handle: fs.FileHandle | undefined;
  try {
    // A packaged image must be a real file at the declared location, including its ancestors.
    if (path.relative(file, await fs.realpath(file))) return missing();
    const expected = await fs.lstat(file, { bigint: true });
    if (!expected.isFile()) return missing();
    handle = await fs.open(file, 'r');
    const actual = await handle.stat({ bigint: true });
    if (actual.dev !== expected.dev || actual.ino !== expected.ino ||
        path.relative(file, await fs.realpath(file))) return missing();
    const stream = Readable.toWeb(handle.createReadStream({ signal: request.signal }));
    const response = new Response(stream as ReadableStream<Uint8Array>, {
      headers: {
        'Content-Type': mediaTypes.get(path.extname(file).toLowerCase())!,
        'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
      },
    });
    handle = undefined; // The stream owns the open file until consumption or cancellation.
    return response;
  } catch {
    return missing();
  } finally {
    await handle?.close();
  }
}
