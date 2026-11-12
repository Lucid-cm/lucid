'use strict';
// LUCID configuration. Settings live in ~/.lucid/config.json (mode 600).
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.HOME || os.homedir();
const STATE_DIR = process.env.LUCID_STATE_DIR || path.join(HOME, '.lucid');
const FILES = {
  config: path.join(STATE_DIR, 'config.json'),
  state: path.join(STATE_DIR, 'state.json'),
  servers: path.join(STATE_DIR, 'servers.json'),
  log: path.join(STATE_DIR, 'lucid.log'),
  logsDir: path.join(STATE_DIR, 'logs'),
};

const DEFAULTS = {
  projectsDir: path.join(HOME, 'projects'),
  port: 4173,
  autosave: false,
  autosaveDelayMs: 1500,
  editorTheme: 'dark',
};

const LIMITS = {
  maxBodyBytes: 2 * 1024 * 1024, // JSON request bodies
  maxUploadBytes: 100 * 1024 * 1024, // ZIP uploads
  maxFileBytes: 1024 * 1024,     // editable file size
  portScanRange: 20,             // 4173..4193 when the default is busy
  logTailBytes: 64 * 1024,
};

function ensureStateDir() {
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  fs.mkdirSync(FILES.logsDir, { recursive: true, mode: 0o700 });
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJson(file, data) {
  ensureStateDir();
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function load() {
  const saved = readJson(FILES.config, {});
  const cfg = { ...DEFAULTS };
  if (typeof saved.projectsDir === 'string' && path.isAbsolute(saved.projectsDir)) cfg.projectsDir = saved.projectsDir;
  const p = Number(saved.port);
  if (Number.isInteger(p) && p >= 1024 && p <= 65535) cfg.port = p;
  if (typeof saved.autosave === 'boolean') cfg.autosave = saved.autosave;
  const ad = Number(saved.autosaveDelayMs);
  if (Number.isInteger(ad) && ad >= 500 && ad <= 10000) cfg.autosaveDelayMs = ad;
  if (saved.editorTheme === 'dark' || saved.editorTheme === 'monokai') cfg.editorTheme = saved.editorTheme;
  if (process.env.LUCID_PORT && Number.isInteger(Number(process.env.LUCID_PORT))) cfg.port = Number(process.env.LUCID_PORT);
  if (process.env.LUCID_PROJECTS) cfg.projectsDir = path.resolve(process.env.LUCID_PROJECTS);
  return cfg;
}

function save(patch) {
  const current = readJson(FILES.config, {});
  writeJson(FILES.config, { ...current, ...patch });
  return load();
}

module.exports = { HOME, STATE_DIR, FILES, DEFAULTS, LIMITS, ensureStateDir, readJson, writeJson, load, save };
