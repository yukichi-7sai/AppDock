import fs from 'node:fs';
import path from 'node:path';
import { watchDirectory } from '../../platform/directory-watch';
import type { DirectoryWatcher } from '../../platform/contracts';
import type { FileWatchAssistance } from './file-watch-assistance';

/** Watch both the selected data folder and its optional, replaceable child tree. */
export function watchDataFolder(
  root: string,
  key: string,
  changed: () => void,
  failed: (error: Error) => void,
  assistance?: FileWatchAssistance,
  needsScan?: (signal: AbortSignal) => Promise<boolean>,
) {
  const watchers = new Map<string, DirectoryWatcher>();
  const nameOfRoot = path.basename(root).toLowerCase();
  let pending: NodeJS.Immediate | undefined,
    closed = false;
  const schedule = () => {
    if (!closed && !pending)
      pending = setImmediate(() => {
        pending = undefined;
        refresh();
      });
  };
  const refresh = (notify = true) => {
    if (closed) return;
    try {
      const dirs = new Map([[path.dirname(root), false]]);
      if (fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) dirs.set(root, true);
      for (const [dir, watcher] of watchers) {
        if (!dirs.has(dir)) {
          watcher.close();
          watchers.delete(dir);
        }
      }
      for (const [dir, recursive] of dirs) {
        if (watchers.has(dir)) continue;
        const watcher = watchDirectory(
          dir,
          { recursive, ownerHandlesFailure: true },
          (event, name) => {
            if (!recursive && name && name.toString().toLowerCase() !== nameOfRoot) return;
            if (!recursive && event === 'rename') {
              watchers.get(root)?.close();
              watchers.delete(root);
            }
            if (recursive && name && name.toString().toLowerCase().endsWith('.tmp')) return;
            schedule();
          },
        );
        watchers.set(dir, watcher);
        watcher.on('error', () => {
          if (watchers.get(dir) !== watcher) return;
          watcher.close();
          watchers.delete(dir);
        });
        void watcher.ready?.then(() => {
          if (watchers.get(dir) === watcher) schedule();
        });
      }
      if (notify) changed();
    } catch (error) {
      failed(error as Error);
    }
  };
  const unregister = assistance?.register(key + ':' + root, async ({ signal }) => {
    if (closed || signal.aborted) return;
    // Reconnect watches even if a content check found no changes.
    const notify = needsScan ? await needsScan(signal).catch(() => true) : true;
    if (!signal.aborted) refresh(notify);
  });
  refresh();
  return () => {
    closed = true;
    if (pending) clearImmediate(pending);
    unregister?.();
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  };
}
