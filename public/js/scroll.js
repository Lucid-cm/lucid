'use strict';
// Code editor scrolling, built for thumbs:
//  - vertical-only touch scrolling (no more rolling the code in circles), no overscroll bounce
//  - a slider next to the line numbers to jump through the file, with a "Line N / total" indicator
//  - a slider along the bottom to move sideways through long lines
//  - the current line is highlighted next to its number
(function (root) {
  const MIN_THUMB = 40;
  // Thumb size and offset for a scroll position (pure, tested).
  function thumb(scroll, view, total, track, min = MIN_THUMB) {
    if (!(total > view) || !(track > 0)) return { visible: false, size: Math.max(0, track), pos: 0 };
    const size = Math.min(track, Math.max(min, (track * view) / total)), room = track - size;
    return { visible: true, size, pos: room * Math.min(1, Math.max(0, scroll / (total - view))) };
  }
  // Scroll position for a thumb offset (inverse of thumb).
  function scrollFor(pos, track, size, view, total) {
    const room = track - size; if (room <= 0 || !(total > view)) return 0;
    return Math.min(1, Math.max(0, pos / room)) * (total - view);
  }
  const topLine = (scrollTop, lh, lines) => Math.min(Math.max(1, lines), Math.max(1, Math.floor(scrollTop / lh) + 1));

  function attach(editor, ta) {
    const mk = (cls) => { const d = document.createElement('div'); d.className = cls; return d; };
    const v = mk('scrub scrub-v'), vt = mk('scrub-thumb'), h = mk('scrub scrub-h'), ht = mk('scrub-thumb'), bub = mk('scrub-bubble'), cur = mk('curline');
    v.appendChild(vt); h.appendChild(ht); editor.append(cur, v, h, bub);
    ta.style.touchAction = 'pan-y';
    let lines = ta.value.split('\n').length, dragging = false, lastTouch = 0, hideT = 0;
    const lh = () => parseFloat(getComputedStyle(ta).lineHeight) || 20;
    const padTop = () => parseFloat(getComputedStyle(ta).paddingTop) || 0;
    const charW = () => (parseFloat(getComputedStyle(ta).fontSize) || 13) * 0.6;
    const flash = (text, y, keep) => { bub.textContent = text; bub.style.transform = `translateY(${Math.max(0, y)}px)`; bub.classList.add('show'); clearTimeout(hideT); if (!keep) hideT = setTimeout(() => bub.classList.remove('show'), 1000); };
    const lineText = () => `Line ${topLine(ta.scrollTop, lh(), lines)} / ${lines.toLocaleString()}`;

    const update = () => {
      if (!ta.isConnected) return;
      const t = thumb(ta.scrollTop, ta.clientHeight, ta.scrollHeight, v.clientHeight);
      v.classList.toggle('on', t.visible); vt.style.height = t.size + 'px'; vt.style.transform = `translateY(${t.pos}px)`;
      const u = thumb(ta.scrollLeft, ta.clientWidth, ta.scrollWidth, h.clientWidth);
      h.classList.toggle('on', u.visible); ht.style.width = u.size + 'px'; ht.style.transform = `translateX(${u.pos}px)`;
      // Current line marker, next to the line numbers.
      const pos = ta.selectionStart, before = ta.value.slice(0, pos); let idx = 0; for (let i = before.indexOf('\n'); i !== -1; i = before.indexOf('\n', i + 1)) idx++;
      const y = padTop() + idx * lh() - ta.scrollTop;
      if (ta.readOnly || y < -lh() || y > ta.clientHeight) cur.style.display = 'none';
      else { cur.style.display = 'block'; cur.style.height = lh() + 'px'; cur.style.transform = `translateY(${y}px)`; }
      return t;
    };
    ta.addEventListener('scroll', () => { const t = update(); if (t && (dragging || Date.now() - lastTouch < 1500)) flash(lineText(), (v.clientHeight - t.size > 0 ? t.pos : 0) + t.size / 2 - 14); });
    ta.addEventListener('input', () => { lines = ta.value.split('\n').length; update(); });
    ['keyup', 'click', 'focus'].forEach((ev) => ta.addEventListener(ev, update));
    ta.addEventListener('pointerdown', () => { lastTouch = Date.now(); });
    ta.addEventListener('pointerup', () => { lastTouch = Date.now(); });
    const onSel = () => { if (!ta.isConnected) return document.removeEventListener('selectionchange', onSel); if (document.activeElement === ta) update(); };
    document.addEventListener('selectionchange', onSel);
    if (window.ResizeObserver) new ResizeObserver(update).observe(ta);
    requestAnimationFrame(update);

    // Drag the sliders. Tapping the track jumps there.
    L.drag(v, (e) => {
      const r = v.getBoundingClientRect(), t = thumb(ta.scrollTop, ta.clientHeight, ta.scrollHeight, r.height), on = e.clientY - r.top;
      dragging = true; v.classList.add('drag');
      const c = { r, size: t.size, grab: on >= t.pos && on <= t.pos + t.size ? on - t.pos : t.size / 2 };
      ta.scrollTop = scrollFor(on - c.grab, r.height, c.size, ta.clientHeight, ta.scrollHeight); return c;
    }, (e, c) => { ta.scrollTop = scrollFor(e.clientY - c.r.top - c.grab, c.r.height, c.size, ta.clientHeight, ta.scrollHeight); flash(lineText(), e.clientY - c.r.top - 14, true); },
    () => { dragging = false; v.classList.remove('drag'); clearTimeout(hideT); hideT = setTimeout(() => bub.classList.remove('show'), 700); });
    L.drag(h, (e) => {
      const r = h.getBoundingClientRect(), t = thumb(ta.scrollLeft, ta.clientWidth, ta.scrollWidth, r.width), on = e.clientX - r.left;
      dragging = true; h.classList.add('drag');
      const c = { r, size: t.size, grab: on >= t.pos && on <= t.pos + t.size ? on - t.pos : t.size / 2 };
      ta.scrollLeft = scrollFor(on - c.grab, r.width, c.size, ta.clientWidth, ta.scrollWidth); return c;
    }, (e, c) => { ta.scrollLeft = scrollFor(e.clientX - c.r.left - c.grab, c.r.width, c.size, ta.clientWidth, ta.scrollWidth); flash('Col ' + Math.round(ta.scrollLeft / charW()), ta.clientHeight - 40, true); },
    () => { dragging = false; h.classList.remove('drag'); clearTimeout(hideT); hideT = setTimeout(() => bub.classList.remove('show'), 700); });
    return { update };
  }

  const api = { thumb, scrollFor, topLine, attach };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.LScroll = api; root.L && (root.L.attachScroll = attach); }
})(typeof window !== 'undefined' ? window : globalThis);
