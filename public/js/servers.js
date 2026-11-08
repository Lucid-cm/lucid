'use strict';
// Development server manager.
(function () {
  const P = () => L.state.project;
  L.section('servers', {
    label: 'Servers', side: true,
    sidebar: (b, a) => L.projectSidebar(b, a, () => L.render()),
    async render(v) {
      const [{ servers }, sc] = await Promise.all([L.api('servers'), P() ? L.api('servers/scripts', { q: { project: P() } }) : Promise.resolve(null)]);
      L.runningCount = servers.filter((s) => s.status === 'running').length; L.renderNav();
      v.innerHTML = `<div class="pad"><div class="section-title">${P() ? 'Start a server · ' + L.esc(P()) : 'Servers'}</div>
        ${P() ? `<div class="actions" style="flex-wrap:wrap;margin-bottom:16px">${sc.hasPackageJson ? (sc.scripts.map((s) => `<button class="btn ${s.preferred ? 'primary' : ''}" data-start="${L.esc(s.name)}" title="${L.esc(s.command)}">${L.ic('play', 'sm')} npm run ${L.esc(s.name)}</button>`).join('') || '<span class="muted">No dev/start scripts found in package.json.</span>') : '<span class="muted">No package.json in this project.</span>'}</div>` : '<div class="muted" style="margin-bottom:16px">Select a project in the sidebar to start one of its scripts.</div>'}
        <div class="section-title">Managed servers (${servers.length})</div>
        <div class="list">${servers.map((s) => `<div class="row"><span class="truncate"><span class="dot ${s.status === 'running' ? 'on' : ''}"></span> <b>${L.esc(s.project)}</b> · ${L.esc(s.script)} <span class="muted">pid ${s.pid} · ${L.esc(s.status)}${s.port ? ' · port ' + s.port + (s.portSource ? ' (from ' + s.portSource + ')' : '') : ''}</span></span><span class="actions">${s.port && s.status === 'running' ? `<a class="btn sm" href="http://127.0.0.1:${s.port}" target="_blank" rel="noopener noreferrer">${L.ic('external', 'sm')} Open</a>` : ''}<button class="btn sm" data-logs="${s.id}">Logs</button>${s.status === 'running' ? `<button class="btn sm danger" data-stop="${s.id}">${L.ic('stop', 'sm')} Stop</button>` : ''}</span></div>`).join('') || '<div class="empty">No servers started from LUCID.</div>'}</div>
        <div class="section-title" style="margin-top:16px">Logs <span class="muted" id="lg-name"></span></div><pre class="logbox" id="lg">Select a server to view its logs.</pre></div>`;
      let cur = null, offset = 0, stopPoll = null;
      const poll = async () => { if (!cur) return; try { const r = await L.api(`servers/${cur}/logs`, { q: { since: offset } }); if (r.text) { const el = L.$('#lg'); if (!el) return; el.textContent += r.text; el.scrollTop = el.scrollHeight; } offset = r.offset; } catch { /* ignore */ } };
      const show = (id) => { cur = id; offset = 0; L.$('#lg').textContent = ''; L.$('#lg-name').textContent = id; poll(); if (stopPoll) stopPoll(); stopPoll = L.every(poll, 1500); };
      if (servers.length) { const r = servers.find((s) => s.status === 'running') || servers[0]; show(r.id); }
      L.every(() => L.render(), 10000);
      v.onclick = async (e) => {
        const st = e.target.closest('[data-start]'), sp = e.target.closest('[data-stop]'), lg = e.target.closest('[data-logs]');
        if (st) { try { const r = await L.api('servers/start', { method: 'POST', body: { project: P(), script: st.dataset.start } }); L.log('servers', `Started ${P()} npm run ${st.dataset.start} (pid ${r.pid})`); L.toast('Server starting', 'ok'); } catch (er) { L.log('servers', er.message, 1); L.fail(er); } setTimeout(() => L.render(), 600); }
        else if (sp) { if (await L.confirm('Stop server?', 'Only the process LUCID started will be stopped.', 'Stop')) { try { await L.api('servers/stop', { method: 'POST', body: { id: sp.dataset.stop } }); L.log('servers', 'Stopped ' + sp.dataset.stop); } catch (er) { L.fail(er); } setTimeout(() => L.render(), 400); } }
        else if (lg) show(lg.dataset.logs);
      };
    },
  });
})();
