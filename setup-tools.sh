#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname -s) == Darwin ]] || { echo 'macOS only' >&2; exit 1; }
arch=$(uname -m)
case "$arch" in arm64) ;; x86_64) arch=x64 ;; *) exit 1 ;; esac
nv=$(plutil -extract node raw toolchain.json)
pv=$(plutil -extract pnpm raw toolchain.json)
for version in "$nv" "$pv"; do
  [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
done
tools="$PWD/.tools"
node_dir="$tools/node/$nv"
pnpm_dir="$tools/pnpm/$pv"
mkdir -p "$tools"/{node,pnpm,downloads}
if [[ ! -d "$node_dir" ]]; then
  file="node-v$nv-darwin-$arch.tar.gz"
  base="https://nodejs.org/dist/v$nv"
  archive="$tools/downloads/$file"
  sha=$(curl -fsS "$base/SHASUMS256.txt" | awk -v f="$file" '$2==f {print $1}')
  [[ $sha =~ ^[a-f0-9]{64}$ ]] || exit 1
  if [[ ! -f "$archive" || $(shasum -a 256 "$archive" | cut -d' ' -f1) != "$sha" ]]; then
    curl -fsS "$base/$file" -o "$archive"
  fi
  printf '%s  %s\n' "$sha" "$archive" | shasum -a 256 -c -
  staging=$(mktemp -d "$tools/node/.extract.XXXXXXXX")
  tar -xzf "$archive" -C "$staging" --strip-components=1
  mv "$staging" "$node_dir"
fi
export PATH="$node_dir/bin:$PATH" npm_config_cache="$tools/npm-cache"
[[ $("$node_dir/bin/node" -p 'process.release.lts && process.versions.node+"-"+process.arch') == "$nv-$arch" ]] || exit 1
node scripts/check-macos-tools.cjs
if [[ ! -x "$pnpm_dir/node_modules/.bin/pnpm" ]]; then
  days=$(plutil -extract minimumReleaseAgeDays raw toolchain.json)
  npm install --prefix "$pnpm_dir" --no-audit --no-fund --no-update-notifier --ignore-scripts --save-exact --min-release-age="$days" "pnpm@$pv"
  node "$pnpm_dir/node_modules/pnpm/install.js"
fi
[[ $(bash dev.sh --version) == "$pv" ]] || { echo 'Unexpected pnpm version' >&2; exit 1; }
echo "Ready: Node $nv ($arch), pnpm $pv"
