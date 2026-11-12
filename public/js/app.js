'use strict';
// LUCID core: API client, state, UI helpers. All modules attach to window.L.
const L = window.L = { state: { section: 'home', project: null, dir: '', file: null }, sections: {}, cmds: [], logs: { terminal: [], servers: [], git: [] }, timers: new Set() };
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, c = '') => `<svg class="ic ${c}"><use href="#i-${n}"/></svg>`;
L.esc = esc; L.$ = $; L.ic = ic;
L.bytes = (n) => n == null ? '—' : n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(1) + ' GB';
L.ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago'; };

L.api = async (path, { method = 'GET', body, q } = {}) => {
  const url = '/api/' + path + (q ? '?' + new URLSearchParams(q) : '');
  let r;
  try { r = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Lucid': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch { L.setStatus(false); throw new Error('LUCID backend is not reachable. Run "lucid start" in Termux.'); }
  let j = {}; try { j = await r.json(); } catch { /* empty */ }
  if (r.status === 401) { L.setStatus(false, 'Session expired'); throw new Error('Session expired. Run "lucid" in Termux to reopen the workspace.'); }
  if (!r.ok) { const e = new Error(j.error || 'Request failed (' + r.status + ')'); e.status = r.status; throw e; }
  L.setStatus(true); return j;
};
L.toast = (msg, kind = '') => { const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 6000 : 2800); };
L.fail = (e) => L.toast(e.message || String(e), 'err');
L.log = (ch, text, code) => { const a = L.logs[ch]; a.push({ t: new Date(), text, code }); if (a.length > 200) a.shift(); if (L.panelRender && document.body.classList.contains('panel-open')) L.panelRender(); };
L.setStatus = (ok, text) => { $('#status-dot').classList.toggle('on', !!ok); $('#status-text').textContent = text || (ok ? 'Local · 127.0.0.1' : 'Offline'); };

// Modal dialogs (no window.prompt/confirm so they work well on mobile).
L.dialog = ({ title, body = '', fields = [], ok = 'OK', danger = false, cancel = 'Cancel' }) => new Promise((resolve) => {
  const d = $('#dialog');
  d.innerHTML = `<div class="dialog-box" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${body ? `<p class="muted">${body}</p>` : ''}${fields.map((f, i) => `<div class="form-row"><label class="muted" for="df${i}">${esc(f.label)}</label><input class="field" id="df${i}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`).join('')}<div class="actions" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-x="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-x="1">${esc(ok)}</button></div></div>`;
  d.hidden = false;
  const box = $('.dialog-box', d), h = $('h3', d); h.style.cssText = 'cursor:grab;touch-action:none;user-select:none'; h.title = 'Drag to move';
  L.drag(h, (e) => ({ x: e.clientX, y: e.clientY, ox: box._x || 0, oy: box._y || 0 }), (e, c) => { box._x = c.ox + e.clientX - c.x; box._y = c.oy + e.clientY - c.y; box.style.transform = `translate(${box._x}px,${box._y}px)`; });
  const done = (v) => { d.hidden = true; d.innerHTML = ''; document.removeEventListener('keydown', key, true); resolve(v); };
  const val = () => fields.length ? fields.map((_, i) => $('#df' + i).value) : true;
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') done(val()); };
  document.addEventListener('keydown', key, true);
  d.onclick = (e) => { const x = e.target.closest('[data-x]'); if (x) done(x.dataset.x === '1' ? val() : null); else if (e.target === d) done(null); };
  const first = $('input', d) || $('[data-x="1"]', d); first.focus();
});
L.ask = (title, label, value = '', ok = 'OK') => L.dialog({ title, fields: [{ label, value }], ok }).then((v) => v && v[0].trim());
L.confirm = (title, body, ok = 'Confirm', danger = true) => L.dialog({ title, body, ok, danger }).then(Boolean);

// Polling that pauses while the tab is hidden.
L.every = (fn, ms) => { const id = setInterval(() => { if (!document.hidden) fn(); }, ms); L.timers.add(id); return () => { clearInterval(id); L.timers.delete(id); }; };
L.clearTimers = () => { L.timers.forEach(clearInterval); L.timers.clear(); };

// Pointer-based drag (mouse + touch + pen). start(e) returns a context, move(e, ctx) is called per move.
L.drag = (el, start, move, end) => el.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
  const ctx = start(e);
  const mv = (ev) => move(ev, ctx);
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (end) end(ctx); };
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
});

// Bottom sheet (used by Import and other pickers).
L.sheet = ({ title, render }) => {
  const root = document.createElement('div'); root.className = 'sheet-back';
  root.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-head"><b class="truncate">${esc(title)}</b><button class="icon-btn" aria-label="Close">${ic('close')}</button></div><div class="sheet-body"></div></div>`;
  document.body.appendChild(root);
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const close = () => { root.remove(); document.removeEventListener('keydown', key, true); };
  document.addEventListener('keydown', key, true);
  root.addEventListener('click', (e) => { if (e.target === root || e.target.closest('.sheet-head .icon-btn')) close(); });
  render(root.querySelector('.sheet-body'), close);
  return close;
};

L.section = (id, def) => { L.sections[id] = def; };
// Sidebar visibility on wide layouts: hidden by the user, or automatically while a file is open.
L.sideHidden = (() => { try { return localStorage.getItem('lucid.sidehide') === '1'; } catch { return false; } })();
L.isMobile = () => true; // mobile-only for now
L.applySide = () => {
  const s = L.sections[L.state.section] || {}, editing = L.state.section === 'explorer' && !!L.state.file;
  if (!editing) L.sideEditOpen = false;
  $('#shell').classList.toggle('side-closed', !s.side || L.sideHidden || (editing && !L.sideEditOpen));
};
L.toggleSide = () => {
  if (L.isMobile()) return document.body.classList.toggle('side-open');
  const editing = L.state.section === 'explorer' && !!L.state.file;
  if (editing) L.sideEditOpen = !L.sideEditOpen; else { L.sideHidden = !L.sideHidden; try { localStorage.setItem('lucid.sidehide', L.sideHidden ? '1' : '0'); } catch { /* ignore */ } }
  L.applySide();
};
L.refresh = () => L.render();
L.render = async () => {
  const s = L.sections[L.state.section]; if (!s) return;
  L.clearTimers(); $('#view').classList.remove('editing');
  L.renderNav && L.renderNav();
  const sb = $('#side-body'); $('#side-title').textContent = s.label; $('#side-actions').innerHTML = '';
  L.applySide();
  if (s.side && s.sidebar) { try { await s.sidebar(sb, $('#side-actions')); } catch (e) { sb.innerHTML = `<div class="empty">${esc(e.message)}</div>`; } } else sb.innerHTML = '';
  const v = $('#view'); v.scrollTop = 0;
  try { await s.render(v); } catch (e) { v.innerHTML = `<div class="pad"><div class="notice">${esc(e.message)}</div></div>`; }
};
L.go = (section, patch = {}) => { Object.assign(L.state, { section }, patch); document.body.classList.remove('side-open'); L.render(); };

// PWA: installable, opens full screen from the home screen.
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); L.installEvt = e; });
window.addEventListener('appinstalled', () => { L.installEvt = null; });
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

document.addEventListener('DOMContentLoaded', async () => {
  try { await L.api('session'); } catch (e) { $('#view').innerHTML = `<div class="gate"><h2>LUCID</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  L.boot && L.boot();
});
