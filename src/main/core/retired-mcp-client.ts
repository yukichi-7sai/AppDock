import fs from 'node:fs';
import path from 'node:path';

/** This removal was explicitly requested; do not inspect or delete other providers' data. */
export function removeRetiredMcpClientFiles(localRoot: string) {
  const root = path.resolve(localRoot);
  const targets = [
    'mcp-client-secrets.json',
    'settings-backups/mcp-secrets',
    'applet-jobs/host.mcp-client',
    'applet-jobs/at365.mcp-client',
    'secrets/at365.mcp-client',
  ];
  for (const relative of targets) {
    const target = path.resolve(root, relative);
    if (!target.startsWith(root + path.sep)) throw Error('Invalid retired data path');
    let current = root;
    // Reject redirected roots and parents. A link at the target itself is unlinked only.
    for (const part of [
      '',
      ...path.relative(root, path.dirname(target)).split(path.sep).filter(Boolean),
    ]) {
      current = path.join(current, part);
      if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
        throw Error('Redirected retired data path');
    }
    if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(target);
    else fs.rmSync(target, { recursive: true, force: true });
  }
}
