const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

function getPrimaryCheckout(repository) {
  if (fs.statSync(path.join(repository, '.git'), { throwIfNoEntry: false })?.isFile()) {
    const commonDirectory = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: repository, encoding: 'utf8', windowsHide: true },
    ).trim();
    if (!path.isAbsolute(commonDirectory) || path.basename(commonDirectory) !== '.git')
      throw Error('Cannot resolve the primary checkout for this worktree.');
    return path.dirname(commonDirectory);
  }
  return repository;
}

function getPublishDirectory(repository, name) {
  repository = path.resolve(repository);
  const primary = getPrimaryCheckout(repository);
  const candidates = [
    path.join(repository, 'publish.local.json'),
    path.join(path.dirname(primary), 'publish.local.json'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const configuration = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!configuration || Array.isArray(configuration) ||
        typeof configuration.publishRoot !== 'string' || !configuration.publishRoot.trim() ||
        configuration.publishRoot.includes('\0'))
      throw Error('publish.local.json requires a non-empty publishRoot string.');
    return path.resolve(path.dirname(file), configuration.publishRoot, name || path.basename(repository));
  }
  return path.resolve(repository, '.artifacts/publish', ...(name ? [name] : []));
}

module.exports = { getPrimaryCheckout, getPublishDirectory };

if (require.main === module) {
  if (!process.argv[2]) throw Error('Specify the repository directory.');
  process.stdout.write(getPublishDirectory(process.argv[2], process.argv[3]) + '\n');
}
