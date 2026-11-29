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
