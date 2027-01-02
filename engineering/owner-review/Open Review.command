#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  for bin in "$HOME"/.nvm/versions/node/v*/bin; do
    if [[ -x "$bin/node" ]]; then export PATH="$bin:$PATH"; fi
  done
fi
exec node server.mjs
