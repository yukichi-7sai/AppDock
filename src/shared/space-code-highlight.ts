/** Each pair is a UTF-16 end column and an index into the dual-theme palette. */
export interface SpaceCodeHighlight {
  palette: Record<string, string>[];
  lines: number[][];
}

function validStyle(style: unknown): boolean {
  if (typeof style !== 'object' || style === null || Array.isArray(style)) return false;
  return Object.entries(style).every(([name, value]) => {
    if (typeof value !== 'string') return false;
    const match = /^--shiki-(?:light|dark)(?:-(font-style|font-weight|text-decoration))?$/.exec(
      name,
    );
    if (!match) return false;
    switch (match[1]) {
      case 'font-style':
        return value === 'italic' || value === 'normal';
      case 'font-weight':
        return value === 'bold' || value === 'normal';
      case 'text-decoration':
        return /^(?:none|underline|line-through|underline line-through)$/.test(value);
      default:
        return /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value);
    }
  });
}

export function validSpaceCodeHighlight(value: unknown): value is SpaceCodeHighlight {
  if (!value || typeof value !== 'object') return false;
  const { palette, lines } = value as Partial<SpaceCodeHighlight>;
  if (!Array.isArray(palette) || !palette.every(validStyle) || !Array.isArray(lines)) return false;
  return lines.every((line) => {
    if (!Array.isArray(line) || line.length % 2) return false;
    let previous = 0;
    for (let i = 0; i < line.length; i += 2) {
      const end = line[i],
        style = line[i + 1];
      if (
        !Number.isSafeInteger(end) ||
        end <= previous ||
        !Number.isSafeInteger(style) ||
        style < 0 ||
        style >= palette.length
      )
        return false;
      previous = end;
    }
    return true;
  });
}
