const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const asar = createRequire(require.resolve('electron-builder'))('@electron/asar');
const pkg = require('../package.json');
const root = path.resolve(__dirname, '..');
const name = pkg.build.productName + '.app';
const exec = (exe, ...args) => execFileSync(exe, args, { encoding: 'utf8' }).trim();

function verify(bundle) {
  const contents = path.join(bundle, 'Contents');
  const resources = path.join(contents, 'Resources');
  const field = (key) => exec('plutil', '-extract', key, 'raw', path.join(contents, 'Info.plist'));
  exec('codesign', '--verify', '--deep', '--strict', bundle);
  assert.equal(field('CFBundleIdentifier'), pkg.build.appId);
  assert.equal(field('CFBundleShortVersionString'), pkg.version);
  const { minimumSystemVersion } = require('./macos-builder.cjs').mac;
  assert.equal(field('LSMinimumSystemVersion'), minimumSystemVersion);
  for (const binary of [
    path.join(contents, 'MacOS', field('CFBundleExecutable')),
    path.join(contents, 'Frameworks/Electron Framework.framework/Electron Framework'),
    path.join(resources, 'AppDockUpdate'),
  ]) {
    assert.equal(exec('lipo', '-archs', binary), 'arm64', binary);
    const minimum = exec('otool', '-l', binary).match(/^\s*minos\s+(\S+)/m)?.[1];
    assert.equal(minimum, minimumSystemVersion, 'Unexpected minimum macOS version: ' + binary);
  }
  assert(
    fs
      .readFileSync(path.join(resources, field('CFBundleIconFile')))
      .equals(fs.readFileSync(path.join(root, '.artifacts/macos-resources/AppDock.icns'))),
  );
  for (const folder of ['translations', 'configs']) {
    const source = path.join(root, 'resources', folder);
    for (const file of fs.readdirSync(source, { recursive: true })) {
      if (!/\.(json|html|css)$/.test(file)) continue;
      const original =
        file === 'settings.defaults.json'
          ? path.join(root, '.artifacts/macos-resources', file)
          : path.join(source, file);
      assert(
        fs.readFileSync(path.join(resources, folder, file)).equals(fs.readFileSync(original)),
        file,
      );
    }
  }
  const archive = path.join(resources, 'app.asar');
  const manifest = JSON.parse(asar.extractFile(archive, 'package.json'));
  assert.equal(manifest.appDockLocalPreview, undefined);
  assert.equal(manifest.version, pkg.version);
  for (const file of [
    pkg.main,
    'out/main/main/node-worker.js',
    'out/main/main/platform/macos/provider-host.js',
    'out/renderer/index.html',
    'assets/icon.png',
    'resources/data/settings.json',
  ])
    assert(asar.extractFile(archive, file).length, file);
  for (const file of [
    ...asar.listPackage(archive),
    ...fs.readdirSync(resources, { recursive: true }),
  ])
    assert(!/\.(exe|dll)$|publish\.local\.json$|default_app\.asar$/i.test(file), file);
}

async function publish(staged, output, key) {
  const { manifest, feed } = require('./macos-update.cjs');
  verify(staged);
  // Windows sync cannot preserve a runnable Apple framework symlink tree.
  const local = path.join(root, '.artifacts/publish/mac-arm64');
  fs.mkdirSync(local, { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  const bundle = path.join(local, name);
  const zip = path.join(output, pkg.build.productName + '-' + pkg.version + '-mac-arm64.zip');
  const work = fs.mkdtempSync(path.join(local, '.verify-'));
  const archive = path.join(work, 'bundle.zip');
  exec('ditto', '-c', '-k', '--keepParent', '--norsrc', staged, archive);
  exec('ditto', '-x', '-k', archive, work);
  const extracted = path.join(work, name);
  verify(extracted);
  const publicKey = require('node:crypto')
    .createPublicKey(key)
    .export({ format: 'pem', type: 'spki' });
  assert.equal(
    fs.readFileSync(path.join(extracted, 'Contents/Resources/update-public.pem'), 'utf8'),
    publicKey,
  );
  fs.accessSync(path.join(extracted, 'Contents/Resources/AppDockUpdate'), fs.constants.X_OK);
  const signed = await manifest(archive, key);
  const previous = path.join(work, 'previous.app');
  if (fs.existsSync(bundle)) {
    const info = fs.lstatSync(bundle);
    assert(info.isDirectory() && !info.isSymbolicLink());
    // Only the staging directory may contain the preceding preview build.
    const id = exec(
      'plutil',
      '-extract',
      'CFBundleIdentifier',
      'raw',
      path.join(bundle, 'Contents/Info.plist'),
    );
    assert([pkg.build.appId, pkg.build.appId + '.preview'].includes(id));
    fs.renameSync(bundle, previous);
  }
  try {
    fs.renameSync(extracted, bundle);
    const temp = path.join(output, '.' + path.basename(zip) + '.' + process.pid);
    fs.copyFileSync(archive, temp, fs.constants.COPYFILE_EXCL);
    fs.renameSync(temp, zip);
    const metadata = path.join(output, feed);
    fs.writeFileSync(temp, signed, { flag: 'wx' });
    fs.renameSync(temp, metadata);
  } catch (error) {
    if (fs.existsSync(bundle)) fs.renameSync(bundle, extracted);
    if (fs.existsSync(previous)) fs.renameSync(previous, bundle);
    throw error;
  }
  if (fs.existsSync(previous)) exec('trash', previous);
  fs.unlinkSync(archive);
  fs.rmdirSync(work);
  console.log('App:', bundle);
  console.log('ZIP:', zip);
}
module.exports = { verify, publish };
