import { app } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { nativeServicePaths, startupLayout } from './paths';
import { dataPaths, legacyLocalDirectory } from '../core/storage/data-paths';
import { DataFolderLocation } from '../core/storage/data-folder-location';

export const smoke = false;
export const smokeDirectory = process.argv.find((a) => a.startsWith('--smoke-dir='))?.slice(12);
export const testDirectory = process.argv.find((a) => a.startsWith('--test-profile='))?.slice(15);
export const validationWithoutGlobalInput =
  !!testDirectory && process.argv.includes('--test-no-global-input');
const isolatedLocal = process.argv.find((a) => a.startsWith('--test-local-state='))?.slice(19);
export const nativePaths = nativeServicePaths(
  app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), '.artifacts'),
);
const layout = startupLayout({
  platform: process.platform,
  packaged: app.isPackaged,
  appRoot: app.getAppPath(),
  executable: app.getPath('exe'),
  appData: app.getPath('appData'),
  localAppData: process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  portableDirectory: process.env.PORTABLE_EXECUTABLE_DIR,
  profile: testDirectory || (smoke ? smokeDirectory : undefined),
  smoke,
  isolatedLocal,
});
export const { baseDirectory, configRoot, catalogSeedRoot } = layout;
const { localOverride, localAppData } = layout;
export let paths = dataPaths(baseDirectory, localAppData, localOverride);
export const dataFolder = new DataFolderLocation(
  baseDirectory,
  paths.local,
  testDirectory || smoke ? paths.local + '-roaming' : app.getPath('appData'),
);
export function resolveDataFolder() {
  paths = dataPaths(baseDirectory, localAppData, localOverride, dataFolder.start());
}
export const legacyLocal =
  testDirectory || smoke
    ? testDirectory && isolatedLocal && process.argv.includes('--test-migrate-local-state')
      ? path.join(
          paths.local,
          'profiles',
          path.basename(legacyLocalDirectory(baseDirectory, localAppData)),
        )
      : undefined
    : process.platform === 'win32'
      ? legacyLocalDirectory(baseDirectory, localAppData)
      : undefined;
