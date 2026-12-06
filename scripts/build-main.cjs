const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'out', 'main');
// Rebuild only generated host files, including removal of obsolete modules.
for (const folder of [path.dirname(output), output]) {
  if (
    fs.existsSync(folder) &&
    path.relative(fs.realpathSync(root), fs.realpathSync(folder)).toLowerCase() !==
      path.relative(root, folder).toLowerCase()
  )
    throw new Error('Host build output must be inside this project: ' + folder);
}
fs.rmSync(output, { recursive: true, force: true });
const typescriptPackage = require.resolve('typescript/package.json');
const typescript = require(typescriptPackage);
const result = spawnSync(
  process.execPath,
  [path.resolve(path.dirname(typescriptPackage), typescript.bin.tsc), '-p', 'tsconfig.main.json'],
  { cwd: root, stdio: 'inherit', windowsHide: true },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
fs.writeFileSync(
  path.join(output, 'shared/theme-defaults.json'),
  JSON.stringify({
    light: require('../resources/configs/themes/Light.json').colors,
    dark: require('../resources/configs/themes/Dark.json').colors,
  }),
);
fs.copyFileSync(
  path.join(root, 'resources/configs/accent-color.json'),
  path.join(output, 'shared/accent-color-defaults.json'),
);
fs.copyFileSync(
  path.join(root, 'resources/configs/settings.defaults.json'),
  path.join(output, 'shared/settings.defaults.json'),
);
fs.writeFileSync(
  path.join(output, 'shared/gesture-html-defaults.json'),
  JSON.stringify(
    Object.fromEntries(
      ['compact', 'pill', 'ring'].map((style) => {
        const id = `builtin-${style}.html`;
        return [
          id,
          fs.readFileSync(path.join(root, 'resources/configs/gesture-indicators', id), 'utf8'),
        ];
      }),
    ),
  ),
);
const presetRoot = path.join(root, 'resources/configs/generation-presets');
const generationPresets = ['text', 'speech', 'image'].flatMap((kind) =>
  fs
    .readdirSync(path.join(presetRoot, kind))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(fs.readFileSync(path.join(presetRoot, kind, name), 'utf8'))),
);
fs.writeFileSync(
  path.join(output, 'shared/generation-preset-defaults.json'),
  JSON.stringify(generationPresets),
);
// Sandboxed Electron preloads support require('electron'), but no local runtime imports.
// Share one self-contained appearance bridge across local surface preloads.
const appearance = fs.readFileSync(path.join(output, 'main/appearance-preload.js'), 'utf8');
const localUi = fs.readFileSync(path.join(output, 'main/local-ui-preload.js'), 'utf8');
// Embed host chrome bridges before adding the shared appearance preload.
for (const name of ['ribbon-preload', 'window-bar-preload']) {
  fs.appendFileSync(
    path.join(output, 'main/preload.js'),
    '\n;(() => {\n' +
      fs.readFileSync(path.join(output, 'main', name + '.js'), 'utf8') +
      '\n})();\n',
  );
}
for (const name of ['preload', 'space-window-preload']) {
  const modalState = fs.readFileSync(path.join(output, 'main/modal-state-preload.js'), 'utf8');
  fs.appendFileSync(path.join(output, 'main', name + '.js'), '\n;(() => {\n' + modalState + '\n})();\n');
}
for (const name of [
  'preload',
  'space-window-preload',
  'ribbon-preload',
  'window-bar-preload',
  'overlay-preload',
  'command-palette-preload',
  'notification-surface-preload',
  'applet-page-preload',
  'web-account-preload',
  'gesture-indicator-preload',
  'input-palette-preload',
  'space-image-preload',
]) {
  fs.appendFileSync(
    path.join(output, 'main', name + '.js'),
    '\n;(() => {\n' + appearance + '\n})();\n;(() => {\n' + localUi + '\n})();\n',
  );
}
