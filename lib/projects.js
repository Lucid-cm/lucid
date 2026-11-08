'use strict';
const fs = require('fs');
const path = require('path');
const sec = require('./security');
const { HttpError } = sec;

function readJsonSafe(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }

function headBranch(dir) {
  try {
    const head = fs.readFileSync(path.join(dir, '.git', 'HEAD'), 'utf8').trim();
    const m = head.match(/^ref: refs\/heads\/(.+)$/);
    return m ? m[1] : head.slice(0, 7);
  } catch { return null; }
}

function detectTech(dir, pkg) {
  const tech = [];
  const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
  const has = (n) => Object.prototype.hasOwnProperty.call(deps, n);
  if (pkg) tech.push('Node.js');
  if (has('next')) tech.push('Next.js'); else if (has('react')) tech.push('React');
  if (has('vue')) tech.push('Vue');
  if (has('svelte')) tech.push('Svelte');
  if (has('express')) tech.push('Express');
  if (has('vite')) tech.push('Vite');
  if (has('typescript') || exists(path.join(dir, 'tsconfig.json'))) tech.push('TypeScript');
  if (exists(path.join(dir, 'requirements.txt')) || exists(path.join(dir, 'pyproject.toml'))) tech.push('Python');
  if (exists(path.join(dir, 'Cargo.toml'))) tech.push('Rust');
  if (exists(path.join(dir, 'go.mod'))) tech.push('Go');
  if (!pkg && exists(path.join(dir, 'index.html'))) tech.push('Web');
  return tech;
}

function describe(dir, name) {
  let st; try { st = fs.statSync(dir); } catch { return null; }
  const pkg = readJsonSafe(path.join(dir, 'package.json'));
  const isGit = exists(path.join(dir, '.git'));
  return {
    name,
    mtime: st.mtimeMs,
    hasPackageJson: !!pkg,
    scripts: pkg && pkg.scripts && typeof pkg.scripts === 'object' ? Object.keys(pkg.scripts) : [],
    isGit,
    branch: isGit ? headBranch(dir) : null,
    tech: detectTech(dir, pkg),
  };
}

function list(root, query) {
  let base;
  try { base = fs.realpathSync(root); } catch { return { exists: false, root, projects: [] }; }
  const q = String(query || '').toLowerCase().trim();
  const projects = [];
  for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || sec.isHidden(ent.name)) continue;
    const full = path.join(base, ent.name);
    let isDir = ent.isDirectory();
    if (ent.isSymbolicLink()) { try { isDir = fs.statSync(full).isDirectory(); } catch { isDir = false; } }
    if (!isDir) continue;
    if (q && !ent.name.toLowerCase().includes(q)) continue;
    const d = describe(full, ent.name);
    if (d) projects.push(d);
  }
  projects.sort((a, b) => b.mtime - a.mtime);
  return { exists: true, root, projects };
}

function dirOf(root, name) {
  sec.assertName(name, 'Project name');
  if (name.startsWith('.')) throw new HttpError(400, 'Project names cannot start with a dot.');
  const { abs } = sec.resolveInside(root, name);
  return abs;
}

function get(root, name) {
  const dir = dirOf(root, name);
  const d = describe(dir, name);
  if (!d) throw new HttpError(404, 'Project not found.');
  return d;
}

function create(root, name) {
  const dir = dirOf(root, name);
  if (exists(dir)) throw new HttpError(409, `A project named "${name}" already exists.`);
  fs.mkdirSync(dir);
  return describe(dir, name);
}

function rename(root, name, newName) {
  const from = dirOf(root, name);
  const to = dirOf(root, newName);
  if (!exists(from)) throw new HttpError(404, 'Project not found.');
  if (exists(to)) throw new HttpError(409, `A project named "${newName}" already exists.`);
  fs.renameSync(from, to);
  return describe(to, newName);
}

// Deleting requires the caller to echo the project name (typed confirmation in the UI).
function remove(root, name, confirmName) {
  const dir = dirOf(root, name);
  if (confirmName !== name) throw new HttpError(428, 'Type the project name to confirm deletion.');
  if (!exists(dir)) throw new HttpError(404, 'Project not found.');
  fs.rmSync(dir, { recursive: true, force: false });
  return { name };
}

module.exports = { list, get, create, rename, remove, dirOf, readJsonSafe };
