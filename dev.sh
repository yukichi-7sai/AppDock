#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname -s) == Darwin ]] || { echo 'macOS only' >&2; exit 1; }
node_version=$(plutil -extract node raw toolchain.json)
pnpm_version=$(plutil -extract pnpm raw toolchain.json)
for version in "$node_version" "$pnpm_version"; do
  [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
done
node_bin="$PWD/.tools/node/$node_version/bin"
pnpm_bin="$PWD/.tools/pnpm/$pnpm_version/node_modules/.bin"
export PATH="$node_bin:$pnpm_bin:$PATH"
export PNPM_HOME="$PWD/.tools/pnpm-home" npm_config_cache="$PWD/.tools/npm-cache"
export electron_config_cache="$PWD/.tools/electron-cache"
if [[ ! -x "$node_bin/node" || ! -x "$pnpm_bin/pnpm" ]]; then
  echo 'Run bash setup-tools.sh first.' >&2
  exit 1
fi
if [[ $("$node_bin/node" -p 'process.versions.node') != "$node_version" ||
      $("$pnpm_bin/pnpm" --version) != "$pnpm_version" ]]; then
  echo 'Local tool versions differ from toolchain.json. Check .tools.' >&2
  exit 1
fi
exec "$pnpm_bin/pnpm" "$@"
