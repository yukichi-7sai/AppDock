import { app, Menu, MenuItem, Tray } from 'electron';
import { hostText } from '../../../shared/i18n';
import { installedLoginItem, loginItemControl } from '../macos/login-item';
import { trayIdentity } from '../windows/tray-identity';

export function configureDesktopMenu(isolated: boolean, reportLoginFailure: () => void) {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  // The native Quit role routes Command+Q through the host's before-quit checks.
  const menu = Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'windowMenu' },
  ]);
  if (app.isPackaged && installedLoginItem(app.getPath('exe'), app.getPath('home'), isolated)) {
    const control = loginItemControl(app, reportLoginFailure);
    const item = new MenuItem({
      id: 'mac-login-item',
      type: 'checkbox',
      label: hostText('general.startAtLogon.label'),
      click: (entry) => control.change(entry),
    });
    menu.items[0].submenu!.insert(1, item);
    control.refresh(item);
    app.on('activate', () => control.refresh(item));
    app.on('browser-window-focus', () => control.refresh(item));
  }
  Menu.setApplicationMenu(menu);
}

const menus = new WeakMap<Tray, Menu>();

export function setDesktopTrayMenu(tray: Tray, menu: Menu) {
  if (process.platform === 'darwin') menus.set(tray, menu);
  else tray.setContextMenu(menu);
}

export function createDesktopTray(icon: Electron.NativeImage, base: string, click: () => void) {
  // Do not supply an undefined GUID. Electron validates it on macOS.
  const tray =
    process.platform === 'win32'
      ? new Tray(icon, trayIdentity(app.getPath('exe'), base))
      : new Tray(icon);
  if (process.platform !== 'darwin') {
    tray.on('click', click);
    return tray;
  }
  // A persistent macOS context menu consumes the primary click. Keep the user's
  // single-click command and show the current menu only on secondary clicks.
  const popup = () => {
    const menu = menus.get(tray);
    if (menu && !tray.isDestroyed()) tray.popUpContextMenu(menu);
  };
  tray.on('right-click', popup);
  tray.on('click', (event) => {
    if (event?.ctrlKey) popup();
    else click();
  });
  return tray;
}

export function registerDockActivation(show: () => void) {
  if (process.platform === 'darwin') app.on('activate', show);
}
