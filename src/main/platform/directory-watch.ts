import fs from 'node:fs';
import type { DirectoryWatcher, DirectoryChanged } from './contracts';
import { NativeDirectoryWatchService } from './windows/directory-watch';

export function platformDirectoryWatch(
  platform: NodeJS.Platform,
  ...args: ConstructorParameters<typeof NativeDirectoryWatchService>
) {
  return platform === 'win32' ? new NativeDirectoryWatchService(...args) : undefined;
}

let service: NativeDirectoryWatchService | undefined;
export function useDirectoryWatchService(next: NativeDirectoryWatchService | undefined) {
  service = next;
}
export function watchDirectory(
  directory: string,
  options: { recursive?: boolean; ownerHandlesFailure?: boolean } | undefined,
  changed: DirectoryChanged,
): DirectoryWatcher {
  if (service)
    return service.watch(directory, !!options?.recursive, changed, options?.ownerHandlesFailure);
  // Standalone core consumers and non-Windows hosts can use the native Node adapter.
  return options
    ? fs.watch(directory, { recursive: options.recursive }, changed)
    : fs.watch(directory, changed);
}
