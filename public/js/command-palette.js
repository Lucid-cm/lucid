'use strict';
// Raycast-style command palette with a small fuzzy matcher.
(function () {
  const fuzzy = (q, s) => { if (!q) return 1; q = q.toLowerCase(); s = s.toLowerCase(); let i = 0, score = 0, last = -2; for (let j = 0; j < s.length && i < q.length; j++) if (s[j] === q[i]) { score += (j === last + 1 ? 3 : 1) + (j === 0 || ' /-_.'.includes(s[j - 1]) ? 2 : 0); last = j; i++; } return i === q.length ? score : 0; };
  let items = [], sel = 0, cache = null;
  const needProject = (fn) => () => L.state.project ? fn() : L.toast('Open a project first', 'err');
  const base = () => [
    ['Open project', 'Projects', () => L.go('projects')], ['Create project', 'Projects', () => L.newProject()], ['Import project (ZIP or phone folder)', 'Projects', () => L.importProject()],
    ['Open GitHub', 'GitHub', () => L.go('github')], ['View Git status', 'Git', () => L.go('git')],
    ['Start development server', 'Servers', () => L.go('servers')],
    ['Stop development server', 'Servers', () => L.go('servers')],
    ['Open files', 'Explorer', () => L.go('explorer')], ['Go to Home', 'Navigate', () => L.go('home')],
    ['Refresh workspace', 'Workspace', () => { L.render(); L.toast('Refreshed'); }],
    ['View system information', 'System', () => L.openPanel('system')], ['Toggle terminal panel', 'Panel', () => L.togglePanel()],
    ['Open settings', 'Settings', () => L.go('settings')],
  ].map(([title, group, run]) => ({ title, group, run }));
  async function load() {
    try {
      const pr = await L.api('projects'); const out = [];
      for (const p of pr.projects) {
        out.push({ title: p.name, group: 'Project', run: () => L.go('explorer', { project: p.name, dir: p.name, file: null }) });
        out.push({ title: 'Git status: ' + p.name, group: 'Git', run: () => L.go('git', { project: p.name }) });
        if (p.scripts.some((s) => /^(dev|start|serve|preview)$/.test(s))) out.push({ title: 'Start server: ' + p.name, group: 'Servers', run: () => L.go('servers', { project: p.name }) });
      }
      cache = out;
    } catch { cache = []; }
  }
  async function fileSearch(q) {
    if (!L.state.project || q.length < 2) return [];
    try { const r = await L.api('fs/search', { q: { project: L.state.project, q } }); return (r.results || []).slice(0, 8).map((x) => { const p = typeof x === 'string' ? x : x.path; return { title: p.split('/').pop(), group: 'File · ' + p, run: () => L.openFile(p.startsWith(L.state.project + '/') ? p : L.state.project + '/' + p) }; }); } catch { return []; }
  }
  const draw = () => {
    const list = L.$('#palette-list');
    list.innerHTML = items.length ? items.map((it, i) => `<li role="option" class="row ${i === sel ? 'active' : ''}" data-i="${i}"><span class="truncate">${L.esc(it.title)}</span><span class="muted">${L.esc(it.group)}</span></li>`).join('') : '<li class="empty">No matches</li>';
    const a = list.querySelector('.active'); if (a) a.scrollIntoView({ block: 'nearest' });
  };
  let seq = 0;
  async function update() {
    const q = L.$('#palette-q').value.trim(), my = ++seq;
    const all = [...base(), ...(cache || [])];
    items = all.map((it) => ({ it, s: fuzzy(q, it.title) })).filter((x) => x.s).sort((a, b) => b.s - a.s).map((x) => x.it).slice(0, 30); sel = 0; draw();
    if (q.length >= 2) { const f = await fileSearch(q); if (my === seq && f.length) { items = items.concat(f); draw(); } }
  }
  const close = () => { L.$('#palette').hidden = true; };
  const choose = (i) => { const it = items[i]; if (!it) return; close(); it.run(); };
  L.openPalette = async () => { L.$('#palette').hidden = false; L.$('#palette-q').value = ''; L.$('#palette-q').focus(); update(); if (!cache) { await load(); update(); } else load(); };
  L.$('#palette-q').addEventListener('input', update);
  L.$('#palette-q').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') choose(sel); else if (e.key === 'Escape') close();
  });
  L.$('#palette-list').addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) choose(+r.dataset.i); });
  L.$('#palette-x').onclick = close;
  L.$('#palette').addEventListener('click', (e) => { if (e.target.id === 'palette') close(); });
})();
