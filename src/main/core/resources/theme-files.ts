import fs from 'node:fs';
import path from 'node:path';
import {
  parseThemeFile,
  themeKey,
  validThemeId,
  type ThemeDefaults,
  type ThemeFile,
} from '../../../shared/theme';

export function readThemes(directory: string, defaults: ThemeDefaults) {
  const standard = { ...defaults };
  const custom = new Map<string, { id: string; file: ThemeFile }>();
  const loaded = new Set<string>();
  const styles = new Map<string, string>();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return { standard, custom, styles };
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const ext = path.extname(entry.name);
    if (!entry.isFile() || ext.toLowerCase() !== '.json') continue;
    const id = path.basename(entry.name, ext);
    const key = themeKey(id);
    if (!validThemeId(id) || key === 'system' || loaded.has(key)) continue;
    try {
      const json = JSON.parse(
        fs.readFileSync(path.join(directory, entry.name), 'utf8').replace(/^\uFEFF/, ''),
      );
      const file = parseThemeFile(json, defaults);
      if (!file) continue;
      if (key === 'light' || key === 'dark') {
        if (file.base !== key) continue;
        standard[key] = file.colors;
      } else {
        custom.set(key, { id, file });
        // A stylesheet is optional and is never loaded independently of a valid custom JSON.
        const cssEntry = entries.find((candidate) =>
          candidate.isFile() && path.extname(candidate.name).toLowerCase() === ".css" &&
          themeKey(path.basename(candidate.name, path.extname(candidate.name))) === key);
        if (cssEntry) {
          try {
            styles.set(key, fs.readFileSync(path.join(directory, cssEntry.name), "utf8").replace(/^\uFEFF/, ""));
          } catch {
            // Keep the color theme usable if its optional stylesheet is unavailable.
          }
        }
      }
      loaded.add(key);
    } catch {
      // A missing, unreadable or malformed file cannot prevent the other themes from loading.
    }
  }
  return { standard, custom, styles };
}
