'use strict';
// Projects section + shared project sidebar.
(function () {
  L.newProject = async () => {
    const name = await L.ask('New project', 'Project name'); if (!name) return;
    try { await L.api('projects', { method: 'POST', body: { name } }); L.toast('Created ' + name, 'ok'); L.go('explorer', { project: name, dir: name, file: null }); } catch (e) { L.fail(e); }
  };
  L.renameProject = async (name) => {
    const n = await L.ask('Rename project', 'New name', name, 'Rename'); if (!n || n === name) return;
    try { await L.api('projects/' + encodeURIComponent(name), { method: 'PATCH', body: { newName: n } }); if (L.state.project === name) { L.state.project = n; L.state.dir = n; L.state.file = null; } L.toast('Renamed', 'ok'); L.render(); } catch (e) { L.fail(e); }
  };
  L.deleteProject = async (name) => {
    const v = await L.dialog({ title: 'Delete project', body: `This permanently deletes <b>${L.esc(name)}</b> and everything inside it. Type the project name to confirm.`, fields: [{ label: 'Project name' }], ok: 'Delete', danger: true }); if (!v) return;
    try { await L.api('projects/' + encodeURIComponent(name), { method: 'DELETE', q: { confirm: v[0].trim() } }); if (L.state.project === name) Object.assign(L.state, { project: null, dir: '', file: null }); L.toast('Deleted', 'ok'); L.render(); } catch (e) { L.fail(e); }
  };
  const card = (p, active) => `<button class="row ${active ? 'active' : ''}" data-p="${L.esc(p.name)}"><span class="truncate">${L.ic('folder', 'sm')} ${L.esc(p.name)}</span><span class="muted">${p.isGit ? '<span class="pill git">' + L.esc(p.branch || 'git') + '</span>' : ''}</span></button>`;
  L.projectSidebar = async (body, actions, onPick) => {
    actions.innerHTML = `<button class="icon-btn" id="sb-new" aria-label="New project">${L.ic('plus')}</button><button class="icon-btn" id="sb-ref" aria-label="Refresh">${L.ic('refresh')}</button>`;
    body.innerHTML = `<input class="field side-search" id="sb-q" placeholder="Search projects" autocomplete="off"><div class="plist" id="sb-list"></div>`;
    const load = async () => { const r = await L.api('projects', { q: { q: L.$('#sb-q').value } }); L.$('#sb-list').innerHTML = r.projects.map((p) => card(p, p.name === L.state.project)).join('') || '<div class="empty">No projects found</div>'; };
    await load();
    L.$('#sb-q').oninput = load; L.$('#sb-new').onclick = L.newProject; L.$('#sb-ref').onclick = () => L.render();
    L.$('#sb-list').onclick = (e) => { const r = e.target.closest('[data-p]'); if (r) { L.state.project = r.dataset.p; onPick(r.dataset.p); } };
  };
  L.section('projects', {
    label: 'Projects', side: false,
    async render(v) {
      const r = await L.api('projects');
      v.innerHTML = `<div class="home"><div class="section-title">Projects <span class="muted">${r.projects.length} in ${L.esc(r.root)}</span></div>
        <div class="actions" style="margin-bottom:12px"><input class="field" id="p-q" placeholder="Search projects" style="flex:1"><button class="btn primary" id="p-new">${L.ic('plus', 'sm')} New</button></div>
        <div class="plist" id="p-list"></div></div>`;
      const draw = () => { const q = L.$('#p-q').value.toLowerCase(); L.$('#p-list').innerHTML = r.projects.filter((p) => p.name.toLowerCase().includes(q)).map((p) => `<div class="row"><button class="truncate" data-open="${L.esc(p.name)}" style="text-align:left;flex:1">${L.ic('folder', 'sm')} <b>${L.esc(p.name)}</b><br><span class="muted">${[p.tech, p.hasPackageJson ? 'package.json' : '', p.isGit ? 'git: ' + (p.branch || '?') : 'no git', L.ago(p.mtime)].filter(Boolean).map(L.esc).join(' · ')}</span></button><span class="actions"><button class="icon-btn" data-ren="${L.esc(p.name)}" aria-label="Rename">${L.ic('edit')}</button><button class="icon-btn danger" data-del="${L.esc(p.name)}" aria-label="Delete">${L.ic('trash')}</button></span></div>`).join('') || '<div class="empty">No projects match.</div>'; };
      draw(); L.$('#p-q').oninput = draw; L.$('#p-new').onclick = L.newProject;
      L.$('#p-list').onclick = (e) => { const o = e.target.closest('[data-open]'), rn = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]'); if (o) L.go('explorer', { project: o.dataset.open, dir: o.dataset.open, file: null }); else if (rn) L.renameProject(rn.dataset.ren); else if (d) L.deleteProject(d.dataset.del); };
    },
  });
})();
