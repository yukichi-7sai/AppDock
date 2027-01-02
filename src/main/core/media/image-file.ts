import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { validateSvg } from '../../../shared/svg-image';

export type ImageFileFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'bmp' | 'gif';
export const registeredImageFormats = ['png', 'jpeg', 'webp', 'svg'] as const;
export const spaceImageFormats = ['png', 'jpeg', 'webp', 'svg', 'bmp', 'gif'] as const;
export type ImageFileOptions = {
  formats?: readonly ImageFileFormat[];
  dimensionsOnly?: boolean;
  signal?: AbortSignal;
};
export const spaceImageOptions: ImageFileOptions = { formats: spaceImageFormats };

export type ImageFileInfo = {
  format: ImageFileFormat;
  width: number;
  height: number;
};

/** Inspect container headers without loading compressed raster payloads into the main process. */
export async function inspectImageFile(
  file: string | FileHandle,
  name = typeof file === 'string' ? file : '',
  options?: ImageFileOptions,
): Promise<ImageFileInfo> {
  const allowed = options?.formats ?? registeredImageFormats;
  const handle = typeof file === 'string' ? await fs.open(file, 'r') : file;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size) throw Error('Invalid image file');
    let window: { start: number; bytes: Buffer } | undefined;
    const read = async (offset: number, length: number) => {
      options?.signal?.throwIfAborted();
      if (offset < 0 || offset + length > stat.size) throw Error('Truncated image');
      if (window && offset >= window.start && offset + length <= window.start + window.bytes.length)
        return window.bytes.subarray(offset - window.start, offset - window.start + length);
      const size = options?.dimensionsOnly
        ? Math.min(stat.size - offset, Math.max(length, 64))
        : length;
      const bytes = Buffer.alloc(size);
      const { bytesRead } = await handle.read(bytes, 0, size, offset);
      if (bytesRead < length) throw Error('Truncated image');
      if (options?.dimensionsOnly) window = { start: offset, bytes: bytes.subarray(0, bytesRead) };
      return bytes.subarray(0, length);
    };
    const prefix = await read(0, Math.min(12, stat.size));
    let format: ImageFileInfo['format'],
      width = 0,
      height = 0;
    if (prefix.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      format = 'png';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      let ended = false,
        checkedTail = false;
      for (let offset = 8; offset + 12 <= stat.size;) {
        const chunk = await read(offset, 8),
          length = chunk.readUInt32BE(0),
          type = chunk.toString('ascii', 4);
        if (type === 'acTL') throw Error('Animated images are not supported');
        if (type === 'IHDR') {
          if (offset !== 8 || length !== 13) throw Error('Invalid PNG header');
          const dimensions = await read(offset + 8, 8);
          width = dimensions.readUInt32BE(0);
          height = dimensions.readUInt32BE(4);
        }
        offset += length + 12;
        if (offset > stat.size) throw Error('Truncated PNG');
        if (
          options?.dimensionsOnly &&
          !checkedTail &&
          type === 'IDAT' &&
          width &&
          height &&
          offset <= stat.size - 12
        ) {
          checkedTail = true;
          const tail = await read(stat.size - 12, 12);
          if (tail.readUInt32BE(0) === 0 && tail.toString('ascii', 4, 8) === 'IEND') {
            ended = true;
            break;
          }
        }
        if (type === 'IEND') {
          ended = length === 0;
          break;
        }
      }
      if (!ended) throw Error('Truncated PNG');
    } else if (prefix[0] === 255 && prefix[1] === 216) {
      format = 'jpeg';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      for (let offset = 2; offset < stat.size;) {
        if ((await read(offset++, 1))[0] !== 255) throw Error('Invalid JPEG marker');
        let marker: number;
        do {
          marker = (await read(offset++, 1))[0];
        } while (marker === 255);
        if (marker === 218 || marker === 217) break;
        if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
        const length = (await read(offset, 2)).readUInt16BE(0);
        if (length < 2 || offset + length > stat.size) throw Error('Invalid JPEG segment');
        if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
          if (length < 7) throw Error('Invalid JPEG dimensions');
          const dimensions = await read(offset + 2, 5);
          height = dimensions.readUInt16BE(1);
          width = dimensions.readUInt16BE(3);
        }
        offset += length;
      }
    } else if (
      prefix.toString('ascii', 0, 4) === 'RIFF' &&
      prefix.toString('ascii', 8, 12) === 'WEBP'
    ) {
      format = 'webp';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      const end = prefix.readUInt32LE(4) + 8;
      if (end > stat.size) throw Error('Truncated WebP');
      for (let offset = 12; offset + 8 <= end;) {
        const chunk = await read(offset, 8),
          type = chunk.toString('ascii', 0, 4),
          length = chunk.readUInt32LE(4);
        if (offset + 8 + length > end) throw Error('Truncated WebP');
        if (type === 'ANIM' || type === 'ANMF') throw Error('Animated images are not supported');
        if (type === 'VP8X') {
          if (length !== 10) throw Error('Invalid WebP header');
          const data = await read(offset + 8, 10);
          if (data[0] & 2) throw Error('Animated images are not supported');
          width = data.readUIntLE(4, 3) + 1;
          height = data.readUIntLE(7, 3) + 1;
        } else if (!width && type === 'VP8 ') {
          if (length < 10) throw Error('Invalid WebP frame');
          const data = await read(offset + 8, 10);
          if (!data.subarray(3, 6).equals(Buffer.from([157, 1, 42])))
            throw Error('Invalid WebP frame');
          width = data.readUInt16LE(6) & 16383;
          height = data.readUInt16LE(8) & 16383;
        } else if (!width && type === 'VP8L') {
          if (length < 5) throw Error('Invalid WebP frame');
          const data = await read(offset + 8, 5);
          if (data[0] !== 47) throw Error('Invalid WebP frame');
          const bits = data.readUInt32LE(1);
          width = (bits & 16383) + 1;
          height = ((bits >>> 14) & 16383) + 1;
        }
        if (options?.dimensionsOnly && width && height) break;
        offset += 8 + length + (length % 2);
      }
    } else if (prefix.length >= 2 && prefix[0] === 0x42 && prefix[1] === 0x4d) {
      format = 'bmp';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      if (stat.size < 26) throw Error('Truncated BMP');
      const header = await read(0, 26);
      const pixelOffset = header.readUInt32LE(10);
      const dibSize = header.readUInt32LE(14);
      if (dibSize === 12) {
        width = header.readUInt16LE(18);
        height = header.readUInt16LE(20);
        const planes = header.readUInt16LE(22);
        const bitCount = header.readUInt16LE(24);
        if (planes !== 1 || ![1, 4, 8, 24].includes(bitCount)) throw Error('Invalid BMP header');
        if (pixelOffset < 26 || pixelOffset >= stat.size) throw Error('Truncated BMP');
        const stride = Math.floor((width * bitCount + 31) / 32) * 4;
        if (BigInt(pixelOffset) + BigInt(stride) * BigInt(height) > BigInt(stat.size))
          throw Error('Truncated BMP');
      } else if (dibSize >= 40) {
        if (stat.size < 14 + dibSize) throw Error('Truncated BMP');
        const info = await read(14, 20);
        const rawWidth = info.readInt32LE(4);
        const rawHeight = info.readInt32LE(8);
        const planes = info.readUInt16LE(12);
        const bitCount = info.readUInt16LE(14);
        const compression = info.readUInt32LE(16);
        if (rawWidth <= 0 || rawHeight === 0 || rawHeight === -2147483648)
          throw Error('Invalid BMP dimensions');
        if (planes !== 1 || ![1, 2, 4, 8, 16, 24, 32].includes(bitCount))
          throw Error('Invalid BMP header');
        if (pixelOffset < 14 + dibSize || pixelOffset >= stat.size) throw Error('Truncated BMP');
        width = rawWidth;
        height = Math.abs(rawHeight);
        if (compression === 0 || compression === 3 || compression === 6) {
          const stride = Math.floor((width * bitCount + 31) / 32) * 4;
          if (BigInt(pixelOffset) + BigInt(stride) * BigInt(height) > BigInt(stat.size))
            throw Error('Truncated BMP');
        }
      } else {
        throw Error('Invalid BMP header');
      }
    } else if (
      prefix.length >= 6 &&
      (prefix.toString('ascii', 0, 6) === 'GIF87a' || prefix.toString('ascii', 0, 6) === 'GIF89a')
    ) {
      format = 'gif';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      if (stat.size < 14) throw Error('Truncated GIF');
      const header = await read(0, 13);
      width = header.readUInt16LE(6);
      height = header.readUInt16LE(8);
      const packed = header[10];
      const gctSize = packed & 0x80 ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
      let offset = 13 + gctSize;
      if (offset >= stat.size) throw Error('Truncated GIF');
      // Verify through the first image frame header so animated GIFs resolve safely as first-frame stills.
      let hasFrame = false;
      while (offset < stat.size) {
        const introducer = (await read(offset++, 1))[0];
        if (introducer === 0x2c) {
          if (offset + 9 > stat.size) throw Error('Truncated GIF');
          const descriptor = await read(offset, 9);
          const frameWidth = descriptor.readUInt16LE(4);
          const frameHeight = descriptor.readUInt16LE(6);
          const lctSize = descriptor[8] & 0x80 ? 3 * (1 << ((descriptor[8] & 0x07) + 1)) : 0;
          if (frameWidth <= 0 || frameHeight <= 0) throw Error('Invalid GIF frame');
          offset += 9 + lctSize;
          if (offset + 2 > stat.size) throw Error('Truncated GIF');
          const lzwMin = (await read(offset++, 1))[0];
          if (lzwMin < 2 || lzwMin > 12) throw Error('Invalid GIF frame');
          const firstBlock = (await read(offset++, 1))[0];
          if (firstBlock === 0 || offset + firstBlock > stat.size) throw Error('Truncated GIF');
          hasFrame = true;
          break;
        }
        if (introducer === 0x21) {
          if (offset >= stat.size) throw Error('Truncated GIF');
          offset++;
          for (;;) {
            if (offset >= stat.size) throw Error('Truncated GIF');
            const subSize = (await read(offset++, 1))[0];
            if (subSize === 0) break;
            offset += subSize;
            if (offset > stat.size) throw Error('Truncated GIF');
          }
          continue;
        }
        if (introducer === 0x3b) break;
        throw Error('Invalid GIF block');
      }
      if (!hasFrame) throw Error('Invalid GIF frame');
    } else {
      format = 'svg';
      if (!allowed.includes(format)) throw Error('Unsupported image format');
      // SVG is text: its complete static-document validation remains mandatory.
      validateSvg(await handle.readFile({ encoding: 'utf8' }));
    }
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!(format === 'jpeg' ? ['jpg', 'jpeg'].includes(ext) : ext === format))
      throw Error('Image extension mismatch');
    if (format !== 'svg' && (!Number.isSafeInteger(width * height) || width <= 0 || height <= 0))
      throw Error('Invalid image dimensions');
    return { format, width, height };
  } finally {
    if (typeof file === 'string') await handle.close();
  }
}
