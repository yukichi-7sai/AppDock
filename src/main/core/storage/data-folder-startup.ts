import { app, dialog } from 'electron';
import { hostText } from '../../../shared/i18n';
import { DataFolderLocation } from './data-folder-location';

/** Recovery is the only path that waits for Electron readiness. Relaunch after
 * a choice so normal graphics/startup settings are still applied before ready. */
export async function recoverDataFolder(location: DataFolderLocation, error: unknown) {
  await app.whenReady();
  let detail = error instanceof Error ? error.message : hostText('dataFolder.unavailable');
  for (;;) {
    const result = await dialog.showMessageBox({
      type: 'error',
      title: 'AppDock',
      message: hostText('dataFolder.cannotStart'),
      detail,
      buttons: [
        hostText('dataFolder.retry'),
        hostText('dataFolder.reselect'),
        hostText('dataFolder.startFresh'),
        hostText('recovery.quit'),
      ],
      defaultId: 0,
      cancelId: 3,
    });
    if (result.response === 3) {
      app.exit(1);
      return;
    }
    if (result.response === 1 || result.response === 2) {
      const startFresh = result.response === 2;
      try {
        let directory = location.directory({ mode: 'portable' });
        if (!startFresh || !location.canStartFresh(directory)) {
          const picker = await dialog.showOpenDialog({
            title: hostText(startFresh ? 'dataFolder.selectEmpty' : 'dataFolder.selectExisting'),
            properties: ['openDirectory'],
          });
          if (picker.canceled || !picker.filePaths[0]) continue;
          directory = picker.filePaths[0];
        }
        const fresh = location.canStartFresh(directory);
        if (startFresh && !fresh) {
          detail = hostText('dataFolder.freshNeedsEmpty');
          continue;
        }
        if (fresh) {
          const confirm = await dialog.showMessageBox({
            type: 'question',
            message: hostText('dataFolder.firstUse'),
            detail: directory,
            buttons: [hostText('common.cancel'), hostText('dataFolder.startFresh')],
            defaultId: 0,
            cancelId: 0,
          });
          if (confirm.response !== 1) continue;
        }
        location.recover(directory, fresh);
      } catch (e) {
        detail = e instanceof Error ? e.message : hostText('dataFolder.unavailable');
        continue;
      }
    }
    app.relaunch();
    app.exit(0);
    return;
  }
}
