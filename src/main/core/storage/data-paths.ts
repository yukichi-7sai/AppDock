import { hostText } from '../../../shared/i18n';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { deviceName } from '../settings/device-settings';

export function logDirectories(shared: string, local: string, machineName: string) {
  return {
    shared: path.join(shared, 'logs', deviceName(machineName)),
    fallback: path.join(local, 'logs'),
  };
}

/** Kept only to locate this launch's pre-shared local state. */
export function legacyLocalDirectory(base: string, localAppData: string) {
  const id = createHash('sha256').update(path.resolve(base).toLowerCase()).digest('hex');
  return path.join(localAppData, 'at365', 'AppDock', 'profiles', id);
}

/** Normal launches share one local state directory per Windows user. */
export function dataPaths(
  base: string,
  localAppData: string,
  isolatedLocal?: string,
  shared = path.join(path.resolve(base), 'data'),
) {
  if (!path.isAbsolute(localAppData))
    throw Error(hostText('services.dataPaths.invalidLocalAppData'));
  return {
    shared,
    local: isolatedLocal
      ? path.resolve(isolatedLocal)
      : path.join(localAppData, 'at365', 'AppDock'),
    assets: path.join(shared, 'assets'),
    space: path.join(shared, 'space'),
  };
}
