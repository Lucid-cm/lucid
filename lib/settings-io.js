'use strict';
// Import/export of LUCID settings as JSON or SQLite (.db). Settings only: never tokens, keys or file contents.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cfg = require('../config');

const KEYS = ['projectsDir', 'port', 'autosave', 'autosaveDelayMs', 'editorTheme'];
const MAX_IMPORT_BYTES = 512 * 1024;

function snapshot(config) {
  const o = { lucid: 1, exportedAt: new Date().toISOString() };
  for (const k of KEYS) o[k] = config[k];
  return o;
}

// Validate untrusted input into a safe patch. Returns { patch, applied, skipped }.
function sanitize(input) {
  const patch = {}, skipped = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { patch, applied: [], skipped: ['file is not a LUCID settings export'] };
  if (input.projectsDir !== undefined) {
    const d = input.projectsDir;
    let ok = typeof d === 'string' && path.isAbsolute(d) && !d.includes('\0') && path.resolve(d) !== path.parse(path.resolve(d)).root;
    if (ok) { try { ok = fs.statSync(path.resolve(d)).isDirectory(); } catch { ok = false; } }
    if (ok) patch.projectsDir = path.resolve(d); else skipped.push('projectsDir (folder missing on this phone)');
  }
  if (input.port !== undefined) { const p = Number(input.port); if (Number.isInteger(p) && p >= 1024 && p <= 65535) patch.port = p; else skipped.push('port'); }
  if (input.autosave !== undefined) { const v = input.autosave === true || input.autosave === 'true' || input.autosave === 1 || input.autosave === '1'; patch.autosave = v; }
  if (input.autosaveDelayMs !== undefined) { const n = Number(input.autosaveDelayMs); if (Number.isInteger(n) && n >= 500 && n <= 10000) patch.autosaveDelayMs = n; else skipped.push('autosaveDelayMs'); }
  if (input.editorTheme !== undefined) { if (input.editorTheme === 'dark' || input.editorTheme === 'monokai') patch.editorTheme = input.editorTheme; else skipped.push('editorTheme'); }
  return { patch, applied: Object.keys(patch), skipped };
}

function sqlite() {
  try { return require('node:sqlite'); }
  catch { const e = new Error('The .db format needs Node 22.5 or newer. Use JSON instead.'); e.status = 501; throw e; }
}
const tmpFile = () => path.join(os.tmpdir(), 'lucid-' + crypto.randomBytes(6).toString('hex') + '.db');

function exportJson(config) { return Buffer.from(JSON.stringify(snapshot(config), null, 2) + '\n'); }

function exportDb(config) {
  const { DatabaseSync } = sqlite(), f = tmpFile();
  const db = new DatabaseSync(f);
  try {
    db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    const snap = snapshot(config), m = db.prepare('INSERT INTO meta VALUES (?, ?)'), s = db.prepare('INSERT INTO settings VALUES (?, ?)');
    m.run('lucid', '1'); m.run('exportedAt', snap.exportedAt);
    for (const k of KEYS) s.run(k, JSON.stringify(snap[k]));
    db.close();
    return fs.readFileSync(f);
  } finally { try { db.close(); } catch { /* already closed */ } try { fs.unlinkSync(f); } catch { /* ignore */ } }
}

function parseJson(buf) {
  if (buf.length > MAX_IMPORT_BYTES) throw Object.assign(new Error('File too large.'), { status: 413 });
  try { return JSON.parse(buf.toString('utf8')); } catch { throw Object.assign(new Error('That is not valid JSON.'), { status: 400 }); }
}

function parseDb(buf) {
  if (buf.length > MAX_IMPORT_BYTES) throw Object.assign(new Error('File too large.'), { status: 413 });
  if (buf.slice(0, 15).toString() !== 'SQLite format 3') throw Object.assign(new Error('That is not a SQLite .db file.'), { status: 400 });
  const { DatabaseSync } = sqlite(), f = tmpFile();
  fs.writeFileSync(f, buf, { mode: 0o600 });
  let db;
  try {
    db = new DatabaseSync(f);
    const out = {};
    for (const r of db.prepare('SELECT key, value FROM settings').all()) { if (KEYS.includes(r.key)) { try { out[r.key] = JSON.parse(r.value); } catch { /* skip bad row */ } } }
    return out;
  } catch (e) { throw Object.assign(new Error('Could not read settings from that .db file.'), { status: 400 }); }
  finally { try { db && db.close(); } catch { /* ignore */ } try { fs.unlinkSync(f); } catch { /* ignore */ } }
}

module.exports = { KEYS, exportJson, exportDb, parseJson, parseDb, sanitize };
