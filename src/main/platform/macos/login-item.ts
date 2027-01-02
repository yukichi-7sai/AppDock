import path from 'node:path';

type LoginState = Pick<Electron.LoginItemSettings, 'openAtLogin' | 'status'>;
type LoginApi = {
  getLoginItemSettings(): LoginState;
  setLoginItemSettings(settings: { openAtLogin: boolean }): void;
};

export function installedLoginItem(executable: string, home: string, isolated: boolean) {
  return (
    !isolated &&
    executable ===
      path.join(home, 'Applications', 'AppDock.at365.app', 'Contents', 'MacOS', 'AppDock.at365')
  );
}

// System Settings owns the preference. Never restore it from synced host settings.
export function loginItemControl(api: LoginApi, report: () => void) {
  function read() {
    const state = api.getLoginItemSettings();
    return state.status === 'enabled' && state.openAtLogin;
  }
  return {
    refresh(item: { checked: boolean; enabled: boolean }) {
      try {
        item.checked = read();
        item.enabled = true;
      } catch {
        if (item.enabled) report();
        item.enabled = false;
      }
    },
    change(item: { checked: boolean; enabled: boolean }) {
      const requested = item.checked;
      try {
        api.setLoginItemSettings({ openAtLogin: requested });
        item.checked = read();
        if (requested !== item.checked) report();
      } catch {
        try {
          item.checked = read();
        } catch {
          item.enabled = false;
        }
        report();
      }
    },
  };
}
