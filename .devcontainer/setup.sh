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

echo "==> Writing server config"
mkdir -p "$REPO_ROOT/server/data"
CONFIG_FILE="$REPO_ROOT/server/data/config.toml"
if [ ! -f "$CONFIG_FILE" ]; then
  if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
    # Allow the browser to open live connections from this codespace's forwarded address.
    cat > "$CONFIG_FILE" <<EOF
[webserver]
cors_allowed_origins = ["https://${CODESPACE_NAME}-8000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"]
EOF
    echo "    Created $CONFIG_FILE for this codespace"
  else
    echo "    Not running in Codespaces; using PlanarAlly's default config"
  fi
else
  echo "    $CONFIG_FILE already exists; leaving it alone"
fi

echo "==> Setup complete"
