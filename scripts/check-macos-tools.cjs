const assert = require('node:assert/strict');
const fs = require('node:fs');
const policy = require('../toolchain.json');
const days = policy.minimumReleaseAgeDays;
assert(Number.isInteger(days) && days > 0);
assert.equal(policy.nodeChannel, 'lts');
assert.deepEqual(policy.releaseAgeExemptPackages, ['node', 'electron']);
const workspace = fs.readFileSync('pnpm-workspace.yaml', 'utf8').replaceAll('\r\n', '\n');
assert.match(workspace, /^minimumReleaseAgeExclude:\n  - ['"]?electron['"]?\n(?!  - )/m);
for (const line of [
  'minimumReleaseAge: ' + days * 1440,
  'minimumReleaseAgeStrict: true',
  'minimumReleaseAgeIgnoreMissingTime: false',
  'verifyDepsBeforeRun: error',
])
  assert(workspace.split('\n').includes(line), line);

async function check() {
  const binary = '@pnpm/exe.darwin-' + process.arch;
  for (const name of ['pnpm', binary]) {
    const response = await fetch('https://registry.npmjs.org/' + name.replace('/', '%2f'));
    assert(response.ok, name);
    const metadata = await response.json();
    if (name === 'pnpm')
      assert.equal(metadata.versions[policy.pnpm].optionalDependencies[binary], policy.pnpm);
    const published = Date.parse(metadata.time[policy.pnpm]);
    assert(published <= Date.now() - days * 86400000, 'Missing or too recent: ' + name);
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
