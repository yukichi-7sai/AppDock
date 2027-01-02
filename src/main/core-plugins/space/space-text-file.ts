import { createHash } from 'node:crypto';
import type { BigIntStats } from 'node:fs';
import { encode } from 'iconv-lite';
import { decodeReference, readDetectedReference } from '../../core/media/text-reference';

export function spaceTextFile(bytes: Buffer) {
  const decoded = readDetectedReference(bytes);
  if (!decoded) return undefined;
  const { encoding } = decoded;
  return {
    ...decoded,
    bom:
      encoding === 'utf-16le' ||
      encoding === 'utf-16be' ||
      (encoding === 'utf-8' && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf),
  };
}

export function spaceTextRevision(stat: BigIntStats, bytes: Buffer) {
  return createHash('sha256')
    .update(stat.dev + ':' + stat.ino + ':')
    .update(bytes)
    .digest('hex');
}

function originalLineEndings(original: string, edited: string) {
  const parts = original.split(/(\r\n|\n|\r)/);
  const endings = parts.filter((_part, index) => index % 2 === 1);
  const first = endings[0] ?? '\n';
  if (endings.every((ending) => ending === first)) return edited.replaceAll('\n', first);

  // Keep the boundaries of unchanged lines on both sides of the edit.
  const oldLines = parts.filter((_part, index) => index % 2 === 0);
  const newLines = edited.split('\n');
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  )
    prefix++;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > prefix && newEnd > prefix && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return newLines
    .map((line, index) => {
      if (index === newLines.length - 1) return line;
      const oldIndex = index >= newEnd ? oldEnd + index - newEnd : index;
      const ending = index < newEnd && index >= oldEnd ? first : (endings[oldIndex] ?? first);
      return line + ending;
    })
    .join('');
}

export function encodeSpaceText(
  document: NonNullable<ReturnType<typeof spaceTextFile>>,
  edited: string,
) {
  const value = originalLineEndings(document.text, edited.replace(/\r\n?/g, '\n'));
  const bytes = encode(value, document.encoding, { addBOM: document.bom });
  try {
    return decodeReference(bytes, document.encoding) === value ? bytes : undefined;
  } catch {
    return undefined;
  }
}
