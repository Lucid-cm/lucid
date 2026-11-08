'use strict';
// Development server manager. Tracks processes we started, verifies identity before signalling.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const crypto = require('crypto');
const cfg = require('../config');
const projects = require('./projects');
const { HttpError } = require('./security');

const registry = new Map(); // id -> entry (child handle kept in a side map)
const children = new Map();
const SCRIPT_RE = /^[A-Za-z0-9:_.\-]{1,60}$/;
const PREFERRED = ['dev', 'start', 'serve', 'preview'];
const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]/g;

function procStat(pid) {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
    return { pgrp: Number(rest[2]), startTicks: rest[19] };
  } catch { return null; }
}
function procCwd(pid) { try { return fs.readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } }
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// True only when pid is alive AND still the process we started.
function verified(entry) {
  if (!entry || !Number.isInteger(entry.pid) || entry.pid < 2 || !alive(entry.pid)) return false;
  const st = procStat(entry.pid);
  if (st) {
    if (entry.startTicks && st.startTicks !== entry.startTicks) return false; // pid was recycled
    if (entry.startTicks) return true;
  }
  if (children.has(entry.id)) return true;                  // we hold the live child handle
  const cwd = procCwd(entry.pid);
  return !!(cwd && entry.cwd && fs.realpathSync(cwd) === entry.cwd); // adopted: require matching cwd
}

function persist() {
  const running = [...registry.values()].filter((e) => e.status === 'running').map(({ id, project, script, pid, startTicks, cwd, startedAt, logFile }) => ({ id, project, script, pid, startTicks, cwd, startedAt, logFile }));
  try { cfg.writeJson(cfg.FILES.servers, running); } catch { /* best effort */ }
}

function adopt() {
  cfg.ensureStateDir();
  const saved = cfg.readJson(cfg.FILES.servers, []);
  for (const e of Array.isArray(saved) ? saved : []) {
    const entry = { ...e, status: 'running' };
    if (verified(entry)) registry.set(entry.id, entry);
  }
  persist();
  // prune stale logs
  try {
    for (const f of fs.readdirSync(cfg.FILES.logsDir)) {
      const id = f.replace(/\.log$/, '');
      if (!registry.has(id)) { const p = path.join(cfg.FILES.logsDir, f); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.unlinkSync(p); }
    }
  } catch { /* ignore */ }
}

function readTail(file, since) {
  let size = 0; try { size = fs.statSync(file).size; } catch { return { text: '', offset: 0 }; }
  let start = Number.isInteger(since) && since >= 0 && since <= size ? since : Math.max(0, size - cfg.LIMITS.logTailBytes);
  if (size - start > cfg.LIMITS.logTailBytes) start = size - cfg.LIMITS.logTailBytes;
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start); return { text: buf.toString('utf8').replace(ANSI, ''), offset: size }; }
  finally { fs.closeSync(fd); }
}

function detectPort(entry, pkgScript) {
  const { text } = readTail(entry.logFile, 0);
  const urls = [...text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g)];
  if (urls.length) return { port: Number(urls[urls.length - 1][1]), source: 'log' };
  const m = String(pkgScript || '').match(/(?:--port[ =]|-p |PORT=)(\d{2,5})/);
  return m ? { port: Number(m[1]), source: 'script' } : { port: null, source: null };
}

function refresh() {
  for (const e of registry.values()) {
    if (e.status === 'running' && !verified(e)) { e.status = 'exited'; e.endedAt = Date.now(); children.delete(e.id); }
  }
}

function view(e) {
  let script = null;
  try { const pkg = projects.readJsonSafe(path.join(e.cwd, 'package.json')); script = pkg && pkg.scripts && pkg.scripts[e.script]; } catch { /* ignore */ }
  const p = detectPort(e, script);
  return { id: e.id, project: e.project, script: e.script, pid: e.pid, status: e.status, startedAt: e.startedAt, endedAt: e.endedAt || null, port: p.port, portSource: p.source };
}

