#!/bin/bash
# OPG Linux Launcher
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )/../.." && pwd )"
cd "$DIR"

echo "======================================"
echo " Starting OPG on Linux..."
echo "======================================"

if [ ! -d "node_modules" ]; then
    npm install
fi

if [ ! -d "dist" ]; then
    npm run build
fi

xdg-open http://localhost:3000 2>/dev/null || sensible-browser http://localhost:3000 2>/dev/null || true
npx vite preview --port 3000
