const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.artifacts', 'updater');
let existing = output;
while (!fs.lstatSync(existing, { throwIfNoEntry: false })) existing = path.dirname(existing);
if (
  path.relative(fs.realpathSync(root), fs.realpathSync(existing)).toLowerCase() !==
  path.relative(root, existing).toLowerCase()
)
  throw new Error('Unexpected updater publish directory: ' + output);
// Removed bundled dictionaries must not survive in the fixed build output.
fs.rmSync(output, { recursive: true, force: true });
const result = spawnSync(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'publish-dotnet.ps1'), 'dotnet/AppDock.Updater/AppDock.Updater.csproj', output],
  { cwd: root, stdio: 'inherit', windowsHide: true },
);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
