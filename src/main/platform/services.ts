import { hostToggleCommand } from '../../shared/host-toggle-settings';
import { updateCommands } from '../../shared/update-commands';

// Desktop UI, command automation and direct execution must agree even when
// Windows settings and assignments are present in a shared profile.
export function platformServices(platform: NodeJS.Platform) {
  const windows = platform === 'win32';
  return {
    windowIcon: platform === 'darwin' ? 'icon.icns' : 'icon.ico',
    windowsLaunch: windows,
    nativeInput: windows,
    portableUpdates: windows,
    supportsCommand(id: string) {
      if (windows) return true;
      if (updateCommands.some((command) => command.id === id)) return false;
      const toggle = id.startsWith('appdock.settings.') && hostToggleCommand(id);
      return !toggle || (toggle.field.section !== 'host' && toggle.field.section !== 'updates');
    },
  };
}
