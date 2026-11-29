#!/usr/bin/env bash
# Starts the PlanarAlly server in the background. Logs go to server/planarally.out.log.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/bin:$PATH"

# Build the mods if they haven't been built yet, or if their source changed since the last build
# (e.g. after a git pull in an existing codespace)
for pkg in "$REPO_ROOT"/mods/packages/*/; do
  if [ -f "$pkg/mod.toml" ] && { [ ! -f "$pkg/dist/index.js" ] || [ -n "$(find "$pkg/src" -newer "$pkg/dist/index.js" -print -quit)" ]; }; then
    echo "==> Mods changed, building them now"
    bash "$REPO_ROOT/.devcontainer/build-mods.sh"
    break
  fi
done

cd "$REPO_ROOT/server"

# Write the server config so the browser's live connection is accepted.
# Codespaces' port forwarding presents the browser's origin as https://localhost:8000,
# so that must be allowed alongside the codespace's public address.
# Only files created by this script (marked below) are rewritten; a hand-made config is left alone.
mkdir -p data
CONFIG_FILE="data/config.toml"
MARKER="# Managed by .devcontainer/start.sh"
# Also replaces the 2-line config written by the first version of setup.sh, which lacked the localhost origins.
OLD_GENERATED=false
if [ -f "$CONFIG_FILE" ] && [ "$(wc -l < "$CONFIG_FILE")" -eq 2 ] && grep -q "app.github.dev" "$CONFIG_FILE" && ! grep -q "localhost" "$CONFIG_FILE"; then
  OLD_GENERATED=true
fi
if [ ! -f "$CONFIG_FILE" ] || [ "$OLD_GENERATED" = true ] || head -n 1 "$CONFIG_FILE" | grep -qF "$MARKER"; then
  ORIGINS='"https://localhost:8000", "http://localhost:8000"'
  if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
    ORIGINS="$ORIGINS, \"https://${CODESPACE_NAME}-8000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}\""
  fi
  # An empty host listens on every interface, IPv4 and IPv6 alike: asyncio opens one socket per address family.
  # ("::" alone turned out to be IPv6 only, because asyncio sets IPV6_V6ONLY.) Codespaces' port forwarding can
  # connect over either [::1] or 127.0.0.1, and a family the server misses shows up as "page can't be found".
  printf '%s\n[webserver]\ncors_allowed_origins = [%s]\n\n[webserver.connection]\nhost = ""\nport = 8000\n\n[mods]\ndev_directories = ["../mods/packages"]\n' "$MARKER" "$ORIGINS" > "$CONFIG_FILE"
fi

if pgrep -f "planarally.py" >/dev/null 2>&1; then
  echo "PlanarAlly is already running."
  exit 0
fi

# setsid detaches the server from this script so Codespaces doesn't stop it when the start step finishes.
setsid nohup uv run planarally.py > planarally.out.log 2>&1 < /dev/null &

# Give it a few seconds, then check it is actually up.
for _ in $(seq 1 15); do
  if curl -s -o /dev/null http://localhost:8000/; then
    break
  fi
  sleep 1
done

if ! pgrep -f "planarally.py" >/dev/null 2>&1; then
  echo "PlanarAlly failed to start. Last lines of the log:"
  tail -n 30 planarally.out.log
  exit 1
fi
echo "PlanarAlly is starting on port 8000. Open the PORTS tab and click the globe icon next to 8000."
echo "To see the server log: tail -f server/planarally.out.log"
