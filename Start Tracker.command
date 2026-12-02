#!/bin/zsh
set -e
cd -- "$(dirname -- "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  print 'Please install Node.js 22.13 or newer, then open this launcher again.'
  read '?Press Enter to close.'
  exit 1
fi
exec node local/launch.mjs
