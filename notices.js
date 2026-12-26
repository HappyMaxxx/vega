/* The notification list, drawn the same way by the board (bell, tile) and the toolbar popup. What to show comes from
   W.notices(); this file only turns it into elements and passes clicks and keys on to whoever put it on screen. */
(function (g) {
'use strict';
const { S, w: W } = g.VEGA, L = S.nt;

const ICONS = {
  bell: 'M8 2a4 4 0 0 0-4 4v3l-1.5 2.5h11L12 9V6a4 4 0 0 0-4-4zM6.5 13.8a1.7 1.7 0 0 0 3 0',
  flame: 'M8 1.5c.5 3 4 4.4 4 8a4 4 0 0 1-8 0c0-1.8.9-2.9 1.8-3.8.3 1.1.8 1.6 1.4 1.9C7 5.5 7 3.5 8 1.5z',
  check: 'M3 8.5l3.2 3.2L13 4.5', flag: 'M4 14.5v-12h8.5l-2.2 3 2.2 3H4',
  day: 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3', bars: 'M3 13.5v-4M8 13.5v-10M13 13.5V7',
  branch: 'M4.5 5.5v5M4.5 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM4.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM11.5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM11.5 10.5V7a2 2 0 0 0-2-2H7.8M9.3 3.3L7.6 5l1.7 1.7',
  star: 'M8 2l1.8 3.9 4.2.5-3.1 2.9.8 4.2L8 11.4l-3.7 2.1.8-4.2L2 6.4l4.2-.5z', gear: 'M2.5 5h6M12 5h1.5M2.5 11H4M7.5 11h6M10.3 3.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM5.7 9.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
};
const KIND_ICON = { ghreview: 'branch', ghmany: 'branch', ghmine: 'branch', meet: 'day', task: 'check', tasks: 'check', must: 'flame', risk: 'flame', open: 'check', late: 'flag', today: 'flag', soon: 'flag', event: 'day', week: 'bars', win: 'star' };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name]);
  s.append(p); return s;
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; }

const words = (n, l = L) => l.text[n.kind]({ ...n, name: n.x && n.x.name });
// Where "open" leads, as text: it also travels in a message or an address when the popup asks a tab to go there.
const target = n => n.kind === 'task' ? 'task:' + n.ref : n.kind === 'tasks' ? 'tasks' : n.kind === 'week' ? 'week:' + n.monday : `tile:${n.tile}:${n.own || n.key || ''}`;
const canMark = n => ['must', 'risk', 'task'].includes(n.kind) || (n.kind === 'open' && n.one);

// on: { open(n), mark(n), dismiss(n) }
function list(items, on) {
  const ul = el('ul', 'nt-l');
  ul.append(...items.map(n => {
    const li = el('li', 'nt-i' + (n.fresh ? ' fresh' : '')), [title, text] = words(n), main = el('button', 'nt-b'), txt = el('span', 'nt-x');
    li.dataset.id = n.id; li.style.setProperty('--c', `var(--${n.hue})`);
    txt.append(el('b', '', title), el('span', '', text)); main.append(icon(KIND_ICON[n.kind]), txt);
    main.addEventListener('click', () => on.open(n));
    li.append(main);
    if (canMark(n)) { const more = (n.x ? n.x.target : n.target) > 1, b = el('button', 'nt-d', more ? '+1' : L.mark); b.title = L.markHint; b.setAttribute('aria-label', `${L.mark}: ${n.x ? n.x.name : n.names ? n.names[0] : n.text}`); b.addEventListener('click', () => on.mark(n)); li.append(b); }
    const out = n.join || n.link;                                       // straight to the call, or to the pull request
    if (out && /^https:\/\//i.test(out)) { const a = el('a', 'nt-d', n.join ? S.ca.join : S.gh.open); a.setAttribute('aria-label', `${a.textContent}: ${title}`); a.href = out; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); }
    const x = el('button', 'nt-c', '×'); x.title = L.clearHint; x.setAttribute('aria-label', `${L.clear}: ${title}`); x.addEventListener('click', () => on.dismiss(n)); li.append(x);
    return li;
  }));
  ul.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const li = e.target.closest('.nt-i'), i = [...ul.children].indexOf(li), n = items[i];
    if (!n) return;
    const go = e.code === 'ArrowDown' || e.code === 'KeyJ' ? 1 : e.code === 'ArrowUp' || e.code === 'KeyK' ? -1 : 0;
    if (go) { const to = ul.children[i + go]; if (to) { e.preventDefault(); e.stopPropagation(); to.firstChild.focus(); } }
    else if (e.code === 'KeyD' && canMark(n)) { e.preventDefault(); on.mark(n); }
    else if (e.code === 'Delete' || e.code === 'Backspace' || e.code === 'KeyX') { e.preventDefault(); on.dismiss(n); }
  });
  return ul;
}
// After an action the list is drawn again: keep the keyboard on the same row, or on the one that took its place.
const rowOf = box => [...box.querySelectorAll('.nt-i')].findIndex(li => li.contains(document.activeElement));
const focusRow = (box, i) => { const r = box.querySelectorAll('.nt-i'), li = r[Math.min(i, r.length - 1)]; if (li) li.firstChild.focus(); return !!li; };

