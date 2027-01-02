const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { version } = require('../package.json');
const feed = 'AppDock.at365-mac-arm64.json';

// Keep the Swift helper independent of the macOS version on the build machine.
function buildUpdateHelper(output) {
  const { minimumSystemVersion } = require('./macos-builder.cjs').mac;
  require('node:child_process').execFileSync(
    '/usr/bin/swiftc',
    [
      '-target',
      'arm64-apple-macosx' + minimumSystemVersion,
      '-module-cache-path',
      '.tools/swift-cache',
      'scripts/macos-update.swift',
      '-o',
      output,
    ],
    { cwd: path.resolve(__dirname, '..'), stdio: 'inherit' },
  );
}

function prepareKey(resources, output) {
  const dir = path.join(
    require('node:os').homedir(),
    'Library/Application Support/AppDock Signing',
  );
  const file = process.env.APPDOCK_MAC_SIGNING_KEY || path.join(dir, 'mac-update.pem');
  if (!path.isAbsolute(file)) throw Error('Expected an absolute Mac signing key path');
  if (!fs.existsSync(file) && !process.env.APPDOCK_MAC_SIGNING_KEY) {
    if (fs.existsSync('.tools/mac-update.pem') || fs.existsSync(path.join(output, feed)))
      throw Error('Restore the original Mac update key');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
      flag: 'wx',
      mode: 0o600,
    });
  }
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.uid !== process.getuid() || info.mode & 0o077)
    throw Error('Expected a private key with mode 600');
  const key = crypto.createPrivateKey(fs.readFileSync(file));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519');
  const pub = crypto.createPublicKey(key);
  const prior = path.join(output, feed);
  if (fs.existsSync(prior)) {
    const { payload, signature } = JSON.parse(fs.readFileSync(prior, 'utf8'));
    if (!crypto.verify(null, Buffer.from(payload), pub, Buffer.from(signature, 'base64')))
      throw Error('Mac update signing key mismatch');
  }
  fs.writeFileSync(
    path.join(resources, 'update-public.pem'),
    pub.export({ type: 'spki', format: 'pem' }),
  );
  return key;
}

async function manifest(file, key) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const payload = JSON.stringify({
    schema: 1,
    target: 'at365.appdock-mac-arm64',
    version,
    size: fs.statSync(file).size,
    sha256: hash.digest('hex'),
  });
  return JSON.stringify({
    payload,
    signature: crypto.sign(null, Buffer.from(payload), key).toString('base64'),
  });
}
module.exports = { buildUpdateHelper, prepareKey, manifest, feed };
