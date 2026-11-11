'use strict';
// Bottom panel: restricted terminal, activity logs, system info.
(function () {
  let tab = 'terminal'; const hist = []; let hi = 0; const blocks = [{ cmd: null, cls: 'dim', t: 'LUCID restricted command runner. Tap a command below or type "help". This is not a full shell; an interactive terminal is a planned enhancement.' }];
  const TABS = [['terminal', 'Terminal'], ['servers', 'Server activity'], ['git', 'Git activity'], ['system', 'System']];
  const line = (e) => `<div class="${e.cls || ''}">${L.esc(e.t)}</div>`;
  const CHIPS = ['ls', 'pwd', 'git status', 'git log', 'git branch', 'node --version', 'gh auth status', 'help'];
  const blockHtml = (b) => `<div class="blk">${b.cmd ? `<div class="cmd">${L.esc(b.where || '~')} $ ${L.esc(b.cmd)}</div>` : ''}<div class="${b.cls || ''}">${L.esc(b.t)}</div></div>`;
  const drawOut = () => { const o = L.$('#t-out'); if (o) o.innerHTML = blocks.slice().reverse().map(blockHtml).join('') || '<div class="dim">Nothing here yet.</div>'; };
  async function run(cmd) {
    const b = { cmd, where: L.state.project || '~', cls: 'dim', t: 'running…' }; blocks.push(b); hist.push(cmd); hi = hist.length; drawOut();
    try { const r = await L.api('terminal', { method: 'POST', body: { project: L.state.project || '', command: cmd } }); b.t = (r.output || '').replace(/\n+$/, '') || '(no output)'; b.cls = r.code ? 'err' : ''; if (r.openPanel) L.go(r.openPanel); }
    catch (e) { b.t = e.message; b.cls = 'err'; }
    drawOut();
  }
  async function system() {
    const s = await L.api('system'), m = s.memory, tag = (k) => `<span class="tag ${k}">${k}</span>`;
    return `<div class="pad"><div class="kv"><div class="muted">Node.js</div><div>${L.esc(s.node.value)} ${tag(s.node.kind)}</div><div class="muted">Git</div><div>${L.esc(s.git.value || 'Unavailable')} ${tag(s.git.kind)}</div><div class="muted">Workspace</div><div>${L.esc(s.cwd)}</div><div class="muted">Storage</div><div>${s.storage ? L.bytes(s.storage.freeBytes) + ' free of ' + L.bytes(s.storage.totalBytes) + ' ' + tag('measured') : 'Unavailable'}</div><div class="muted">LUCID memory</div><div>${L.bytes(m.lucidRss.value)} ${tag('measured')}</div><div class="muted">System memory free</div><div>${L.bytes(m.systemFree.value)} ${tag('estimate')}</div><div class="muted">LUCID process</div><div>pid ${s.lucid.pid} · ${s.lucid.host}:${s.lucid.port} · up ${s.lucid.uptimeSeconds}s</div><div class="muted">Managed servers</div><div>${s.servers.active} active</div></div></div>`;
  }
  async function draw() {
    const head = L.$('#panel-tabs'), body = L.$('#panel-body');
    head.innerHTML = TABS.map(([id, l]) => `<button class="panel-tab ${tab === id ? 'active' : ''}" data-t="${id}">${l}</button>`).join('');
    L.$('#panel-actions').innerHTML = tab === 'terminal' || tab === 'servers' || tab === 'git' ? `<button class="icon-btn" id="p-clear" aria-label="Clear output" title="Clear output">${L.ic('trash')}</button>` : `<button class="icon-btn" id="p-clear" aria-label="Refresh">${L.ic('refresh')}</button>`;
    if (tab === 'terminal') {
      if (!L.$('.term2', body)) {
        body.innerHTML = `<div class="term2"><form class="t-top" id="t-form" autocomplete="off"><span class="t-ps">${L.esc(L.state.project || '~')} $</span><input id="t-in" placeholder="Type a command" enterkeyhint="send" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn primary" type="submit">Run</button></form><div class="t-chips" id="t-chips">${CHIPS.map((c) => `<button type="button" class="chip" data-c="${L.esc(c)}">${L.esc(c)}</button>`).join('')}</div><div id="t-out" class="t-out"></div></div>`;
        const inp = L.$('#t-in');
        L.$('#t-form').onsubmit = (e) => { e.preventDefault(); const c = inp.value.trim(); inp.value = ''; if (c) run(c); inp.focus(); };
        inp.onkeydown = (e) => { if (e.key === 'ArrowUp' && hist.length) { hi = Math.max(0, hi - 1); inp.value = hist[hi]; e.preventDefault(); } else if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; } };
        const chips = L.$('#t-chips'); chips.addEventListener('pointerdown', (e) => e.preventDefault());
        chips.addEventListener('click', (e) => { const c = e.target.closest('[data-c]'); if (c) run(c.dataset.c); });
      }
      L.$('.t-ps', body).textContent = (L.state.project || '~') + ' $'; drawOut();
    } else if (tab === 'system') { body.innerHTML = '<div class="pad muted">Loading…</div>'; try { body.innerHTML = await system(); } catch (e) { body.innerHTML = `<div class="pad notice">${L.esc(e.message)}</div>`; } }
    else { const a = L.logs[tab]; body.innerHTML = `<div class="term"><div class="term-out">${a.map((e) => line({ cls: e.code ? 'err' : '', t: `[${e.t.toLocaleTimeString()}] ${e.text}` })).join('') || '<div class="dim">No activity yet.</div>'}</div></div>`; }
  }
  L.panelRender = draw;
  L.openPanel = (t) => { if (t) tab = t; document.body.classList.add('panel-open'); draw(); const i = L.$('#t-in'); if (i && tab === 'terminal') i.focus(); };
  L.togglePanel = () => document.body.classList.contains('panel-open') ? document.body.classList.remove('panel-open') : L.openPanel();
  L.$('#btn-panel').onclick = L.togglePanel;
  L.$('#panel-close').onclick = () => document.body.classList.remove('panel-open');
  L.$('#panel').addEventListener('click', (e) => { const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; draw(); } else if (e.target.closest('#p-clear')) { if (tab === 'terminal') blocks.length = 0; else if (tab !== 'system') L.logs[tab].length = 0; draw(); } });
})();

