import { aiString } from '../../../shared/ai';
import { textEncodings, type TextEncoding } from '../../../shared/text-reference';

export function decodeReference(bytes: Uint8Array, encoding: TextEncoding): string {
  if (!textEncodings.includes(encoding)) throw Error('UNKNOWN_ENCODING');
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (!aiString(text) || /[\u0080-\u009f]/u.test(text)) throw Error('INVALID_TEXT');
  return text;
}
export function readDetectedReference(
  bytes: Uint8Array,
): { encoding: TextEncoding; text: string } | undefined {
  const bom =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? 'utf-8'
      : bytes[0] === 0xff && bytes[1] === 0xfe
        ? 'utf-16le'
        : bytes[0] === 0xfe && bytes[1] === 0xff
          ? 'utf-16be'
          : undefined;
  try {
    const encoding = bom ?? 'utf-8';
    return { encoding, text: decodeReference(bytes, encoding) };
  } catch {
    if (bom) return undefined;
  }
  // Without a BOM several Japanese encodings overlap. Only choose an unambiguous reading.
  const candidates = (['shift_jis', 'euc-jp'] as const).flatMap((encoding) => {
    try {
      const text = decodeReference(bytes, encoding);
      return /[ぁ-ヿ一-龯ｦ-ﾟ]/u.test(text) ? [{ encoding, text }] : [];
    } catch {
      return [];
    }
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function detectReference(bytes: Uint8Array): TextEncoding | undefined {
  return readDetectedReference(bytes)?.encoding;
}
