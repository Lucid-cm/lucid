'use strict';
// LUCID backend: built-in HTTP server bound to 127.0.0.1 only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const sio = require('./lib/settings-io');
const importer = require('./lib/importer');
const sec = require('./lib/security');
const projects = require('./lib/projects');
const fsx = require('./lib/filesystem');
const git = require('./lib/git');
const github = require('./lib/github');
const servers = require('./lib/servers');
const system = require('./lib/system');
const terminal = require('./lib/terminal');
const { HttpError } = sec;

const PUBLIC = path.join(__dirname, 'public');
const HOST = '127.0.0.1';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

let config = cfg.load();
// The launch key is kept on disk (mode 600) so the installed app stays signed in across restarts.
// To sign every browser out, delete ~/.lucid/secret and run "lucid restart".
function loadSecret() {
  const dir = path.dirname(cfg.FILES.state), f = path.join(dir, 'secret');
  try { const v = fs.readFileSync(f, 'utf8').trim(); if (/^[a-f0-9]{48}$/.test(v)) return v; } catch { /* create below */ }
  const v = sec.newSecret(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, v, { mode: 0o600 }); return v;
}
const secret = loadSecret();
const session = sec.sessionFor(secret);
let port = config.port;
let httpServer = null;
let shuttingDown = false;

const root = () => config.projectsDir;
const projectDir = (name) => projects.dirOf(root(), name);

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body) && body !== null;
  const data = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers,
  });
  res.end(data);
}

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > max) return reject(new HttpError(413, `Upload is larger than ${Math.round(max / 1048576)} MB.`));
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new HttpError(413, `Upload is larger than ${Math.round(max / 1048576)} MB.`)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length'] || 0);
    if (len > cfg.LIMITS.maxBodyBytes) return reject(new HttpError(413, 'Request body too large.'));
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > cfg.LIMITS.maxBodyBytes) { reject(new HttpError(413, 'Request body too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!size) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
      catch { reject(new HttpError(400, 'Invalid JSON.')); }
    });
    req.on('error', reject);
  });
}

// ---- API routes ------------------------------------------------------------
const routes = [];
const route = (method, pattern, handler, opts = {}) => routes.push({ method, re: new RegExp('^' + pattern + '$'), handler, raw: !!opts.raw });
const str = (v, name) => { if (typeof v !== 'string' || !v) throw new HttpError(400, `Missing ${name}.`); return v; };

route('GET', '/api/session', async () => ({ ok: true, version: require('./package.json').version }));
route('GET', '/api/config', async () => ({ projectsDir: config.projectsDir, port, host: HOST, exists: fs.existsSync(config.projectsDir), autosave: config.autosave, autosaveDelayMs: config.autosaveDelayMs, editorTheme: config.editorTheme }));
route('PUT', '/api/config', async ({ body }) => {
  const patch = {};
  if (body.projectsDir !== undefined) {
    const dir = str(body.projectsDir, 'projectsDir');
    if (!path.isAbsolute(dir) || dir.includes('\0')) throw new HttpError(400, 'Use an absolute path.');
    const resolved = path.resolve(dir);
    if (resolved === path.parse(resolved).root) throw new HttpError(400, 'The filesystem root cannot be a projects directory.');
    if (body.create === true) fs.mkdirSync(resolved, { recursive: true });
    let st; try { st = fs.statSync(resolved); } catch { throw new HttpError(404, 'Directory does not exist. Enable "create if missing" or create it first.'); }
    if (!st.isDirectory()) throw new HttpError(400, 'Not a directory.');
    patch.projectsDir = resolved;
  }
  if (body.autosave !== undefined) { if (typeof body.autosave !== 'boolean') throw new HttpError(400, 'autosave must be true or false.'); patch.autosave = body.autosave; }
  if (body.autosaveDelayMs !== undefined) { const n = Number(body.autosaveDelayMs); if (!Number.isInteger(n) || n < 500 || n > 10000) throw new HttpError(400, 'Autosave delay must be 500 to 10000 ms.'); patch.autosaveDelayMs = n; }
  if (body.editorTheme !== undefined) { if (body.editorTheme !== 'dark' && body.editorTheme !== 'monokai') throw new HttpError(400, 'Theme must be dark or monokai.'); patch.editorTheme = body.editorTheme; }
  if (!Object.keys(patch).length) throw new HttpError(400, 'Nothing to change.');
  config = cfg.save(patch);
  return { projectsDir: config.projectsDir, autosave: config.autosave, autosaveDelayMs: config.autosaveDelayMs, editorTheme: config.editorTheme };
});
route('GET', '/api/config/export', async ({ query }) => {
  const fmt = query.get('format') === 'db' ? 'db' : 'json';
  const buf = fmt === 'db' ? sio.exportDb(config) : sio.exportJson(config);
  return { filename: 'lucid-config.' + fmt, format: fmt, data: buf.toString('base64') };
});
route('POST', '/api/config/import', async ({ body }) => {
  const fmt = body.format === 'db' ? 'db' : 'json';
  const buf = Buffer.from(str(body.data, 'data'), 'base64');
  let parsed; try { parsed = fmt === 'db' ? sio.parseDb(buf) : sio.parseJson(buf); } catch (e) { throw new HttpError(e.status || 400, e.message); }
  const { patch, applied, skipped } = sio.sanitize(parsed);
  if (!applied.length) throw new HttpError(400, 'Nothing usable in that file' + (skipped.length ? ' (skipped: ' + skipped.join(', ') + ')' : '') + '.');
  config = cfg.save(patch);
  return { applied, skipped, needsRestart: applied.includes('port') && patch.port !== port };
});
route('GET', '/api/system', async () => system.info({ root: root(), port }));

