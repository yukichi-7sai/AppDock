const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { build, Platform } = require('electron-builder');
const { createRequire } = require('node:module');
const { Arch } = createRequire(require.resolve('electron-builder'))('builder-util');
const { getPublishDirectory } = require('./publish-paths.cjs');
const pkg = require('../package.json');
const root = path.resolve(__dirname, '..');
const output = getPublishDirectory(root);
const resources = path.join(root, '.artifacts/macos-resources');
const name = pkg.build.productName + '.app';
const command = (exe, ...args) => execFileSync(exe, args, { cwd: root, stdio: 'inherit' });

async function main() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw Error('Requires Apple Silicon');
  console.log('Local ZIP destination:', output);
  fs.mkdirSync(resources, { recursive: true });
  const { prepareKey, buildUpdateHelper } = require('./macos-update.cjs');
  const key = prepareKey(resources, output);
  buildUpdateHelper(path.join(resources, 'AppDockUpdate'));
  const defaults = require('../resources/configs/settings.defaults.json');
  for (const id of ['generation-ai', 'mcp-integration']) defaults.corePlugins[id].enabled = false;
  fs.writeFileSync(
    path.join(resources, 'settings.defaults.json'),
    JSON.stringify(defaults, null, 2),
  );
  const iconset = path.join(resources, 'AppDock.iconset');
  command('swift', '-module-cache-path', '.tools/swift-cache', 'scripts/macos-icon.swift', iconset);
  command('iconutil', '-c', 'icns', iconset, '-o', path.join(resources, 'AppDock.icns'));
  await build({
    projectDir: root,
    config: path.join(__dirname, 'macos-builder.cjs'),
    targets: Platform.MAC.createTarget('dir', Arch.arm64),
    publish: 'never',
  });
  const staged = path.join(root, '.artifacts/macos-build/mac-arm64', name);
  await require('./publish-macos.cjs').publish(staged, output, key);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
