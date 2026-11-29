#!/usr/bin/env bash
# One-time setup for a new codespace: install tools, build the client, install server dependencies.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Installing uv (Python package manager)"
if ! command -v uv >/dev/null 2>&1; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
export PATH="$HOME/.local/bin:$PATH"

echo "==> Building the client (this takes a few minutes the first time)"
cd "$REPO_ROOT/client"
npm ci
npm run build

echo "==> Installing server dependencies"
cd "$REPO_ROOT/server"
uv sync --frozen

echo "==> Building mods (5e SRD + character sheet)"
bash "$REPO_ROOT/.devcontainer/build-mods.sh"

echo "==> Setup complete"
