'use strict';
// Import projects from a ZIP file or a folder on the phone. No dependencies (zlib is built into Node).
// Safety: zip-slip is rejected, symlinks are skipped, sizes are capped, nothing is written outside the
// projects folder, and a failed import leaves nothing behind (it extracts to a hidden temp folder first).
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const sec = require('./security');
const { HttpError } = sec;

const LIM = { files: 20000, bytes: 300 * 1024 * 1024, entry: 50 * 1024 * 1024, browse: 500 };
const bad = (m, c = 400) => new HttpError(c, m);
const JUNK = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/;

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

function safeName(raw) {
  let n = path.basename(String(raw || '')).replace(/\.zip$/i, '').replace(/[^A-Za-z0-9._ -]+/g, '-').replace(/^[\s.-]+/, '').replace(/[\s.-]+$/, '').slice(0, 60);
  return n || 'imported';
}
function uniqueName(rootAbs, base) {
  let name = base;
  for (let i = 2; fs.existsSync(path.join(rootAbs, name)); i++) { if (i > 99) throw bad('Too many projects with that name.'); name = `${base}-${i}`; }
  return name;
}

// ---- ZIP reading ------------------------------------------------------------
function readEntries(buf) {
  if (buf.length < 22) throw bad('That does not look like a ZIP file.');
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw bad('That does not look like a ZIP file (or it is damaged).');
  const total = buf.readUInt16LE(e + 10), cdSize = buf.readUInt32LE(e + 12), cdOff = buf.readUInt32LE(e + 16);
  if (total === 0xFFFF || cdOff === 0xFFFFFFFF) throw bad('ZIP64 archives are not supported. Re-zip with a normal ZIP tool.');
  if (cdOff + cdSize > buf.length) throw bad('The ZIP file is damaged.');
  if (total > LIM.files) throw bad(`Too many files in the ZIP (max ${LIM.files}).`);
  const out = []; let p = cdOff;
  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad('The ZIP file is damaged.');
    const flags = buf.readUInt16LE(p + 8), n = buf.readUInt16LE(p + 28), x = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32);
    out.push({ flags, method: buf.readUInt16LE(p + 10), crc: buf.readUInt32LE(p + 16), csize: buf.readUInt32LE(p + 20), usize: buf.readUInt32LE(p + 24), attr: buf.readUInt32LE(p + 38), lho: buf.readUInt32LE(p + 42), name: buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + n) });
    p += 46 + n + x + c;
  }
  return out;
}

function cleanPath(name) {
  const n = name.replace(/\\/g, '/');
  if (n.includes('\0') || n.startsWith('/') || /^[A-Za-z]:/.test(n) || n.split('/').some((s) => s === '..')) throw bad('This ZIP contains unsafe file paths, so it was not imported.');
  return n.replace(/^(\.\/)+/, '');
}

function unzipTo(buf, dest) {
  const entries = readEntries(buf).map((e) => ({ ...e, name: cleanPath(e.name) })).filter((e) => e.name && !JUNK.test(e.name));
  // A single wrapper folder (project-main/...) is stripped and used as the project name.
  const tops = new Set(entries.map((e) => e.name.split('/')[0]));
  let strip = '';
  if (tops.size === 1 && entries.some((e) => e.name.includes('/') && !e.name.endsWith('/'))) strip = [...tops][0] + '/';
  let count = 0, bytes = 0, skipped = 0;
  for (const e of entries) {
    const rel = strip ? e.name.slice(strip.length) : e.name;
    if (!rel || rel.endsWith('/')) { if (rel) fs.mkdirSync(path.join(dest, rel), { recursive: true }); continue; }
    if (((e.attr >>> 16) & 0o170000) === 0o120000) { skipped++; continue; }
    if (e.flags & 1) throw bad('This ZIP is password protected.');
    if (e.method !== 0 && e.method !== 8) throw bad('This ZIP uses a compression type LUCID cannot read.');
    if (e.usize > LIM.entry) throw bad(`A file inside the ZIP is too large (max ${LIM.entry / 1048576} MB).`);
    bytes += e.usize; if (bytes > LIM.bytes) throw bad(`The ZIP expands to more than ${LIM.bytes / 1048576} MB, so it was not imported.`);
    if (++count > LIM.files) throw bad('Too many files in the ZIP.');
    if (e.lho + 30 > buf.length || buf.readUInt32LE(e.lho) !== 0x04034b50) throw bad('The ZIP file is damaged.');
    const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28), raw = buf.subarray(start, start + e.csize);
    let data;
    try { data = e.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.usize) }); } catch { throw bad('The ZIP file is damaged or lying about its sizes.'); }
    if (data.length !== e.usize || crc32(data) !== e.crc) throw bad('A file in the ZIP failed its integrity check (damaged).');
    const out = path.join(dest, rel);
    if (out !== dest && !out.startsWith(dest + path.sep)) throw bad('This ZIP contains unsafe file paths, so it was not imported.');
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, data);
  }
  if (!count) throw bad('The ZIP has no files in it.');
  return { files: count, bytes, skipped, wrapper: strip ? strip.slice(0, -1) : '' };
}