route('GET', '/api/projects', async ({ query }) => projects.list(root(), query.get('q')));
route('POST', '/api/projects', async ({ body }) => {
  if (!fs.existsSync(root())) fs.mkdirSync(root(), { recursive: true });
  return projects.create(root(), str(body.name, 'name'));
});
route('GET', '/api/projects/([^/]+)', async ({ m }) => projects.get(root(), decodeURIComponent(m[1])));
route('PATCH', '/api/projects/([^/]+)', async ({ m, body }) => projects.rename(root(), decodeURIComponent(m[1]), str(body.newName, 'newName')));
route('DELETE', '/api/projects/([^/]+)', async ({ m, query }) => projects.remove(root(), decodeURIComponent(m[1]), query.get('confirm')));

route('GET', '/api/fs/list', async ({ query }) => fsx.list(root(), query.get('path')));
route('GET', '/api/fs/read', async ({ query }) => fsx.read(root(), str(query.get('path'), 'path')));
route('PUT', '/api/fs/write', async ({ body }) => fsx.write(root(), str(body.path, 'path'), body.content, body.mtime));
route('POST', '/api/fs/create', async ({ body }) => fsx.create(root(), body.dir || '', str(body.name, 'name'), body.type));
route('POST', '/api/fs/rename', async ({ body }) => fsx.rename(root(), str(body.path, 'path'), str(body.newName, 'newName')));
route('DELETE', '/api/fs', async ({ query }) => fsx.remove(root(), str(query.get('path'), 'path'), query.get('confirm') === 'yes'));
route('GET', '/api/fs/search', async ({ query }) => ({ results: fsx.search(root(), str(query.get('project'), 'project'), query.get('q')) }));

const gitRoute = (method, name, fn) => route(method, '/api/git/' + name, async (ctx) => {
  const project = ctx.method === 'GET' ? ctx.query.get('project') : ctx.body.project;
  return fn(projectDir(str(project, 'project')), ctx);
});
gitRoute('GET', 'status', (d) => git.status(d));
gitRoute('GET', 'log', (d) => git.log(d).then((commits) => ({ commits })));
gitRoute('GET', 'branches', (d) => git.branches(d).then((branches) => ({ branches })));
gitRoute('GET', 'remote', (d) => git.remote(d).then((remote) => ({ remote })));
gitRoute('GET', 'diff', (d, { query }) => git.diff(d, query.get('file'), query.get('mode')));
gitRoute('POST', 'init', (d) => git.init(d));
gitRoute('POST', 'add', (d, { body }) => git.add(d, body.files));
gitRoute('POST', 'unstage', (d, { body }) => git.unstage(d, body.files));
gitRoute('POST', 'discard', (d, { body }) => git.discard(d, body.files, body.confirm === true, body.untracked === true));
gitRoute('POST', 'commit', (d, { body }) => git.commit(d, body.message));
gitRoute('POST', 'pull', (d) => git.pull(d));
gitRoute('POST', 'push', (d) => git.push(d));
gitRoute('POST', 'checkout', (d, { body }) => git.checkout(d, body.branch, body.create === true));

route('GET', '/api/github/status', async () => github.status());
route('GET', '/api/github/repos', async () => github.repos());

