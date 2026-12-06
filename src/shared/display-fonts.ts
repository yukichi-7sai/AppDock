export const displayFontKeys = ['uiFontFamily', 'monospaceFontFamily'] as const;
export type DisplayFontKey = (typeof displayFontKeys)[number];

export interface InstalledFontFamily {
  name: string;
  monospace: boolean;
}

export function validFontFamily(value: unknown): value is string {
  return (
    typeof value === 'string' && value === value.trim() && !/[\u0000-\u001f\u007f]/u.test(value)
  );
}

/** A single family, even when a saved family name contains CSS punctuation. */
export function quoteFontFamily(name: string) {
  return `"${name.replace(/["\\]/g, '\\$&')}"`;
}
