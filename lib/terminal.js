'use strict';
// Restricted command runner: fixed allowlist, validated arguments, no shell.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const sec = require('./security');
const fsx = require('./filesystem');
const git = require('./git');
const servers = require('./servers');
const projects = require('./projects');
const { HttpError } = sec;

const FORBIDDEN = /[;&|$`<>(){}\\"'*?!~\n\r]/;
const LONG_RUNNING = new Set(['dev', 'start', 'serve', 'preview', 'watch']);
const HELP = [
  'LUCID restricted runner. Allowed commands:',
  '  pwd                    show the current project folder',
  '  ls [folder]            list files',
  '  git status|log|branch|diff|--version',
  '  node --version',
  '  npm --version',
  '  npm run <script>       dev/start/serve/preview launch in the Servers panel',
  '  gh auth status',
  '  clear                  clear this panel',
  'Pipes, redirects, quotes and shell syntax are not supported. A full interactive shell is a planned enhancement.',
].join('\n');

function exec(file, args, cwd, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, timeout, maxBuffer: 1024 * 1024, env: { ...process.env, NO_COLOR: '1', GH_PROMPT_DISABLED: '1' } }, (err, stdout, stderr) => {
      if (err && err.code === 'ENOENT') return resolve({ code: 127, output: `${file}: not installed or not on PATH.` });
      const out = (String(stdout) + String(stderr)).replace(/\x1b\[[0-9;]*m/g, '').trim();
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, output: out.length > 100000 ? out.slice(0, 100000) + '\n...truncated...' : out });
    });
  });
}

async function run(root, project, line) {
  if (typeof line !== 'string' || line.length > 200) throw new HttpError(400, 'Command too long.');
  const cmd = line.trim();
  if (!cmd) return { code: 0, output: '' };
  if (FORBIDDEN.test(cmd)) return { code: 2, output: 'Shell syntax is not supported in the restricted runner. Type "help".' };
  const [name, ...args] = cmd.split(/\s+/);
  const dirRel = project || '';
  const cwd = sec.resolveInside(root, dirRel).abs;
  const needProject = () => { if (!project) throw new HttpError(400, 'Open a project first.'); };

  switch (name) {
    case 'help': return { code: 0, output: HELP };
    case 'pwd': return { code: 0, output: `${path.basename(root)}/${project || ''}`.replace(/\/$/, '/') };
    case 'ls': {
      if (args.length > 1) return { code: 2, output: 'ls accepts at most one folder.' };
      const target = [dirRel, args[0] || ''].filter(Boolean).join('/');
      const { items } = fsx.list(root, target);
      return { code: 0, output: items.map((i) => i.name + (i.kind === 'dir' ? '/' : '')).join('\n') || '(empty)' };
    }
    case 'node': if (args.length === 1 && args[0] === '--version') return { code: 0, output: process.version }; break;
    case 'npm': {
      if (args.length === 1 && args[0] === '--version') return exec('npm', ['--version'], cwd, 15000);
      if (args.length === 2 && args[0] === 'run') {
        needProject();
        const script = args[1];
        if (LONG_RUNNING.has(script)) {
          const s = await servers.start(root, project, script);
          return { code: 0, output: `Started "npm run ${script}" (pid ${s.pid}). Logs are in the Servers panel.`, openPanel: 'servers' };
        }
        const known = servers.scriptsFor(root, project).scripts.some((s) => s.name === script);
        if (!known) return { code: 1, output: `Script "${script}" is not defined in package.json.` };
        return exec('npm', ['run', script], cwd, 120000);
      }
      break;
    }
    case 'git': {
      if (args.length === 1 && args[0] === '--version') return exec('git', ['--version'], cwd, 10000);
      const map = { status: ['status', '-sb'], log: ['log', '--oneline', '-n', '20'], branch: ['branch', '-a'], diff: ['diff', '--stat'] };
      if (args.length === 1 && map[args[0]]) {
        needProject();
        const r = await git.run(cwd, map[args[0]]);
        return { code: r.code, output: (r.stdout + r.stderr).trim() || '(no output)' };
      }
      break;
    }
    case 'gh': if (args.length === 2 && args[0] === 'auth' && args[1] === 'status') return exec('gh', ['auth', 'status'], cwd, 20000); break;
    default: break;
  }
  return { code: 127, output: `Command not allowed: ${cmd}\nType "help" to see what the restricted runner supports.` };
}

module.exports = { run };
