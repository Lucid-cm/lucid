'use strict';
// File explorer + lightweight editor with a small built-in highlighter.
(function () {
  const st = document.createElement('style');
  st.textContent = '.tk-c{color:#6b756a}.tk-s{color:#78C99B}.tk-k{color:#FF9B55}.tk-n{color:#FFD5A8}';
  document.head.appendChild(st);
  const KW = 'const|let|var|function|return|if|else|for|while|class|import|from|export|default|new|await|async|try|catch|throw|switch|case|break|continue|def|elif|None|True|False|in|is|not|and|or|fi|then|do|done|echo|null|true|false|undefined|this|typeof|of|interface|type';
  const RE = new RegExp('(\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*|<!--[\\s\\S]*?-->|(?:^|\\s)#[^\\n]*)|("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)|\\b(' + KW + ')\\b|\\b(\\d+(?:\\.\\d+)?)\\b', 'g');
  const hl = (src, name) => {
    if (src.length > 120000 || /\.(md|txt)$/i.test(name)) return L.esc(src) + '\n';
    let out = '', i = 0, m; RE.lastIndex = 0;
    while ((m = RE.exec(src))) { out += L.esc(src.slice(i, m.index)); const c = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n'; out += `<span class="tk-${c}">${L.esc(m[0])}</span>`; i = m.index + m[0].length; }
    return out + L.esc(src.slice(i)) + '\n';
  };
  const parent = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  const crumbs = (dir) => { const parts = dir.split('/').filter(Boolean); let acc = ''; return `<button data-d="">root</button>` + parts.map((p) => { acc += (acc ? '/' : '') + p; return `<span class="sep">/</span><button data-d="${L.esc(acc)}">${L.esc(p)}</button>`; }).join(''); };
  let dirty = false;
  const guard = async () => !dirty || await L.confirm('Discard unsaved changes?', 'You have unsaved edits in this file.', 'Discard');

  async function openFile(path) {
    if (!(await guard())) return; dirty = false;
    try { const f = await L.api('fs/read', { q: { path } }); L.state.file = f; L.render(); } catch (e) { L.fail(e); }
  }
  L.openFile = (p) => { L.state.project = p.split('/')[0]; L.state.dir = parent(p) || p.split('/')[0]; return openFile(p); };

  async function act(kind, path, extra = {}) {
    const dir = L.state.dir;
    try {
      if (kind === 'file' || kind === 'dir') { const n = await L.ask(kind === 'file' ? 'New file' : 'New folder', 'Name'); if (!n) return; await L.api('fs/create', { method: 'POST', body: { dir, name: n, type: kind } }); L.toast('Created', 'ok'); if (kind === 'file') return openFile(dir + '/' + n); }
      if (kind === 'rename') { const n = await L.ask('Rename', 'New name', path.split('/').pop(), 'Rename'); if (!n) return; await L.api('fs/rename', { method: 'POST', body: { path, newName: n } }); if (L.state.file && L.state.file.path === path) L.state.file = null; L.toast('Renamed', 'ok'); }
      if (kind === 'delete') { if (!(await L.confirm('Delete ' + path.split('/').pop() + '?', 'This cannot be undone.', 'Delete'))) return; await L.api('fs', { method: 'DELETE', q: { path, confirm: 'yes' } }); L.toast('Deleted', 'ok'); }
      L.render();
    } catch (e) { L.fail(e); }
  }

  L.section('explorer', {
    label: 'Explorer', side: true,
    sidebar: (b, a) => L.projectSidebar(b, a, async (p) => { if (!(await guard())) return; dirty = false; L.go('explorer', { project: p, dir: p, file: null }); }),
    async render(v) {
      const { project, dir, file } = L.state;
      if (!project) { v.innerHTML = '<div class="pad"><div class="empty">Select a project from the sidebar to browse its files.</div></div>'; return; }
      if (file) return editor(v, file);
      const r = await L.api('fs/list', { q: { path: dir } });
      v.innerHTML = `<div class="pad"><div class="crumbs" style="padding-left:0">${crumbs(dir)}</div>
        <div class="actions" style="margin-bottom:10px"><button class="btn sm" data-k="file">${L.ic('file-plus', 'sm')} New file</button><button class="btn sm" data-k="dir">${L.ic('folder-plus', 'sm')} New folder</button><button class="btn sm" data-k="refresh">${L.ic('refresh', 'sm')}</button></div>
        <div class="list">${dir.includes('/') ? `<button class="row" data-d="${L.esc(parent(dir))}">${L.ic('up', 'sm')} ..</button>` : ''}${r.items.map((i) => `<div class="row"><button class="truncate" style="flex:1;text-align:left" data-${i.kind === 'dir' ? 'd' : 'f'}="${L.esc(dir + '/' + i.name)}">${L.ic(i.kind === 'dir' ? 'folder' : 'files', 'sm')} ${L.esc(i.name)}</button><span class="muted">${i.size != null ? L.bytes(i.size) : ''}</span><span class="actions"><button class="icon-btn" data-k="rename" data-p="${L.esc(dir + '/' + i.name)}" aria-label="Rename">${L.ic('edit')}</button><button class="icon-btn danger" data-k="delete" data-p="${L.esc(dir + '/' + i.name)}" aria-label="Delete">${L.ic('trash')}</button></span></div>`).join('') || '<div class="empty">Empty folder</div>'}</div></div>`;
      v.onclick = (e) => {
        const d = e.target.closest('[data-d]'), f = e.target.closest('[data-f]'), k = e.target.closest('[data-k]');
        if (d) L.go('explorer', { dir: d.dataset.d || project, file: null }); else if (f) openFile(f.dataset.f);
        else if (k) k.dataset.k === 'refresh' ? L.render() : act(k.dataset.k, k.dataset.p);
      };
    },
  });

  function editor(v, f) {
    const name = f.path.split('/').pop(), ro = f.readOnly;
    L.$('#view').classList.add('editing');
    v.innerHTML = `<div class="editor-head"><button class="icon-btn" id="e-back" aria-label="Back">${L.ic('up')}</button><span class="path">${L.esc(f.path)}${ro ? ' · read-only (secrets masked)' : ''}</span><span id="e-dirty" class="muted"></span><button class="btn sm primary" id="e-save" ${ro ? 'disabled' : ''}>${L.ic('save', 'sm')} Save</button></div>
      <div class="editor"><pre class="gutter" id="e-gut"></pre><div class="codewrap"><pre id="e-pre" aria-hidden="true"></pre><textarea id="e-ta" spellcheck="false" autocapitalize="off" autocomplete="off" ${ro ? 'readonly' : ''}></textarea></div></div>`;
    const ta = L.$('#e-ta'), pre = L.$('#e-pre'), gut = L.$('#e-gut'); ta.value = f.content;
    let n = 0, raf = 0;
    const paint = () => { pre.innerHTML = hl(ta.value, name); const c = ta.value.split('\n').length; if (c !== n) { n = c; gut.textContent = Array.from({ length: c }, (_, i) => i + 1).join('\n'); } };
    const sync = () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; };
    paint();
    ta.addEventListener('input', () => { dirty = true; L.$('#e-dirty').textContent = 'unsaved'; cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); });
    ta.addEventListener('scroll', sync);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    });
    async function save() {
      if (ro) return;
      try { const r = await L.api('fs/write', { method: 'PUT', body: { path: f.path, content: ta.value, mtime: f.mtime } }); f.mtime = r.mtime; dirty = false; L.$('#e-dirty').textContent = 'saved'; L.toast('Saved ' + name, 'ok'); L.log('git', 'Saved ' + f.path); }
      catch (e) { if (e.status === 409) { if (await L.confirm('File changed on disk', 'It was modified outside LUCID. Overwrite it with your version?', 'Overwrite')) { f.mtime = undefined; save(); } } else L.fail(e); }
    }
    L.$('#e-save').onclick = save;
    L.$('#e-back').onclick = async () => { if (await guard()) { dirty = false; L.go('explorer', { file: null }); } };
  }
})();
