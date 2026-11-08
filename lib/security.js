'use strict';
// Request validation, path confinement and secret masking.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function newSecret() { return crypto.randomBytes(24).toString('hex'); }
function sessionFor(secret) { return crypto.createHash('sha256').update('lucid-session:' + secret).digest('hex'); }
function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return out;
}

// Defends against DNS rebinding: only literal loopback host names on our port.
function hostAllowed(req, port) {
  const host = String(req.headers.host || '').toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function originAllowed(req, port) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GETs and non-browser clients send none
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

// ---- Path confinement ----------------------------------------------------
const NAME_RE = /^[A-Za-z0-9._@+\-][A-Za-z0-9._@+\- ]{0,99}$/;

function validName(name) {
  return typeof name === 'string' && NAME_RE.test(name) && name !== '.' && name !== '..' && !name.endsWith(' ');
}

function assertName(name, label = 'Name') {
  if (!validName(name)) throw new HttpError(400, `${label} may use letters, numbers, spaces and . _ - @ + (max 100 characters).`);
  return name;
}

function realRoot(root) {
  try { return fs.realpathSync(root); } catch { throw new HttpError(404, 'Projects directory does not exist. Set it in Settings.'); }
}

function within(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Resolve a client-supplied relative path inside root. Never returns anything outside it,
// including through symlinks.
function resolveInside(root, rel) {
  if (rel == null || rel === '') rel = '.';
  if (typeof rel !== 'string' || rel.includes('\0') || rel.length > 1024) throw new HttpError(400, 'Invalid path.');
  if (path.isAbsolute(rel) || rel.startsWith('~')) throw new HttpError(400, 'Paths must be relative to the workspace.');
  const parts = rel.split(/[\\/]+/).filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..')) throw new HttpError(400, 'Path traversal is not allowed.');
  const base = realRoot(root);
  const target = path.join(base, ...parts);
  // Walk up to the deepest existing ancestor and make sure its real path is inside the root.
  let probe = target;
  for (;;) {
    try { probe = fs.realpathSync(probe); break; }
    catch (e) {
      const up = path.dirname(probe);
      if (up === probe) throw new HttpError(400, 'Invalid path.');
      probe = up;
    }
  }
  if (!within(base, probe)) throw new HttpError(403, 'Path is outside the workspace.');
  return { abs: target, base, rel: parts.join('/') };
}

// ---- Secrets -------------------------------------------------------------
const SENSITIVE_DIRS = new Set(['.ssh', '.gnupg', '.aws', '.lucid', '.config', '.kube']);
const SENSITIVE_FILES = /^(id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|\.netrc|\.npmrc|\.git-credentials|\.pgpass|.*\.(pem|key|p12|pfx|keystore|jks))$/i;

function isEnvFile(name) { return /^\.env(\..+)?$/i.test(name) && !/\.(example|sample|template)$/i.test(name); }

function isHidden(name) { return SENSITIVE_DIRS.has(name) || SENSITIVE_FILES.test(name); }

function pathIsHidden(rel) { return rel.split('/').some(isHidden); }

function maskEnv(text) {
  return text.split('\n').map((line) => {
    const m = line.match(/^(\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_.]*\s*=)(.*)$/);
    return m ? m[1] + '\u2022\u2022\u2022\u2022\u2022\u2022' : line;
  }).join('\n');
}

// Remove credentials embedded in URLs (https://user:token@host/...).
function scrubUrl(u) { return String(u || '').replace(/\/\/[^/@\s]+@/, '//'); }

module.exports = {
  HttpError, newSecret, sessionFor, safeEqual, parseCookies, hostAllowed, originAllowed,
  validName, assertName, realRoot, within, resolveInside, isHidden, pathIsHidden, isEnvFile, maskEnv, scrubUrl,
};
