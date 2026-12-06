/** Supported local audio containers. Decoder support is checked when opening the media. */
export const audioExtensions = ['wav', 'mp3', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus', 'webm'];
export const audioExtensionPattern = '(?:' + audioExtensions.join('|') + ')';
export function audioExtension(file: string): string | undefined {
  const extension = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase();
  return extension && audioExtensions.includes(extension) ? extension : undefined;
}
/** Accepts only local absolute audio file paths (no UNC/device paths, traversal, or reserved names). */
export function validLocalAudioPath(file: string, windowsOnly = false): boolean {
  if (
    typeof file !== 'string' ||
    !file ||
    /[\x00-\x1f\x7f]/.test(file) ||
    /^[/\\]{2}/.test(file) ||
    !audioExtension(file)
  )
    return false;
  if (!(windowsOnly ? /^[A-Za-z]:[\\/]/ : /^(?:[A-Za-z]:[\\/]|\/)/).test(file)) return false;
  const segments = file.split(/[\\/]/);
  if (segments.includes('..') || segments.includes('.')) return false;
  const base = segments.at(-1) ?? '';
  return (
    !!base &&
    !/[. ]$/.test(base) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(base)
  );
}
export function audioMime(file: string): string {
  const extension = audioExtension(file);
  const types: Record<string, string> = {
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
    aac: 'audio/aac',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    webm: 'audio/webm',
  };
  if (!extension) throw Error('Unsupported audio extension');
  return types[extension];
}

export type AppletAudioKind = 'notification' | 'general';
export function isAppletAudioKind(value: unknown): value is AppletAudioKind {
  return value === 'notification' || value === 'general';
}