// Floating window behaviour for the panel: drag by the grip, resize from the corner, minimise, dock back.
(function () {
  const P = L.$('#panel'), head = P.querySelector('.panel-head'), KEY = 'lucid.panel';
  const st = document.createElement('style');
  st.textContent = `#panel.floating{position:fixed!important;z-index:60;border:1px solid #343b34;border-radius:8px;box-shadow:0 12px 40px rgba(0,0,0,.6);overflow:hidden}
#panel.min{height:auto!important;min-height:0!important}#panel.min #panel-body,#panel.min #panel-rz{display:none!important}
#panel-grip{flex:none;width:44px;height:40px;display:grid;place-items:center;cursor:grab;touch-action:none;color:var(--text-secondary)}
#panel-rz{display:none;position:absolute;right:0;bottom:0;width:30px;height:30px;touch-action:none;cursor:nwse-resize;z-index:2;background:linear-gradient(135deg,transparent 52%,#566056 52%,#566056 60%,transparent 60%,transparent 72%,#566056 72%,#566056 80%,transparent 80%)}
#panel.floating #panel-rz{display:block}.sb-m{font-size:13px}`;
  document.head.appendChild(st);
  const st2 = document.createElement('style');
  st2.textContent = `.term2{display:flex;flex-direction:column;min-height:100%}.t-top{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--surface);border-bottom:1px solid var(--border)}.t-ps{color:var(--accent-orange);white-space:nowrap;font:13px var(--font-mono);max-width:34%;overflow:hidden;text-overflow:ellipsis}#t-in{flex:1;min-width:0;height:44px;padding:0 12px;font:16px var(--font-mono);background:var(--background);color:var(--text-primary);border:1px solid var(--border);border-radius:6px;outline:none}#t-in:focus{border-color:var(--accent-orange)}.t-top .btn{height:44px;min-width:64px}.t-chips{display:flex;gap:6px;overflow-x:auto;padding:8px 10px;scrollbar-width:none}.chip{flex:none;height:32px;padding:0 12px;border:1px solid var(--border);border-radius:16px;background:var(--surface);color:var(--text-secondary);font:12px var(--font-mono)}.chip:active{background:var(--surface-hover);color:var(--text-primary)}.t-out{padding:4px 12px 14px;font:12.5px/1.5 var(--font-mono);white-space:pre-wrap;word-break:break-word}.t-out .blk{padding:6px 0;border-bottom:1px solid var(--border)}.t-out .cmd{color:var(--accent)}.t-out .err{color:var(--danger)}.t-out .dim{color:var(--text-secondary)}`;
  document.head.appendChild(st2);
  const grip = document.createElement('div'); grip.id = 'panel-grip'; grip.title = 'Drag to move the panel'; grip.setAttribute('aria-label', 'Drag panel'); grip.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3" stroke-linecap="round"/></svg>';
  const rz = document.createElement('div'); rz.id = 'panel-rz'; rz.title = 'Drag to resize'; P.appendChild(rz);
  const mk = (id, icon, label) => { const b = document.createElement('button'); b.className = 'icon-btn'; b.id = id; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = L.ic(icon); return b; };
  const min = mk('panel-min', 'minus', 'Minimise panel'), dock = mk('panel-dock', 'down', 'Dock panel to the bottom');
  head.prepend(grip); head.insertBefore(min, L.$('#panel-close')); head.insertBefore(dock, L.$('#panel-close'));
  const set = (l, t, w, h) => { const W = innerWidth, H = innerHeight; w = Math.min(Math.max(w, 220), W); h = Math.min(Math.max(h, 120), H - 8); l = Math.min(Math.max(l, 0), W - w); t = Math.min(Math.max(t, 0), H - 56); Object.assign(P.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' }); };
  const float = () => { if (P.classList.contains('floating')) return; const r = P.getBoundingClientRect(); P.classList.add('floating'); set(r.left, r.top, r.width, r.height); };
  const save = () => { try { const r = P.getBoundingClientRect(); localStorage.setItem(KEY, JSON.stringify({ l: r.left, t: r.top, w: r.width, h: P.classList.contains('min') ? (P._h || r.height) : r.height })); } catch { /* storage unavailable */ } };
  const ctx = (e) => { float(); return { x: e.clientX, y: e.clientY, r: P.getBoundingClientRect() }; };
  L.drag(grip, ctx, (e, c) => set(c.r.left + e.clientX - c.x, c.r.top + e.clientY - c.y, c.r.width, c.r.height), save);
  L.drag(rz, ctx, (e, c) => set(c.r.left, c.r.top, c.r.width + e.clientX - c.x, c.r.height + e.clientY - c.y), save);
  min.onclick = () => { float(); if (!P.classList.contains('min')) P._h = P.getBoundingClientRect().height; P.classList.toggle('min'); save(); };
  dock.onclick = () => { P.classList.remove('floating', 'min'); P.removeAttribute('style'); try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v) { P.classList.add('floating'); set(v.l, v.t, v.w, v.h); } } catch { /* ignore */ }
  addEventListener('resize', () => { if (P.classList.contains('floating')) { const r = P.getBoundingClientRect(); set(r.left, r.top, r.width, r.height); } });
})();
