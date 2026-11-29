#!/bin/bash
# OPG macOS Launcher
set -e

DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )/../.." && pwd )"
cd "$DIR"

echo "======================================"
echo " Starting OPG on macOS..."
echo "======================================"

# Ensure dependencies are installed
if [ ! -d "node_modules" ]; then
    npm install
fi

# Build if dist does not exist
if [ ! -d "dist" ]; then
    npm run build
fi

# Start preview server and open in default browser
npx vite preview --port 3000 --open
