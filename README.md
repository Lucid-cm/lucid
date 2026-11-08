# LUCID
Your space. Your tools. Go cr$zy.

A lightweight, local developer workspace for Termux. Node.js built-ins, vanilla JS, zero npm dependencies, works offline.

## Install
    sh lucid-install.sh        # single-file installer (or: sh scripts/install.sh from the source tree)
    lucid                      # start and open the workspace
    lucid start | stop | restart | status | open

Requires Termux with `pkg install nodejs git` (optional: `gh`, `termux-tools` for browser opening).
Default URL: http://127.0.0.1:4173 (next free port if busy). Projects live in `~/projects` (change in Settings).

## Using it
Ctrl+K (or the search button) opens the command palette. The terminal icon opens the bottom panel (restricted terminal, server and git activity, system info). On phones the activity bar becomes bottom navigation and the sidebar slides out from the menu button.

## Security model
- Binds to 127.0.0.1 only; Host and Origin headers are validated; no CORS headers are sent.
- `lucid` opens the browser with a one-time launch key that is exchanged for an HttpOnly, SameSite=Strict session cookie; API calls without it return 401. Run `lucid open` to get a fresh link.
- All file access is confined to the configured projects directory (traversal and symlink escapes rejected). `.env`, key files and hidden paths are masked or blocked.
- Request bodies are size-limited. Deletes require confirmation (projects: type the name). Git discard and push ask first.
- The terminal is an allowlist runner with validated arguments and no shell. There is no arbitrary command endpoint.
- Dev servers are only started from package.json scripts named dev/start/serve/preview; LUCID only stops processes it started, after verifying their identity.
- GitHub authentication is delegated to `gh`; LUCID never sees tokens.

## Troubleshooting
- "Session required": run `lucid` or `lucid open` again.
- Browser did not open: install `termux-tools` or copy the printed address into your browser.
- Port busy: LUCID picks the next free port; `lucid status` shows it.
- Stale state: `lucid stop`, then remove `~/.lucid/*.pid` and start again. Logs: `~/.lucid/`.
- Git/GitHub panels empty: `pkg install git gh`, then `gh auth login`.

## Implemented
Launcher and installer, dashboard with measured/estimated/unavailable labelling, project explorer (search, create, rename, delete), file browser and editor (highlighting, Ctrl+S, conflict detection), Git (status, stage, unstage, commit, pull, push, diff, log, branches, discard), GitHub status and repo list, dev server manager with logs, command palette, restricted terminal, system panel, settings.

## Deferred
Interactive PTY terminal, in-editor undo history beyond the browser's, multi-file search UI, tabbed multi-file editing, port change from Settings (edit ~/.lucid/config.json).
