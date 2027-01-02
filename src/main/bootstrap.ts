import { hostStartupTiming } from './core/logging/host-startup-timing';
import { app, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  baseDirectory,
  dataFolder,
  paths,
  legacyLocal,
  resolveDataFolder,
} from './platform/startup-context';
import { recoverDataFolder } from './core/storage/data-folder-startup';
import {
  localBootstrapName,
  migrateLocalState,
  LocalStateMigrationError,
} from './core/storage/local-state-migration';
import { hostText } from '../shared/i18n';
import { configureWindowRendering } from './platform/electron/window-rendering';

// Configure Chromium before host services initialize native UI resources.
configureWindowRendering(app);

// Acquire a stable lock before importing any services or touching user state.
// Keep it outside Chromium's directory so first-run migration cannot replace it.
let startHost = false;
try {
  const lockDirectory = path.join(paths.local, localBootstrapName, 'instance');
  for (const folder of [paths.local, path.dirname(lockDirectory), lockDirectory]) {
    const info = fs.lstatSync(folder, { throwIfNoEntry: false });
    if (info && (!info.isDirectory() || info.isSymbolicLink()))
      throw new LocalStateMigrationError('invalid');
    fs.mkdirSync(folder, { recursive: true });
  }
  app.setPath('userData', lockDirectory);
  if (!app.requestSingleInstanceLock({ baseDirectory })) {
    app.exit(0);
  } else {
    if (legacyLocal) migrateLocalState(paths.local, legacyLocal);
    app.setPath('userData', path.join(paths.local, 'chromium'));
    app.setPath('sessionData', path.join(paths.local, 'chromium'));
    try {
      resolveDataFolder();
      startHost = true;
    } catch (error) {
      void recoverDataFolder(dataFolder, error).catch(() => app.exit(1));
    }
  }
} catch (error) {
  const code = error instanceof LocalStateMigrationError ? error.code : 'failed';
  const systemCode = (error as NodeJS.ErrnoException)?.code;
  console.error(
    'AppDock local state startup failed:',
    code,
    typeof systemCode === 'string' && /^[A-Z_0-9]+$/.test(systemCode) ? systemCode : '',
  );
  dialog.showErrorBox('AppDock', hostText(`startup.localState.${code}`));
  app.exit(1);
}
if (startHost) hostStartupTiming.phase('modules', () => require('./index'));
