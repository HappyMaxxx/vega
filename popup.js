/* Toolbar button popup: today's habits and notifications, and the way to a VEGA tab or its settings.
   If a VEGA page is already open, it is reused (no duplicate tab). Works without the "tabs" permission:
   VEGA pages answer a runtime message with their own tab id. */
(function () {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const S = globalThis.VEGA.S;

  // Ask open VEGA pages to act. Pages that are visible (the active tab of a window) answer first.
  async function ask(type, to) {
    for (const visibleOnly of [true, false]) {
      try {
        const r = await api.runtime.sendMessage({ type, visibleOnly, to });
        if (r && r.tabId != null) return r;
      } catch { /* nobody is listening */ }
    }
    return null;
  }

  async function go(type, query, to) {
    const r = await ask(type, to);
    if (r) {
      try { await api.tabs.update(r.tabId, { active: true }); if (r.windowId != null) await api.windows.update(r.windowId, { focused: true }); } catch { /* ignore */ }
    } else {
      await api.tabs.create({ url: api.runtime.getURL('index.html') + query });
    }
    window.close();
  }

  const el = id => document.getElementById(id);
  el('open').textContent = S.popupOpen;
  el('settings').textContent = S.popupSettings;
  el('open').addEventListener('click', () => go('vega:focus', ''));
  el('settings').addEventListener('click', () => go('vega:open-settings', '?settings'));

  /* The popup shares localStorage with the VEGA page, so it can show and change the same data with no tab open. Every
     change reads what is stored, edits it and writes it back in one step; open tabs notice and merge it in. */
  const W = globalThis.VEGA.w, N = globalThis.VEGA.notices, KEY = 'hud.v1', board = el('board');
  const read = () => { try { const j = JSON.parse(localStorage.getItem(KEY)); return j && Array.isArray(j.ws) && j.ws.length ? j : null; } catch { return null; } };
  const change = fn => {
    const s = read(); if (!s) return;
    if (!s.data || typeof s.data !== 'object') s.data = {};
    fn(s, W.dayKey(new Date()));
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full */ }
    draw();
  };
  const visit = to => go('vega:go', '?go=' + encodeURIComponent(to), to);
  function draw() {
    const s = read(); if (!s) return;
    const now = new Date(), list = W.notices(s, now, N.events(), N.github()), row = N.rowOf(board), held = document.activeElement && document.activeElement.dataset.id;
    const head = (a, b) => { const e = document.createElement('h2'); e.append(a, ' ', b || ''); return e; }, note = t => { const p = document.createElement('p'); p.className = 'nt-0'; p.textContent = t; return p; };
    const habits = N.habits(s, now, x => change((st, day) => N.bump(st, x.tile, x.own, day)));
    const all = W.collect(s).habits.length, parts = [];
    if (all) parts.push(head(S.nt.today, habits.children.length ? `${habits.querySelectorAll('.on').length}/${habits.children.length}` : ''), habits.children.length ? habits : note(S.nt.free));
    if (list.length) parts.push(head(S.nt.title), N.list(list, { open: n => visit(N.target(n)), mark: n => change((st, day) => N.mark(st, n, day)), dismiss: n => change((st, day) => { st.inbox = W.inboxMark(st.inbox, 'gone', [n.id], day); }) }));
    else if (all) parts.push(head(S.nt.title), note(S.nt.none));
    board.replaceChildren(...parts); board.hidden = !parts.length;
    el('review').hidden = !all;
    if (row >= 0) N.focusRow(board, row);
    else if (held) { const b = [...board.querySelectorAll('.nt-hb')].find(x => x.dataset.id === held); if (b) b.focus(); }
    N.badge(api, W.notifyCfg(s.settings && s.settings.notify).badge ? list.filter(n => n.fresh).length : 0);
    return list;
  }
  // a task from anywhere, with the same shorthand as on the board
  const add = el('add'), words = globalThis.VEGA.words.task;
  add.placeholder = S.tk.popup; add.setAttribute('aria-label', S.taskNew); add.hidden = !read();
  add.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || !add.value.trim()) return;
    const p = W.parseTask(add.value, W.dayKey(new Date()), words);
    change(st => { st.tasks = [...(Array.isArray(st.tasks) ? st.tasks : []), W.newTask(p, Math.random().toString(36).slice(2, 9))]; });
    add.value = ''; add.placeholder = S.tk.added(p.text);
  });
  if (!add.hidden) add.focus();
  el('review').textContent = S.rv.short;
  el('review').addEventListener('click', () => visit('week'));
  const first = draw();
  if (first && first.some(n => n.fresh)) {                             // shown = seen; the marks stay visible until the popup closes
    const s = read(); s.inbox = W.inboxMark(s.inbox, 'seen', first.map(n => n.id), W.dayKey(new Date()));
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full */ }
    N.badge(api, 0);
  }
})();
