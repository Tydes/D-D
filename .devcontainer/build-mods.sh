#!/usr/bin/env bash
# Installs pnpm if needed and builds every mod in mods/packages.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v pnpm >/dev/null 2>&1; then
  npm install -g pnpm@10
fi

cd "$REPO_ROOT/mods"
pnpm install --frozen-lockfile
pnpm -r build
