/** Automatic names count visible characters, including combined emoji, rather than UTF-16 units. */
const segments = new Intl.Segmenter('ja', { granularity: 'grapheme' });
const utf8 = new TextEncoder();
export const maxFilenameLength = 255;
const reserved = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
export function automaticGenerationName(text: string): string {
  let prefix = '';
  let count = 0;
  for (const { segment } of segments.segment(text.trim())) {
    if (count++ === 100) break;
    prefix += segment;
  }
  const stem =
    prefix
      .replace(/\s+/g, ' ')
      .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_')
      .replace(/[. ]+$/g, '')
      .trim() || 'generated';
  return reserved.test(stem) ? '_' + stem : stem;
}
export function validGenerationName(stem: string): boolean {
  return (
    !!stem &&
    stem === stem.trim() &&
    !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(stem) &&
    !/[. ]$/.test(stem) &&
    !reserved.test(stem)
  );
}
/** Automatic names also fit the UTF-8 component limit used by NAS file systems. */
export function generationFilename(stem: string, extension: string, serial = 0, automatic = false) {
  if (
    !validGenerationName(stem) ||
    !/^\.[a-z0-9]+$/.test(extension) ||
    !Number.isSafeInteger(serial) ||
    serial < 0
  )
    throw Error('INVALID_FILENAME');
  const ending = (serial ? '-' + String(serial).padStart(3, '0') : '') + extension;
  if (automatic) {
    // The extension and collision suffix are ASCII, so their byte count is their length.
    let remaining = maxFilenameLength - ending.length;
    let fitted = '';
    for (const { segment } of segments.segment(stem)) {
      remaining -= utf8.encode(segment).length;
      if (remaining < 0) break;
      fitted += segment;
    }
    fitted = fitted.replace(/[. ]+$/g, '');
    stem = validGenerationName(fitted) ? fitted : 'generated';
  }
  if (stem.length + ending.length > maxFilenameLength) throw Error('FILENAME_TOO_LONG');
  return stem + ending;
}
