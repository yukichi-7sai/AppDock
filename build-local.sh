#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
bash dev.sh run typecheck
bash dev.sh run build
bash dev.sh exec node scripts/build-macos.cjs