route('GET', '/api/servers', async () => ({ servers: servers.list() }));
route('GET', '/api/servers/scripts', async ({ query }) => servers.scriptsFor(root(), str(query.get('project'), 'project')));
route('POST', '/api/servers/start', async ({ body }) => servers.start(root(), str(body.project, 'project'), body.script));
route('POST', '/api/servers/stop', async ({ body }) => servers.stop(str(body.id, 'id')));
route('GET', '/api/servers/([a-f0-9]{8})/logs', async ({ m, query }) => { const s = query.get('since'); return servers.logs(m[1], s === null ? undefined : Number(s)); });

route('GET', '/api/import/browse', async ({ query }) => importer.browse(query.get('path') || ''));
route('POST', '/api/import/phone', async ({ body }) => importer.fromPhone(root(), str(body.path, 'path')));
route('POST', '/api/import/zip', async ({ body, query }) => { if (!body.length) throw new HttpError(400, 'Empty upload.'); return importer.fromZipBuffer(root(), body, query.get('name') || 'imported'); }, { raw: true });
route('POST', '/api/terminal', async ({ body }) => terminal.run(root(), body.project || '', body.command));
route('POST', '/api/shutdown', async () => { setTimeout(() => shutdown('api'), 100); return { ok: true }; });

async function handleApi(req, res, url) {
  const authed = sec.parseCookies(req.headers.cookie).lucid_session === session;
  if (url.pathname === '/api/ping') return send(res, 200, { app: 'lucid', pid: process.pid });
  if (!authed) throw new HttpError(401, 'Session required. Run "lucid open" in Termux.');
  if (req.headers['x-lucid'] !== '1') throw new HttpError(403, 'Missing X-Lucid header.');
  const needsBody = req.method !== 'GET' && req.method !== 'DELETE';
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.re);
    if (!m) continue;
    const body = r.raw ? await readRaw(req, cfg.LIMITS.maxUploadBytes) : needsBody ? await readBody(req) : {};
    return send(res, 200, await r.handler({ m, body, query: url.searchParams, method: req.method }));
  }
  throw new HttpError(404, 'Unknown API route.');
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || rel.includes('\0')) throw new HttpError(404, 'Not found.');
  let st; try { st = fs.statSync(file); } catch { throw new HttpError(404, 'Not found.'); }
  if (!st.isFile()) throw new HttpError(404, 'Not found.');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

async function handle(req, res) {
  try {
    if (!sec.hostAllowed(req, port)) throw new HttpError(421, 'Invalid host.');
    if (!sec.originAllowed(req, port)) throw new HttpError(403, 'Cross-origin requests are not allowed.');
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    // One-time browser bootstrap: exchange the launcher secret for an HttpOnly session cookie.
    if (url.pathname === '/' && url.searchParams.has('boot')) {
      if (!sec.safeEqual(url.searchParams.get('boot'), secret)) throw new HttpError(403, 'Invalid launch key.');
      return send(res, 302, '', { Location: '/', 'Set-Cookie': `lucid_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000` });
    }
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    return serveStatic(req, res, url);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) fs.appendFile(cfg.FILES.log, `[${new Date().toISOString()}] ${req.method} ${req.url}: ${e.stack}\n`, () => {});
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal error.' : e.message });
  }
}

function listen(p, tries) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(handle);
    srv.requestTimeout = 150000; srv.headersTimeout = 10000;
    srv.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && tries < cfg.LIMITS.portScanRange) resolve(listen(p + 1, tries + 1));
      else reject(e);
    });
    srv.listen(p, HOST, () => resolve({ srv, port: p })); // never 0.0.0.0
  });
}

async function shutdown(reason) {
  if (shuttingDown) return; shuttingDown = true;
  try { await servers.stopAll(); } catch { /* ignore */ }
  try { fs.unlinkSync(cfg.FILES.state); } catch { /* ignore */ }
  if (httpServer) httpServer.close();
  setTimeout(() => process.exit(0), 300).unref();
}

async function main() {
  cfg.ensureStateDir();
  servers.adopt();
  const r = await listen(config.port, 0);
  httpServer = r.srv; port = r.port;
  cfg.writeJson(cfg.FILES.state, { pid: process.pid, port, secret, startedAt: Date.now() });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGHUP', () => {});
  console.log(`LUCID listening on http://${HOST}:${port}`);
}

if (require.main === module) main().catch((e) => { console.error('LUCID failed to start:', e.message); process.exit(1); });
module.exports = { main };
