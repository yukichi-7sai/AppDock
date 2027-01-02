// Standalone config: do not merge Windows extraFiles or native helpers into the Mac bundle.
const path = require('node:path');
const { build, devDependencies } = require('../package.json');
module.exports = {
  appId: build.appId,
  productName: build.productName,
  executableName: build.executableName,
  directories: { output: '.artifacts/macos-build', buildResources: 'assets' },
  electronVersion: devDependencies.electron,
  electronDist: path.join(path.dirname(require.resolve('electron')), 'dist'),
  files: build.files,
  afterPack({ appOutDir }) {
    // Only remove the Electron sample from the staged copy of the local runtime.
    const sample = path.join(
      appOutDir,
      build.productName + '.app/Contents/Resources/default_app.asar',
    );
    require('node:fs').rmSync(sample, { force: true });
  },
  extraResources: [
    { from: '.artifacts/macos-resources/update-public.pem', to: 'update-public.pem' },
    { from: '.artifacts/macos-resources/AppDockUpdate', to: 'AppDockUpdate' },
    { from: 'LICENSE', to: 'LICENSE.AppDock.txt' },
    { from: 'resources/translations', to: 'translations', filter: ['**/*.json'] },
    {
      from: 'resources/configs',
      to: 'configs',
      filter: ['**/*.json', 'themes/*.css', 'gesture-indicators/*.html', '!settings.defaults.json'],
    },
    {
      from: '.artifacts/macos-resources/settings.defaults.json',
      to: 'configs/settings.defaults.json',
    },
  ],
  mac: {
    minimumSystemVersion: '13.0',
    icon: '.artifacts/macos-resources/AppDock.icns',
    category: 'public.app-category.utilities',
    identity: '-',
    notarize: false,
  },
};
