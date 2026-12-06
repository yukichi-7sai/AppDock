import { app } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { dataPaths, legacyLocalDirectory } from './data-paths';
import { DataFolderLocation } from './data-folder-location';

export const smoke = false;
export const smokeDirectory = process.argv.find((a) => a.startsWith('--smoke-dir='))?.slice(12);
export const testDirectory = process.argv.find((a) => a.startsWith('--test-profile='))?.slice(15);
export const validationWithoutGlobalInput =
  !!testDirectory && process.argv.includes('--test-no-global-input');
export const baseDirectory = testDirectory
  ? path.resolve(testDirectory)
  : smoke && smokeDirectory
    ? path.resolve(smokeDirectory)
    : app.isPackaged
      ? process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))
      : app.getAppPath();
const isolatedLocal = process.argv.find((a) => a.startsWith('--test-local-state='))?.slice(19);
const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const localOverride =
  testDirectory || smoke ? isolatedLocal || path.join(baseDirectory, 'data') : undefined;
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
    : legacyLocalDirectory(baseDirectory, localAppData);
