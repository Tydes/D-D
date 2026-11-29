#!/usr/bin/env bash
# Starts the PlanarAlly server in the background. Logs go to server/planarally.out.log.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.local/bin:$PATH"

cd "$REPO_ROOT/server"

if pgrep -f "planarally.py" >/dev/null 2>&1; then
  echo "PlanarAlly is already running."
  exit 0
fi

nohup uv run planarally.py > planarally.out.log 2>&1 &
echo "PlanarAlly is starting on port 8000. Open the PORTS tab and click the globe icon next to 8000."
echo "To see the server log: tail -f server/planarally.out.log"