// Today's habits as buttons: one click marks. on(x) gets the habit.
function habits(state, now, on) {
  const { habits: all, log } = W.collect(state), today = W.dayKey(now), box = el('div', 'nt-h');
  for (const x of all) {
    const n = W.habitNow(log, x, today);
    if (!n.done && !n.due) continue;
    const b = el('button', 'nt-hb' + (n.done ? ' on' : '')), k = el('i', '', n.done ? '✓' : x.target > 1 ? `${n.count}/${x.target}` : '');
    b.dataset.id = x.id; b.style.setProperty('--c', `var(--${x.color})`); b.setAttribute('aria-pressed', String(n.done));
    b.append(k, el('span', '', x.name)); if (x.per) b.append(el('small', '', `${n.got}/${n.plan}`));
    b.title = x.per ? S.hb.week(n.got, n.plan) : x.name; b.addEventListener('click', () => on(x));
    box.append(b);
  }
  return box;
}
// One more for today, straight in the saved data (`state` is changed in place).
function bump(state, tile, own, today) {
  const d = W.habitsData(state.data && state.data[tile]), x = d.habits.find(i => i.id === own);
  if (!x) return false;
  state.data[tile] = { ...state.data[tile], log: W.habitBump(d.log, own, today, x.target) };
  return true;
}
// "Done" on a notification: a habit gets its check, a task is finished.
function mark(state, n, today) {
  if (n.kind !== 'task') return bump(state, n.tile, n.own, today);
  const t = (Array.isArray(state.tasks) ? state.tasks : []).find(x => x && x.id === n.ref);
  if (t) Object.assign(t, W.taskMove('done', today));
  return !!t;
}
// Events other pages have fetched from the user's calendars; read only.
const events = () => { try { return JSON.parse(localStorage.getItem('hud.cal')) || {}; } catch { return {}; } };
// What the page last heard from GitHub; read only.
const github = () => { try { return JSON.parse(localStorage.getItem('hud.gh')); } catch { return null; } };
// Go to VEGA from the popup or a system notification. Ask open pages first, those in front before the others, so that no
// second tab appears; pages answer with their own tab id, which works without the "tabs" permission.
async function ask(api, type, to) {
  for (const visibleOnly of [true, false]) {
    try { const r = await api.runtime.sendMessage({ type, visibleOnly, to }); if (r && r.tabId != null) return r; } catch { /* nobody is listening */ }
  }
  return null;
}
async function go(api, type, query, to) {
  const r = await ask(api, type, to);
  if (r) { try { await api.tabs.update(r.tabId, { active: true }); if (r.windowId != null) await api.windows.update(r.windowId, { focused: true }); } catch { /* ignore */ } }
  else await api.tabs.create({ url: api.runtime.getURL('index.html') + query });
}
// Hand the background what system notifications need (see background.js), only when it changed or what is due did.
let sent = '';
function mirror(api, state, list, shown) {
  if (!api || !api.runtime || !api.runtime.id) return;
  const on = W.notifyCfg(state.settings && state.settings.notify).system, m = on ? W.mirrorOf(state, events(), github(), S.lang) : null, sig = on ? JSON.stringify([m, list.map(n => n.id)]) : '';
  if (sig === sent) return;
  sent = sig;
  try { const p = api.runtime.sendMessage({ type: 'vega:mirror', mirror: m, shown }); if (p && p.catch) p.catch(() => { sent = null; }); } catch { sent = null; }
}
// The number on the toolbar button, set by whatever VEGA page is open and by the background when system notifications are on.
let shown = null;
function badge(api, n) {
  const a = api && api.action, text = n ? String(n) : '';
  if (!a || !a.setBadgeText || shown === text) return;
  shown = text;
  const quiet = p => { if (p && p.catch) p.catch(() => {}); }, css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  try {
    quiet(a.setBadgeText({ text }));
    if (text && css('--hot').startsWith('#')) { quiet(a.setBadgeBackgroundColor({ color: css('--hot') })); if (a.setBadgeTextColor && css('--on-hot').startsWith('#')) quiet(a.setBadgeTextColor({ color: css('--on-hot') })); }
  } catch { /* the badge is a nicety */ }
}
g.VEGA.notices = { icon, words, target, list, rowOf, focusRow, habits, bump, mark, events, github, badge, go, mirror };
})(typeof globalThis !== 'undefined' ? globalThis : this);
