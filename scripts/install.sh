#!/bin/sh
# LUCID installer for Termux. Safe to re-run (idempotent). No network access required.
set -eu

SRC=$(cd "$(dirname "$0")/.." && pwd)
say()  { printf '%s\n' "$*"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

say ""
say "LUCID installer"
say "---------------"

# 1. Detect Termux (override with LUCID_ALLOW_NON_TERMUX=1 for testing elsewhere)
if [ -n "${PREFIX:-}" ] && printf '%s' "$PREFIX" | grep -q 'com.termux'; then
  say "[ok] Termux detected"
elif [ "${LUCID_ALLOW_NON_TERMUX:-0}" = "1" ]; then
  say "[warn] Not Termux; continuing because LUCID_ALLOW_NON_TERMUX=1"
  PREFIX="${PREFIX:-$HOME/.local}"
else
  fail "This installer targets Termux. Set LUCID_ALLOW_NON_TERMUX=1 to install elsewhere."
fi

# 2-3. Node and npm
command -v node >/dev/null 2>&1 || fail "Node.js not found. Run: pkg install nodejs"
command -v npm  >/dev/null 2>&1 || fail "npm not found. Run: pkg install nodejs"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 18 ] || fail "Node.js 18 or newer is required (found $(node --version))."
say "[ok] Node $(node --version), npm $(npm --version)"
command -v git >/dev/null 2>&1 && say "[ok] git $(git --version | cut -d' ' -f3)" || say "[warn] git not found (Git features unavailable). Run: pkg install git"
command -v gh  >/dev/null 2>&1 && say "[ok] GitHub CLI found" || say "[info] GitHub CLI not found (optional). Run: pkg install gh"

# 4. Application directory
APP_DIR="${LUCID_APP_DIR:-$PREFIX/share/lucid}"
BIN_DIR="${LUCID_BIN_DIR:-$PREFIX/bin}"
mkdir -p "$APP_DIR" "$BIN_DIR"
if [ "$SRC" != "$APP_DIR" ]; then
  rm -rf "$APP_DIR.new"
  mkdir -p "$APP_DIR.new"
  (cd "$SRC" && tar cf - --exclude='./.git' --exclude='./node_modules' --exclude='./test' .) | (cd "$APP_DIR.new" && tar xf -)
  rm -rf "$APP_DIR"
  mv "$APP_DIR.new" "$APP_DIR"
fi
say "[ok] Installed to $APP_DIR"

# 5-7. Launcher on PATH
chmod +x "$APP_DIR/bin/lucid" "$APP_DIR/scripts/"*.sh
SH_PATH=$(command -v sh)
cat > "$BIN_DIR/lucid" <<WRAP
#!$SH_PATH
exec "$APP_DIR/scripts/launcher.sh" "\$@"
WRAP
chmod +x "$BIN_DIR/lucid"
say "[ok] Command installed: $BIN_DIR/lucid"

# Default projects directory and state directory
mkdir -p "$HOME/projects" "$HOME/.lucid"
chmod 700 "$HOME/.lucid"

# 8. Verify
VER=$("$BIN_DIR/lucid" --version 2>/dev/null) || fail "Verification failed: 'lucid --version' did not run."
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) say "[warn] $BIN_DIR is not on your PATH. Add it to ~/.bashrc." ;; esac
say "[ok] Verified: LUCID $VER"
say ""
say "Done. Run:  lucid"
say "Your space. Your tools. Go cr\$zy."