function list() { refresh(); return [...registry.values()].map(view).sort((a, b) => b.startedAt - a.startedAt); }
function activeCount() { refresh(); return [...registry.values()].filter((e) => e.status === 'running').length; }

function scriptsFor(root, project) {
  const dir = projects.dirOf(root, project);
  const pkg = projects.readJsonSafe(path.join(dir, 'package.json'));
  if (!pkg) return { hasPackageJson: false, scripts: [] };
  const scripts = Object.entries(pkg.scripts || {}).filter(([k, v]) => SCRIPT_RE.test(k) && typeof v === 'string')
    .map(([name, command]) => ({ name, command, preferred: PREFERRED.includes(name) }))
    .sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.name.localeCompare(b.name));
  return { hasPackageJson: true, scripts };
}

async function start(root, project, script) {
  if (typeof script !== 'string' || !SCRIPT_RE.test(script)) throw new HttpError(400, 'Invalid script name.');
  const dir = fs.realpathSync(projects.dirOf(root, project));
  const info = scriptsFor(root, project);
  if (!info.hasPackageJson) throw new HttpError(400, 'No package.json in this project.');
  if (!info.scripts.some((s) => s.name === script)) throw new HttpError(404, `Script "${script}" is not defined in package.json.`);
  refresh();
  for (const e of registry.values()) if (e.status === 'running' && e.cwd === dir && e.script === script) throw new HttpError(409, `"npm run ${script}" is already running for ${project}.`);

  const id = crypto.randomBytes(4).toString('hex');
  const logFile = path.join(cfg.FILES.logsDir, id + '.log');
  cfg.ensureStateDir();
  const fd = fs.openSync(logFile, 'a', 0o600);
  const env = { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1' };
  for (const k of Object.keys(env)) if (k.startsWith('LUCID_')) delete env[k];
  let child;
  try {
    child = spawn('npm', ['run', script], { cwd: dir, env, detached: true, stdio: ['ignore', fd, fd] });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
  } catch (e) {
    fs.closeSync(fd);
    throw new HttpError(500, e.code === 'ENOENT' ? 'npm was not found on PATH.' : 'Could not start: ' + e.message);
  }
  fs.closeSync(fd);
  const st = procStat(child.pid);
  const entry = { id, project, script, pid: child.pid, startTicks: st ? st.startTicks : null, cwd: dir, startedAt: Date.now(), logFile, status: 'running' };
  registry.set(id, entry); children.set(id, child);
  child.on('exit', () => { entry.status = 'exited'; entry.endedAt = Date.now(); children.delete(id); persist(); });
  child.unref();
  persist();
  return view(entry);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stop(id) {
  const e = registry.get(id);
  if (!e) throw new HttpError(404, 'Unknown server.');
  if (e.status !== 'running') return view(e);
  if (!verified(e)) { e.status = 'exited'; persist(); throw new HttpError(409, 'Process is no longer the one LUCID started; refusing to signal it.'); }
  const st = procStat(e.pid);
  const group = st ? st.pgrp === e.pid : true; // we spawned it detached, so it leads its group
  const sig = (s) => { try { process.kill(group ? -e.pid : e.pid, s); } catch { /* already gone */ } };
  sig('SIGTERM');
  for (let i = 0; i < 20 && alive(e.pid) && verified(e); i++) await sleep(200);
  if (alive(e.pid) && verified(e)) { sig('SIGKILL'); await sleep(300); }
  e.status = 'exited'; e.endedAt = Date.now(); children.delete(id); persist();
  return view(e);
}

async function stopAll() { for (const e of [...registry.values()]) if (e.status === 'running') { try { await stop(e.id); } catch { /* continue */ } } }

function logs(id, since) {
  const e = registry.get(id);
  if (!e) throw new HttpError(404, 'Unknown server.');
  return { ...readTail(e.logFile, since), status: e.status };
}

module.exports = { adopt, list, activeCount, scriptsFor, start, stop, stopAll, logs };
