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
  L.$('#btn-menu').onclick = () => document.body.classList.toggle('side-open');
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
        ({ new: () => L.newProject(), open: () => L.go('projects'), files: () => L.go('explorer'), server: () => L.go('servers'), github: () => L.go('github') })[a.dataset.a]();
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
        <div class="actions" style="margin:12px 0 22px"><button class="btn primary" id="set-save">${L.ic('save', 'sm')} Save</button></div>
        <div class="kv"><div class="muted">Host</div><div>${L.esc(c.host)} (loopback only)</div><div class="muted">Port</div><div>${c.port}</div><div class="muted">Platform</div><div>${L.esc(s.platform)}${s.termux ? ' · Termux' : ''}</div></div>
        <div class="notice" style="margin-top:16px">Change the port by editing <code>~/.lucid/config.json</code> and running <code>lucid restart</code>. A full interactive terminal is a planned enhancement; the terminal panel is a restricted command runner.</div>
        <div class="actions" style="margin-top:16px"><button class="btn danger" id="set-stop">Stop LUCID</button></div></div>`;
      L.$('#set-save').onclick = async () => { try { await L.api('config', { method: 'PUT', body: { projectsDir: L.$('#set-dir').value.trim(), create: L.$('#set-create').checked } }); L.toast('Saved', 'ok'); L.state.project = null; } catch (e) { L.fail(e); } };
      L.$('#set-stop').onclick = async () => { if (await L.confirm('Stop LUCID?', 'Managed development servers will be stopped. Run "lucid" to start again.', 'Stop')) { try { await L.api('shutdown', { method: 'POST', body: {} }); } catch { /* expected */ } L.setStatus(false, 'Stopped'); } };
    },
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); L.openPalette(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === '`') { e.preventDefault(); L.togglePanel(); }
  });
  L.boot = () => { L.go('home'); L.every(() => L.api('servers').then((r) => { const n = r.servers.filter((s) => s.status === 'running').length; if (n !== L.runningCount) { L.runningCount = n; L.renderNav(); } }).catch(() => {}), 15000); };
})();
