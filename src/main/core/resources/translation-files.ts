import fs from 'node:fs';
import path from 'node:path';

type Dictionary = Record<string, string>;
function readJson(file: string): Record<string, unknown> {
  const value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid translation file');
  return value;
}

function placeholders(value: string) {
  return [...new Set(value.match(/{{[^{}]+}}/g))].sort().join('\n');
}
function translations(source: Record<string, unknown>, base: Dictionary): Dictionary {
  return Object.fromEntries(
    Object.entries(source).filter(
      ([key, value]) =>
        typeof value === 'string' &&
        value.trim() &&
        (!Object.hasOwn(base, key) || placeholders(value) === placeholders(base[key])),
    ),
  ) as Dictionary;
}

export function readTranslationFiles(directory: string, seed: string, seedEditable = true) {
  let distributed: Dictionary = {};
  try {
    distributed = translations(readJson(seed), {});
  } catch {
    /* Other dictionaries and literal fallbacks remain usable without the default file. */
  }
  const seedName = path.basename(seed);
  const separateDirectory = path.resolve(directory) !== path.resolve(path.dirname(seed));
  const sources = new Map<string, Record<string, unknown>>();
  // Isolated profiles and read-only workers retain defaults at their filename's slot.
  if (separateDirectory) sources.set(seedName, distributed);
  try {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) {
      if (separateDirectory && seedEditable) {
        try {
          fs.mkdirSync(directory, { recursive: true });
          const editable = path.join(directory, seedName);
          if (!fs.existsSync(editable) && fs.existsSync(seed))
            fs.copyFileSync(seed, editable, fs.constants.COPYFILE_EXCL);
        } catch {
          /* Seeding is optional; readable dictionaries must still be loaded. */
        }
      }
      for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!file.isFile() || !/\.json$/i.test(file.name)) continue;
        try {
          const source = readJson(path.join(directory, file.name));
          sources.set(
            file.name,
            separateDirectory && file.name === seedName
              ? { ...distributed, ...translations(source, distributed) }
              : source,
          );
        } catch {
          /* A damaged optional file must not prevent the other dictionaries from loading. */
        }
      }
    }
  } catch {
    /* Read-only or unavailable profile folders still have the distributed defaults. */
  }
  const packs: { language: string; source: Record<string, unknown> }[] = [];
  for (const name of [...sources.keys()].sort()) {
    const match = /^(.+)_([a-z]{2,3}(?:-[a-z0-9]{2,8})*)\.json$/i.exec(name);
    try {
      const language = match ? Intl.getCanonicalLocales(match[2])[0] : 'ja';
      packs.push({ language, source: sources.get(name)! });
    } catch {
      /* Invalid language tags do not introduce a language or a Japanese override. */
    }
  }
  const resources: Record<string, Dictionary> = { ja: {} };
  for (const { language, source } of packs) {
    if (language !== 'ja') continue;
    resources.ja = {
      ...resources.ja,
      ...translations(source, { ...distributed, ...resources.ja }),
    };
  }
  for (const { language, source } of packs) {
    if (language === 'ja') continue;
    resources[language] = {
      ...resources[language],
      ...translations(source, { ...resources[language], ...resources.ja }),
    };
  }
  return resources;
}
