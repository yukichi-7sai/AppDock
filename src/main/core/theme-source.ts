import path from 'node:path';
import { themeKey, type ThemePreference } from '../../shared/theme';
import { defaultTheme } from './theme-defaults';
import { readThemes } from './theme-files';

const root = path.resolve(__dirname, '../../../..');
const packaged = path.basename(root) === 'app.asar';
const profile = process.argv.find(
  (arg) => arg.startsWith('--test-profile=') || arg.startsWith('--smoke-dir='),
);
const distributedDirectory = packaged
  ? path.resolve(path.dirname(root), '../configs/themes')
  : path.join(root, 'resources/configs/themes');
// Test-only edits live beside isolated settings.
export const themesDirectory = profile
  ? path.resolve(profile.slice(profile.indexOf('=') + 1), 'configs/themes')
  : distributedDirectory;
const { standard, custom, styles } = readThemes(themesDirectory, defaultTheme);
export const customThemeOptions = [...custom.values()].map(({ id }) => ({ label: id, value: id }));

export function nativeThemePreference(selection: string): ThemePreference {
  const key = themeKey(selection);
  return key === 'dark' || key === 'light' ? key : (custom.get(key)?.file.base ?? 'system');
}

export function themeColors(dark: boolean, selection = 'system') {
  const base = dark ? 'dark' : 'light';
  const theme = custom.get(themeKey(selection))?.file;
  return theme?.base === base ? theme.colors : standard[base];
}

/** Custom CSS belongs only to the selected global theme. */
export function themeStyles(selection: string): string | undefined {
  return styles.get(themeKey(selection));
}
