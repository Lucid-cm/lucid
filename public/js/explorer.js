'use strict';
// File explorer + lightweight editor with a small built-in highlighter.
(function () {
  const st = document.createElement('style');
  st.textContent = `.editor{--ed-bg:var(--background);--ed-fg:var(--text-primary);--ed-gut:#566056;--ed-gutbg:transparent;--ed-gutline:var(--border);--ed-sel:var(--sel);--ed-caret:var(--accent-orange);--ed-c:#6b756a;--ed-s:#78C99B;--ed-k:#FF9B55;--ed-n:#FFD5A8;--ed-b:#FFD5A8;--ed-f:#9AD1C4;--ed-o:#929A91}
.editor[data-theme=monokai]{--ed-bg:#272822;--ed-fg:#F8F8F2;--ed-gut:#90908A;--ed-gutbg:#272822;--ed-gutline:#3E3D32;--ed-sel:#49483E;--ed-caret:#F8F8F0;--ed-c:#75715E;--ed-s:#E6DB74;--ed-k:#F92672;--ed-n:#AE81FF;--ed-b:#AE81FF;--ed-f:#A6E22E;--ed-o:#F92672}
.editor{background:var(--ed-bg)}.editor .gutter{color:var(--ed-gut);background:var(--ed-gutbg);border-right-color:var(--ed-gutline)}
.editor .codewrap pre{color:var(--ed-fg)}.editor .codewrap textarea{caret-color:var(--ed-caret)}.editor .codewrap textarea::selection{background:var(--ed-sel)}
.tk-c{color:var(--ed-c)}.tk-s{color:var(--ed-s)}.tk-k{color:var(--ed-k)}.tk-n{color:var(--ed-n)}.tk-b{color:var(--ed-b)}.tk-f{color:var(--ed-f)}.tk-o{color:var(--ed-o)}`;
  st.textContent += `#view.editing{display:flex;flex-direction:column;overflow:hidden}.edsplit{flex:1;min-height:0;min-width:0;display:flex}.edsplit.sp-col{flex-direction:column}.pane{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}.edsplit.sp-row .pane+.pane{border-left:2px solid var(--border)}.edsplit.sp-col .pane+.pane{border-top:2px solid var(--border)}.pane.b .editor-head{background:var(--surface)}.pane .editor-head .btn{flex:none}`;
  document.head.appendChild(st);
  const KW = 'const|let|var|function|return|if|else|for|while|class|import|from|export|default|new|await|async|try|catch|throw|switch|case|break|continue|def|elif|in|is|not|and|or|fi|then|do|done|echo|typeof|of|interface|type|extends|static|public|private|yield|with|as|lambda|pass|raise|except|finally|delete|void';
  const CONST = 'true|false|null|undefined|NaN|Infinity|this|None|True|False|self';
  // One pass, first match wins: comment, string, keyword, constant, number, function call, operator.
  const RE = new RegExp([
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|<!--[\s\S]*?-->|(?:^|\s)#[^\n]*)/,
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/,
    new RegExp('\\b(' + KW + ')\\b'),
    new RegExp('\\b(' + CONST + ')\\b'),
    /\b(\d+(?:\.\d+)?)\b/,
    /\b([A-Za-z_$][\w$]*)(?=\()/,
    /(=>|[=+\-*/%<>!&|^~?]+)/,
  ].map((r) => r.source).join('|'), 'g');
  const CLS = [null, 'c', 's', 'k', 'b', 'n', 'f', 'o'];
  const hl = (src, name) => {
    if (src.length > 120000 || /\.(md|txt)$/i.test(name)) return L.esc(src) + '\n';
    let out = '', i = 0, m; RE.lastIndex = 0;
    while ((m = RE.exec(src))) {
      if (!m[0]) { RE.lastIndex++; continue; }
      out += L.esc(src.slice(i, m.index));
      let g = 1; while (g < 8 && m[g] === undefined) g++;
      out += `<span class="tk-${CLS[g]}">${L.esc(m[0])}</span>`; i = m.index + m[0].length;
    }
    return out + L.esc(src.slice(i)) + '\n';
  };
  const parent = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  const crumbs = (dir) => { const parts = dir.split('/').filter(Boolean); let acc = ''; return `<button data-d="">root</button>` + parts.map((p) => { acc += (acc ? '/' : '') + p; return `<span class="sep">/</span><button data-d="${L.esc(acc)}">${L.esc(p)}</button>`; }).join(''); };
  const dirtySet = new Set();
  const guard = async () => !dirtySet.size || await L.confirm('Discard unsaved changes?', 'You have unsaved edits in this file.', 'Discard');

  async function openFile(path) {
    if (!(await guard())) return; dirtySet.clear();
    try { const f = await L.api('fs/read', { q: { path } }); L.state.file = f; L.state.file2 = null; L.render(); } catch (e) { L.fail(e); }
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
    sidebar: (b, a) => L.projectSidebar(b, a, async (p) => { if (!(await guard())) return; dirtySet.clear(); L.go('explorer', { project: p, dir: p, file: null, file2: null }); }),
    async render(v) {
      const { project, dir, file } = L.state;
      if (!project) { v.innerHTML = '<div class="pad"><div class="empty">Select a project from the sidebar to browse its files.</div></div>'; return; }
      if (file) return editorView(v);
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

  // ---- Split editor: up to two panes, side by side or stacked. Same file in both panes stays in sync. ----
  const PANES = [];
  const splitDir = () => { try { return localStorage.getItem('lucid.split') || (innerWidth >= 700 ? 'row' : 'col'); } catch { return 'row'; } };

  function pickFile(startDir, allowSame = true) {
    return new Promise((resolve) => {
      const d = L.$('#dialog'); let dir = startDir;
      const close = (v) => { d.hidden = true; d.innerHTML = ''; d.onclick = null; resolve(v); };
      const draw = async () => {
        let r; try { r = await L.api('fs/list', { q: { path: dir } }); } catch (e) { L.fail(e); return close(null); }
        d.innerHTML = `<div class="dialog-box" role="dialog" aria-modal="true"><h3>${allowSame ? 'Open in split pane' : 'Open file'}</h3><div class="muted truncate" style="margin-bottom:8px">${L.esc(dir || 'All projects')}</div><div class="list" style="max-height:46vh;overflow:auto">
          ${allowSame ? `<button class="row" data-same="1">${L.ic('files', 'sm')} Same file (second view)</button>` : ''}
          ${dir ? `<button class="row" data-d="${L.esc(parent(dir))}">${L.ic('up', 'sm')} ..</button>` : ''}
          ${r.items.map((i) => `<button class="row truncate" style="text-align:left" data-${i.kind === 'dir' ? 'd' : 'f'}="${L.esc(dir + '/' + i.name)}">${L.ic(i.kind === 'dir' ? 'folder' : 'files', 'sm')} ${L.esc(i.name)}</button>`).join('') || '<div class="empty">Empty folder</div>'}</div>
          <div class="actions" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-x="1">Cancel</button></div></div>`;
      };
      d.hidden = false;
      d.onclick = (e) => {
        if (e.target === d || e.target.closest('[data-x]')) return close(null);
        const dd = e.target.closest('[data-d]'), ff = e.target.closest('[data-f]');
        if (e.target.closest('[data-same]')) return close('same');
        if (dd) { dir = dd.dataset.d; draw(); } else if (ff) close(ff.dataset.f);
      };
      draw();
    });
  }

  function editorView(v) {
    const { file, file2 } = L.state;
    L.$('#view').classList.add('editing'); PANES.length = 0;
    v.innerHTML = `<div class="edsplit sp-${splitDir()}" id="split"></div>`;
    const host = L.$('#split');
    mountPane(host, file, 'a', !!file2);
    if (file2) {
      // Draggable divider: resize the first pane between 15% and 85% of the space.
      const dv = document.createElement('div'); dv.className = 'divider'; dv.setAttribute('role', 'separator'); dv.title = 'Drag to resize'; host.appendChild(dv);
      mountPane(host, file2, 'b', true);
      const pa = host.querySelector('.pane.a');
      L.drag(dv, (e) => { const row = host.classList.contains('sp-row'), hr = host.getBoundingClientRect(), pr = pa.getBoundingClientRect(); return { row, x: e.clientX, y: e.clientY, total: row ? hr.width : hr.height, start: row ? pr.width : pr.height }; },
        (e, c) => { const d = c.row ? e.clientX - c.x : e.clientY - c.y, r = Math.min(0.85, Math.max(0.15, (c.start + d) / c.total)); pa.style.flex = `0 0 ${(r * 100).toFixed(1)}%`; });
    }
  }

  function mountPane(host, f, slot, split) {
    const name = f.path.split('/').pop(), ro = f.readOnly, A = slot === 'a';
    const pane = document.createElement('div'); pane.className = 'pane ' + slot; host.appendChild(pane);
    const q = (s) => pane.querySelector(s);
    pane.innerHTML = `<div class="editor-head">${A ? `<button class="icon-btn" data-k="back" aria-label="Back">${L.ic('up')}</button>` : ''}<span class="path">${L.esc(f.path)}${ro ? ' · read-only' : ''}</span><span class="muted st"></span><button class="icon-btn" data-k="open" aria-label="Open another file in this pane" title="Pick another file or folder for this pane">${L.ic('folder')}</button>
      ${A ? `<button class="btn sm" data-k="${split ? 'layout' : 'split'}">${split ? (splitDir() === 'row' ? 'Stack' : 'Side by side') : 'Split'}</button><button class="btn sm" data-k="theme"></button>` : `<button class="icon-btn" data-k="close" aria-label="Close split" title="Close this pane">${L.ic('close')}</button>`}
      <button class="btn sm primary" data-k="save" ${ro ? 'disabled' : ''}>${L.ic('save', 'sm')} Save</button></div>
      <div class="editor" data-theme="${L.esc((L.cfg && L.cfg.editorTheme) || 'dark')}"><pre class="gutter"></pre><div class="codewrap"><pre class="hl" aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" ${ro ? 'readonly' : ''}></textarea></div></div>`;
    const ta = q('textarea'), pre = q('.hl'), gut = q('.gutter'); ta.value = f.content;
    let n = 0, raf = 0, timer = 0, busy = false, auto = !!(L.cfg && L.cfg.autosave) && !ro;
    const delay = (L.cfg && L.cfg.autosaveDelayMs) || 1500, mark = (t) => { const m = q('.st'); if (m) m.textContent = t; };
    const paint = () => { pre.innerHTML = hl(ta.value, name); const c = ta.value.split('\n').length; if (c !== n) { n = c; gut.textContent = Array.from({ length: c }, (_, i) => i + 1).join('\n'); } };
    const sync = () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; };
    const me = { f, ta, slot, mark, cancel: () => clearTimeout(timer), flush: async () => { if (auto && dirtySet.has(slot)) await save(true); } };
    PANES.push(me); paint();
    if (L.attachScroll) L.attachScroll(q('.editor'), ta);
    ta.addEventListener('input', () => {
      dirtySet.add(slot); mark(auto ? 'autosave pending…' : 'unsaved'); cancelAnimationFrame(raf); raf = requestAnimationFrame(paint);
      if (auto) { clearTimeout(timer); timer = setTimeout(() => save(true), delay); }
      if (ta._mirror) { ta._mirror = false; return; }
      for (const o of PANES) if (o !== me && o.f.path === f.path && o.ta.value !== ta.value) { o.ta.value = ta.value; o.ta._mirror = true; o.ta.dispatchEvent(new Event('input')); }
    });
    if (auto) mark('autosave on');
    ta.addEventListener('scroll', sync);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    });
    async function save(silent) {
      if (ro || busy) return; clearTimeout(timer);
      busy = true; const text = ta.value;
      try {
        const r = await L.api('fs/write', { method: 'PUT', body: { path: f.path, content: text, mtime: f.mtime } }); f.mtime = r.mtime;
        const still = ta.value !== text; if (still) dirtySet.add(slot); else dirtySet.delete(slot);
        mark(still ? 'unsaved' : silent === true ? 'autosaved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'saved');
        if (silent !== true) L.toast('Saved ' + name, 'ok'); L.log('git', (silent === true ? 'Autosaved ' : 'Saved ') + f.path);
        for (const o of PANES) if (o !== me && o.f.path === f.path) { o.f.mtime = r.mtime; if (o.ta.value === text) { o.cancel(); dirtySet.delete(o.slot); o.mark('saved'); } }
        if (still && auto) timer = setTimeout(() => save(true), delay);
      } catch (e) {
        if (e.status === 409) {
          if (silent === true) { auto = false; mark('autosave paused: file changed on disk'); L.toast('Autosave paused: this file changed on disk. Press Save to choose.', 'err'); }
          else if (await L.confirm('File changed on disk', 'It was modified outside LUCID. Overwrite it with your version?', 'Overwrite')) { f.mtime = undefined; busy = false; return save(); }
        } else { if (silent === true) mark('autosave failed'); L.fail(e); }
      } finally { busy = false; }
    }
    const themeBtn = q('[data-k=theme]'), label = () => { if (themeBtn) themeBtn.textContent = (L.cfg && L.cfg.editorTheme) === 'monokai' ? 'Monokai' : 'Dark'; };
    label();
    pane.addEventListener('click', async (e) => {
      const k = e.target.closest('[data-k]'); if (!k) return;
      const act = k.dataset.k;
      if (act === 'save') save();
      else if (act === 'back') { for (const o of PANES) await o.flush(); if (await guard()) { dirtySet.clear(); L.go('explorer', { file: null, file2: null }); } }
      else if (act === 'layout') { const s = L.$('#split'), next = s.classList.contains('sp-row') ? 'col' : 'row'; s.classList.remove('sp-row', 'sp-col'); s.classList.add('sp-' + next); const pa2 = s.querySelector('.pane.a'); if (pa2) pa2.style.flex = ''; k.textContent = next === 'row' ? 'Stack' : 'Side by side'; try { localStorage.setItem('lucid.split', next); } catch { /* ignore */ } }
      else if (act === 'close') { await me.flush(); if (dirtySet.has('b') && !(await L.confirm('Close pane?', 'This pane has unsaved changes.', 'Discard'))) return; dirtySet.delete('b'); L.state.file2 = null; L.render(); }
      else if (act === 'theme') { const next = (L.cfg && L.cfg.editorTheme) === 'monokai' ? 'dark' : 'monokai'; if (L.cfg) L.cfg.editorTheme = next; document.querySelectorAll('.editor').forEach((x) => { x.dataset.theme = next; }); document.querySelectorAll('[data-k=theme]').forEach((b) => { b.textContent = next === 'monokai' ? 'Monokai' : 'Dark'; }); try { await L.api('config', { method: 'PUT', body: { editorTheme: next } }); } catch (er) { L.fail(er); } }
      else if (act === 'open') {
        const pick = await pickFile(parent(f.path) || f.path.split('/')[0], false); if (!pick) return;
        if (dirtySet.has(slot)) { await me.flush(); if (dirtySet.has(slot) && !(await L.confirm('Discard unsaved changes?', 'This pane has edits that are not saved.', 'Discard'))) return; dirtySet.delete(slot); }
        try { const nf = await L.api('fs/read', { q: { path: pick } }); if (A) L.state.file = nf; else L.state.file2 = nf; L.render(); } catch (er) { L.fail(er); }
      }
      else if (act === 'split') {
        const pick = await pickFile(parent(f.path) || f.path.split('/')[0]); if (!pick) return;
        try { if (pick === 'same' && dirtySet.has('a')) await save(); L.state.file2 = await L.api('fs/read', { q: { path: pick === 'same' ? f.path : pick } }); L.render(); } catch (er) { L.fail(er); }
      }
    });
  }
})();
