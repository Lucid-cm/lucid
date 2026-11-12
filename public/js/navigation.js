'use strict';
// Navigation, Home / Command Center, Settings.
(function () {
  const NAV = [['home', 'Home', 'home'], ['explorer', 'Explorer', 'files'], ['projects', 'Projects', 'projects'], ['git', 'Source Control', 'git'], ['github', 'GitHub', 'github'], ['servers', 'Servers', 'server'], ['settings', 'Settings', 'settings']];
  L.renderNav = () => {
    const n = L.$('#activity');
    n.innerHTML = NAV.map(([id, label, icon]) => {
      const badge = id === 'servers' && L.runningCount ? `<span class="badge-n">${L.runningCount}</span>` : '';
      return `<button class="nav-btn ${L.state.section === id ? 'active' : ''}" data-s="${id}" aria-label="${label}" title="${label}">${L.ic(icon)}<span class="lbl">${label.split(' ')[0]}</span>${badge}</button>`;
    }).join('').replace(/(<button class="nav-btn[^>]*data-s="settings")/, '<span class="spacer"></span>$1');
  };
  L.$('#activity').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) L.go(b.dataset.s); });
  L.$('#btn-home').onclick = () => L.go('home');
  L.$('#btn-menu').onclick = () => L.toggleSide();
  L.$('#scrim').onclick = () => document.body.classList.remove('side-open');
  L.$('#btn-search').onclick = () => L.openPalette();

  L.section('home', {
    label: 'Home', side: false,
    async render(v) {
      const [sys, pr, sv] = await Promise.all([L.api('system'), L.api('projects'), L.api('servers').catch(() => ({ servers: [] }))]);
      const running = sv.servers.filter((s) => s.status === 'running');
      L.runningCount = running.length; L.renderNav();
      const fact = (k, val, tag) => `<div class="fact"><div class="muted">${k}</div><div class="t-c">${val}</div>${tag ? `<span class="tag ${tag}">${tag}</span>` : ''}</div>`;
      const st = sys.storage;
      const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
      const recent = pr.projects.slice().sort((a, b) => b.mtime - a.mtime).slice(0, 5);
      v.innerHTML = `<div class="home">
        <div class="section-title">${greet}</div>
        <div class="muted" id="clock"></div>
        <button class="searchbox" id="h-search" style="margin:14px 0">${L.ic('search')}<span>Search projects, files and commands</span></button>
        <div class="qa">
          <button class="btn primary" data-a="new">${L.ic('plus', 'sm')} New project</button>
          <button class="btn" data-a="import">${L.ic('up', 'sm')} Import project</button>
          <button class="btn" data-a="open">${L.ic('folder', 'sm')} Open project</button>
          <button class="btn" data-a="files">${L.ic('files', 'sm')} Browse files</button>
          <button class="btn" data-a="server">${L.ic('play', 'sm')} Start server</button>
          <button class="btn" data-a="github">${L.ic('github', 'sm')} GitHub</button>
        </div>
        <div class="facts">
          ${fact('Projects', pr.projects.length)}
          ${fact('Running servers', running.length)}
          ${fact('Node.js', L.esc(sys.node.value), sys.node.kind)}
          ${fact('Git', sys.git.value ? L.esc(sys.git.value.replace('git version ', '')) : 'Unavailable', sys.git.kind)}
          ${fact('Storage free', st ? L.bytes(st.freeBytes) + ' of ' + L.bytes(st.totalBytes) : 'Unavailable', st ? 'measured' : 'unavailable')}
          ${fact('LUCID memory', L.bytes(sys.memory.lucidRss.value), 'measured')}
        </div>
        <div class="section-title" style="margin-top:22px">Recent projects</div>
        <div class="list">${recent.length ? recent.map((p) => `<button class="row" data-p="${L.esc(p.name)}"><span class="truncate">${L.ic('folder', 'sm')} ${L.esc(p.name)}</span><span class="muted">${p.isGit ? '<span class="pill git">' + L.esc(p.branch || 'git') + '</span> ' : ''}${L.ago(p.mtime)}</span></button>`).join('') : `<div class="empty">No projects in ${L.esc(pr.root)}. Create one to get started.</div>`}</div>
        ${pr.exists ? '' : '<div class="notice">Projects directory does not exist yet. It is created on first project.</div>'}
      </div>`;
      const tick = () => { const c = L.$('#clock'); if (c) c.textContent = new Date().toLocaleString([], { dateStyle: 'full', timeStyle: 'short' }); }; tick(); L.every(tick, 30000);
      L.every(() => L.render(), 20000);
      v.onclick = (e) => {
        if (e.target.closest('#h-search')) return L.openPalette();
        const r = e.target.closest('[data-p]'); if (r) return L.go('explorer', { project: r.dataset.p, dir: r.dataset.p, file: null });
        const a = e.target.closest('[data-a]'); if (!a) return;
        ({ new: () => L.newProject(), import: () => L.importProject(), open: () => L.go('projects'), files: () => L.go('explorer'), server: () => L.go('servers'), github: () => L.go('github') })[a.dataset.a]();
      };
    },
  });

  L.section('settings', {
    label: 'Settings', side: false,
    async render(v) {
      const c = await L.api('config'), s = await L.api('system');
      v.innerHTML = `<div class="home"><div class="section-title">Settings</div>
        <div class="form-row"><label class="muted">Projects directory (only this folder is ever accessed)</label><input class="field" id="set-dir" value="${L.esc(c.projectsDir)}"></div>
        <label class="muted"><input type="checkbox" id="set-create"> Create if missing</label>
        <div class="section-title" style="margin-top:18px">Editor</div>
        <div class="form-row"><label class="muted" for="set-theme">Editor theme</label><select class="field" id="set-theme">${[['dark', 'Dark (LUCID)'], ['monokai', 'Monokai']].map(([v, l]) => `<option value="${v}" ${v === (c.editorTheme || 'dark') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <label class="muted"><input type="checkbox" id="set-auto" ${c.autosave ? 'checked' : ''}> Autosave files while I type</label>
        <div class="form-row"><label class="muted" for="set-delay">Save after I stop typing for</label><select class="field" id="set-delay">${[[500, '0.5 seconds'], [1500, '1.5 seconds'], [3000, '3 seconds'], [5000, '5 seconds']].map(([v, l]) => `<option value="${v}" ${v === c.autosaveDelayMs ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="actions" style="margin:12px 0 22px"><button class="btn primary" id="set-save">${L.ic('save', 'sm')} Save settings</button></div>
        <div class="section-title">App</div>
        <p class="muted">Install LUCID to open it full screen from your home screen, with no browser bars.</p>
        <div class="actions" style="flex-wrap:wrap;margin-bottom:22px"><button class="btn" id="set-install">${L.ic('plus', 'sm')} Install app</button><button class="btn" id="set-full">${L.ic('files', 'sm')} Toggle full screen</button></div>
        <div class="section-title">Backup and restore</div>
        <p class="muted">Export your LUCID settings (projects folder, port, autosave) to move them to another phone. No tokens, keys or file contents are included.</p>
        <div class="actions" style="flex-wrap:wrap;margin-bottom:22px"><button class="btn" id="set-exp-json">${L.ic('down', 'sm')} Export JSON</button><button class="btn" id="set-exp-db">${L.ic('down', 'sm')} Export .db</button><button class="btn" id="set-imp">${L.ic('up', 'sm')} Import</button><input type="file" id="set-file" accept=".json,.db,application/json" hidden></div>
        <div class="kv"><div class="muted">Host</div><div>${L.esc(c.host)} (loopback only)</div><div class="muted">Port</div><div>${c.port}</div><div class="muted">Platform</div><div>${L.esc(s.platform)}${s.termux ? ' · Termux' : ''}</div></div>
        <div class="notice" style="margin-top:16px">Change the port by editing <code>~/.lucid/config.json</code> and running <code>lucid restart</code>. A full interactive terminal is a planned enhancement; the terminal panel is a restricted command runner.</div>
        <div class="actions" style="margin-top:16px"><button class="btn danger" id="set-stop">Stop LUCID</button></div></div>`;
      L.$('#set-save').onclick = async () => { try { await L.api('config', { method: 'PUT', body: { projectsDir: L.$('#set-dir').value.trim(), create: L.$('#set-create').checked, autosave: L.$('#set-auto').checked, autosaveDelayMs: Number(L.$('#set-delay').value), editorTheme: L.$('#set-theme').value } }); L.cfg = await L.api('config'); L.toast('Saved', 'ok'); L.state.project = null; } catch (e) { L.fail(e); } };
      const b64 = (buf) => { let b = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(b); };
      const exp = async (fmt) => { try { const r = await L.api('config/export', { q: { format: fmt } }); const bin = atob(r.data), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const url = URL.createObjectURL(new Blob([u], { type: fmt === 'db' ? 'application/octet-stream' : 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = r.filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); L.toast('Exported ' + r.filename, 'ok'); } catch (e) { L.fail(e); } };
      L.$('#set-exp-json').onclick = () => exp('json'); L.$('#set-exp-db').onclick = () => exp('db');
      L.$('#set-imp').onclick = () => L.$('#set-file').click();
      L.$('#set-file').onchange = async (e) => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        if (f.size > 500 * 1024) return L.toast('File too large', 'err');
        const fmt = /\.db$/i.test(f.name) ? 'db' : 'json';
        if (!(await L.confirm('Import settings?', 'This replaces your current LUCID settings with the ones in <b>' + L.esc(f.name) + '</b>.', 'Import', false))) return;
        try { const r = await L.api('config/import', { method: 'POST', body: { format: fmt, data: b64(await f.arrayBuffer()) } }); L.cfg = await L.api('config'); L.toast('Imported: ' + r.applied.join(', ') + (r.skipped.length ? ' · skipped: ' + r.skipped.join(', ') : '') + (r.needsRestart ? ' · run "lucid restart" for the new port' : ''), 'ok'); L.state.project = null; L.render(); } catch (er) { L.fail(er); }
      };
      L.$('#set-install').onclick = async () => { if (matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) return L.toast('Already running as an installed app', 'ok'); if (L.installEvt) { L.installEvt.prompt(); await L.installEvt.userChoice.catch(() => {}); L.installEvt = null; } else L.dialog({ title: 'Install LUCID', body: 'Open your browser menu (the three dots) and tap <b>Install app</b> or <b>Add to Home screen</b>. If you do not see it, reload this page once and try again.', ok: 'Got it', cancel: 'Close' }); };
      L.$('#set-full').onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { L.toast('Full screen is not available here', 'err'); } };
      L.$('#set-stop').onclick = async () => { if (await L.confirm('Stop LUCID?', 'Managed development servers will be stopped. Run "lucid" to start again.', 'Stop')) { try { await L.api('shutdown', { method: 'POST', body: {} }); } catch { /* expected */ } L.setStatus(false, 'Stopped'); } };
    },
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); L.openPalette(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === '`') { e.preventDefault(); L.togglePanel(); }
  });
  L.boot = () => { L.api('config').then((c) => { L.cfg = c; }).catch(() => {}); L.go('home'); L.every(() => L.api('servers').then((r) => { const n = r.servers.filter((s) => s.status === 'running').length; if (n !== L.runningCount) { L.runningCount = n; L.renderNav(); } }).catch(() => {}), 15000); };
})();
