#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

export PORT="${PORT:-3000}"
export HOST="${HOST:-0.0.0.0}"

# Ensure backend dependencies are installed
if [ ! -d "$DIR/backend/node_modules" ]; then
  echo "[mc_anything] Installing backend dependencies..."
  if command -v bun >/dev/null 2>&1; then
    (cd "$DIR/backend" && bun install --production)
  else
    npm --prefix "$DIR/backend" install --omit=dev
  fi
fi

# Prefer Bun if available and healthy on this kernel, otherwise fall back to Node.js
if command -v bun >/dev/null 2>&1 && bun --version >/dev/null 2>&1; then
  echo "[mc_anything] Starting with Bun ($(bun --version))..."
  if [ -f "$DIR/backend/dist/index.js" ]; then
    exec bun "$DIR/backend/dist/index.js"
  else
    exec bun "$DIR/backend/src/index.ts"
  fi
elif command -v node >/dev/null 2>&1; then
  echo "[mc_anything] Starting with Node.js ($(node -v))..."
  if [ ! -f "$DIR/backend/dist/index.js" ]; then
    echo "[mc_anything] Building backend..."
    npm --prefix "$DIR/backend" run build
  fi
  exec node "$DIR/backend/dist/index.js"
else
  echo "[mc_anything] Error: Neither 'bun' nor 'node' was found in PATH." >&2
  exit 1
fi
