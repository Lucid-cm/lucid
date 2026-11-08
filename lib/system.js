'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const git = require('./git');
const servers = require('./servers');

const isTermux = !!(process.env.TERMUX_VERSION || /com\.termux/.test(process.env.PREFIX || ''));
let gitVersion;

async function info(ctx) {
  if (gitVersion === undefined) gitVersion = await git.version();
  let storage = { status: 'unavailable' };
  try {
    if (typeof fs.statfsSync === 'function') {
      const target = fs.existsSync(ctx.root) ? ctx.root : os.homedir();
      const s = fs.statfsSync(target);
      storage = { status: 'measured', path: path.basename(target) || target, totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize };
    }
  } catch { /* leave unavailable */ }
  const mem = process.memoryUsage();
  return {
    node: { value: process.version, kind: 'measured' },
    git: gitVersion ? { value: gitVersion, kind: 'measured' } : { value: null, kind: 'unavailable' },
    termux: isTermux,
    platform: `${process.platform}/${process.arch}`,
    cwd: path.basename(ctx.root) ? `${path.basename(ctx.root)}/` : ctx.root,
    storage,
    memory: {
      lucidRss: { value: mem.rss, kind: 'measured' },
      systemTotal: { value: os.totalmem(), kind: 'measured' },
      systemFree: { value: os.freemem(), kind: 'estimate', note: 'Kernel MemFree; excludes reclaimable cache, so real availability is higher.' },
    },
    lucid: { pid: process.pid, port: ctx.port, uptimeSeconds: Math.round(process.uptime()), host: '127.0.0.1' },
    servers: { active: servers.activeCount() },
  };
}

module.exports = { info, isTermux };
