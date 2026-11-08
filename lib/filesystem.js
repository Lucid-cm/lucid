'use strict';
// Safe file operations confined to the configured projects root.
const fs = require('fs');
const path = require('path');
const { LIMITS } = require('../config');
const sec = require('./security');
const { HttpError } = sec;

const SKIP_SEARCH = new Set(['node_modules', '.git', '.next', 'dist', 'build', '.cache', '__pycache__']);

function kindOf(stat) { return stat.isDirectory() ? 'dir' : stat.isFile() ? 'file' : 'other'; }

function list(root, rel) {
  const { abs, rel: clean } = sec.resolveInside(root, rel);
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); }
  catch (e) { throw new HttpError(e.code === 'ENOENT' ? 404 : 400, 'Cannot read directory.'); }
  const items = [];
  for (const ent of entries) {
    if (sec.isHidden(ent.name)) continue;
    let st; try { st = fs.lstatSync(path.join(abs, ent.name)); } catch { continue; }
    if (st.isSymbolicLink()) { try { st = fs.statSync(path.join(abs, ent.name)); } catch { continue; } }
    const kind = kindOf(st);
    if (kind === 'other') continue;
    items.push({ name: ent.name, kind, size: kind === 'file' ? st.size : null, mtime: st.mtimeMs });
  }
  items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
  return { path: clean, items };
}

function read(root, rel) {
  const { abs, rel: clean } = sec.resolveInside(root, rel);
  if (sec.pathIsHidden(clean)) throw new HttpError(403, 'This file is hidden for security.');
  let st; try { st = fs.statSync(abs); } catch { throw new HttpError(404, 'File not found.'); }
  if (!st.isFile()) throw new HttpError(400, 'Not a file.');
  if (st.size > LIMITS.maxFileBytes) throw new HttpError(413, `File is larger than ${LIMITS.maxFileBytes / 1024} KB and cannot be opened in the editor.`);
  const buf = fs.readFileSync(abs);
  if (buf.subarray(0, 8000).includes(0)) throw new HttpError(415, 'Binary files cannot be opened.');
  let content = buf.toString('utf8');
  const name = path.basename(abs);
  const secret = sec.isEnvFile(name);
  if (secret) content = sec.maskEnv(content);
  return { path: clean, name, content, size: st.size, mtime: st.mtimeMs, readOnly: secret, masked: secret };
}

function write(root, rel, content, expectedMtime) {
  const { abs, rel: clean } = sec.resolveInside(root, rel);
  if (typeof content !== 'string') throw new HttpError(400, 'Content must be text.');
  if (Buffer.byteLength(content) > LIMITS.maxFileBytes) throw new HttpError(413, 'File is too large to save from the editor.');
  const name = path.basename(abs);
  if (sec.pathIsHidden(clean) || sec.isEnvFile(name)) throw new HttpError(403, 'This file is protected and cannot be edited here.');
  let st = null; try { st = fs.statSync(abs); } catch { /* new file */ }
  if (!st) throw new HttpError(404, 'File does not exist. Create it first.');
  if (!st.isFile()) throw new HttpError(400, 'Not a file.');
  if (expectedMtime && Math.abs(st.mtimeMs - expectedMtime) > 1) throw new HttpError(409, 'File changed on disk since you opened it. Reload before saving.');
  const tmp = abs + '.lucid-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, content, { mode: st.mode & 0o777 });
  fs.renameSync(tmp, abs);
  const after = fs.statSync(abs);
  return { path: clean, size: after.size, mtime: after.mtimeMs };
}

function create(root, dirRel, name, type) {
  sec.assertName(name);
  if (type !== 'file' && type !== 'dir') throw new HttpError(400, 'Type must be file or dir.');
  const { abs, rel } = sec.resolveInside(root, dirRel);
  if (sec.isHidden(name)) throw new HttpError(403, 'That name is reserved for security.');
  const target = path.join(abs, name);
  if (fs.existsSync(target)) throw new HttpError(409, `"${name}" already exists.`);
  if (type === 'dir') fs.mkdirSync(target);
  else fs.writeFileSync(target, '', { flag: 'wx', mode: 0o644 });
  return { path: [rel, name].filter(Boolean).join('/'), kind: type };
}

function rename(root, rel, newName) {
  sec.assertName(newName);
  const { abs, rel: clean } = sec.resolveInside(root, rel);
  if (!clean) throw new HttpError(400, 'Cannot rename the workspace root.');
  if (sec.pathIsHidden(clean) || sec.isHidden(newName)) throw new HttpError(403, 'Protected path.');
  const dest = path.join(path.dirname(abs), newName);
  if (fs.existsSync(dest)) throw new HttpError(409, `"${newName}" already exists.`);
  fs.renameSync(abs, dest);
  return { path: [path.posix.dirname(clean) === '.' ? '' : path.posix.dirname(clean), newName].filter(Boolean).join('/') };
}

function remove(root, rel, confirmed) {
  const { abs, rel: clean } = sec.resolveInside(root, rel);
  if (!clean) throw new HttpError(400, 'Cannot delete the workspace root.');
  if (sec.pathIsHidden(clean)) throw new HttpError(403, 'Protected path.');
  if (confirmed !== true) throw new HttpError(428, 'Deletion requires confirmation.');
  const st = fs.lstatSync(abs);
  if (st.isDirectory()) fs.rmSync(abs, { recursive: true, force: false });
  else fs.unlinkSync(abs);
  return { path: clean };
}

// Bounded filename search within one project.
function search(root, projectRel, query) {
  const q = String(query || '').toLowerCase().trim();
  if (q.length < 2) return [];
  const { abs, base } = sec.resolveInside(root, projectRel);
  const out = []; let visited = 0;
  (function walk(dir, depth) {
    if (depth > 6 || out.length >= 40 || visited > 4000) return;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      visited++;
      if (sec.isHidden(e.name) || SKIP_SEARCH.has(e.name) || e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile() && e.name.toLowerCase().includes(q)) out.push(path.relative(base, full).split(path.sep).join('/'));
      if (out.length >= 40) return;
    }
  })(abs, 0);
  return out;
}

module.exports = { list, read, write, create, rename, remove, search };
