'use strict';
// Bottom panel: restricted terminal, activity logs, system info.
(function () {
  let tab = 'terminal'; const hist = []; let hi = 0; const out = [{ cls: 'dim', t: 'LUCID restricted command runner. Type "help". This is not a full shell; an interactive terminal is a planned enhancement.' }];
  const TABS = [['terminal', 'Terminal'], ['servers', 'Server activity'], ['git', 'Git activity'], ['system', 'System']];
  const line = (e) => `<div class="${e.cls || ''}">${L.esc(e.t)}</div>`;
  async function run(cmd) {
    out.push({ cls: 'cmd', t: `${L.state.project || '~'} $ ${cmd}` }); hist.push(cmd); hi = hist.length; draw();
    try { const r = await L.api('terminal', { method: 'POST', body: { project: L.state.project || '', command: cmd } }); out.push({ cls: r.code ? 'err' : '', t: r.output }); if (r.openPanel) L.go(r.openPanel); }
    catch (e) { out.push({ cls: 'err', t: e.message }); }
    draw(); const b = L.$('#panel-body'); b.scrollTop = b.scrollHeight;
  }
  async function system() {
    const s = await L.api('system'), m = s.memory, tag = (k) => `<span class="tag ${k}">${k}</span>`;
    return `<div class="pad"><div class="kv"><div class="muted">Node.js</div><div>${L.esc(s.node.value)} ${tag(s.node.kind)}</div><div class="muted">Git</div><div>${L.esc(s.git.value || 'Unavailable')} ${tag(s.git.kind)}</div><div class="muted">Workspace</div><div>${L.esc(s.cwd)}</div><div class="muted">Storage</div><div>${s.storage ? L.bytes(s.storage.freeBytes) + ' free of ' + L.bytes(s.storage.totalBytes) + ' ' + tag('measured') : 'Unavailable'}</div><div class="muted">LUCID memory</div><div>${L.bytes(m.lucidRss.value)} ${tag('measured')}</div><div class="muted">System memory free</div><div>${L.bytes(m.systemFree.value)} ${tag('estimate')}</div><div class="muted">LUCID process</div><div>pid ${s.lucid.pid} · ${s.lucid.host}:${s.lucid.port} · up ${s.lucid.uptimeSeconds}s</div><div class="muted">Managed servers</div><div>${s.servers.active} active</div></div></div>`;
  }
  async function draw() {
    const head = L.$('#panel-tabs'), body = L.$('#panel-body');
    head.innerHTML = TABS.map(([id, l]) => `<button class="panel-tab ${tab === id ? 'active' : ''}" data-t="${id}">${l}</button>`).join('');
    L.$('#panel-actions').innerHTML = tab === 'terminal' || tab === 'servers' || tab === 'git' ? `<button class="icon-btn" id="p-clear" aria-label="Clear">${L.ic('close')}</button>` : `<button class="icon-btn" id="p-clear" aria-label="Refresh">${L.ic('refresh')}</button>`;
    if (tab === 'terminal') {
      const keep = L.$('#t-in') ? L.$('#t-in').value : '';
      body.innerHTML = `<div class="term"><div class="term-out">${out.map(line).join('')}</div><form class="term-in" id="t-form" autocomplete="off"><span class="muted">$</span><input id="t-in" value="${L.esc(keep)}" placeholder="command" autocapitalize="off" autocorrect="off" spellcheck="false" style="flex:1;background:none;border:0;color:inherit;font:inherit;outline:none"></form></div>`;
      const inp = L.$('#t-in');
      L.$('#t-form').onsubmit = (e) => { e.preventDefault(); const c = inp.value.trim(); inp.value = ''; if (c) run(c); };
      inp.onkeydown = (e) => { if (e.key === 'ArrowUp' && hist.length) { hi = Math.max(0, hi - 1); inp.value = hist[hi]; e.preventDefault(); } else if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; } };
    } else if (tab === 'system') { body.innerHTML = '<div class="pad muted">Loading…</div>'; try { body.innerHTML = await system(); } catch (e) { body.innerHTML = `<div class="pad notice">${L.esc(e.message)}</div>`; } }
    else { const a = L.logs[tab]; body.innerHTML = `<div class="term"><div class="term-out">${a.map((e) => line({ cls: e.code ? 'err' : '', t: `[${e.t.toLocaleTimeString()}] ${e.text}` })).join('') || '<div class="dim">No activity yet.</div>'}</div></div>`; }
  }
  L.panelRender = draw;
  L.openPanel = (t) => { if (t) tab = t; document.body.classList.add('panel-open'); draw(); const i = L.$('#t-in'); if (i && tab === 'terminal') i.focus(); };
  L.togglePanel = () => document.body.classList.contains('panel-open') ? document.body.classList.remove('panel-open') : L.openPanel();
  L.$('#btn-panel').onclick = L.togglePanel;
  L.$('#panel-close').onclick = () => document.body.classList.remove('panel-open');
  L.$('#panel').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; draw(); } else if (e.target.closest('#p-clear')) { if (tab === 'terminal') out.length = 0; else if (tab !== 'system') L.logs[tab].length = 0; draw(); } });
})();
