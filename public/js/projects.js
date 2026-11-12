'use strict';
// Projects section + shared project sidebar.
(function () {
  L.newProject = async () => {
    const name = await L.ask('New project', 'Project name'); if (!name) return;
    try { await L.api('projects', { method: 'POST', body: { name } }); L.toast('Created ' + name, 'ok'); L.go('explorer', { project: name, dir: name, file: null }); } catch (e) { L.fail(e); }
  };
  // ---- Import: a ZIP chosen from the phone, or a folder / ZIP browsed in phone storage ----
  const upload = (file, status) => new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api/import/zip?name=' + encodeURIComponent(file.name));
    x.setRequestHeader('X-Lucid', '1'); x.setRequestHeader('Content-Type', 'application/zip');
    x.upload.onprogress = (e) => { if (e.lengthComputable) status('Uploading ' + Math.round((e.loaded / e.total) * 100) + '%'); };
    x.upload.onload = () => status('Unzipping…');
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* ignore */ } x.status >= 200 && x.status < 300 ? resolve(j) : reject(new Error(j.error || 'Upload failed (' + x.status + ')')); };
    x.onerror = () => reject(new Error('Upload failed. Is LUCID still running?'));
    x.send(file);
  });
  const openImported = (r, close) => { close(); L.toast(`Imported ${r.name}: ${r.files} files` + (r.skipped ? ` (${r.skipped} skipped)` : ''), 'ok'); L.go('explorer', { project: r.name, dir: r.name, file: null, file2: null }); };
  L.importProject = () => L.sheet({ title: 'Import a project', render: (body, close) => {
    body.innerHTML = `<div class="pad"><p class="muted">Bring a project from your phone into LUCID, then open and edit its code.</p>
      <button class="btn primary" id="imp-zip" style="width:100%">${L.ic('up', 'sm')} Choose a ZIP file</button><input type="file" id="imp-file" accept=".zip,application/zip,application/x-zip-compressed" hidden>
      <div id="imp-status" class="muted" style="margin:10px 0;min-height:18px"></div>
      <div class="section-title">Or pick from phone storage</div><div id="imp-browser"><div class="empty">Loading…</div></div></div>`;
    const status = (t) => { const s = L.$('#imp-status'); if (s) s.textContent = t; }, esc = L.esc, browser = L.$('#imp-browser');
    const run = async (fn) => { try { openImported(await fn(), close); } catch (e) { status(''); L.fail(e); } };
    L.$('#imp-zip').onclick = () => L.$('#imp-file').click();
    L.$('#imp-file').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 100 * 1024 * 1024) return L.toast('That ZIP is larger than 100 MB', 'err'); run(() => upload(f, status)); };
    const up = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    const load = async (rel) => {
      let r; try { r = await L.api('import/browse', { q: { path: rel } }); } catch (e) { browser.innerHTML = `<div class="notice">${esc(e.message)}</div>`; return; }
      if (!r.available) { browser.innerHTML = `<div class="notice">${esc(r.hint)}</div>`; return; }
      browser.innerHTML = `<div class="muted truncate" style="margin-bottom:6px">Phone storage${r.path ? ' / ' + esc(r.path) : ''}</div>`
        + (r.path ? `<button class="btn primary" data-dir="${esc(r.path)}" style="width:100%;margin-bottom:8px">${L.ic('down', 'sm')} Import this folder</button><button class="row" data-nav="${esc(up(r.path))}">${L.ic('up', 'sm')} Up</button>` : '')
        + (r.items.map((i) => i.kind === 'dir' ? `<button class="row" data-nav="${esc((r.path ? r.path + '/' : '') + i.name)}"><span class="truncate">${L.ic('folder', 'sm')} ${esc(i.name)}</span></button>` : `<button class="row" data-zip="${esc((r.path ? r.path + '/' : '') + i.name)}"><span class="truncate">${L.ic('files', 'sm')} ${esc(i.name)}</span><span class="muted">${L.bytes(i.size)} · unzip</span></button>`).join('') || '<div class="empty">No folders or ZIP files here.</div>');
    };
    browser.onclick = async (e) => {
      const n = e.target.closest('[data-nav]'), d = e.target.closest('[data-dir]'), z = e.target.closest('[data-zip]');
      if (n) return load(n.dataset.nav);
      const path = d ? d.dataset.dir : z ? z.dataset.zip : null; if (!path) return;
      if (!(await L.confirm(d ? 'Import this folder?' : 'Unzip this file?', `<b>${esc(path.split('/').pop())}</b> will be copied into your projects. Your phone storage is not changed.`, 'Import', false))) return;
      status('Importing…'); run(() => L.api('import/phone', { method: 'POST', body: { path } }));
    };
    load('');
  } });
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
        <div class="actions" style="margin-bottom:12px"><input class="field" id="p-q" placeholder="Search projects" style="flex:1"><button class="btn" id="p-imp">${L.ic('up', 'sm')} Import</button><button class="btn primary" id="p-new">${L.ic('plus', 'sm')} New</button></div>
        <div class="plist" id="p-list"></div></div>`;
      const draw = () => { const q = L.$('#p-q').value.toLowerCase(); L.$('#p-list').innerHTML = r.projects.filter((p) => p.name.toLowerCase().includes(q)).map((p) => `<div class="row"><button class="truncate" data-open="${L.esc(p.name)}" style="text-align:left;flex:1">${L.ic('folder', 'sm')} <b>${L.esc(p.name)}</b><br><span class="muted">${[p.tech, p.hasPackageJson ? 'package.json' : '', p.isGit ? 'git: ' + (p.branch || '?') : 'no git', L.ago(p.mtime)].filter(Boolean).map(L.esc).join(' · ')}</span></button><span class="actions"><button class="icon-btn" data-ren="${L.esc(p.name)}" aria-label="Rename">${L.ic('edit')}</button><button class="icon-btn danger" data-del="${L.esc(p.name)}" aria-label="Delete">${L.ic('trash')}</button></span></div>`).join('') || '<div class="empty">No projects match.</div>'; };
      draw(); L.$('#p-q').oninput = draw; L.$('#p-new').onclick = L.newProject; L.$('#p-imp').onclick = L.importProject;
      L.$('#p-list').onclick = (e) => { const o = e.target.closest('[data-open]'), rn = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]'); if (o) L.go('explorer', { project: o.dataset.open, dir: o.dataset.open, file: null }); else if (rn) L.renameProject(rn.dataset.ren); else if (d) L.deleteProject(d.dataset.del); };
    },
  });
})();
