import path from 'node:path';

// Emitted at out/main/main/platform/paths.js. Callers may move between feature folders.
export const applicationRoot = path.resolve(__dirname, '../../../..');

// Also used before Electron initialization and in Node Applet workers.
export function distributedResources(root: string, platform: NodeJS.Platform = process.platform) {
  if (path.basename(root) !== 'app.asar') return path.join(root, 'resources');
  const resources = path.dirname(root);
  return platform === 'win32' ? path.dirname(resources) : resources;
}

export function startupLayout(options: {
  platform: NodeJS.Platform;
  packaged: boolean;
  appRoot: string;
  executable: string;
  appData: string;
  localAppData: string;
  portableDirectory?: string;
  profile?: string;
  smoke: boolean;
  isolatedLocal?: string;
}) {
  const windows = options.platform === 'win32';
  const distributed = distributedResources(options.appRoot, options.platform);
  const development = options.platform === 'darwin' && !options.packaged;
  const base = options.profile
    ? path.resolve(options.profile)
    : !windows
      ? path.join(options.appData, 'at365', development ? 'AppDock-Dev' : 'AppDock')
      : options.packaged
        ? options.portableDirectory || path.dirname(options.executable)
        : options.appRoot;
  const isolated = !!options.profile || options.smoke;
  return {
    baseDirectory: base,
    localAppData: windows ? options.localAppData : options.appData,
    localOverride: isolated
      ? options.isolatedLocal || path.join(base, 'data')
      : windows
        ? undefined
        : path.join(base, 'local'),
    configRoot: options.profile || (windows && options.packaged) ? base : distributed,
    catalogSeedRoot: windows && options.packaged ? path.dirname(options.executable) : distributed,
  };
}

export function nativeServicePaths(resources: string) {
  const dotnetHost = path.join(resources, 'dotnet-host');
  return {
    dotnetHost,
    fileWatch: path.join(dotnetHost, 'file-watch', 'AppDock.FileWatchHost.exe'),
    processHost: path.join(dotnetHost, 'process', 'AppDock.ProcessHost.exe'),
    input: path.join(dotnetHost, 'input', 'AppDock.InputHost.exe'),
    space: path.join(dotnetHost, 'space', 'AppDock.SpaceHost.exe'),
    updater: path.join(resources, 'updater', 'AppDock.Updater.exe'),
  };
}
