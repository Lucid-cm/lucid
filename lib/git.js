'use strict';
// Git integration using the installed git executable. Arguments are always passed as arrays.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const sec = require('./security');
const { HttpError } = sec;

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' };

function run(cwd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, env: ENV, maxBuffer: 4 * 1024 * 1024, timeout: opts.timeout || 30000, windowsHide: true }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return resolve({ code: 127, stdout: '', stderr: 'git is not installed. Run: pkg install git' });
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr), timedOut: !!(err && err.killed) });
    });
  });
}

function needRepo(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) throw new HttpError(400, 'This project is not a Git repository.');
}
function fail(res, fallback) { throw new HttpError(400, (res.stderr || res.stdout || fallback).trim().split('\n').slice(0, 6).join('\n') || fallback); }

function cleanPaths(files) {
  if (!Array.isArray(files) || !files.length || files.length > 500) throw new HttpError(400, 'Provide 1-500 file paths.');
  return files.map((f) => {
    if (typeof f !== 'string' || !f || f.includes('\0') || path.isAbsolute(f) || f.split('/').includes('..')) throw new HttpError(400, 'Invalid file path.');
    return f;
  });
}

async function status(dir) {
  needRepo(dir);
  const r = await run(dir, ['status', '--porcelain=v1', '-b', '-z', '--untracked-files=all']);
  if (r.code !== 0) fail(r, 'git status failed');
  const parts = r.stdout.split('\0');
  const head = parts.shift() || '';
  const out = { branch: null, upstream: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], clean: true };
  {
    let h = head.replace(/^## /, '');
    const br = h.match(/ \[(.+)\]$/);
    if (br) { h = h.slice(0, br.index); const a = br[1].match(/ahead (\d+)/); const b = br[1].match(/behind (\d+)/); out.ahead = a ? +a[1] : 0; out.behind = b ? +b[1] : 0; }
    h = h.replace(/^(No commits yet on|Initial commit on) /, '');
    const i = h.indexOf('...');
    out.branch = i === -1 ? h : h.slice(0, i);
    out.upstream = i === -1 ? null : h.slice(i + 3);
  }
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i]; if (!e) continue;
    const x = e[0]; const y = e[1]; const file = e.slice(3);
    if (x === 'R' || x === 'C') i++; // skip original path of rename/copy
    if (x === '?' && y === '?') { out.untracked.push({ file, code: '?' }); continue; }
    if (x !== ' ' && x !== '?') out.staged.push({ file, code: x });
    if (y !== ' ' && y !== '?') out.unstaged.push({ file, code: y });
  }
  out.clean = !out.staged.length && !out.unstaged.length && !out.untracked.length;
  return out;
}

async function log(dir, limit = 30) {
  needRepo(dir);
  const r = await run(dir, ['log', '-n', String(Math.min(100, limit)), '--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s']);
  if (r.code !== 0) return []; // no commits yet
  return r.stdout.split('\n').filter(Boolean).map((l) => { const [hash, short, author, when, subject] = l.split('\x1f'); return { hash, short, author, when, subject }; });
}

async function branches(dir) {
  needRepo(dir);
  const r = await run(dir, ['branch', '--format=%(refname:short)%09%(HEAD)']);
  if (r.code !== 0) return [];
  return r.stdout.split('\n').filter(Boolean).map((l) => { const [name, head] = l.split('\t'); return { name, current: head === '*' }; });
}

async function remote(dir) {
  needRepo(dir);
  const r = await run(dir, ['remote', 'get-url', 'origin']);
  if (r.code !== 0) return null;
  const url = sec.scrubUrl(r.stdout.trim());
  const m = url.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/);
  return { url, web: m ? `https://github.com/${m[1]}/${m[2]}` : null };
}

