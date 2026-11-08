#!/bin/sh
# Removes the LUCID command and application. Your projects are never touched.
# Pass --purge to also delete ~/.lucid (settings, logs).
set -eu
PREFIX="${PREFIX:-$HOME/.local}"
APP_DIR="${LUCID_APP_DIR:-$PREFIX/share/lucid}"
BIN_DIR="${LUCID_BIN_DIR:-$PREFIX/bin}"
[ -x "$BIN_DIR/lucid" ] && "$BIN_DIR/lucid" stop >/dev/null 2>&1 || true
rm -f "$BIN_DIR/lucid"
rm -rf "$APP_DIR"
if [ "${1:-}" = "--purge" ]; then rm -rf "$HOME/.lucid"; echo "Removed ~/.lucid"; fi
echo "LUCID uninstalled. Your projects were not modified."
