#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$ROOT_DIR/ios/OPG/www"
rsync -a --delete "$ROOT_DIR/dist/" "$ROOT_DIR/ios/OPG/www/"
echo "Synced dist/ -> ios/OPG/www/"
