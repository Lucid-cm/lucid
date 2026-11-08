'use strict';
// Source Control + GitHub sections.
(function () {
  const P = () => L.state.project;
  const q = (extra = {}) => ({ project: P(), ...extra });
  const post = async (name, body, label) => {
    try { const r = await L.api('git/' + name, { method: 'POST', body: { project: P(), ...body } }); L.log('git', `${label || name}: ${r.output || 'ok'}`); L.toast((r.output || 'Done').split('\n')[0].slice(0, 120), 'ok'); } catch (e) { L.log('git', `${label || name} failed: ${e.message}`, 1); L.fail(e); }
    L.render();
  };
  const fileRow = (x, kind) => `<div class="row"><button class="truncate" style="flex:1;text-align:left" data-diff="${L.esc(x.file)}" data-kind="${kind}"><span class="statusletter ${x.code === '?' ? 'U' : x.code}">${x.code === '?' ? 'U' : L.esc(x.code)}</span> ${L.esc(x.file)}</button><span class="actions">${kind === 'staged' ? `<button class="icon-btn" data-un="${L.esc(x.file)}" aria-label="Unstage">${L.ic('minus')}</button>` : `<button class="icon-btn" data-add="${L.esc(x.file)}" aria-label="Stage">${L.ic('plus')}</button><button class="icon-btn danger" data-dis="${L.esc(x.file)}" data-u="${kind === 'untracked'}" aria-label="Discard">${L.ic('undo')}</button>`}</span></div>`;
  const diffHtml = (t) => '<div class="diff">' + t.split('\n').map((l) => `<div class="${l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff') || l.startsWith('index') ? 'meta' : l.startsWith('@@') ? 'hunk' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}">${L.esc(l) || ' '}</div>`).join('') + '</div>';

  L.section('git', {
    label: 'Source Control', side: true,
    sidebar: (b, a) => L.projectSidebar(b, a, () => L.render()),
    async render(v) {
      if (!P()) { v.innerHTML = '<div class="pad"><div class="empty">Select a project to see its Git status.</div></div>'; return; }
      let s; try { s = await L.api('git/status', { q: q() }); } catch (e) { if (e.status === 409 || /not a git/i.test(e.message)) { v.innerHTML = `<div class="pad"><div class="notice">${L.esc(P())} is not a Git repository.</div><div class="actions" style="margin-top:12px"><button class="btn primary" id="g-init">Initialise repository</button></div></div>`; L.$('#g-init').onclick = () => post('init', {}, 'init'); return; } throw e; }
      const [lg, br, rm] = await Promise.all([L.api('git/log', { q: q() }).catch(() => ({ commits: [] })), L.api('git/branches', { q: q() }).catch(() => ({ branches: [] })), L.api('git/remote', { q: q() }).catch(() => ({ remote: null }))]);
      const r = rm.remote;
      v.innerHTML = `<div class="pad">
        <div class="actions" style="flex-wrap:wrap;margin-bottom:10px"><span class="pill git">${L.esc(s.branch || 'detached')}</span><span class="muted">${s.ahead ? '↑' + s.ahead : ''} ${s.behind ? '↓' + s.behind : ''} ${s.clean ? 'clean' : ''}</span><span style="flex:1"></span>
          <button class="btn sm" id="g-ref">${L.ic('refresh', 'sm')}</button><button class="btn sm" id="g-pull">${L.ic('down', 'sm')} Pull</button><button class="btn sm" id="g-push">${L.ic('up', 'sm')} Push</button></div>
        <div class="muted" style="margin-bottom:12px">${r && r.url ? L.esc(r.url) + (r.web ? ` · <a href="${L.esc(r.web)}" target="_blank" rel="noopener noreferrer">open</a>` : '') : 'No remote configured'}</div>
        <div class="form-row"><select class="field" id="g-br">${br.branches.map((x) => `<option ${x.current ? 'selected' : ''}>${L.esc(x.name)}</option>`).join('')}</select></div>
        <div class="form-row actions"><input class="field" id="g-msg" placeholder="Commit message" style="flex:1"><button class="btn primary" id="g-commit" ${s.staged.length ? '' : 'disabled'}>Commit</button></div>
        <div class="section-title">Staged (${s.staged.length}) ${s.staged.length ? '' : ''}</div><div class="list">${s.staged.map((x) => fileRow(x, 'staged')).join('') || '<div class="empty">Nothing staged</div>'}</div>
        <div class="section-title" style="margin-top:14px">Changes (${s.unstaged.length + s.untracked.length}) <button class="btn sm" id="g-all">Stage all</button></div><div class="list">${s.unstaged.map((x) => fileRow(x, 'unstaged')).join('')}${s.untracked.map((x) => fileRow(x, 'untracked')).join('') || (s.unstaged.length ? '' : '<div class="empty">Working tree clean</div>')}</div>
        <div id="g-diff"></div>
        <div class="section-title" style="margin-top:14px">Recent commits</div><div class="list">${lg.commits.map((c) => `<div class="row"><span class="truncate"><span class="pill">${L.esc(c.short)}</span> ${L.esc(c.subject)}</span><span class="muted">${L.esc(c.when)}</span></div>`).join('') || '<div class="empty">No commits yet</div>'}</div></div>`;
      L.$('#g-ref').onclick = () => L.render();
      L.$('#g-pull').onclick = () => post('pull', {});
      L.$('#g-push').onclick = async () => { if (await L.confirm('Push to remote?', `Push ${L.esc(s.branch)} to ${L.esc((r && r.url) || 'the configured remote')}.`, 'Push', false)) post('push', {}); };
      L.$('#g-all').onclick = () => post('add', { files: ['.'] });
      L.$('#g-commit').onclick = () => { const m = L.$('#g-msg').value.trim(); if (!m) return L.toast('Enter a commit message', 'err'); post('commit', { message: m }); };
      L.$('#g-br').onchange = (e) => post('checkout', { branch: e.target.value }, 'checkout');
      v.onclick = async (e) => {
        const t = (k) => e.target.closest('[' + k + ']');
        if (t('data-add')) post('add', { files: [t('data-add').dataset.add] });
        else if (t('data-un')) post('unstage', { files: [t('data-un').dataset.un] });
        else if (t('data-dis')) { const b = t('data-dis'); if (await L.confirm('Discard changes?', `Changes to <b>${L.esc(b.dataset.dis)}</b> will be permanently lost.`, 'Discard')) post('discard', { files: [b.dataset.dis], confirm: true, untracked: b.dataset.u === 'true' }); }
        else if (t('data-diff')) { const b = t('data-diff'); try { const d = await L.api('git/diff', { q: q({ file: b.dataset.diff, mode: b.dataset.kind === 'staged' ? 'staged' : '' }) }); L.$('#g-diff').innerHTML = `<div class="section-title" style="margin-top:14px">Diff · ${L.esc(b.dataset.diff)}</div><div style="overflow:auto">${diffHtml(d.diff)}</div>`; L.$('#g-diff').scrollIntoView({ block: 'nearest' }); } catch (er) { L.fail(er); } }
      };
    },
  });

  L.section('github', {
    label: 'GitHub', side: false,
    async render(v) {
      const s = await L.api('github/status');
      if (!s.installed || !s.authenticated) { v.innerHTML = `<div class="home"><div class="section-title">GitHub</div><div class="notice">${L.esc(s.hint)}</div><p class="muted">LUCID never asks for or stores passwords or tokens; authentication is handled by the GitHub CLI. Everything else in LUCID works without it.</p></div>`; return; }
      v.innerHTML = `<div class="home"><div class="section-title">GitHub · signed in as ${L.esc(s.user)}</div><div id="gh-list" class="list"><div class="empty">Loading repositories…</div></div></div>`;
      const r = await L.api('github/repos');
      L.$('#gh-list').innerHTML = r.error ? `<div class="notice">${L.esc(r.error)}</div>` : r.repos.map((x) => { const url = x.url || x.html_url || ''; return `<div class="row"><span class="truncate"><b>${L.esc(x.nameWithOwner || x.name)}</b> <span class="muted">${L.esc(x.description || '')}</span></span>${/^https:\/\/github\.com\//.test(url) ? `<a class="btn sm" href="${L.esc(url)}" target="_blank" rel="noopener noreferrer">${L.ic('external', 'sm')} Open</a>` : ''}</div>`; }).join('') || '<div class="empty">No repositories</div>';
    },
  });
})();
