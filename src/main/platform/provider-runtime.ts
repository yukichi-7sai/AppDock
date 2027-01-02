export function providerRuntime(platform: NodeJS.Platform) {
  if (platform === 'win32') return 'windows-job';
  if (platform === 'darwin') return 'macos-group';
  return 'unsupported';
}
