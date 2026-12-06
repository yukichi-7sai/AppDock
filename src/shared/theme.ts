/** Fixed theme colors. Derived colors and accent presets are kept outside this file format. */
export const themeColorNames = [
  'background',
  'rail',
  'sidebar',
  'panel',
  'raised',
  'border',
  'text',
  'muted',
  'faint',
  'info',
  'decoration',
  'error',
  'warning',
  'success',
  'placeholder',
  'scrollbar',
  'shadow',
  'scrim',
] as const;
export type ThemeColors = Record<(typeof themeColorNames)[number], string>;
export type ThemeBase = 'light' | 'dark';
export type ThemePreference = ThemeBase | 'system';
export type ThemeDefaults = Record<ThemeBase, ThemeColors>;
export interface ThemeFile {
  schemaVersion: 1;
  base: ThemeBase;
  colors: ThemeColors;
}

export const standardThemeIds = ['dark', 'light', 'system'] as const;
export const workspaceThemeRegions = ['ribbon', 'titlebar', 'statusbar'] as const;
export type WorkspaceThemeRegion = (typeof workspaceThemeRegions)[number];
export const isWorkspaceThemeField = (key: string) =>
  workspaceThemeRegions.some((region) => key === `${region}Theme`);

// A selected theme can be stored on a PC where its file is temporarily unavailable.
export function validThemeId(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/[\\/:*?"<>|\x00-\x1f\x7f]/.test(value);
}

export const themeKey = (id: string) => id.toLowerCase();

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Unknown keys never become CSS; invalid or omitted colors use the embedded base palette. */
export function parseThemeFile(value: unknown, defaults: ThemeDefaults): ThemeFile | undefined {
  const source = record(value);
  const { base } = source;
  if (source.schemaVersion !== 1 || (base !== 'light' && base !== 'dark')) return;
  const colors = record(source.colors);
  const result = { ...defaults[base] };
  let hasColor = false;
  for (const name of themeColorNames) {
    const color = colors[name];
    const pattern =
      name === 'shadow' || name === 'scrim' ? /^#[a-f\d]{6}(?:[a-f\d]{2})?$/i : /^#[a-f\d]{6}$/i;
    if (typeof color !== 'string' || !pattern.test(color)) continue;
    result[name] = color.toLowerCase();
    hasColor = true;
  }
  if (hasColor) return { schemaVersion: 1, base, colors: result };
}