// Extract into a hidden temp folder, then rename into place (all or nothing).
function stage(rootAbs, hint, fill) {
  const tmp = fs.mkdtempSync(path.join(rootAbs, '.lucid-import-'));
  try {
    const info = fill(tmp);
    const name = uniqueName(rootAbs, safeName(info.wrapper || hint));
    fs.renameSync(tmp, path.join(rootAbs, name));
    return { name, files: info.files, bytes: info.bytes, skipped: info.skipped || 0 };
  } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); if (e instanceof HttpError) throw e; throw bad('Could not import: ' + (e.code || e.message)); }
}

function fromZipBuffer(rootAbs, buf, fileName) { return stage(rootAbs, fileName, (tmp) => unzipTo(buf, tmp)); }

function copyFolder(rootAbs, srcAbs) {
  const plan = []; let bytes = 0, skipped = 0;
  (function walk(dir, rel) {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isSymbolicLink()) { skipped++; continue; }
      if (d.name === 'node_modules') { skipped++; continue; }
      const r = rel ? rel + '/' + d.name : d.name, full = path.join(dir, d.name);
      if (d.isDirectory()) { plan.push({ dir: r }); walk(full, r); }
      else if (d.isFile()) { const sz = fs.statSync(full).size; bytes += sz; plan.push({ file: r, full }); if (plan.length > LIM.files || bytes > LIM.bytes) throw bad(`This folder is too big to import (max ${LIM.files} files / ${LIM.bytes / 1048576} MB). Zip it without node_modules and import the ZIP instead.`); }
    }
  })(srcAbs, '');
  return stage(rootAbs, path.basename(srcAbs), (tmp) => {
    let n = 0;
    for (const p of plan) { if (p.dir) fs.mkdirSync(path.join(tmp, p.dir), { recursive: true }); else { fs.mkdirSync(path.dirname(path.join(tmp, p.file)), { recursive: true }); fs.copyFileSync(p.full, path.join(tmp, p.file)); n++; } }
    if (!n) throw bad('That folder has no files to import.');
    return { files: n, bytes, skipped, wrapper: '' };
  });
}

// ---- Phone storage (read-only browsing of one folder; default ~/storage/shared) ----
const importRoot = () => process.env.LUCID_IMPORT_ROOT || path.join(os.homedir(), 'storage', 'shared');
function realImportRoot() { try { return fs.realpathSync(importRoot()); } catch { return null; } }
function resolvePhone(rel) {
  const root = realImportRoot(); if (!root) throw bad('Phone storage is not available. Run "termux-setup-storage" in Termux, then try again.', 404);
  rel = String(rel || '').replace(/^\/+/, ''); if (rel.includes('\0')) throw bad('Invalid path.');
  let real; try { real = fs.realpathSync(path.resolve(root, rel)); } catch { throw bad('Not found.', 404); }
  if (real !== root && !real.startsWith(root + path.sep)) throw bad('That location is outside phone storage.', 403);
  return { root, real, rel: path.relative(root, real).split(path.sep).join('/') };
}
function browse(rel) {
  if (!realImportRoot()) return { available: false, path: '', items: [], hint: 'Run "termux-setup-storage" in Termux, allow access, then reopen this screen.' };
  const { real, rel: clean } = resolvePhone(rel);
  let ents; try { ents = fs.readdirSync(real, { withFileTypes: true }); } catch { throw bad('Cannot read that folder.', 403); }
  const items = [];
  for (const d of ents) {
    if (d.name.startsWith('.') || d.isSymbolicLink()) continue;
    if (d.isDirectory()) items.push({ name: d.name, kind: 'dir' });
    else if (d.isFile() && /\.zip$/i.test(d.name)) { let size = 0; try { size = fs.statSync(path.join(real, d.name)).size; } catch { /* ignore */ } items.push({ name: d.name, kind: 'zip', size }); }
  }
  items.sort((a, b) => (a.kind === 'dir' ? 0 : 1) - (b.kind === 'dir' ? 0 : 1) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { available: true, path: clean, items: items.slice(0, LIM.browse), truncated: items.length > LIM.browse };
}
function fromPhone(rootAbs, rel) {
  const { real } = resolvePhone(rel), st = fs.statSync(real);
  if (st.isDirectory()) { if (real === realImportRoot()) throw bad('Pick a folder inside phone storage, not the top level.'); return copyFolder(rootAbs, real); }
  if (!/\.zip$/i.test(real)) throw bad('Only folders and .zip files can be imported.');
  if (st.size > 100 * 1024 * 1024) throw bad('That ZIP is larger than 100 MB.');
  return fromZipBuffer(rootAbs, fs.readFileSync(real), path.basename(real));
}

module.exports = { fromZipBuffer, fromPhone, browse, safeName, LIM };
