#!/bin/sh
# LUCID launcher: resolves its own location (through symlinks) and runs the CLI.
SELF="$0"
while [ -h "$SELF" ]; do
  DIR=$(cd "$(dirname "$SELF")" && pwd)
  SELF=$(readlink "$SELF")
  case "$SELF" in /*) ;; *) SELF="$DIR/$SELF" ;; esac
done
ROOT=$(cd "$(dirname "$SELF")/.." && pwd)
if ! command -v node >/dev/null 2>&1; then
  echo "LUCID needs Node.js. Run: pkg install nodejs" >&2
  exit 1
fi
exec node "$ROOT/bin/lucid" "$@"
