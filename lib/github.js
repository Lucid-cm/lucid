'use strict';
// GitHub integration through the existing GitHub CLI. LUCID never sees or stores tokens.
const { execFile } = require('child_process');

function gh(args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile('gh', args, { env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1' }, timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return resolve({ missing: true, code: 127, stdout: '', stderr: '' });
      resolve({ missing: false, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

async function status() {
  const r = await gh(['auth', 'status']);
  if (r.missing) return { installed: false, authenticated: false, user: null, hint: 'GitHub CLI is not installed. Run: pkg install gh' };
  const text = r.stdout + '\n' + r.stderr;
  const m = text.match(/Logged in to \S+ (?:account|as) (\S+)/);
  const ok = r.code === 0 && !!m;
  return { installed: true, authenticated: ok, user: ok ? m[1] : null, hint: ok ? null : 'Not signed in. Run: gh auth login' };
}

async function repos() {
  const r = await gh(['repo', 'list', '--limit', '30', '--json', 'name,url,description,isPrivate,updatedAt']);
  if (r.missing) return { error: 'GitHub CLI is not installed.', repos: [] };
  if (r.code !== 0) return { error: (r.stderr || 'Could not list repositories (offline or not signed in).').trim().split('\n')[0], repos: [] };
  try {
    const list = JSON.parse(r.stdout).filter((x) => typeof x.url === 'string' && x.url.startsWith('https://github.com/'));
    return { error: null, repos: list };
  } catch { return { error: 'Unexpected response from gh.', repos: [] }; }
}

module.exports = { status, repos };