async function diff(dir, file, mode) {
  needRepo(dir);
  const [f] = cleanPaths([file]);
  let r;
  if (mode === 'untracked') {
    r = await run(dir, ['diff', '--no-index', '--no-color', '--', '/dev/null', f]);
    if (r.code !== 0 && r.code !== 1) fail(r, 'diff failed');
  } else {
    r = await run(dir, ['diff', '--no-color', ...(mode === 'staged' ? ['--cached'] : []), '--', f]);
    if (r.code !== 0) fail(r, 'diff failed');
  }
  const text = r.stdout.length > 200000 ? r.stdout.slice(0, 200000) + '\n... diff truncated ...' : r.stdout;
  return { diff: text || '(no textual changes)' };
}

async function add(dir, files) { needRepo(dir); const r = await run(dir, ['add', '--', ...cleanPaths(files)]); if (r.code) fail(r, 'git add failed'); return { output: 'Staged ' + files.length + ' file(s).' }; }
async function unstage(dir, files) {
  needRepo(dir);
  let r = await run(dir, ['restore', '--staged', '--', ...cleanPaths(files)]);
  if (r.code) r = await run(dir, ['rm', '--cached', '-q', '--', ...files]); // repo with no commits yet
  if (r.code) fail(r, 'git restore failed');
  return { output: 'Unstaged ' + files.length + ' file(s).' };
}

// Destructive: discards working-tree edits. Requires explicit confirmation.
async function discard(dir, files, confirmed, untracked) {
  needRepo(dir);
  if (confirmed !== true) throw new HttpError(428, 'Discarding changes requires confirmation.');
  const list = cleanPaths(files);
  if (untracked) { const r = await run(dir, ['clean', '-f', '--', ...list]); if (r.code) fail(r, 'git clean failed'); }
  else { const r = await run(dir, ['restore', '--', ...list]); if (r.code) fail(r, 'git restore failed'); }
  return { output: 'Discarded changes in ' + list.length + ' file(s).' };
}

async function commit(dir, message) {
  needRepo(dir);
  if (typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'Commit message is required.');
  if (message.length > 4000) throw new HttpError(400, 'Commit message is too long.');
  const r = await run(dir, ['commit', '-m', message.trim()]);
  if (r.code) fail(r, 'git commit failed');
  return { output: r.stdout.trim() };
}

async function pull(dir) { needRepo(dir); const r = await run(dir, ['pull', '--ff-only'], { timeout: 120000 }); if (r.code) fail(r, 'git pull failed'); return { output: (r.stdout + r.stderr).trim() }; }

async function push(dir) {
  needRepo(dir);
  const st = await status(dir);
  const args = st.upstream ? ['push'] : ['push', '-u', 'origin', st.branch || 'HEAD'];
  const r = await run(dir, args, { timeout: 120000 }); // never --force
  if (r.code) fail(r, 'git push failed');
  return { output: (r.stdout + r.stderr).trim() || 'Pushed.' };
}

async function checkout(dir, name, create) {
  needRepo(dir);
  if (typeof name !== 'string' || name.startsWith('-')) throw new HttpError(400, 'Invalid branch name.');
  const chk = await run(dir, ['check-ref-format', '--branch', name]);
  if (chk.code) throw new HttpError(400, 'Invalid branch name.');
  const r = await run(dir, create ? ['checkout', '-b', name] : ['checkout', name]);
  if (r.code) fail(r, 'git checkout failed');
  return { output: (r.stdout + r.stderr).trim() };
}

async function init(dir) {
  if (fs.existsSync(path.join(dir, '.git'))) throw new HttpError(409, 'Already a Git repository.');
  const r = await run(dir, ['init']);
  if (r.code) fail(r, 'git init failed');
  return { output: r.stdout.trim() };
}

async function version() { const r = await run(process.cwd(), ['--version'], { timeout: 5000 }); return r.code === 0 ? r.stdout.trim().replace(/^git version /, '') : null; }

module.exports = { run, status, log, branches, remote, diff, add, unstage, discard, commit, pull, push, checkout, init, version };
