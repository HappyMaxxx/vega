(() => {
'use strict';

/* ═════════════ helpers ═════════════ */
const GAP = 10, WKEY = 'hud.weather', UNDO_CAP = 20;
const { COLS, ROWS, META, computeLayout, firstFree, place, autopack: packItems, neighbour } = VEGA.grid;
const { KEY, uid } = VEGA.state;
const S = VEGA.S;
const clamp = VEGA.grid.clamp;
const pad = n => String(n).padStart(2, '0');
const api = globalThis.browser ?? globalThis.chrome ?? null;
const isExt = !!(api && api.runtime && api.runtime.id);
const safeUrl = u => /^(https?|mailto|moz-extension|chrome-extension):/i.test(u) ? u : '#';
const host = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
const $ = s => document.querySelector(s);

// Link dot colour: the per-link colour from the user's data, or (option) a stable pick from the theme palette.
const DOT_VARS = ['--green', '--aqua', '--blue', '--purple', '--yellow', '--hot', '--red'];
const dotColor = l => {
  if (!state.settings.linkTheme) return l.color || null;
  let n = 0; for (const ch of String(l.name)) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(${DOT_VARS[n % DOT_VARS.length]})`;
};

function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return e;
}

/* ═════════════ modules: size limits come from grid.js, titles from strings.js, render() below ═════════════ */
const MODULES = {};
for (const t of Object.keys(META)) MODULES[t] = { ...META[t], title: S.mod[t] };

/* ═════════════ state + persistence (localStorage: synchronous, no flicker) ═════════════ */
let state = VEGA.state.load(localStorage);
let saveT = 0;
const uaName = name => S.places[name] || name, raionName = id => S.raions[id] || W.RAION_NAMES[id];       // Ukrainian regions, in the user's language if it has names for them
// Creating a date formatter is slow, and a year of habits asks for hundreds of dates: keep one per shape.
const dtfs = new Map();
const dtf = o => { const k = JSON.stringify(o); if (!dtfs.has(k)) dtfs.set(k, new Intl.DateTimeFormat(S.locale, o)); return dtfs.get(k); };
// Several VEGA tabs share one storage key, so a tab must never write its own copy over newer data from another tab.
// `base` is this tab's state as of its last write or read, `lastRaw` the stored text it knows about: with no changes
// here nothing is written, and if the stored text is not the one we know, only our own changes are merged into it.
// syncIn() (further down) is the other direction: it brings another tab's changes into this one.
let base = JSON.stringify(state), lastRaw = null;
try { lastRaw = localStorage.getItem(KEY); if (lastRaw !== base) { localStorage.setItem(KEY, base); lastRaw = base; } } catch { /* storage full or blocked */ }
const readStored = raw => { try { const j = JSON.parse(raw); return j && Array.isArray(j.ws) && j.ws.length ? VEGA.state.normalize(j) : null; } catch { return null; } };
const flush = replace => {
  clearTimeout(saveT);
  const cur = JSON.stringify(state);
  if (cur === base && replace !== true) return;
  setTimeout(syncBell, 0);                                       // whatever changed may have settled or raised a notification
  try {
    const raw = localStorage.getItem(KEY);
    const theirs = replace !== true && raw && raw !== lastRaw ? readStored(raw) : null;
    localStorage.setItem(KEY, theirs ? JSON.stringify(VEGA.state.merge3(JSON.parse(base), state, theirs)) : cur);
    base = cur; lastRaw = theirs ? null : cur;                 // null: the merged text still has to be read back by syncIn()
  } catch { /* storage full or blocked */ }
};
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => flush(), 150); };
addEventListener('pagehide', () => { for (const r of tiles.values()) if (r.api.commit) r.api.commit(); flush(); });

const ws = () => state.ws[state.active];
const visible = () => ws().items.filter(i => MODULES[i.type]);   // unknown types stay in data but are not drawn
const findWs = id => state.ws.find(w => w.id === id);
const backupNow = () => { try { localStorage.setItem(VEGA.state.BACKUP, localStorage.getItem(KEY) || ''); } catch { /* ignore */ } };

/* ═════════════ runtime variables ═════════════ */
const field = $('#field'), gridEl = $('#grid'), ph = $('#ph');
const tiles = new Map();          // id -> {it, el, body, api}
let focusId = null;
let editing = false;
let mode = 'normal';              // 'normal' | 'resize'
let layer = null;                 // open overlay (palette / modal)
let hasPerms = false;
let inner = null;                 // id of the tile the keyboard is "inside" (typing in notes, walking links...)
const undoStack = [];             // closures that restore the previous state
const pushUndo = fn => { undoStack.push(fn); if (undoStack.length > UNDO_CAP) undoStack.shift(); };

/* ═════════════ layout (DOM side of the grid) ═════════════ */
function metrics() {
  const W = Math.max(gridEl.clientWidth - 24, 0) || 1200;
  const H = Math.max(gridEl.clientHeight - 12, 0) || 700;
  return { cw: (W - GAP * (COLS - 1)) / COLS, ch: Math.max(58, (H - GAP * (ROWS - 1)) / ROWS) };
}

// Below ~700 px tiles stack in one column. Display only: saved x/y/w/h are never touched.
const stacked = () => gridEl.clientWidth > 0 && gridEl.clientWidth < 700;
const stackOrder = () => visible().sort((a, b) => a.y - b.y || a.x - b.x);

function layoutAll(skipId) {
  const m = metrics();
  const st = stacked();
  field.classList.toggle('stacked', st);
  if (st) {
    let top = 0;
    const W = gridEl.clientWidth - 24;
    for (const it of stackOrder()) {
      const r = tiles.get(it.id); if (!r) continue;
      const hh = Math.max(110, it.h * m.ch + (it.h - 1) * GAP);
      r.el.style.left = '0px'; r.el.style.top = top + 'px'; r.el.style.width = W + 'px'; r.el.style.height = hh + 'px';
      top += hh + GAP;
    }
    field.style.height = Math.max(top - GAP, 0) + 'px';
    return;
  }
  let rows = ROWS;
  for (const it of ws().items) rows = Math.max(rows, it.y + it.h);
  for (const [id, r] of tiles) {
    const it = r.it;
    if (id === skipId) continue;
    r.el.style.left = it.x * (m.cw + GAP) + 'px';
    r.el.style.top = it.y * (m.ch + GAP) + 'px';
    r.el.style.width = it.w * m.cw + (it.w - 1) * GAP + 'px';
    r.el.style.height = it.h * m.ch + (it.h - 1) * GAP + 'px';
  }
  field.style.height = rows * m.ch + (rows - 1) * GAP + 'px';
  field.style.setProperty('--cx', m.cw + GAP + 'px');
  field.style.setProperty('--cy', m.ch + GAP + 'px');
}

function placeGhost(it) {
  const m = metrics();
  ph.style.left = it.x * (m.cw + GAP) + 'px';
  ph.style.top = it.y * (m.ch + GAP) + 'px';
  ph.style.width = it.w * m.cw + (it.w - 1) * GAP + 'px';
  ph.style.height = it.h * m.ch + (it.h - 1) * GAP + 'px';
}

function commit(sim) {
  for (const s of sim) {
    const it = ws().items.find(i => i.id === s.id);
    if (it) { it.x = s.x; it.y = s.y; it.w = s.w; it.h = s.h; }
  }
}

function dragTrack(e, rec, kind) {
  if (e.button !== 0 || stacked()) return;
  if (e.target.closest('button, select, input, textarea')) return;
  e.preventDefault();
  e.stopPropagation();
  setFocus(rec.it.id);
  const it = rec.it, m = metrics(), snap = ws().items.map(i => ({ ...i }));
  const x0 = e.clientX, y0 = e.clientY;
  const left0 = it.x * (m.cw + GAP), top0 = it.y * (m.ch + GAP);
  const w0 = it.w, h0 = it.h, x00 = it.x, y00 = it.y;
  rec.el.classList.add('drag');
  ph.hidden = false;
  placeGhost(it);
  let last = '', dropEl = null;
  const dropAt = ev => {
    if (kind !== 'move') return null;
    const b = document.elementFromPoint(ev.clientX, ev.clientY);
    const t = b && b.closest ? b.closest('.wsb[data-ws]') : null;
    return t && +t.dataset.ws !== state.active ? t : null;
  };
  const move = ev => {
    const over = dropAt(ev);
    if (over !== dropEl) { if (dropEl) dropEl.classList.remove('drop'); dropEl = over; if (dropEl) dropEl.classList.add('drop'); }
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    let patch;
    if (kind === 'move') {
      rec.el.style.left = left0 + dx + 'px';
      rec.el.style.top = top0 + dy + 'px';
      patch = { x: Math.round((left0 + dx) / (m.cw + GAP)), y: Math.round((top0 + dy) / (m.ch + GAP)) };
    } else {
      patch = { w: w0 + Math.round(dx / (m.cw + GAP)), h: h0 + Math.round(dy / (m.ch + GAP)) };
    }
    const sig = JSON.stringify(patch);
    if (sig === last) return;
    last = sig;
    commit(computeLayout(snap, it.id, patch));
    layoutAll(kind === 'move' ? it.id : null);
    placeGhost(it);
  };
  const up = ev => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    rec.el.classList.remove('drag');
    ph.hidden = true;
    const target = dropEl && ev.type === 'pointerup' ? +dropEl.dataset.ws : null;
    if (dropEl) dropEl.classList.remove('drop');
    if (target !== null) {                       // dropped on a workspace: undo the layout preview, then send the tile
      commit(snap); layoutAll();
      return moveTileToWs(it.id, target);
    }
    layoutAll();
    if (it.x !== x00 || it.y !== y00 || it.w !== w0 || it.h !== h0) { save(); rec.api.resize && rec.api.resize(); }
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

function patchFocused(patch) {
  if (stacked()) return;
  const it = ws().items.find(i => i.id === focusId);
  if (!it) return;
  commit(computeLayout(ws().items, it.id, patch));
  layoutAll();
  save();
  const r = tiles.get(it.id); if (r && r.api.resize) r.api.resize();
}

function autopack() {
  packItems(ws().items);
  layoutAll(); save(); toast(S.tilesPacked);
}

function moveFocus(dir) {
  const its = visible();
  const cur = its.find(i => i.id === focusId) || its[0];
  if (!cur) return;
  if (stacked()) {            // one column: any direction walks the stacked order
    const o = stackOrder(), i = o.indexOf(cur), n = o[i + (dir === 'l' || dir === 'u' ? -1 : 1)];
    if (n) setFocus(n.id);
    return;
  }
  const best = neighbour(its, cur, dir);
  if (best) setFocus(best.id);
}

// "Inside" a tile the module owns the keyboard (arrows, typing); Esc comes back to tile level.
function syncInner() {
  for (const [id, r] of tiles) r.el.classList.toggle('inside', id === inner);
  const m = $('#mode'); if (m) m.textContent = modeText();
}
function enterTile(id, at) {
  const rec = tiles.get(id);
  if (!rec || !rec.api.enter) return;
  if (rec.api.enter(at) !== false) { inner = id; syncInner(); }
}
function leaveTile() {
  inner = null;
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
  syncInner();
}
const innerAlive = () => {
  if (inner === null) return false;
  const r = tiles.get(inner), a = document.activeElement;
  if (r && a && r.body.contains(a)) return true;
  inner = null; syncInner(); return false;      // focus left (redraw, mouse): stop swallowing keys
};

function setFocus(id) {
  if (inner !== null && inner !== id) { inner = null; syncInner(); }
  focusId = id;
  for (const [tid, r] of tiles) r.el.classList.toggle('focus', tid === id);
}

/* ═════════════ tiles ═════════════ */
function buildTile(it) {
  const mod = MODULES[it.type];
  const status = h('span', { class: 'ts' });
  const rec = { it, el: null, body: null, api: {} };
  const th = h('header', { class: 'th', onpointerdown: e => dragTrack(e, rec, 'move') },
    h('span', { class: 'tt', text: (it.cfg && it.cfg.name) || mod.title }), status,
    h('button', { class: 'tb tmn', title: S.tileMenu + ' (M)', 'aria-label': S.tileMenu, 'aria-haspopup': 'menu', onclick: e => openTileMenu(it.id, e.currentTarget) }, '…'),
    h('button', { class: 'tb tc', title: S.tileDelete + ' (X)', 'aria-label': S.tileDelete, onclick: () => removeTile(it.id) }, '×'));
  const body = h('div', { class: 'mb' });
  const rz = h('i', { class: 'rz', onpointerdown: e => dragTrack(e, rec, 'resize') });
  const el = h('section', { class: 'tile', 'data-type': it.type, 'data-id': it.id, onpointerdown: () => setFocus(it.id) }, th, body, rz);
  rec.el = el; rec.body = body;
  tiles.set(it.id, rec);
  field.append(el);
  rec.api = mod.render(body, { it, setStatus: t => { status.replaceChildren(t); }, setTitle: t => { th.querySelector('.tt').textContent = t || mod.title; }, editing }) || {};
  return rec;
}

let animT = 0;
function renderAll() {
  inner = null; hideTip();
  // Tiles must not fly in from the corner: suppress transitions until positions are set.
  field.classList.add('no-anim');
  for (const r of tiles.values()) { r.api.destroy && r.api.destroy(); r.el.remove(); }
  tiles.clear();
  visible().forEach(buildTile);
  const old = field.querySelector('.wse'); if (old) old.remove();
  if (!visible().length) field.append(h('div', { class: 'wse' }, h('b', { text: S.wsEmptyTitle }), h('span', { text: S.wsEmptyHint }),
    h('div', { class: 'row' }, h('button', { class: 'btn main', type: 'button', onclick: openStarters }, S.wl.menu), Object.keys(MODULES).map(t => h('button', { class: 'btn', onclick: () => addTile(t) }, '+ ' + MODULES[t].title)))));
  if (!visible().some(i => i.id === focusId)) focusId = visible()[0] ? visible()[0].id : null;
  setFocus(focusId);
  field.classList.toggle('edit', editing);
  layoutAll();
  renderBar();
  cancelAnimationFrame(animT);
  animT = requestAnimationFrame(() => { animT = requestAnimationFrame(() => field.classList.remove('no-anim')); });
}

// Bring in what another VEGA tab has stored. Tiles that did not change keep running untouched, and nothing is redrawn
// while the user is in the middle of something here: the once-a-second ticker simply tries again later.
const busyHere = () => !!layer || !ph.hidden || (document.hasFocus() && isTyping(document.activeElement));
function syncIn() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { /* blocked */ }
  if (!raw || raw === lastRaw || busyHere()) return;
  const theirs = readStored(raw);
  if (!theirs) return;
  for (const r of tiles.values()) if (r.api.commit) r.api.commit();      // text typed here counts as our change
  const { same, merge3, normalize } = VEGA.state;
  const prev = state, wsId = ws().id, next = normalize(merge3(JSON.parse(base), prev, theirs));
  const at = next.ws.findIndex(w => w.id === wsId);
  if (at >= 0) next.active = at;                                         // each tab stays on its own workspace
  theirs.active = next.active;
  const old = new Map(prev.ws.flatMap(w => w.items.map(i => [i.id, i])));
  for (const w of next.ws) w.items = w.items.map(i => same(old.get(i.id), i) ? old.get(i.id) : i);   // live tiles hold these objects
  state = next; base = JSON.stringify(theirs); lastRaw = raw;
  if (JSON.stringify(state) !== base) save();

  const a = document.activeElement, holder = [...tiles.values()].find(r => r.body.contains(a));
  const s = state.settings, p = prev.settings;
  if (!same(s, p)) {
    VEGA.applyTheme(s.theme, s.accent);
    if (['bg', 'bgFit', 'bgLocal', 'bgSharpen'].some(k => s[k] !== p[k])) applyBg();
  }
  const its = visible();
  if (!same(s, p) || its.length !== tiles.size || its.some(i => !tiles.has(i.id))) renderAll();
  else {
    for (const it of its) {
      const rec = tiles.get(it.id);
      if (rec.it === it && same(prev.data[it.id], state.data[it.id])) continue;
      const after = rec.el.nextSibling;
      if (rec.api.destroy) rec.api.destroy();
      rec.el.remove();
      field.insertBefore(buildTile(it).el, after);
    }
    setFocus(focusId); layoutAll(); renderBar();
    if (!same(prev.tasks, state.tasks)) { refresh('tasks'); refresh('board'); }
  }
  // the other tab may have closed a finished timer before our own ticker saw it: still tell the user here
  const was = prev.timer;
  if (was.running && Date.now() >= was.endsAt && !state.timer.running && state.timer.mode !== was.mode) timerDone(was.mode);
  if (!same(was, state.timer)) tickAll();
  syncBell();
  // a redraw drops focus: put the keyboard back inside the tile it was in, so typing does not turn into hotkeys
  if (holder && document.activeElement !== a && tiles.has(holder.it.id)) enterTile(holder.it.id);
}

function addTile(type) {
  const mod = MODULES[type], [w, hh] = mod.def, its = ws().items;
  const pos = firstFree(its, w, hh);
  // A links tile is born already "owning" an empty group list, so migrateLinksCfg (which only has an undefined
  // cfg.groups to go on) never mistakes a brand-new tile for a pre-0.7 one still waiting for its one-time copy
  // from the old shared pool — without this it silently filled up with every group from every other tile.
  const cfg = type === 'links' ? { groups: [] } : {};
  const it = { id: uid(), type, x: pos.x, y: pos.y, w, h: hh, cfg };
  its.push(it);
  save(); renderAll(); setFocus(it.id);
}

// Delete a tile. Its per-tile data moves into the undo entry, so nothing is left orphaned in state.data.
function removeTile(id) {
  const w = ws(), its = w.items, i = its.findIndex(t => t.id === id);
  if (i < 0) return;
  const rec = tiles.get(id); if (rec && rec.api.commit) rec.api.commit();
  const item = its[i], data = state.data[id], wsId = w.id;
  const next = nextFocusAfter(item);
  its.splice(i, 1);
  delete state.data[id];
  pushUndo(() => {
    const target = findWs(wsId) || ws();
    place(target.items, item);
    target.items.push(item);
    if (data !== undefined) state.data[id] = data;
    state.active = state.ws.indexOf(target);
    save(); renderAll(); setFocus(item.id);
  });
  focusId = next;
  save(); renderAll();
  toast(S.tileRemoved, S.undo, undo, 8000);
}

function duplicateTile(id) {
  const w = ws(), src = w.items.find(i => i.id === id);
  if (!src) return;
  const rec = tiles.get(id); if (rec && rec.api.commit) rec.api.commit();
  const pos = firstFree(w.items, src.w, src.h);
  const copy = { ...JSON.parse(JSON.stringify(src)), id: uid(), x: pos.x, y: pos.y };
  w.items.push(copy);
  if (state.data[id] !== undefined) state.data[copy.id] = JSON.parse(JSON.stringify(state.data[id]));
  const wsId = w.id;
  pushUndo(() => {
    const t = findWs(wsId); if (!t) return;
    t.items = t.items.filter(i => i.id !== copy.id); delete state.data[copy.id];
    state.active = state.ws.indexOf(t); save(); renderAll();
  });
  save(); renderAll(); setFocus(copy.id);
  toast(S.tileDuplicated, S.undo, undo, 8000);
}

function resetTileSize(id) {
  const w = ws(), it = w.items.find(i => i.id === id);
  if (!it) return;
  const [dw, dh] = MODULES[it.type].def, wsId = w.id;
  const before = w.items.map(i => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h }));
  commit(computeLayout(w.items, id, { w: dw, h: dh }));
  pushUndo(() => {
    const t = findWs(wsId); if (!t) return;
    for (const b of before) { const i = t.items.find(x => x.id === b.id); if (i) Object.assign(i, b); }
    state.active = state.ws.indexOf(t); save(); renderAll(); setFocus(id);
  });
  layoutAll(); save();
  const rec = tiles.get(id); if (rec && rec.api.resize) rec.api.resize();
  toast(S.tileSizeReset, S.undo, undo, 8000);
}

// Per-tile menu: a small popover with arrow-key navigation. Opened by the header button or `m`.
function openTileMenu(id, anchor) {
  const it = ws().items.find(i => i.id === id);
  if (!it) return;
  setFocus(id);
  closeLayer();
  const opener = document.activeElement;
  const act = fn => () => { closeLayer(); fn(); };
  const items = [
    { label: S.tileDuplicate, run: act(() => duplicateTile(id)) },
    ...(tiles.get(id) && tiles.get(id).api.extra ? tiles.get(id).api.extra().map(x => ({ ...x, run: act(x.run) })) : []),
    ...(tiles.get(id) && tiles.get(id).api.configure ? [{ label: S.tileConfigure, run: act(() => tiles.get(id).api.configure()) }] : []),
    { label: S.tileResetSize, hint: `${MODULES[it.type].def[0]}×${MODULES[it.type].def[1]}`, run: act(() => resetTileSize(id)) },
    ...state.ws.flatMap((w, i) => i === state.active ? [] : [{ label: S.tileMoveItem(w.name || String(i + 1)), hint: i < 9 ? `Shift+${i + 1}` : '', run: act(() => moveTileToWs(id, i)) }]),
    { label: S.tileDelete, hint: 'X', danger: true, sep: true, run: act(() => removeTile(id)) },
  ];
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': S.tileMenu });
  const btns = items.map(m => {
    const b = h('button', { class: 'mi' + (m.danger ? ' danger' : ''), role: 'menuitem', onclick: m.run }, h('span', { text: m.label }), m.hint ? h('span', { class: 'phn', text: m.hint }) : null);
    if (m.sep) menu.append(h('div', { class: 'mdiv', role: 'separator' }));
    menu.append(b);
    return b;
  });
  const el = h('div', { class: 'layer mlayer', onmousedown: e => { if (e.target === el) closeLayer(); } }, menu);
  document.body.append(el);
  layer = { el, opener };
  const r = (anchor || tiles.get(id).el).getBoundingClientRect();
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = clamp(r.right - mw, 8, innerWidth - mw - 8) + 'px';
  menu.style.top = clamp(r.bottom + 4, 8, innerHeight - mh - 8) + 'px';
  let cur = 0; btns[0].focus();
  const go = n => { cur = (n + btns.length) % btns.length; btns[cur].focus(); };
  menu.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.code === 'KeyJ') { e.preventDefault(); go(cur + 1); }
    else if (e.key === 'ArrowUp' || e.code === 'KeyK') { e.preventDefault(); go(cur - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(btns.length - 1); }
    else if (e.key === 'Tab') { e.preventDefault(); go(cur + (e.shiftKey ? -1 : 1)); }
    else if (e.code === 'KeyX') { e.preventDefault(); items[items.length - 1].run(); }
  });
}

// Send a tile to another workspace. Identity (id, cfg, size) and per-tile data (notes) are preserved;
// it takes the first free slot there, or lands below the visible rows when that workspace is full.
function moveTileToWs(id, toIdx) {
  const from = ws(), to = state.ws[toIdx];
  if (!to) return toast(S.wsNone(toIdx + 1));
  if (to === from) return;
  const i = from.items.findIndex(t => t.id === id);
  if (i < 0) return;
  const rec = tiles.get(id); if (rec && rec.api.commit) rec.api.commit();
  const item = from.items[i], old = { x: item.x, y: item.y }, next = nextFocusAfter(item);
  const pos = firstFree(to.items, item.w, item.h);
  const full = pos.y + item.h > ROWS;
  from.items.splice(i, 1);
  Object.assign(item, pos);
  to.items.push(item);
  const fromId = from.id, toId = to.id;
  pushUndo(() => {
    const src = findWs(fromId), dst = findWs(toId);
    if (!src || !dst) return;
    dst.items = dst.items.filter(t => t.id !== id);
    Object.assign(item, old); place(src.items, item); src.items.push(item);
    state.active = state.ws.indexOf(src); save(); renderAll(); setFocus(id);
  });
  focusId = next;
  save(); renderAll();
  const name = to.name || String(toIdx + 1);
  toast(full ? S.tileMovedFull(name) : S.tileMoved(name), S.undo, undo, 8000);
}

function nextFocusAfter(item) {
  const others = visible().filter(o => o.id !== item.id);
  if (!others.length) return null;
  return (neighbour(others, item, 'r') || neighbour(others, item, 'd') || neighbour(others, item, 'l') || neighbour(others, item, 'u') || others[0]).id;
}

function undo() {
  const fn = undoStack.pop();
  if (!fn) return toast(S.nothingToUndo);
  fn();
}

const refresh = type => { for (const r of tiles.values()) if (r.it.type === type && r.api.refresh) r.api.refresh(); };

/* ═════════════ workspaces + bar ═════════════ */
function switchWs(i) {
  if (i < 0 || i >= state.ws.length) return;
  state.active = i; focusId = null; save(); renderAll();
}
// Ready-made boards. On the very first run (or after a reset) the chosen ones replace the demo; later they are added.
const starterPreview = id => h('span', { class: 'wl-p', 'aria-hidden': 'true' }, W.STARTERS[id].map(([type, x, y, w, hh]) => { const b = h('i', { class: 't-' + type }); b.style.gridArea = `${y + 1} / ${x + 1} / span ${hh} / span ${w}`; return b; }));
function starterWs(id) {
  const linkGroups = tab => VEGA.state.defaults().groups.filter(g => g.tab === tab).map(g => ({ id: g.id, name: S.linkGroups[g.name] || g.name, links: g.links }));
  return { id: uid(), name: S.lang === 'de' ? S.wl.boards[id][0] : S.wl.boards[id][0].toLowerCase(), items: W.STARTERS[id].map(([type, x, y, w, hh, cfg = {}]) => { const { tab, ...rest } = cfg; return { id: uid(), type, x, y, w, h: hh, cfg: type === 'links' ? { ...rest, groups: linkGroups(tab) } : { ...rest } }; }) };
}
// The demo is written in English: give its boards and link groups names in the user's language.
function nameDemo() { state.ws.forEach((w, i) => { w.name = S.demo[i] || w.name; }); for (const g of state.groups) g.name = S.linkGroups[g.name] || g.name; }
const langSelect = () => mkSel(S.setLang, [['', S.langAuto(VEGA.langs[VEGA.browserLang])], ...Object.entries(VEGA.langs)], VEGA.langs[state.settings.lang] ? state.settings.lang : '');
function openStarters() {
  const L = S.wl, first = !!state.fresh, s = state.settings, on = new Set();
  const go = h('button', { class: 'btn main', type: 'button', disabled: true, onclick: () => {
    const ids = Object.keys(W.STARTERS).filter(id => on.has(id)); if (!ids.length) return;
    layer.onClose = null; closeLayer(); syncIn();                          // another tab may have got past the first run meanwhile
    const at = state.fresh ? 0 : state.ws.length, made = ids.map(starterWs);
    state.ws = state.fresh ? made : [...state.ws, ...made];
    delete state.fresh; switchWs(at); toast(L.done);
  } }, L.go(0));
  const cards = Object.keys(W.STARTERS).map(id => h('button', { class: 'wl-c', type: 'button', 'aria-pressed': 'false', onclick: e => {
    if (on.has(id)) on.delete(id); else on.add(id);
    e.currentTarget.setAttribute('aria-pressed', String(on.has(id))); go.disabled = !on.size; go.textContent = L.go(on.size);
  } }, starterPreview(id), h('b', { text: L.boards[id][0] }), h('small', { text: L.boards[id][1] })));
  const box = h('div', { class: 'wl' }, cards);
  const lang = langSelect(); lang.addEventListener('change', () => {       // nothing here is the user's yet, so the demo is simply made again in that language
    state = { ...VEGA.state.normalize(null), fresh: true }; state.settings.theme = s.theme; state.settings.lang = lang.value; flush(true); location.reload();
  });
  const themes = Object.keys(S.themes).map(id => h('button', { class: 'sw', type: 'button', 'data-theme': id, 'aria-pressed': String(id === s.theme), onclick: () => { s.theme = id; VEGA.applyTheme(id, s.accent); for (const b of themes) b.setAttribute('aria-pressed', String(b.dataset.theme === id)); save(); } },
    h('span', { class: 'sw-p' }, h('i', { class: 'a' }), h('i', { class: 'b' }), h('i', { class: 'c' }), h('b', { text: 'Aa' })), h('span', { class: 'sw-n', text: S.themes[id] })));
  openModal(first ? L.title : L.addTitle, [h('p', { class: 'wl-t', text: first ? L.text : L.addText }), box, first ? fld(S.setLang, lang) : null, first ? h('h3', { text: S.setTheme }) : null, first ? h('div', { class: 'swatches' }, themes) : null, first ? h('p', { class: 'note', text: L.foot }) : null].filter(Boolean),
    [h('button', { class: 'btn', type: 'button', onclick: closeLayer }, first ? L.demo : S.cancel), h('span', { class: 'gap' }), go]);
  layer.el.classList.add('wl-layer');
  layer.el.addEventListener('keydown', e => {                              // arrows go through the boards, and through the themes
    const list = [cards, themes].find(l => l.includes(e.target)), dir = DIRS[e.code]; if (!list || !dir || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); list[clamp(list.indexOf(e.target) + (dir === 'r' || dir === 'd' ? 1 : -1), 0, list.length - 1)].focus();
  });
  if (first) layer.onClose = () => { delete state.fresh; save(); };
  cards[0].focus();
}
function newWs() {
  state.ws.push({ id: uid(), name: S.wsDefaultName, items: [] });
  switchWs(state.ws.length - 1);
  toast(S.wsCreated);
}
// Rename in place, like a sheet tab: double-click (or F2 / the command bar) turns the tab's name into a text field.
function renameWs(i = state.active) {
  const btn = $('#wsbar').querySelector(`.wsb[data-ws="${i}"]`), w = state.ws[i];
  if (!btn || !w || btn.querySelector('input')) return;
  const inp = h('input', { class: 'wsi', value: w.name || '', maxlength: 20, 'aria-label': S.wsRenamePrompt, spellcheck: 'false', autocomplete: 'off' });
  let done = false;
  const finish = ok => {
    if (done) return; done = true;
    if (ok) { w.name = inp.value.trim().slice(0, 20); save(); }
    renderBar();
  };
  inp.addEventListener('keydown', e => {
    e.stopPropagation();                                   // typing must not trigger hotkeys
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); finish(true); }
    else if (e.code === 'Escape') { e.preventDefault(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', e => e.stopPropagation());
  inp.addEventListener('dblclick', e => e.stopPropagation());
  // an input inside a <button> cannot take focus in Firefox, so the whole tab is swapped for a plain box
  const box = h('div', { class: btn.className, 'data-ws': i }, btn.querySelector('b').cloneNode(true), inp);
  btn.replaceWith(box);
  inp.focus(); inp.select();
}
function delWs() {
  if (state.ws.length < 2) return toast(S.wsNeedOne);
  if (!confirm(S.wsDeleteConfirm(ws().name))) return;
  for (const it of ws().items) delete state.data[it.id];
  state.ws.splice(state.active, 1);
  state.active = clamp(state.active, 0, state.ws.length - 1);
  save(); renderAll();
}

const modeText = () => mode === 'resize' ? S.modeResize : inner !== null ? S.modeInside : editing ? S.modeEdit : '';

// Two clicks on a tab within 450 ms rename it. Timing is used instead of the dblclick event because switching
// workspace redraws the bar between the clicks, and Firefox then does not deliver dblclick.
let lastTab = { i: -1, t: 0 };
function tabClick(i) {
  const now = Date.now(), twice = lastTab.i === i && now - lastTab.t < 450;
  lastTab = twice ? { i: -1, t: 0 } : { i, t: now };
  if (twice) { if (state.active !== i) switchWs(i); renameWs(i); } else switchWs(i);
}

function renderBar() {
  const nav = $('#wsbar');
  nav.replaceChildren(
    ...state.ws.map((w, i) => h('button', { class: 'wsb' + (i === state.active ? ' on' : ''), onclick: () => tabClick(i), title: S.wsTitle(i + 1) + ' · ' + S.wsRenameHint, 'data-ws': i },
      h('b', { text: i + 1 }), w.name && w.name !== String(i + 1) ? h('span', { class: 'wsn', text: w.name }) : null)),
    h('button', { class: 'wsb', onclick: newWs, title: S.wsNewTitle, 'aria-label': S.wsNewTitle }, '+'));
  $('#mode').textContent = modeText();
  document.body.classList.toggle('resizing', mode === 'resize');
}

function toggleEdit() {
  editing = !editing; mode = 'normal';
  renderAll();
}
function setMode(m) { mode = m; renderBar(); }

/* ═════════════ toast ═════════════ */
let toastT = 0;
function toast(msg, label, fn, ms) {
  const t = $('#toast');
  t.replaceChildren(...[h('span', { text: msg }), label ? h('button', { onclick: () => { t.hidden = true; fn(); } }, label) : null].filter(Boolean));
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, ms || (label ? 6000 : 2600));
}

/* ═════════════ timer + one global ticker ═════════════ */
let bellMin = 0;
const timerLen = m => (m === 'focus' ? state.settings.focusMin : state.settings.breakMin) * 60;
const timerLeft = () => state.timer.running ? Math.max(0, Math.round((state.timer.endsAt - Date.now()) / 1000)) : state.timer.remaining;
const mmss = s => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
function timerToggle() {
  const t = state.timer;
  if (t.running) { t.remaining = timerLeft(); t.running = false; }
  else { t.endsAt = Date.now() + t.remaining * 1000; t.running = true; }
  save(); tickAll();
}
function timerReset() { const t = state.timer; t.running = false; t.remaining = timerLen(t.mode); save(); tickAll(); }
function timerSkip() { state.timer.mode = state.timer.mode === 'focus' ? 'break' : 'focus'; timerReset(); }
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, .28].forEach(d => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(.15, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + d + .22);
      o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + .24);
    });
  } catch { /* audio blocked until the first interaction */ }
}
function timerDone(m) { beep(); toast(m === 'focus' ? S.timerFocusDone : S.timerBreakDone); }
function tickAll() {
  const t = state.timer;
  if (t.running && Date.now() >= t.endsAt) {
    timerDone(t.mode);
    t.mode = t.mode === 'focus' ? 'break' : 'focus'; t.running = false; t.remaining = timerLen(t.mode); save();
  }
  const left = timerLeft();
  const label = t.mode === 'focus' ? S.timerFocus : S.timerBreak;
  document.title = t.running ? `${mmss(left)} ${label}` : S.pageTitle;
  $('#tinfo').textContent = t.running ? `${label} ${mmss(left)}` : '';
  for (const r of tiles.values()) r.api.tick && r.api.tick();
  ambientTick();
  const min = Math.floor(Date.now() / 60e3); if (min !== bellMin) { if (bellMin) syncBell(); bellMin = min; }      // some notifications wait for an hour or a day
}

/* ═════════════ widget settings: small form helpers shared by every configurable tile ═════════════ */
const W = VEGA.w;
const fld = (label, ctl) => h('label', { class: 'fr' }, h('span', { text: label }), ctl);
const mkSel = (label, opts, cur) => h('select', { class: 'fi', 'aria-label': label }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(cur) }, t)));
const mkChk = on => h('input', { type: 'checkbox', checked: on });
const mkText = (label, val, ph, max) => h('input', { class: 'fi', value: val || '', placeholder: ph || '', maxlength: max || 60, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
const chkRow = (label, ctl) => h('label', { class: 'fr chk' }, h('span', { text: label }), ctl);

function cfgModal(title, rows, done) {
  openModal(S.cf.configure(title), rows, [h('button', { class: 'btn', type: 'button', onclick: closeLayer }, S.cancel), h('button', { class: 'btn main', type: 'button', onclick: done }, S.cf.save)]);
  layer.el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches && e.target.matches('input:not([type=checkbox]):not([type=range])')) { e.preventDefault(); done(); } });
}

// Write the cleaned settings into the tile (empty values are removed, so defaults stay implicit) and redraw its title.
function applyCfg(it, ctx, next) {
  for (const k of Object.keys(next)) { if (next[k] === undefined || next[k] === '') delete it.cfg[k]; else it.cfg[k] = next[k]; }
  ctx.setTitle(it.cfg.name);
  save();
}

// A list the user can add rows to and remove rows from. makeRow(item) -> { el, read(), focus() }.
function listEditor(items, makeRow, blank, max) {
  const rows = [], box = h('div', { class: 'led' });
  const addBtn = h('button', { class: 'btn', type: 'button', onclick: () => add(blank(), true) }, '+ ' + S.cf.add);
  const sync = () => { addBtn.disabled = rows.length >= max; };
  const add = (item, focus) => {
    if (rows.length >= max) return false;
    const r = makeRow(item);
    const wrap = h('div', { class: 'led-r' }, r.el, h('button', { class: 'btn', type: 'button', title: S.cf.remove, 'aria-label': S.cf.remove, onclick: () => { rows.splice(rows.findIndex(x => x.r === r), 1); wrap.remove(); sync(); } }, '×'));
    rows.push({ r, wrap }); box.append(wrap); sync();
    if (focus && r.focus) r.focus();
    return true;
  };
  items.forEach(i => add(i));
  return { el: h('div', { class: 'led-w' }, box, addBtn), read: () => rows.map(x => x.r.read()), add };
}

/* ═════════════ modules ═════════════ */
const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); return e; };
const PAR = { left: 'xMin', center: 'xMid', right: 'xMax', top: 'YMin', middle: 'YMid', bottom: 'YMax' };

MODULES.clock.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'ck' });
  body.append(root);
  let c = W.clockCfg(it.cfg), paint = () => {};
  const put = (...n) => root.replaceChildren(...n.filter(Boolean));
  const build = () => {
    c = W.clockCfg(it.cfg);
    root.dataset.style = c.style; root.dataset.align = c.align; root.dataset.valign = c.valign; root.dataset.weight = c.weight;
    const d = c.date !== 'none' && c.style !== 'minimal' ? h('div', { class: 'ck-d' }) : null;
    const p = c.progress && c.style !== 'minimal' && c.style !== 'binary' ? h('div', { class: 'ck-p' }, h('i')) : null;
    const tail = n => { const pr = (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) / 86400; if (d) d.textContent = W.dateText(n, c.date, S.locale); if (p) { p.firstChild.style.width = (pr * 100).toFixed(2) + '%'; p.title = S.dayPassed(Math.round(pr * 100)); } };
    if (c.style === 'analog') {
      const svg = svgEl('svg', { viewBox: '-50 -50 100 100', class: 'ck-a', role: 'img', preserveAspectRatio: PAR[c.align] + PAR[c.valign] + ' meet' });
      svg.append(svgEl('circle', { r: 47, class: 'ck-face' }));
      for (let i = 0; i < 12; i++) svg.append(svgEl('line', { x1: 0, y1: -43, x2: 0, y2: i % 3 ? -40 : -37, class: i % 3 ? 'ck-tick' : 'ck-tick maj', transform: `rotate(${i * 30})` }));
      const hh = svgEl('line', { x1: 0, y1: 4, x2: 0, y2: -24, class: 'ck-hh' }), mh = svgEl('line', { x1: 0, y1: 5, x2: 0, y2: -36, class: 'ck-mh' }), sh = svgEl('line', { x1: 0, y1: 8, x2: 0, y2: -39, class: 'ck-sh' });
      svg.append(...[hh, mh, c.seconds ? sh : null, svgEl('circle', { r: 2.2, class: 'ck-pin' })].filter(Boolean));
      put(svg, d, p);
      paint = n => { const a = W.analogAngles(n); hh.setAttribute('transform', `rotate(${a.hour})`); mh.setAttribute('transform', `rotate(${a.minute})`); sh.setAttribute('transform', `rotate(${a.second})`); tail(n); };
    } else if (c.style === 'binary') {
      const cols = [];
      const mk = () => { const col = h('div', { class: 'ck-bc' }, [0, 1, 2, 3].map(() => h('i'))); cols.push(col); return col; };
      const groups = c.seconds ? 3 : 2;
      put(h('div', { class: 'ck-b', role: 'img' }, Array.from({ length: groups }, () => h('div', { class: 'ck-bg' }, mk(), mk()))), d);
      paint = n => {
        const pr = W.clockParts(n, false), digits = (pr.hh + pr.mm + (c.seconds ? pr.ss : '')).split('');
        W.bcd(digits).forEach((bits, i) => [...cols[i].children].forEach((dot, k) => dot.classList.toggle('on', !!bits[k])));
        root.firstChild.setAttribute('aria-label', `${pr.hh}:${pr.mm}${c.seconds ? ':' + pr.ss : ''}`);
        tail(n);
      };
    } else if (c.style === 'words') {
      const w = h('div', { class: 'ck-w' });
      put(w, d, p);
      paint = n => { w.textContent = W.timeWords(n.getHours(), n.getMinutes(), S.ck.say); tail(n); };
    } else if (c.style === 'stacked') {
      const hn = document.createTextNode(''), ap = c.hour12 ? h('small', { class: 'ck-ap' }) : null, a = h('div', { class: 'ck-h' }, hn, ap);
      const b = h('div', { class: 'ck-m' }), s = c.seconds ? h('small', { class: 'ck-s' }) : null;
      put(a, h('div', { class: 'ck-mr' }, b, s), d, p);
      paint = n => { const pr = W.clockParts(n, c.hour12); hn.nodeValue = pr.hh; if (ap) ap.textContent = pr.ampm; b.textContent = pr.mm; if (s) s.textContent = pr.ss; tail(n); };
    } else {                                           // standard, large, minimal
      const t = h('div', { class: 'ck-t' }), s = c.seconds ? h('small', { class: 'ck-s' }) : null, ap = c.hour12 ? h('small', { class: 'ck-ap' }) : null;
      const txt = document.createTextNode('');
      t.append(...[txt, ap, s].filter(Boolean));
      put(t, d, p);
      paint = n => { const pr = W.clockParts(n, c.hour12); txt.nodeValue = pr.hh + ':' + pr.mm; if (ap) ap.textContent = pr.ampm; if (s) s.textContent = pr.ss; tail(n); };
    }
    paint(new Date());
  };
  const configure = () => {
    const x = W.clockCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const style = mkSel(S.ck.style, W.CLOCK_STYLES.map(v => [v, S.ck.styles[v]]), x.style);
    const align = mkSel(S.cf.horizontal, W.ALIGN_H.map(v => [v, S.cf[v]]), x.align), valign = mkSel(S.cf.vertical, W.ALIGN_V.map(v => [v, S.cf[v]]), x.valign);
    const weight = mkSel(S.ck.weight, W.WEIGHTS.map(v => [v, S.ck.weights[v]]), x.weight), date = mkSel(S.ck.date, W.DATE_FORMATS.map(v => [v, S.ck.dates[v]]), x.date);
    const h12 = mkChk(x.hour12), sec = mkChk(x.seconds), prog = mkChk(x.progress);
    cfgModal(MODULES.clock.title, [fld(S.cf.name, name), fld(S.ck.style, style), fld(S.cf.horizontal, align), fld(S.cf.vertical, valign), fld(S.ck.weight, weight), fld(S.ck.date, date),
      chkRow(S.ck.hour12, h12), chkRow(S.ck.seconds, sec), chkRow(S.ck.progress, prog)], () => {
      applyCfg(it, ctx, { name: name.value.trim(), style: style.value, align: align.value, valign: valign.value, weight: weight.value, date: date.value, hour12: h12.checked, seconds: sec.checked, progress: prog.checked });
      build(); closeLayer();
    });
  };
  build();
  return { tick: () => paint(new Date()), refresh: build, configure };
};

const WX = c => c === 0 ? S.wx.clear : c === 1 ? S.wx.mostlyClear : c === 2 ? S.wx.partly : c === 3 ? S.wx.cloudy
  : c <= 48 ? S.wx.fog : c <= 57 ? S.wx.drizzle : c <= 67 ? S.wx.rain : c <= 77 ? S.wx.snow : c <= 82 ? S.wx.showers : c <= 86 ? S.wx.snowShowers : S.wx.storm;
const deg = v => Math.round(v).toString().replace('-', '−') + '°';

async function getWeather(force) {
  const s = state.settings;
  let c = null;
  try { c = JSON.parse(localStorage.getItem(WKEY)); } catch { /* ignore */ }
  if (c && c.lat === s.lat && c.lon === s.lon && Date.now() - c.ts < 15 * 60e3 && !force) return c;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lon}`
      + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&wind_speed_unit=ms'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4';
    const r = await fetch(u);
    if (!r.ok) throw new Error(r.status);
    c = { ts: Date.now(), lat: s.lat, lon: s.lon, j: await r.json() };
    try { localStorage.setItem(WKEY, JSON.stringify(c)); } catch { /* ignore */ }
    return c;
  } catch {
    return c && c.lat === s.lat && c.lon === s.lon ? { ...c, stale: true } : null;
  }
}

MODULES.weather.render = (body, ctx) => {
  const root = h('div', { class: 'wx', title: S.wxTitle });
  body.append(root);
  let dead = false;
  root.replaceChildren(h('div', { class: 'wx-n', text: '…' }));   // placeholder until data arrives
  const draw = c => {
    if (!c) { root.replaceChildren(h('div', { class: 'wx-c', text: S.wxNoData }), h('div', { class: 'wx-m', text: S.wxRetry })); return; }
    const j = c.j, cur = j.current;
    const dn = dtf({ weekday: 'short' });
    root.replaceChildren(
      h('div', { class: 'wx-n', text: deg(cur.temperature_2m) }),
      h('div', { class: 'wx-c', text: WX(cur.weather_code) }),
      h('div', { class: 'wx-m', text: S.wxFeels(deg(cur.apparent_temperature), Math.round(cur.wind_speed_10m)) }),
      h('div', { class: 'wx-fc' }, [1, 2, 3].map(i => h('div', {}, dn.format(new Date(j.daily.time[i])), h('b', { text: `${deg(j.daily.temperature_2m_min[i])} / ${deg(j.daily.temperature_2m_max[i])}` })))));
    ctx.setStatus(state.settings.place + (c.stale ? S.wxStale : ''));
  };
  const load = async force => { const c = await getWeather(force); if (!dead) draw(c); };
  try { const cached = JSON.parse(localStorage.getItem(WKEY)); if (cached && cached.j) draw(cached); } catch { /* ignore */ }
  load(false);
  root.addEventListener('click', () => load(true));
  const iv = setInterval(() => load(false), 15 * 60e3);
  return { destroy() { dead = true; clearInterval(iv); }, refresh: () => load(true), enter: () => { load(true); return false; } };
};

MODULES.timer.render = body => {
  const C = 2 * Math.PI * 46;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'tm-r');
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  bg.setAttribute('class', 'tm-bg'); bg.setAttribute('cx', 50); bg.setAttribute('cy', 50); bg.setAttribute('r', 46);
  const fgs = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  fgs.setAttribute('class', 'tm-fg'); fgs.setAttribute('cx', 50); fgs.setAttribute('cy', 50); fgs.setAttribute('r', 46);
  fgs.style.strokeDasharray = C;
  svg.append(bg, fgs);
  const time = h('div', { class: 'tm-t' }), lab = h('div', { class: 'tm-l' });
  const go = h('button', { class: 'btn main', onclick: timerToggle });
  const root = h('div', { class: 'tm' },
    svg, time, lab,
    h('div', { class: 'tm-b' }, go, h('button', { class: 'btn', onclick: timerReset, title: S.timerResetTitle }, S.timerReset), h('button', { class: 'btn', onclick: timerSkip, title: S.timerNextTitle }, S.timerNext)));
  body.append(root);
  const tick = () => {
    const t = state.timer, left = timerLeft(), len = timerLen(t.mode);
    time.textContent = mmss(left);
    fgs.style.strokeDashoffset = C * (1 - left / len);
    root.classList.toggle('break', t.mode === 'break');
    go.textContent = t.running ? S.timerPause : S.timerStart;
    lab.textContent = t.mode === 'focus' ? S.timerFocus : S.timerBreak;
  };
  tick();
  const btns = () => [...root.querySelectorAll('.tm-b .btn')].filter(b => b.offsetParent !== null);
  root.addEventListener('keydown', e => {            // left/right (or h/l) between the buttons
    const d = e.key === 'ArrowRight' || e.code === 'KeyL' ? 1 : e.key === 'ArrowLeft' || e.code === 'KeyH' ? -1 : 0;
    if (!d) return;
    const b = btns(), i = b.indexOf(document.activeElement);
    if (i >= 0) { e.preventDefault(); b[clamp(i + d, 0, b.length - 1)].focus(); }
  });
  return { tick, enter: () => { const b = btns(); if (!b.length) return false; b[0].focus(); } };
};

const today = () => W.dayKey(new Date());
const readTask = text => W.parseTask(text, today(), VEGA.words.task);
const dayName = d => {                                                // "today", "Fri", "3 Jan", "2 days late"
  const n = W.dueDays(d, new Date()), f = o => dtf(o).format(W.parseLocal(d, ''));
  return n < 0 ? S.tk.late(-n) : n < 2 ? S.gm.dueIn(n) : n < 7 ? f({ weekday: 'short' }) : f({ day: 'numeric', month: 'short', ...(d.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) });
};
const taskHint = p => [p.pri && S.tk[p.pri], ...p.tags.map(t => '#' + t), p.due && dayName(p.due)].filter(Boolean).join(' · ');
const tasksChanged = () => { save(); refresh('tasks'); refresh('board'); };
function addTask(text, tag, stateOf) {
  const p = readTask(text);
  if (!p.text) return;
  if (tag && !p.tags.some(t => t.toLowerCase() === tag.toLowerCase())) p.tags.push(tag);
  state.tasks.push({ ...W.newTask(p, uid()), ...(stateOf ? W.taskMove(stateOf, today()) : {}) });
  tasksChanged(); toast(S.taskAdded);
}
const moveTask = (t, to) => { Object.assign(t, W.taskMove(to, today())); tasksChanged(); };
// Deleting can always be undone: the tasks come back where they were.
function removeTasks(list, msg) {
  const was = list.map(t => [t, state.tasks.indexOf(t)]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]);
  if (!was.length) return;
  state.tasks = state.tasks.filter(t => !list.includes(t)); tasksChanged();
  pushUndo(() => { for (const [t, i] of was) if (!state.tasks.some(x => x.id === t.id)) state.tasks.splice(i, 0, t); tasksChanged(); });
  toast(msg, S.undo, undo, 8000);
}
const seg3 = (label, opts, cur, cls) => {
  const el = h('div', { class: 'seg3 ' + (cls || ''), role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === cur), onclick: e => { for (const b of el.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, t)));
  return { el, read: () => el.querySelector('[aria-pressed="true"]').dataset.v };
};
// One card for everything about a task, opened from the list, the board, the calendar and notifications.
function openTask(id, after) {
  const L = S.tk, t = state.tasks.find(x => x.id === id);
  if (!t) return toast(L.gone);
  const i = W.taskInfo(t), text = mkText(L.text, i.text, S.taskNew, 300), st = seg3(L.status, W.TASK_STATES.map(s => [s, L.states[s]]), i.state), pri = seg3(L.pri, ['low', '', 'high'].map(p => [p, L.pris[p]]), i.pri);
  const due = h('input', { class: 'fi', type: 'date', value: i.due, 'aria-label': L.due }), rel = h('span', { class: 'note' }), say = () => { rel.textContent = W.parseLocal(due.value, '') ? dayName(due.value) : ''; };
  due.addEventListener('input', say); say();
  const tags = mkText(L.tags, i.tags.join(', '), L.tagsPh, 200), known = [...new Set(state.tasks.flatMap(x => W.taskInfo(x).tags))].slice(0, 12);
  const readTags = () => [...new Set(tags.value.split(/[\s,]+/).map(W.taskTag).filter(Boolean))].slice(0, 8);
  const note = h('textarea', { class: 'fi gm-note', rows: 5, placeholder: L.notePh, 'aria-label': L.note }); note.value = i.note;
  const done = () => {
    const now = state.tasks.find(x => x.id === id); if (!now) { closeLayer(); return toast(L.gone); }       // deleted in another tab meanwhile
    const next = { text: text.value.trim() || i.text, pri: pri.read(), due: due.value, note: note.value.trim(), tags: readTags() };
    if (st.read() !== i.state) Object.assign(now, W.taskMove(st.read(), today()));
    for (const [k, v] of Object.entries(next)) if (v.length) now[k] = v; else delete now[k];
    tasksChanged(); closeLayer();
  };
  openModal(L.edit, [text, h('div', { class: 'tk-2' }, h('div', { class: 'gm-f' }, h('span', { text: L.status }), st.el), h('div', { class: 'gm-f' }, h('span', { text: L.pri }), pri.el)),
    fld(L.due, h('div', { class: 'row ctl' }, due, rel)), h('div', { class: 'chips' }, Object.entries({ today: today(), tomorrow: W.addDays(today(), 1), week: W.addDays(today(), 7), none: '' }).map(([k, d]) => h('button', { class: 'chip', type: 'button', onclick: () => { due.value = d; say(); } }, L.quick[k]))),
    fld(L.tags, tags), known.length ? h('div', { class: 'chips' }, known.map(k => h('button', { class: 'chip', type: 'button', onclick: () => { const l = readTags(); tags.value = (l.includes(k) ? l.filter(x => x !== k) : [...l, k]).join(', '); } }, '#' + k))) : null, note],
  [h('button', { class: 'btn', type: 'button', onclick: () => { closeLayer(); removeTasks([t], L.removed); } }, L.remove), h('span', { class: 'gap' }), h('button', { class: 'btn', type: 'button', onclick: closeLayer }, S.cancel), h('button', { class: 'btn main', type: 'button', onclick: done }, S.save)]);
  layer.el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && (e.target.tagName === 'INPUT' || ((e.ctrlKey || e.metaKey) && e.target === note))) { e.preventDefault(); done(); } });
  if (after) layer.onClose = after;
  text.focus(); text.setSelectionRange(text.value.length, text.value.length);
}
// Date, tags and the note mark under a task's text.
function taskMeta(i) {
  const n = i.due ? W.dueDays(i.due, new Date()) : null, kids = [i.due ? h('span', { class: 'tk-d' + (i.state === 'done' ? '' : n < 0 ? ' late' : n === 0 ? ' now' : ''), text: dayName(i.due) }) : null, ...i.tags.map(t => h('span', { class: 'tk-t', text: '#' + t })), i.note ? h('span', { class: 'tk-n', title: i.note.slice(0, 300), role: 'img', 'aria-label': S.tk.hasNote, text: '≡' }) : null].filter(Boolean);
  return kids.length ? h('span', { class: 'tk-m' }, kids) : null;
}
// An input that shows what it understood while you type.
function taskInput(label, onAdd) {
  const inp = h('input', { class: 'ti', placeholder: S.taskPlaceholder, autocomplete: 'off', spellcheck: 'false', 'aria-label': label }), hint = h('div', { class: 'tk-h', 'aria-live': 'polite', hidden: true });
  const say = () => { const p = inp.value.trim() ? taskHint(readTask(inp.value)) : ''; hint.textContent = p; hint.hidden = !p; };
  inp.addEventListener('input', say);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && inp.value.trim()) { const v = inp.value; inp.value = ''; say(); onAdd(v); inp.focus(); } });
  return { inp, hint };
}
function configureTasks(it, ctx, withSort) {
  const L = S.tk, c = W.tasksCfg(it.cfg), name = mkText(S.cf.name, c.name, S.cf.namePh, 40), tag = mkText(L.tag, c.tag, L.tagPh, 30), sort = mkSel(L.sort, W.TASK_SORTS.map(s => [s, L.sorts[s]]), c.sort);
  cfgModal(MODULES[it.type].title, [fld(S.cf.name, name), fld(L.tag, tag), h('div', { class: 'note', text: L.tagNote }), withSort ? fld(L.sort, sort) : null], () => {
    applyCfg(it, ctx, { name: name.value.trim(), tag: W.taskTag(tag.value), ...(withSort ? { sort: sort.value === 'smart' ? undefined : sort.value } : {}) });
    closeLayer(); refresh(it.type);
  });
}
const doneTasksEntry = list => list().some(t => t.done) ? [{ label: S.tk.clearDone, hint: '', run: () => { const d = list().filter(t => t.done); removeTasks(d, S.tk.cleared(d.length)); } }] : [];

MODULES.tasks.render = (body, ctx) => {
  const it = ctx.it, cfg = () => W.tasksCfg(it.cfg), mine = () => W.tagged(state.tasks, cfg().tag);
  const { inp, hint } = taskInput(S.taskNew, v => addTask(v, cfg().tag));
  const list = h('ul', { class: 'tl' });
  let held = null, shown = [], day = today();         // held: the row to put the keyboard back on after a redraw
  const rows = () => [...list.querySelectorAll('.cb')];
  const act = (t, fn) => { held = Math.max(0, shown.indexOf(t)); fn(); };
  const remove = t => act(t, () => removeTasks([t], S.tk.removed));
  const edit = t => openTask(t.id, () => { if (inner === it.id || list.isConnected) { enterTile(it.id); const r = rows(), k = shown.findIndex(x => x.id === t.id); if (k >= 0) r[k].focus(); } });
  const draw = () => {
    const at = held === null && list.contains(document.activeElement) ? shown[rows().findIndex(b => b.closest('li').contains(document.activeElement))] : null;
    shown = W.sortTasks(mine(), today(), cfg().sort);
    list.replaceChildren(...shown.map(t => {
      const i = W.taskInfo(t);
      return h('li', { class: [i.state, i.pri].filter(Boolean).join(' ') },
        h('button', { class: 'cb', title: S.taskDone, 'aria-pressed': String(!!t.done), 'aria-label': [S.taskDone + ': ' + i.text, i.pri && S.tk[i.pri], i.due && dayName(i.due)].filter(Boolean).join(', '), onclick: () => act(t, () => moveTask(t, t.done ? '' : 'done')) }),
        h('span', { class: 'tx', onclick: () => edit(t) }, h('span', { text: i.text }), taskMeta(i)),
        h('button', { class: 'tdel', title: S.taskDelete, 'aria-label': S.taskDeleteAria, tabindex: '-1', onclick: () => remove(t) }, '×'));
    }));
    if (!shown.length) list.append(h('li', { class: 'empty' }, S.tasksEmpty));
    const open = shown.filter(t => !t.done).length;
    ctx.setStatus([cfg().tag && '#' + cfg().tag, open ? S.tasksOpen(open) : ''].filter(Boolean).join(' · '));
    const r = rows(), i = held !== null ? Math.min(held, r.length - 1) : at ? shown.findIndex(t => t.id === at.id) : -1;
    if (held !== null && !r.length) inp.focus(); else if (i >= 0) r[i].focus();
    held = null;
  };
  inp.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { const r = rows(); if (r.length) { e.preventDefault(); r[0].focus(); } } });
  list.addEventListener('keydown', e => {              // inside the list: arrows or j/k, e edits, p priority, x or Delete removes, i goes back to typing
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const r = rows(), cur = r.findIndex(b => b.closest('li') === e.target.closest('li')), t = shown[cur];
    if (!t) return;
    if (e.key === 'ArrowDown' || e.code === 'KeyJ') { e.preventDefault(); r[Math.min(cur + 1, r.length - 1)].focus(); }
    else if (e.key === 'ArrowUp' || e.code === 'KeyK') { e.preventDefault(); if (cur === 0) inp.focus(); else r[cur - 1].focus(); }
    else if (e.code === 'KeyX' || e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(t); }
    else if (e.code === 'KeyE') { e.preventDefault(); edit(t); }
    else if (e.code === 'KeyP') { e.preventDefault(); const next = { '': 'high', high: 'low', low: '' }[W.taskInfo(t).pri]; if (next) t.pri = next; else delete t.pri; tasksChanged(); }
    else if (e.code === 'KeyI') { e.preventDefault(); inp.focus(); }
  });
  body.append(h('div', { class: 'ta' }, inp, hint, list));
  draw();
  return { refresh: draw, configure: () => configureTasks(it, ctx, true), extra: () => doneTasksEntry(mine), enter: () => { inp.focus(); }, tick: () => { if (today() !== day) { day = today(); draw(); } } };
};

/* ═════════════ task board: the same tasks in three columns ═════════════ */
MODULES.board.render = (body, ctx) => {
  const it = ctx.it, L = S.tk, cfg = () => W.tasksCfg(it.cfg), mine = () => W.tagged(state.tasks, cfg().tag), root = h('div', { class: 'bd' });
  body.append(root);
  let day = today(), cur = null, drag = null;                            // cur: id of the card the keyboard is on
  const cols = W.TASK_STATES.map(s => {
    const n = h('small'), list = h('div', { class: 'bd-l' }), { inp, hint } = taskInput(L.addTo(L.states[s]), v => addTask(v, cfg().tag, s));
    const el = h('section', { class: 'bd-c', 'data-s': s, 'aria-label': L.states[s] }, h('h3', {}, h('span', { text: L.states[s] }), n), s === 'done' ? null : [inp, hint], list);
    return { s, el, list, n, inp };
  });
  root.append(...cols.map(c => c.el));
  const cards = c => [...c.list.querySelectorAll('.bd-k')], find = id => state.tasks.find(t => t.id === id);
  const focus = e => { if (!e) return false; cur = e.dataset.id; for (const x of root.querySelectorAll('.bd-k')) x.tabIndex = x === e ? 0 : -1; e.focus(); if (e.scrollIntoView) e.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return true; };
  const byId = id => [...root.querySelectorAll('.bd-k')].find(e => e.dataset.id === id);
  const draw = () => {
    const had = root.contains(document.activeElement) && document.activeElement.classList.contains('bd-k'), all = mine();
    for (const c of cols) {
      const own = all.filter(t => W.taskInfo(t).state === c.s); if (c.s === 'done') own.sort((a, b) => (b.at || '') < (a.at || '') ? -1 : (b.at || '') > (a.at || '') ? 1 : 0);
      c.n.textContent = own.length || '';
      c.list.replaceChildren(...own.slice(0, 200).map(t => { const i = W.taskInfo(t); return h('div', { class: ['bd-k', i.pri].filter(Boolean).join(' '), role: 'button', tabindex: '-1', draggable: 'true', 'data-id': t.id, 'aria-label': [i.text, L.states[i.state], i.pri && L[i.pri], i.due && dayName(i.due)].filter(Boolean).join(', ') }, h('span', { text: i.text }), taskMeta(i)); }),
        ...(own.length ? [] : [h('p', { class: 'bd-0', text: L.boardEmpty })]));
    }
    const open = all.filter(t => !t.done).length; ctx.setStatus([cfg().tag && '#' + cfg().tag, open ? S.tasksOpen(open) : ''].filter(Boolean).join(' · '));
    const first = byId(cur) || root.querySelector('.bd-k'); if (first) first.tabIndex = 0;
    if (had) { if (first) focus(first); else cols[0].inp.focus(); }
  };
  const edit = id => openTask(id, () => { enterTile(it.id, id); });
  const place = (id, s, ref) => { const t = find(id); if (!t) return; if (W.taskInfo(t).state !== s) Object.assign(t, W.taskMove(s, today())); state.tasks = W.placeTask(state.tasks, id, ref); cur = id; tasksChanged(); };
  root.addEventListener('click', e => { const k = e.target.closest('.bd-k'); if (k) { cur = k.dataset.id; edit(cur); } });
  root.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === 'INPUT') { const c = cols.find(x => x.inp === e.target); if (e.key === 'ArrowDown' && focus(cards(c)[0])) e.preventDefault(); return; }
    const k = e.target.closest('.bd-k'); if (!k) return;
    const id = k.dataset.id, ci = cols.findIndex(c => c.el.contains(k)), c = cols[ci], list = cards(c), i = list.indexOf(k), dir = DIRS[e.code];
    if (dir) {
      e.preventDefault();
      if (dir === 'l' || dir === 'r') {
        const step = dir === 'r' ? 1 : -1;
        if (e.shiftKey) { const to = cols[ci + step]; if (to) { place(id, to.s, (cards(to)[0] || { dataset: {} }).dataset.id); focus(byId(id)); } return; }
        for (let n = ci + step; cols[n]; n += step) { const l = cards(cols[n]); if (l.length) { focus(l[Math.min(i, l.length - 1)]); return; } }
        return;
      }
      if (e.shiftKey) { const ref = dir === 'u' ? list[i - 1] : list[i + 2]; if (c.s !== 'done' && (dir === 'u' ? i > 0 : i < list.length - 1)) { place(id, c.s, ref && ref.dataset.id); focus(byId(id)); } return; }
      if (dir === 'u' && i === 0) { if (c.s !== 'done') c.inp.focus(); } else focus(list[i + (dir === 'd' ? 1 : -1)]);
    }
    else if (e.key === 'Enter' || e.code === 'KeyE') { e.preventDefault(); edit(id); }
    else if (e.code === 'Space') { e.preventDefault(); const to = W.TASK_STATES[(ci + 1) % 3]; place(id, to); focus(byId(id)); toast(L.moved(L.states[to])); }
    else if (e.key === 'Delete' || e.key === 'Backspace' || e.code === 'KeyX') { e.preventDefault(); const near = list[i + 1] || list[i - 1]; cur = near ? near.dataset.id : null; removeTasks([find(id)], L.removed); }
    else if (e.code === 'KeyI') { e.preventDefault(); (c.s === 'done' ? cols[0] : c).inp.focus(); }
  });
  // mouse: drag a card to a column, between two cards or to the end
  const line = h('i', { class: 'bd-i' });
  const drop = e => { const c = cols.find(x => x.el.contains(e.target)); if (!c) return null; const ref = cards(c).find(k => k.dataset.id !== drag && e.clientY < k.getBoundingClientRect().top + k.offsetHeight / 2); return { c, ref }; };
  root.addEventListener('dragstart', e => { const k = e.target.closest && e.target.closest('.bd-k'); if (!k) return; drag = k.dataset.id; k.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k.firstChild.textContent); });
  root.addEventListener('dragover', e => { const to = drag && drop(e); if (!to) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (to.ref) to.ref.before(line); else to.c.list.append(line); });
  root.addEventListener('drop', e => { const to = drag && drop(e); if (!to) return; e.preventDefault(); line.remove(); place(drag, to.c.s, to.ref && to.ref.dataset.id); });
  root.addEventListener('dragend', () => { drag = null; line.remove(); for (const k of root.querySelectorAll('.drag')) k.classList.remove('drag'); });
  draw();
  return { refresh: draw, configure: () => configureTasks(it, ctx, false), extra: () => doneTasksEntry(mine), tick: () => { if (today() !== day) { day = today(); draw(); } }, show: id => enterTile(it.id, id),
    enter: id => { inner = it.id; if (!focus(byId(id) || byId(cur) || root.querySelector('.bd-k'))) cols[0].inp.focus(); } };
};

/* ═════════════ GitHub: reviews, your pull requests, your issues ═════════════
   The token lives under its own key, outside the board's data: it is never exported, copied into a backup or shared between
   tiles' settings. The answer is cached once for all tiles and tabs. */
const GHKEY = 'hud.gh', GHTOKEN = 'hud.gh.token', GH_TTL = 5 * 60e3;
let ghBusy = null, ghFail = null;                                         // ghFail: { kind, until }; no request before `until` unless asked for
const ghGetToken = () => { try { return W.ghToken(localStorage.getItem(GHTOKEN)); } catch { return ''; } };
function ghSetToken(v) {
  try { localStorage.removeItem(GHKEY); if (v) localStorage.setItem(GHTOKEN, v); else localStorage.removeItem(GHTOKEN); } catch { /* storage blocked */ }
  ghFail = null;
}
async function askGitHub(token) {
  const fail = (kind, until) => Object.assign(new Error(kind), { kind, until });
  let r;
  try { r = await fetch(W.GH_API, { method: 'POST', credentials: 'omit', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: W.GH_QUERY }) }); } catch { throw fail('net', Date.now() + GH_TTL); }
  if (r.status === 401) throw fail('auth', Infinity);
  if (r.status === 403 || r.status === 429) { const s = +r.headers.get('retry-after') * 1e3, left = r.headers.get('x-ratelimit-remaining') === '0' ? +r.headers.get('x-ratelimit-reset') * 1e3 - Date.now() : 0; throw fail('limit', Date.now() + clamp(s || left || 0, 10 * 60e3, 60 * 60e3)); }
  const data = r.ok ? W.ghParse(await r.json().catch(() => null)) : null;
  if (!data) throw fail('net', Date.now() + GH_TTL);
  return { t: Date.now(), ...data, partial: data.partial || /^partial/.test(r.headers.get('x-github-sso') || '') };
}
function loadGitHub(force) {
  const token = ghGetToken(), c = VEGA.notices.github(), now = Date.now();
  if (!token || (!force && ((c && now - c.t < GH_TTL) || (ghFail && ghFail.until > now)))) return Promise.resolve();
  if (!ghBusy) ghBusy = askGitHub(token).then(d => { if (ghGetToken() !== token) return; ghFail = null; try { localStorage.setItem(GHKEY, JSON.stringify(d)); } catch { /* storage full */ } }, e => { if (ghGetToken() === token) ghFail = { kind: e.kind || 'net', until: e.until || now + GH_TTL }; })
    .then(() => { ghBusy = null; refresh('github'); syncBell(); });
  return ghBusy;
}
const GH_LOOK = { fail: ['✕', 'red'], changes: ['±', 'orange'], conflict: ['!', 'orange'], ready: ['✓', 'green'], review: ['●', 'blue'], running: ['◌', 'yellow'], passed: ['✓', 'fg'], open: ['○', 'fg'], draft: ['○', 'dim'] };

MODULES.github.render = (body, ctx) => {
  const it = ctx.it, L = S.gh, root = h('div', { class: 'gh' }), cfg = () => W.githubCfg(it.cfg);
  body.append(root);
  let sig = '', min = 0;
  const toTask = (k, p) => {
    if (state.tasks.some(t => !t.done && typeof t.note === 'string' && t.note.includes(p.url))) return toast(L.taskAlready);
    state.tasks.push({ ...W.newTask({ text: L.taskText[k](p.title), pri: '', due: '', tags: [] }, uid()), note: p.url }); tasksChanged(); toast(S.taskAdded);
  };
  const row = (k, p) => {
    const s = k === 'mine' ? W.ghState(p) : k === 'reviews' ? (p.ci === 'fail' ? 'fail' : 'review') : 'open', [sign, hue] = GH_LOOK[s], a = h('a', { class: 'gh-a', href: safeUrl(p.url), target: '_blank', rel: 'noopener noreferrer', 'data-k': k, 'data-id': p.id },
      h('i', { 'aria-hidden': 'true', text: sign }), h('span', { class: 'gh-x' }, h('b', { text: p.title }), h('small', { text: [k === 'mine' ? L.states[s] : k === 'reviews' && s === 'fail' ? L.states.fail : '', `${p.repo} #${p.n}`, k === 'reviews' && p.by ? L.by(p.by) : '', rssRelTime(p.at)].filter(Boolean).join(' · ') })));
    a.style.setProperty('--c', `var(--${hue})`);
    return h('div', { class: 'gh-w' }, a, h('button', { class: 'gh-t', type: 'button', tabindex: '-1', title: L.task, 'aria-label': `${L.task}: ${p.title}`, onclick: () => toTask(k, p) }, '+'));
  };
  const draw = () => {
    const had = document.activeElement && root.contains(document.activeElement) ? document.activeElement.dataset.id || '' : null, at = [...root.querySelectorAll('.gh-a')].indexOf(document.activeElement);
    const data = VEGA.notices.github(), token = ghGetToken(), err = ghFail && L.errors[ghFail.kind];
    sig = JSON.stringify([data, !!token, ghFail]); min = Math.floor(Date.now() / 6e4);
    if (!token || !data) {
      ctx.setStatus('');
      root.replaceChildren(h('div', { class: 'gh-0' }, h('p', { text: !token ? L.start : err || L.loading }), !token ? h('button', { class: 'btn main', type: 'button', onclick: configure }, L.connect) : err ? h('button', { class: 'btn', type: 'button', onclick: ghFail.kind === 'auth' ? configure : () => loadGitHub(true) }, ghFail.kind === 'auth' ? L.newToken : L.retry) : null));
      if (had !== null) { const b = root.querySelector('.btn'); if (b) b.focus(); }
      return;
    }
    const view = W.ghView(data, cfg()), count = k => { const v = view.find(x => x.k === k); return v ? v.items.length : 0; }, need = (view.find(x => x.k === 'mine') || { items: [] }).items.filter(p => ['fail', 'changes', 'conflict', 'ready'].includes(W.ghState(p))).length;
    ctx.setStatus(count('reviews') ? `${count('reviews')} ${L.short.reviews}` : need ? L.attention(need) : '');
    root.replaceChildren(...[
      err || data.partial ? h('div', { class: 'gh-e' }, h('span', { text: err || L.partial }), err ? h('button', { class: 'btn', type: 'button', onclick: ghFail.kind === 'auth' ? configure : () => loadGitHub(true) }, ghFail.kind === 'auth' ? L.newToken : L.retry) : null) : null,
      h('div', { class: 'gh-c' }, view.map(({ k, items, more }) => h('span', {}, h('b', { text: items.length + (more ? '+' : '') }), h('small', { text: k === 'issues' ? L.short.issues(items.length) : L.short[k] })))),
      h('div', { class: 'gh-l' }, view.map(({ k, items, more }) => h('section', {}, h('h3', {}, h('span', { text: L.parts[k] }), h('small', { text: items.length ? items.length + (more ? '+' : '') : '' })), items.length ? items.map(p => row(k, p)) : h('p', { text: L.none[k] }),
        more ? h('a', { class: 'gh-m', href: 'https://github.com/' + { reviews: 'pulls/review-requested', mine: 'pulls', issues: 'issues/assigned' }[k], target: '_blank', rel: 'noopener noreferrer' }, L.more) : null))),
    ].filter(Boolean));
    if (had !== null) { const as = [...root.querySelectorAll('.gh-a')], a = as.find(x => x.dataset.id === had) || as[Math.min(Math.max(at, 0), as.length - 1)]; if (a) a.focus(); }
  };
  const configure = () => {
    const c = cfg(), had = ghGetToken(), data = VEGA.notices.github(), name = mkText(S.cf.name, c.name, S.cf.namePh, 40), only = mkText(L.only, c.only.join(', '), L.onlyPh, 1000), parts = Object.fromEntries(W.GH_PARTS.map(k => [k, mkChk(c[k])])), err = h('div', { class: 'note', role: 'alert' });
    const token = h('input', { class: 'fi', type: 'password', placeholder: had ? L.tokenKept : L.tokenPh, 'aria-label': L.token, autocomplete: 'off', spellcheck: 'false' }), link = (u, t) => h('a', { class: 'btn', href: u, target: '_blank', rel: 'noopener noreferrer' }, t);
    cfgModal(MODULES.github.title, [fld(L.token, token), err,
      had ? h('div', { class: 'row' }, h('span', { class: 'note', text: L.connected(data && data.login) }), h('button', { class: 'btn', type: 'button', onclick: () => { ghSetToken(''); closeLayer(); refresh('github'); syncBell(); toast(L.disconnected); } }, L.disconnect)) : null,
      h('div', { class: 'row' }, h('span', { class: 'note', text: L.make }), link('https://github.com/settings/personal-access-tokens/new?name=VEGA&pull_requests=read&issues=read&statuses=read', L.fine), link('https://github.com/settings/tokens/new', L.classic)),
      h('div', { class: 'note', text: L.help }), h('div', { class: 'note', text: L.kept }), h('h3', { text: L.show }), ...W.GH_PARTS.map(k => chkRow(L.parts[k], parts[k])), fld(L.only, only), h('div', { class: 'note', text: L.onlyNote }), fld(S.cf.name, name)], () => {
      const v = token.value.trim(); if (v && !W.ghToken(v)) { err.textContent = L.badToken; token.focus(); return; }
      const list = W.githubCfg({ only: only.value }).only;
      applyCfg(it, ctx, { name: name.value.trim(), only: list.length ? list : undefined, ...Object.fromEntries(W.GH_PARTS.map(k => [k, parts[k].checked ? undefined : false])) });
      if (v) ghSetToken(v);
      closeLayer(); draw(); syncBell(); loadGitHub(!!v);
    });
  };
  root.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const as = [...root.querySelectorAll('.gh-a')], i = as.indexOf(e.target), dir = DIRS[e.code];
    if (e.code === 'KeyR') { e.preventDefault(); loadGitHub(true); }
    else if (i >= 0 && (dir === 'u' || dir === 'd')) { e.preventDefault(); as[clamp(i + (dir === 'd' ? 1 : -1), 0, as.length - 1)].focus(); }
    else if (i >= 0 && e.code === 'KeyT') { e.preventDefault(); as[i].nextElementSibling.click(); }
  });
  draw(); loadGitHub(false);
  const iv = setInterval(() => loadGitHub(false), 60e3);
  return { refresh: draw, configure, destroy: () => clearInterval(iv), links: () => { if (JSON.stringify([VEGA.notices.github(), !!ghGetToken(), ghFail]) !== sig) draw(); }, tick: () => { if (Math.floor(Date.now() / 6e4) !== min) draw(); },
    extra: () => ghGetToken() ? [{ label: L.refresh, hint: '', run: () => loadGitHub(true) }] : [],
    enter: () => { const a = root.querySelector('.gh-a, .btn'); if (!a) return false; a.focus(); if (document.activeElement !== a) return false; } };      // a tiny tile shows only the numbers
};

/* ═════════════ calendar: the month, what is coming, and the next event ═════════════ */
const CALKEY = 'hud.cal', CAL_TTL = 15 * 60e3;
const calCache = () => VEGA.notices.events();
async function fetchCalendar(url) {
  const r = await fetch(url, { credentials: 'omit' });
  if (!r.ok) throw new Error(r.status);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error('not a calendar');
  const d = new Date();                                                  // this month and the two after it: what the tile can show
  return { t: Date.now(), ...VEGA.ics.occurrences(text, new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 7 * 864e5, new Date(d.getFullYear(), d.getMonth() + 3, 8).getTime()) };
}
const clockText = ms => dtf({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
function openEvent(e, after) {
  const L = S.ca, long = ms => dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(ms)), last = e.all ? e.end - 1 : e.end, one = W.dayKey(new Date(e.start)) === W.dayKey(new Date(last));
  const when = e.all ? long(e.start) + (one ? ', ' + L.allDay : ' – ' + long(last)) : `${long(e.start)}, ${clockText(e.start)}${e.end > e.start ? ' – ' + (one ? '' : long(last) + ', ') + clockText(e.end) : ''}`;
  const link = (u, t, cls) => h('a', { class: 'btn ' + cls, href: safeUrl(u), target: '_blank', rel: 'noopener noreferrer' }, t);
  openModal(e.title || L.untitled, [h('p', { class: 'ca-w', text: when }), e.place ? h('p', { text: e.place }) : null, e.feed ? h('p', { class: 'note', text: e.feed }) : null, e.text ? h('p', { class: 'ca-x', text: e.text }) : null],
    [e.url ? link(e.url, L.open, '') : null, e.join ? link(e.join, L.join, 'main') : null, h('button', { class: 'btn', type: 'button', onclick: closeLayer }, S.close)]);
  if (after) layer.onClose = after;
  const f = layer.el.querySelector('.mf .main') || layer.el.querySelector('.mf .btn'); f.focus();
}

MODULES.calendar.render = (body, ctx) => {
  const it = ctx.it, id = it.id, L = S.ca, root = h('div', { class: 'ca' }), month = h('div', { class: 'ca-m' }), list = h('div', { class: 'ca-l' }), hero = h('div', { class: 'ca-n' }), bar = h('div', { class: 'ca-b' });
  body.append(root); root.append(month, h('div', { class: 'ca-r' }, hero, bar, list));
  let sel = today(), day = sel, shift = 0, sig = '', min = 0, busy = false, dead = false, access = true, failed = [];
  const tried = new Map();                                               // url -> when it last failed: a broken calendar is asked again after five minutes, not every minute
  const cfg = () => W.calendarCfg(it.cfg), monthOf = n => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + n, 1); };
  const things = () => { const c = cfg(); return { events: W.calEvents(c.feeds, calCache()), own: c.mine ? W.boardDates(state, new Date()) : [] }; };
  const back = key => () => { enterTile(id); const r = [...list.querySelectorAll('.ca-e')].find(x => x.dataset.id === key); if (r) r.focus(); };
  const openOwn = o => o.kind === 'task' ? openTask(o.ref, back(o.id)) : goTo(`tile:${o.tile}:${o.key || ''}`);
  const row = (e, d, now) => {
    const own = !!e.kind, on = !own && !e.all && e.start <= now && e.end > now, past = !own && !e.all && e.end <= now, a = own || e.all ? 0 : W.dayKey(new Date(e.start)) === d;
    const time = own ? e.time || L.kinds[e.kind] : e.all ? L.allDay : a ? clockText(e.start) : L.until(clockText(e.end));
    const b = h('button', { class: 'ca-e' + (on ? ' on' : past ? ' past' : ''), type: 'button', 'data-id': e.id, onclick: () => own ? openOwn(e) : openEvent(e, back(e.id)) }, h('span', { class: 'ca-t', text: time }), h('span', { class: 'ca-i' }, h('b', { text: e.title || L.untitled }), !own && (e.place || on) ? h('small', { text: [on && L.until(clockText(e.end)), e.place].filter(Boolean).join(' · ') }) : null));
    b.style.setProperty('--c', `var(--${e.hue})`);
    return b;
  };
  const title = d => { const n = W.dueDays(d, new Date()), t = dtf({ weekday: 'long', day: 'numeric', month: 'long' }).format(W.parseLocal(d, '')); return n === 0 ? [L.today, t] : n === 1 ? [L.tomorrow, t] : [t, '']; };
  const drawMonth = ({ events, own }) => {
    const first = monthOf(shift), grid = W.monthGrid(first.getFullYear(), first.getMonth()), m = first.getMonth();
    const nav = (n, t, s) => h('button', { type: 'button', class: 'ca-g', tabindex: '-1', disabled: shift + n < 0 || shift + n > 2, title: t, 'aria-label': t, onclick: () => go(W.dayKey(n < 0 && shift + n === 0 ? new Date() : monthOf(shift + n))) }, s);
    month.replaceChildren(h('div', { class: 'ca-h' }, h('b', { text: dtf({ month: 'long', year: 'numeric' }).format(first) }), nav(-1, L.prev, '‹'), nav(1, L.nextMonth, '›')),
      h('div', { class: 'ca-d', role: 'group', 'aria-label': L.feeds }, S.hb.stat.weekdays.map(w => h('small', { text: w.slice(0, 2), 'aria-hidden': 'true' })), grid.map(d => {
        const all = W.dayAgenda(d, events, own), hues = [...new Set(all.map(e => e.hue))].slice(0, 3);
        const b = h('button', { type: 'button', 'data-d': d, class: [+d.slice(5, 7) - 1 !== m && 'out', d === day && 'now', d === sel && 'sel'].filter(Boolean).join(' '), tabindex: d === sel ? '0' : '-1', 'aria-pressed': String(d === sel), 'aria-label': title(d).filter(Boolean).join(', ') + (all.length ? ', ' + L.count(all.length) : ''), onclick: () => go(d) }, String(+d.slice(8)),
          h('span', {}, hues.map(c => { const i = h('i'); i.style.background = `var(--${c})`; return i; })));
        return b;
      })));
  };
  const drawHero = events => {
    const now = Date.now(), timed = events.filter(e => !e.all && e.end > now), on = timed.filter(e => e.start <= now).pop(), next = timed.find(e => e.start > now), soon = next && next.start - now < 864e5 ? next : null;
    const e = soon && (!on || soon.start - now < 15 * 6e4) ? soon : on;
    ctx.setStatus(e ? e === on ? L.now : L.inMin(Math.ceil((e.start - now) / 6e4)) : '');
    hero.hidden = !e; if (!e) return hero.replaceChildren();
    hero.style.setProperty('--c', `var(--${e.hue})`);
    hero.replaceChildren(...[h('div', {}, h('small', { text: e === on ? `${L.now}, ${L.until(clockText(e.end))}` : `${L.next} · ${clockText(e.start)} · ${L.inMin(Math.ceil((e.start - now) / 6e4))}` }), h('b', { text: e.title || L.untitled })), e.join ? h('a', { class: 'btn main', href: safeUrl(e.join), target: '_blank', rel: 'noopener noreferrer' }, L.join) : null].filter(Boolean));
  };
  const drawBar = () => {
    const btn = (t, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, t);
    bar.replaceChildren(...(!access ? [h('span', { text: L.needAccess }), btn(L.allow, async () => { if (await ensureOrigin(origins(cfg().feeds))) load(true); else toast(L.denied); })] : failed.length ? [h('span', { text: L.failed(failed.join(', ')) }), btn(L.retry, () => load(true))] : []));
    bar.hidden = !bar.firstChild;
  };
  const draw = () => {
    const c = cfg(), t = things(), now = Date.now(), a = document.activeElement, held = root.contains(a) ? a.dataset : null;
    root.classList.toggle('no-m', !c.month);
    drawMonth(t); drawHero(t.events); drawBar();
    const days = Array.from({ length: c.days }, (_, i) => W.addDays(sel, i)), groups = days.map(d => [d, W.dayAgenda(d, t.events, t.own)]).filter(([d, l]) => l.length || d === sel);
    const empty = groups.length === 1 && !groups[0][1].length;
    list.replaceChildren(...groups.map(([d, l]) => { const [x, y] = title(d); return h('section', {}, h('h3', {}, h('span', { text: x }), y ? h('small', { text: y }) : null), l.length ? l.map(e => row(e, d, now)) : h('p', { class: 'ca-0', text: empty ? L.freeDays(c.days) : L.free })); }),
      ...(empty && !c.feeds.length ? [h('div', { class: 'ca-s' }, h('p', { text: L.start }), h('button', { class: 'btn', type: 'button', onclick: configure }, L.connect))] : []));
    if (held) { const f = held.d ? month.querySelector(`[data-d="${sel}"]`) : held.id ? [...list.querySelectorAll('.ca-e')].find(e => e.dataset.id === held.id) : null; if (f) f.focus(); }
    sig = JSON.stringify(t); min = Math.floor(now / 6e4);
  };
  // choose a day; the month follows it, as far as there is data
  const go = d => {
    const n = (+d.slice(0, 4) - new Date().getFullYear()) * 12 + +d.slice(5, 7) - 1 - new Date().getMonth();
    if (n < 0 || n > 2) return;
    shift = n; sel = d; draw(); const b = month.querySelector(`[data-d="${d}"]`); if (b && document.activeElement !== document.body) b.focus();
  };
  const origins = feeds => [...new Set(feeds.map(f => feedOrigin(f.url)).filter(Boolean))];
  async function load(force) {
    const feeds = cfg().feeds; if (busy || dead || !feeds.length) return;
    access = await hasOrigin(origins(feeds)); if (dead) return;
    if (!access) return drawBar();
    const old = calCache(), due = feeds.filter(f => force || !(Date.now() - tried.get(f.url) < CAL_TTL / 3) && ( !old[f.url] || Date.now() - old[f.url].t > CAL_TTL || W.dayKey(new Date(old[f.url].t)).slice(0, 7) !== today().slice(0, 7)));
    if (!due.length) return drawBar();
    busy = true;
    const got = await Promise.all(due.map(f => fetchCalendar(f.url).then(r => [f, r], () => [f, null])));
    busy = false; if (dead) return;
    for (const [f, r] of got) if (r) tried.delete(f.url); else tried.set(f.url, Date.now());
    failed = cfg().feeds.filter(f => tried.has(f.url)).map(f => f.name || host(f.url));
    const used = new Set(state.ws.flatMap(w => w.items).filter(i => i.type === 'calendar').flatMap(i => W.calendarCfg(i.cfg).feeds.map(f => f.url))), next = Object.fromEntries(Object.entries({ ...calCache(), ...Object.fromEntries(got.filter(x => x[1]).map(([f, r]) => [f.url, r])) }).filter(([u]) => used.has(u)));
    try { localStorage.setItem(CALKEY, JSON.stringify(next)); } catch { /* storage full: keep showing the previous copy */ }
    draw(); syncBell();
  }
  const configure = () => {
    const c = cfg(), name = mkText(S.cf.name, c.name, S.cf.namePh, 40), days = h('input', { class: 'fi', type: 'number', min: 1, max: 31, value: c.days, 'aria-label': L.days }), mine = mkChk(c.mine), mon = mkChk(c.month), err = h('div', { class: 'note', role: 'alert' });
    const ed = listEditor(c.feeds, f => { const n = mkText(L.feedName, f.name, L.feedName, 60), u = mkText(L.feedUrl, f.url, L.feedUrlPh, 1000), hue = huePicker(f.color); return { el: h('div', { class: 'led-f' }, n, u, hue.el), read: () => ({ id: f.id, name: n.value.trim(), url: u.value.trim(), color: hue.read() }), focus: () => u.focus() }; },
      () => ({ id: uid(), name: '', url: '', color: W.HUES[(6 + ed.read().length * 3) % 8] }), W.CAL_FEEDS_MAX);
    cfgModal(MODULES.calendar.title, [fld(S.cf.name, name), h('h3', { text: L.feeds }), h('div', { class: 'note', text: L.how }), ed.el, err, h('div', { class: 'note', text: L.secret }), fld(L.days, days), chkRow(L.mine, mine), chkRow(L.month, mon)], async () => {
      const feeds = ed.read().filter(f => f.name || f.url);
      if (feeds.some(f => !W.calUrl(f.url))) { err.textContent = L.badUrl; return; }
      const clean = W.calendarCfg({ feeds }).feeds, ask = clean.length ? ensureOrigin(origins(clean)) : Promise.resolve(true);      // asked right away, while this is still the user's click
      applyCfg(it, ctx, { name: name.value.trim(), feeds: clean.length ? clean : undefined, days: +days.value === 7 ? undefined : clamp(parseInt(days.value, 10) || 7, 1, 31), mine: mine.checked ? undefined : false, month: mon.checked ? undefined : false });
      closeLayer(); failed = []; draw();
      if (!await ask) toast(L.denied);
      load(true);
    });
    if (!c.feeds.length) ed.add({ id: uid(), name: '', url: '', color: W.HUES[6] }, true);
  };
  root.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dir = DIRS[e.code], d = e.target.dataset.d, rows = [...list.querySelectorAll('.ca-e')], i = rows.indexOf(e.target);
    if (e.code === 'KeyT') { e.preventDefault(); go(today()); }
    else if (d && dir) { e.preventDefault(); go(W.addDays(d, { l: -1, r: 1, u: -7, d: 7 }[dir])); }
    else if (d && (e.code === 'PageUp' || e.code === 'PageDown')) { e.preventDefault(); const n = shift + (e.code === 'PageDown' ? 1 : -1); if (n >= 0) go(n ? W.dayKey(monthOf(n)) : today()); }
    else if (d && e.key === 'Enter') { if (rows.length) { e.preventDefault(); rows[0].focus(); } }
    else if (i >= 0 && (dir === 'u' || dir === 'd')) { e.preventDefault(); const r = rows[i + (dir === 'd' ? 1 : -1)]; if (r) r.focus(); }
    else if (i >= 0 && dir === 'l') { const b = month.querySelector('.sel'); if (b) { e.preventDefault(); b.focus(); } }
  });
  draw(); load(false);
  const iv = setInterval(() => load(false), 60e3);
  return {
    refresh: draw, configure, links: () => { if (JSON.stringify(things()) !== sig) draw(); }, destroy: () => { dead = true; clearInterval(iv); },
    extra: () => cfg().feeds.length ? [{ label: L.refresh, hint: '', run: () => load(true) }] : [],
    tick: () => { if (today() !== day) { if (sel === day) { sel = today(); shift = 0; } day = today(); draw(); } else if (Math.floor(Date.now() / 6e4) !== min) draw(); },
    enter: () => { inner = id; const b = month.querySelector('.sel'); if (b) b.focus(); if (!b || document.activeElement !== b) { const r = list.querySelector('.ca-e') || list.querySelector('.btn'); if (!r) { inner = null; return false; } r.focus(); } },
  };
};

MODULES.notes.render = (body, ctx) => {
  const id = ctx.it.id;
  const ta = h('textarea', { class: 'nt', placeholder: S.notesPlaceholder, spellcheck: 'false', 'aria-label': S.notesLabel });
  ta.value = (state.data[id] && state.data[id].text) || '';
  let t = 0, dirty = false;
  // Writes pending text immediately; never resurrects data for a tile that no longer exists.
  const commitNow = () => {
    clearTimeout(t);
    if (!dirty) return;
    dirty = false;
    if (state.ws.some(w => w.items.some(i => i.id === id))) { state.data[id] = { text: ta.value }; save(); }
  };
  ta.addEventListener('input', () => { dirty = true; clearTimeout(t); t = setTimeout(commitNow, 250); });
  body.append(ta);
  return { commit: commitNow, destroy: commitNow, enter: () => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } };
};

const gkey = g => (g.tab || '') + '/' + g.name;           // only used to resolve a pre-0.7 tile's old reference
const ownsLinkGroups = g => Array.isArray(g) && g.every(x => x && typeof x === 'object' && !Array.isArray(x));   // the new, owned shape (incl. "owns zero groups")

// Pre-0.7 tiles referenced a shared, board-wide `state.groups` pool, by a tab name or by a list of "tab/name" keys.
// A read-only resolve of that old selection (used by the command bar before a tile has even rendered once) and the
// one-time, additive migration into the tile's own `cfg.groups` (used when it does render) both start here.
function resolveOldLinkGroups(cfg) {
  const refs = Array.isArray(cfg.groups) ? cfg.groups.filter(x => typeof x === 'string') : null;
  return state.groups.filter(sg => refs ? refs.includes(gkey(sg)) : (!cfg.tab || sg.tab === cfg.tab));
}
// Since 0.7.0 every Links tile owns its groups outright (`cfg.groups`, full `{id, name, links}` objects) so two
// tiles can be edited independently. This copies a tile's old selection into its own `cfg.groups` the first time
// it renders after the update, then drops the now-meaningless `cfg.tab` — a one-time, additive migration; `state.
// groups` itself is left untouched (still round-trips through export/import) in case anything else still expects it.
function migrateLinksCfg(it) {
  if (ownsLinkGroups(it.cfg.groups)) return;
  const selected = resolveOldLinkGroups(it.cfg);
  // ids come from the source group, not at random: two tabs migrating at once must agree, or merging them doubles every group
  it.cfg.groups = selected.map(sg => ({ id: 'g' + sg.id, name: sg.name, links: sg.links.map(l => ({ ...l })) }));
  delete it.cfg.tab;
  save();
}

MODULES.links.render = (body, ctx) => {
  const it = ctx.it;
  migrateLinksCfg(it);
  const draw = () => {
    const c = W.linksCfg(it.cfg);
    const groups = c.groups || [];
    const mark = l => {
      if (c.icons === 'none') return null;
      const col = dotColor(l);
      const i = c.icons === 'letter' ? h('i', { class: 'lt', text: (String(l.name).trim()[0] || '?').toUpperCase() }) : h('i');
      if (col) i.style.setProperty('--c', col);
      return i;
    };
    const lg = h('div', { class: 'lg', 'data-layout': c.layout, 'data-size': c.size, 'data-align': c.align, 'data-icons': c.icons }, groups.map(g => h('div', { class: 'lgg' },
      c.headers ? h('div', { class: 'lgh', text: g.name }) : null,
      g.links.map(l => h('a', { class: 'lk', href: safeUrl(l.url), target: c.newTab ? '_blank' : null, rel: c.newTab ? 'noopener noreferrer' : null }, mark(l), l.name)))));
    if (c.cols) lg.style.gridTemplateColumns = `repeat(${c.cols}, minmax(0, 1fr))`;
    if (c.color) lg.style.setProperty('--lgh', `var(--${c.color})`);
    body.replaceChildren(groups.length ? lg : h('div', { class: 'empty' }, S.linksEmpty));
  };
  draw();
  body.addEventListener('keydown', e => {              // arrows or h/j/k/l: nearest link in that direction
    const dir = DIRS[e.code]; if (!dir || e.ctrlKey || e.altKey || e.metaKey) return;
    const links = [...body.querySelectorAll('a.lk')], cur = links.indexOf(document.activeElement);
    if (cur < 0) return;
    e.preventDefault();
    const box = a => { const r = a.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, a }; };
    const items = links.map(box), n = neighbour(items, items[cur], dir);
    if (n) { n.a.focus(); n.a.scrollIntoView({ block: 'nearest' }); }
  });

  // Groups and their links are edited in place here — an own list editor nested inside another, no JSON involved.
  const configure = () => {
    const x = W.linksCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const layout = mkSel(S.lc.layout, W.LINK_LAYOUTS.map(v => [v, S.lc.layouts[v]]), x.layout);
    const cols = mkSel(S.lc.cols, [[0, S.lc.colsAuto], [1, '1'], [2, '2'], [3, '3'], [4, '4']], x.cols);
    const align = mkSel(S.cf.horizontal, W.ALIGN_H.map(v => [v, S.cf[v]]), x.align);
    const icons = mkSel(S.lc.icons, W.LINK_ICONS.map(v => [v, S.lc.iconsOpt[v]]), x.icons);
    const size = mkSel(S.lc.size, W.LINK_SIZES.map(v => [v, S.lc.sizes[v]]), x.size);
    const color = mkSel(S.lc.color, W.LINK_COLORS.map(v => [v, v ? S.lc.colors[v] : S.lc.colorAuto]), x.color);
    const headers = mkChk(x.headers), newTab = mkChk(x.newTab);
    const groupsEd = listEditor(x.groups || [], g => {
      const gname = mkText(S.lc.groupName, g.name, S.lc.groupName, 40);
      const linksEd = listEditor(g.links, l => {
        const lname = mkText(S.lc.linkName, l.name, S.lc.linkName, 60);
        const url = h('input', { class: 'fi', type: 'url', value: l.url || '', placeholder: S.lc.linkUrl, 'aria-label': S.lc.linkUrl });
        const lcolor = mkSel(S.lc.linkColor, W.LINK_COLORS.map(v => [v, v ? S.lc.colors[v] : S.lc.colorAuto]), l.color || '');
        return { el: h('div', { class: 'led-f lk-f' }, lname, url, lcolor), read: () => ({ name: lname.value.trim(), url: url.value.trim(), color: lcolor.value }), focus: () => lname.focus() };
      }, () => ({ name: '', url: '', color: '' }), W.LINKS_PER_GROUP_MAX);
      return {
        el: h('div', { class: 'lkg-ed' }, gname, linksEd.el),
        read: () => ({ id: g.id, name: gname.value.trim(), links: linksEd.read() }),
        focus: () => gname.focus(),
      };
    }, () => ({ id: W.newGroupId(), name: '', links: [] }), W.LINKS_GROUPS_MAX);
    // Copy a group (with its links) in from another links tile, anywhere in any workspace — handy for a second
    // tile that wants one of the same groups without retyping every link by hand. Only groups this tile does not
    // already have (matched by name) are offered, and each one is removed from the list once imported so it
    // cannot be added twice by accident; the list itself is a snapshot taken when Configure opened, same as
    // every other field here, so it does not chase edits you make to other tiles while this modal is open.
    const existingGroupNames = new Set((x.groups || []).map(g => g.name));
    const importCandidates = [];
    state.ws.forEach((w, wi) => {
      w.items.forEach(t => {
        if (t.type !== 'links' || t.id === it.id) return;
        for (const g of W.linksCfg(t.cfg).groups || []) {
          if (existingGroupNames.has(g.name)) continue;
          const tileLabel = (t.cfg && t.cfg.name) || S.mod.links;
          const label = (wi === state.active ? '' : (w.name || String(wi + 1)) + ' · ') + tileLabel + ' — ' + g.name;
          importCandidates.push({ label, group: g });
        }
      });
    });
    const importSel = importCandidates.length ? mkSel(S.lc.importGroup, importCandidates.map((c, i) => [i, c.label]), 0) : null;
    const importRow = importCandidates.length ? h('div', { class: 'fr' }, h('span', { text: S.lc.importGroup }), h('div', { class: 'row ctl' }, importSel,
      h('button', { class: 'btn', type: 'button', onclick: () => {
        const c = importCandidates[+importSel.value]; if (!c) return;
        if (!groupsEd.add({ id: W.newGroupId(), name: c.group.name, links: c.group.links.map(l => ({ ...l })) }, true)) return;
        importSel.querySelector(`option[value="${importSel.value}"]`).remove();
        if (!importSel.options.length) importRow.remove();
      } }, S.lc.importBtn))) : null;
    cfgModal(MODULES.links.title, [fld(S.cf.name, name), h('h3', { text: S.lc.groups }), h('div', { class: 'lkg-groups' }, groupsEd.el), importRow,
      h('h3', { text: S.lc.layout }), fld(S.lc.layout, layout), fld(S.lc.cols, cols), fld(S.cf.horizontal, align), fld(S.lc.icons, icons), fld(S.lc.size, size), fld(S.lc.color, color),
      chkRow(S.lc.headers, headers), chkRow(S.lc.newTab, newTab)], () => {
      applyCfg(it, ctx, { name: name.value.trim(), groups: groupsEd.read(), layout: layout.value, cols: +cols.value || undefined, align: align.value, icons: icons.value, size: size.value, color: color.value, headers: headers.checked, newTab: newTab.checked });
      draw(); closeLayer();
    });
  };
  return { refresh: draw, configure, enter: () => { const a = body.querySelector('a.lk'); if (!a) return false; a.focus(); } };
};

/* ═════════════ world clocks ═════════════ */
MODULES.worldclock.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'wc' });
  body.append(root);
  let c = W.worldCfg(it.cfg), cells = [];
  const fmt = (z, now) => {
    const t = W.zoneNow(z.tz, now), pr = W.clockParts(new Date(2000, 0, 1, t.hour, t.minute, t.second), c.hour12);
    return { t, text: pr.hh + ':' + pr.mm + (c.seconds ? ':' + pr.ss : '') + (pr.ampm ? ' ' + pr.ampm : '') };
  };
  const sub = t => [c.offsets ? W.diffText(t.diffMin, S.units) : '', t.dayDiff ? (t.dayDiff > 0 ? S.wc.tomorrow : S.wc.yesterday) : ''].filter(Boolean).join(' · ');
  const draw = () => {
    c = W.worldCfg(it.cfg);
    const localTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
    const zs = [...(c.local ? [{ tz: localTz, label: S.wc.yourTime, here: true }] : []), ...c.zones];
    if (!zs.length) { cells = []; root.replaceChildren(h('div', { class: 'empty', text: S.wc.empty })); return; }
    cells = zs.map(z => ({ z, name: h('span', { class: 'wc-n', text: z.label || W.zoneLabel(z.tz) }), time: h('b', { class: 'wc-t' }), sub: h('span', { class: 'wc-s' }) }));
    root.replaceChildren(...cells.map(x => h('div', { class: 'wc-r' + (x.z.here ? ' here' : '') }, x.name, x.time, x.sub)));
    tick();
  };
  const tick = () => {
    const now = new Date();
    for (const x of cells) { const r = fmt(x.z, now); x.time.textContent = r.text; x.sub.textContent = x.z.here ? '' : sub(r.t); }
  };
  const configure = () => {
    const x = W.worldCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const list = h('datalist', { id: 'wc-zones' }, W.COMMON_ZONES.filter(W.validZone).map(z => h('option', { value: z })));
    const ed = listEditor(x.zones, z => {
      const tz = h('input', { class: 'fi', value: z.tz, list: 'wc-zones', placeholder: S.wc.zonePh, 'aria-label': S.wc.zones, autocomplete: 'off', spellcheck: 'false' });
      const label = mkText(S.wc.labelPh, z.label, S.wc.labelPh, 24);
      return { el: h('div', { class: 'led-f' }, tz, label), read: () => ({ tz: tz.value.trim(), label: label.value.trim() }), focus: () => tz.focus() };
    }, () => ({ tz: '', label: '' }), 8);
    const loc = mkChk(x.local), off = mkChk(x.offsets), h12 = mkChk(x.hour12), sec = mkChk(x.seconds);
    cfgModal(MODULES.worldclock.title, [fld(S.cf.name, name), h('h3', { text: S.wc.zones }), ed.el, list,
      chkRow(S.wc.local, loc), chkRow(S.wc.offsets, off), chkRow(S.wc.hour12, h12), chkRow(S.wc.seconds, sec)], () => {
      const zones = ed.read().filter(z => z.tz);
      const bad = zones.find(z => !W.validZone(z.tz));
      if (bad) return toast(S.wc.badZone(bad.tz));
      applyCfg(it, ctx, { name: name.value.trim(), zones, local: loc.checked, offsets: off.checked, hour12: h12.checked, seconds: sec.checked });
      draw(); closeLayer();
    });
  };
  draw();
  return { tick, refresh: draw, configure };
};

/* ═════════════ countdown ═════════════ */
MODULES.countdown.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'cd' });
  body.append(root);
  let c = W.countdownCfg(it.cfg), last = '';
  const parts = r => {
    if (r.today) return { big: S.cd.today[0].toUpperCase() + S.cd.today.slice(1), unit: '' };
    if (r.past) return r.timed ? { big: S.cd.passedTimed, unit: '' } : r.absDays === 1 ? { big: S.cd.yesterday, unit: '' } : { big: String(r.absDays), unit: S.cd.daysAgo(r.absDays) };
    if (c.detail === 'full') return { big: r.d ? S.cd.left(r.d, r.h, r.m) : S.cd.leftShort(r.h, r.m, r.s), unit: '' };
    if (r.timed && r.days < 1) return { big: r.h ? `${r.h}${S.units.h} ${r.m}${S.units.m}` : `${r.m}${S.units.m}`, unit: '' };
    return { big: String(r.absDays), unit: S.cd.daysUnit(r.absDays) };
  };
  const draw = () => {
    c = W.countdownCfg(it.cfg);
    const now = new Date();
    let list = W.sortEvents(c.events, now, c.order);
    if (c.hidePast) list = list.filter(x => !x.c.past);
    last = key();
    if (!list.length) { root.replaceChildren(h('div', { class: 'empty', text: S.cd.empty })); root.dataset.n = '0'; return; }
    root.dataset.n = String(Math.min(list.length, 4));
    root.replaceChildren(...list.map(({ e, c: r }) => {
      const p = parts(r);
      return h('div', { class: 'cd-r' + (r.past ? ' past' : '') + (r.today ? ' today' : ''), title: r.target.toLocaleString(S.locale) },
        h('span', { class: 'cd-n', text: e.name }), h('b', { class: 'cd-v' }, p.big, p.unit ? h('small', { text: ' ' + p.unit }) : null));
    }));
  };
  const key = () => c.detail === 'full' ? String(Math.floor(Date.now() / 1000)) : new Date().toDateString() + Math.floor(Date.now() / 60000);
  const configure = () => {
    const x = W.countdownCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const ed = listEditor(x.events, e => {
      const n = mkText(S.cd.eventName, e.name, S.cd.eventName, 40);
      const d = h('input', { class: 'fi', type: 'date', value: e.date, 'aria-label': S.cd.eventDate });
      const t = h('input', { class: 'fi', type: 'time', value: e.time, 'aria-label': S.cd.eventTime });
      const y = mkChk(e.yearly);
      return { el: h('div', { class: 'led-f cd-f' }, n, d, t, h('label', { class: 'led-c' }, y, h('span', { text: S.cd.yearly }))), read: () => ({ id: e.id, name: n.value.trim(), date: d.value, time: t.value, yearly: y.checked }), focus: () => n.focus() };
    }, () => ({ id: uid(), name: '', date: '', time: '', yearly: false }), 12);
    const detail = mkSel(S.cd.detail, Object.entries(S.cd.details), x.detail), order = mkSel(S.cd.order, Object.entries(S.cd.orders), x.order), hide = mkChk(x.hidePast);
    cfgModal(MODULES.countdown.title, [fld(S.cf.name, name), h('h3', { text: S.cd.events }), ed.el, fld(S.cd.detail, detail), fld(S.cd.order, order), chkRow(S.cd.hidePast, hide)], () => {
      const rows = ed.read().filter(e => e.name || e.date);
      if (rows.some(e => !e.name || !W.parseLocal(e.date, e.time))) return toast(S.cd.badEvent);
      applyCfg(it, ctx, { name: name.value.trim(), events: rows, detail: detail.value, order: order.value, hidePast: hide.checked });
      draw(); closeLayer();
    });
  };
  draw();
  return { tick: () => { if (key() !== last) draw(); }, refresh: draw, configure };
};

/* ═════════════ daylight: sunrise, sunset, day length — computed offline from a saved place ═════════════ */
MODULES.daylight.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'dl' });
  body.append(root);
  let c = W.daylightCfg(it.cfg), sun = null;
  const fmt = d => { const pr = W.clockParts(d, c.hour12); return pr.hh + ':' + pr.mm + (pr.ampm ? ' ' + pr.ampm : ''); };
  const draw = () => {
    c = W.daylightCfg(it.cfg);
    if (c.lat === null) { sun = null; root.replaceChildren(h('div', { class: 'empty', text: S.dl.noPlace })); ctx.setStatus(''); return; }
    sun = W.sunTimes(c.lat, c.lon, new Date());
    if (sun.polarDay || sun.polarNight) {
      root.replaceChildren(h('div', { class: 'dl-big', text: sun.polarDay ? S.dl.polarDay : S.dl.polarNight }));
    } else {
      root.replaceChildren(
        h('div', { class: 'dl-row' }, h('span', { class: 'dl-ico up' }), h('span', { class: 'dl-lab', text: S.dl.sunrise }), h('b', { text: fmt(sun.sunrise) })),
        h('div', { class: 'dl-row' }, h('span', { class: 'dl-ico down' }), h('span', { class: 'dl-lab', text: S.dl.sunset }), h('b', { text: fmt(sun.sunset) })),
        h('div', { class: 'dl-len', text: S.dl.length(W.minutesText(sun.dayLenMin, S.units)) }),
        h('div', { class: 'dl-rem' }));
    }
    ctx.setStatus(c.place);
    tick();
  };
  const tick = () => {
    if (!sun || sun.polarDay || sun.polarNight) return;
    const rem = root.querySelector('.dl-rem'); if (!rem) return;
    const now = Date.now();
    if (now < sun.sunrise.getTime()) rem.textContent = S.dl.untilSunrise(W.minutesText((sun.sunrise.getTime() - now) / 60000, S.units));
    else if (now < sun.sunset.getTime()) rem.textContent = S.dl.untilSunset(W.minutesText((sun.sunset.getTime() - now) / 60000, S.units));
    else rem.textContent = S.dl.over;
  };
  const configure = () => {
    const x = W.daylightCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    let lat = x.lat, lon = x.lon;
    const place = h('input', { class: 'fi', value: x.place, readOnly: true, placeholder: S.dl.noPlace, 'aria-label': S.dl.place });
    const cityQ = h('input', { class: 'fi', placeholder: S.cityPlaceholder, 'aria-label': S.setCityFind, autocomplete: 'off' });
    const cityRes = h('div', { class: 'city-res', role: 'listbox' });
    const searchCity = async () => {
      const q = cityQ.value.trim(); if (q.length < 2) return;
      const ok = await ensureOrigin(GEO + '*');                 // first statement: still inside the user gesture
      if (!ok) { cityRes.replaceChildren(h('div', { class: 'note', text: S.cityDenied })); return; }
      cityRes.replaceChildren(h('div', { class: 'note', text: S.bgProbing }));
      try {
        const list = await findCities(q);
        cityRes.replaceChildren(...(list.length ? list.map(ci => h('button', { class: 'mi', type: 'button', role: 'option', onclick: () => {
          place.value = ci.name; lat = ci.lat; lon = ci.lon;
          cityRes.replaceChildren(h('div', { class: 'note', text: S.cityPicked(ci.name) }));
        } }, h('span', { text: [ci.name, ci.admin, ci.country].filter(Boolean).join(', ') }), h('span', { class: 'phn', text: `${ci.lat.toFixed(2)}, ${ci.lon.toFixed(2)}` })))
          : [h('div', { class: 'note', text: S.cityNone })]));
      } catch { cityRes.replaceChildren(h('div', { class: 'note', text: S.cityFail })); }
    };
    const cityGo = h('button', { class: 'btn', type: 'button', onclick: searchCity }, S.citySearch);
    cityQ.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchCity(); } });
    const h12 = mkChk(x.hour12);
    cfgModal(MODULES.daylight.title, [fld(S.cf.name, name),
      h('h3', { text: S.dl.place }),
      h('div', { class: 'fr' }, h('span', { text: S.setCityFind }), h('div', { class: 'row ctl' }, cityQ, cityGo)), cityRes,
      fld(S.dl.place, place),
      chkRow(S.ck.hour12, h12)], () => {
      applyCfg(it, ctx, { name: name.value.trim(), place: place.value.trim(), lat: lat === null ? undefined : lat, lon: lon === null ? undefined : lon, hour12: h12.checked });
      draw(); closeLayer();
    });
  };
  draw();
  return { tick, refresh: draw, configure };
};

/* ═════════════ bookmarks: a searchable view of your browser bookmarks ═════════════ */
MODULES.bookmarks.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'bm' });
  body.append(root);
  let c = W.bookmarksCfg(it.cfg), all = [], q = '';
  const input = h('input', { class: 'fi bm-q', type: 'text', placeholder: S.bm.placeholder, 'aria-label': S.bm.placeholder, autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'bm-l', role: 'listbox' });
  const renderList = () => {
    const rows = W.searchBookmarks(all, q, c.limit);
    list.replaceChildren(...(rows.length ? rows.map(b => h('div', { class: 'bm-r', role: 'option' },
      h('a', { class: 'bm-a', href: safeUrl(b.url), target: c.newTab ? '_blank' : null, rel: c.newTab ? 'noopener noreferrer' : null },
        h('span', { class: 'bm-t', text: b.title }), h('span', { class: 'bm-h', text: host(b.url) }))))
      : [h('div', { class: 'empty', text: q ? S.bm.noMatch(q) : S.bm.none })]));
    ctx.setStatus(rows.length ? S.bm.count(rows.length) : '');
  };
  const load = async () => {
    try { all = W.flattenBookmarks(await api.bookmarks.getTree()); } catch { all = []; }
    renderList();
  };
  const draw = () => {
    c = W.bookmarksCfg(it.cfg);
    if (!isExt) { root.replaceChildren(h('div', { class: 'bm-empty' }, h('div', { class: 'note', text: S.bm.extOnly }))); ctx.setStatus(''); return; }
    if (!hasPerms) {
      root.replaceChildren(h('div', { class: 'bm-empty' }, h('div', { class: 'note', text: S.bm.setupHint }),
        h('button', { class: 'btn main', type: 'button', onclick: async () => { await grantPerms(); draw(); } }, S.cmdPerms)));
      ctx.setStatus(''); return;
    }
    root.replaceChildren(h('div', { class: 'bm-bar' }, input, h('button', { class: 'btn', type: 'button', title: S.bm.refresh, 'aria-label': S.bm.refresh, onclick: load }, '↻')), list);
    load();
  };
  input.addEventListener('input', () => { q = input.value; renderList(); });
  input.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { const a = list.querySelector('a.bm-a'); if (a) { e.preventDefault(); a.focus(); } } });
  list.addEventListener('keydown', e => {
    const as = [...list.querySelectorAll('a.bm-a')], i = as.indexOf(e.target);
    if (i < 0) return;
    if (e.key === 'ArrowDown' || e.code === 'KeyJ') { e.preventDefault(); as[Math.min(i + 1, as.length - 1)].focus(); }
    else if (e.key === 'ArrowUp' || e.code === 'KeyK') { e.preventDefault(); if (i === 0) input.focus(); else as[i - 1].focus(); }
  });
  draw();
  const configure = () => {
    const x = W.bookmarksCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const limit = h('input', { class: 'fi', type: 'number', min: 1, max: 100, value: x.limit, 'aria-label': S.bm.limit });
    const newTab = mkChk(x.newTab);
    cfgModal(MODULES.bookmarks.title, [fld(S.cf.name, name), fld(S.bm.limit, limit), chkRow(S.bm.newTab, newTab)], () => {
      applyCfg(it, ctx, { name: name.value.trim(), limit: parseInt(limit.value, 10) || undefined, newTab: newTab.checked });
      draw(); closeLayer();
    });
  };
  return { refresh: draw, configure, enter: () => { if (!isExt || !hasPerms) return false; input.focus(); } };
};

/* ═════════════ RSS / Atom reader: headlines from a user-picked list of feeds ═════════════ */
const RSSKEY = 'hud.rss', RSS_TTL = 15 * 60e3;
const rssCache = {
  read() { try { return JSON.parse(localStorage.getItem(RSSKEY)) || {}; } catch { return {}; } },
  write(c) { try { localStorage.setItem(RSSKEY, JSON.stringify(c)); } catch { /* storage full or blocked */ } },
};
const feedOrigin = url => { try { return new URL(url).origin + '/*'; } catch { return null; } };
async function fetchFeed(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status);
  const text = await r.text();
  const items = W.parseFeed(text);
  if (!items.length) throw new Error('empty');
  return { title: W.feedTitle(text), items };
}
const rssRelTime = ts => {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return S.rss.justNow;
  if (mins < 60) return S.rss.minsAgo(mins);
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? S.rss.hoursAgo(hrs) : S.rss.daysAgo(Math.round(hrs / 24));
};

MODULES.rss.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'rss' });
  body.append(root);
  let cache = rssCache.read(), dead = false, loading = false, needAccess = [], attempted = false, failed = false;
  const cfg = () => W.rssCfg(it.cfg);
  const refreshBtn = h('button', { class: 'btn', type: 'button', title: S.rss.refresh, 'aria-label': S.rss.refresh, onclick: () => load(true) }, '↻');
  const list = h('div', { class: 'rss-l', role: 'listbox' });
  list.addEventListener('keydown', e => {
    const as = [...list.querySelectorAll('a.rss-a')], i = as.indexOf(e.target);
    if (i < 0) return;
    if (e.key === 'ArrowDown' || e.code === 'KeyJ') { e.preventDefault(); as[Math.min(i + 1, as.length - 1)].focus(); }
    else if (e.key === 'ArrowUp' || e.code === 'KeyK') { e.preventDefault(); as[Math.max(i - 1, 0)].focus(); }
  });
  const draw = () => {
    const x = cfg();
    if (!x.feeds.length) {
      root.replaceChildren(h('div', { class: 'rss-empty' }, h('div', { class: 'note', text: S.rss.setupHint }), h('button', { class: 'btn main', type: 'button', onclick: configure }, S.rss.setup)));
      ctx.setStatus(''); return;
    }
    if (needAccess.length) {
      root.replaceChildren(h('div', { class: 'rss-empty' }, h('div', { class: 'note', text: S.rss.needAccess }),
        h('button', { class: 'btn main', type: 'button', onclick: async () => { if (await ensureOrigin(needAccess)) { needAccess = []; load(true); } } }, S.rss.allow)));
      ctx.setStatus(''); return;
    }
    const all = [];
    for (const f of x.feeds) {
      const e = cache[f.url];
      if (e && e.items) for (const i of e.items) all.push({ title: i.title, link: i.link, date: i.date, source: f.name || e.title || host(f.url) });
    }
    const rows = W.mergeFeedItems(all, x.limit);
    if (!rows.length) {
      const msg = loading || !attempted ? S.rss.loading : failed ? S.rss.fail : S.rss.empty;
      root.replaceChildren(h('div', { class: 'rss-empty' }, h('div', { class: 'note', text: msg }),
        failed && !loading ? h('button', { class: 'btn', type: 'button', onclick: () => load(true) }, S.rss.retry) : null));
      ctx.setStatus(''); return;
    }
    list.replaceChildren(...rows.map(r => h('div', { class: 'rss-r', role: 'option' },
      h('a', { class: 'rss-a', href: safeUrl(r.link), target: '_blank', rel: 'noopener noreferrer' },
        h('span', { class: 'rss-t', text: r.title }), h('span', { class: 'rss-m', text: [r.source, rssRelTime(r.date)].filter(Boolean).join(' · ') })))));
    root.replaceChildren(h('div', { class: 'rss-bar' }, refreshBtn), list);
    ctx.setStatus(S.rss.count(rows.length));
  };
  const load = async force => {
    const x = cfg();
    if (!x.feeds.length) { draw(); return; }
    const origins = [...new Set(x.feeds.map(f => feedOrigin(f.url)).filter(Boolean))];
    const missing = [];
    for (const o of origins) if (!(await hasOrigin(o))) missing.push(o);
    if (missing.length) { needAccess = missing; draw(); return; }
    needAccess = [];
    if (loading) return;
    loading = true; draw();
    let anyOk = false, anyErr = false;
    await Promise.all(x.feeds.map(async f => {
      const e = cache[f.url];
      if (e && Date.now() - e.ts < RSS_TTL && !force) { if (e.items && e.items.length) anyOk = true; return; }
      try { const r = await fetchFeed(f.url); cache[f.url] = { ts: Date.now(), title: r.title, items: r.items }; anyOk = true; }
      catch { anyErr = true; if (!e) cache[f.url] = { ts: Date.now(), items: [] }; }
    }));
    rssCache.write(cache);
    attempted = true; failed = anyErr && !anyOk;
    loading = false;
    if (!dead) draw();
  };
  const configure = () => {
    const x = W.rssCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const feedsEd = listEditor(x.feeds, f => {
      const fname = mkText(S.rss.feedName, f.name, S.rss.feedNamePh, 60);
      const url = h('input', { class: 'fi', type: 'url', value: f.url || '', placeholder: S.rss.feedUrl, 'aria-label': S.rss.feedUrl });
      return { el: h('div', { class: 'led-f' }, fname, url), read: () => ({ id: f.id || uid(), name: fname.value.trim(), url: url.value.trim() }), focus: () => fname.focus() };
    }, () => ({ id: uid(), name: '', url: '' }), W.RSS_FEEDS_MAX);
    const limit = h('input', { class: 'fi', type: 'number', min: 1, max: 100, value: x.limit, 'aria-label': S.rss.limit });
    cfgModal(MODULES.rss.title, [fld(S.cf.name, name), h('h3', { text: S.rss.feeds }), h('div', { class: 'note', text: S.rss.feedHint }), feedsEd.el, fld(S.rss.limit, limit)], async () => {
      const feeds = feedsEd.read().filter(f => f.url);
      if (feeds.some(f => !/^https?:\/\//i.test(f.url))) return toast(S.rss.badUrl);
      const origins = [...new Set(feeds.map(f => feedOrigin(f.url)).filter(Boolean))];
      if (origins.length && !(await ensureOrigin(origins))) return toast(S.rss.denied);
      applyCfg(it, ctx, { name: name.value.trim(), feeds, limit: parseInt(limit.value, 10) || undefined });
      needAccess = []; attempted = false; failed = false; closeLayer(); draw(); load(true);
    });
  };
  draw(); load(false);
  const iv = setInterval(() => load(false), 5 * 60e3);
  return {
    destroy() { dead = true; clearInterval(iv); }, refresh: () => load(true), configure,
    enter: () => {
      const x = cfg();
      if (!x.feeds.length || needAccess.length) { configure(); return false; }
      const a = list.isConnected ? list.querySelector('a.rss-a') : null;
      if (!a) return false;
      a.focus();
    },
  };
};

/* ═════════════ hint card: one floating element for every widget that explains its cells ═════════════ */
let tipEl = null;
function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }
function showTip(anchor, color, ...kids) {
  hideTip();
  tipEl = h('div', { class: 'tip', 'aria-hidden': 'true' }, kids);     // the cell's own aria-label says the same
  if (color) tipEl.style.setProperty('--c', `var(--${color})`);
  document.body.append(tipEl);
  const a = anchor.getBoundingClientRect(), w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
  tipEl.style.left = clamp(a.left + a.width / 2 - w / 2, 8, Math.max(8, innerWidth - w - 8)) + 'px';
  tipEl.style.top = (a.top - hh - 8 >= 8 ? a.top - hh - 8 : Math.min(a.bottom + 8, Math.max(8, innerHeight - hh - 8))) + 'px';
}
// Colour choice as a row of dots: native radio buttons, so arrow keys and screen readers work by themselves.
function huePicker(cur, onPick) {
  const name = 'hue' + uid();
  const el = h('div', { class: 'hues', role: 'radiogroup', 'aria-label': S.gm.color }, W.HUES.map(v => {
    const i = h('input', { type: 'radio', name, value: v, checked: v === cur, title: S.hues[v], 'aria-label': S.hues[v], onchange: () => onPick && onPick(v) });
    i.style.setProperty('--c', `var(--${v})`);
    return i;
  }));
  return { el, read: () => { const i = el.querySelector('input:checked'); return i ? i.value : cur; } };
}

/* ═════════════ goal map (the 9×9 sheet Shohei Ohtani made famous) ═════════════ */
// Words of other languages for the same areas, so ideas also turn up on a map written in Ukrainian.
const goalIdeas = area => W.matchIdeas(area, S.gm.ideas.map((i, n) => ({ ...i, words: [...i.words, ...(VEGA.words.ideas[n] || [])] })));
const goalHint = key => { const l = S.gm.hint[W.goalKind(key)]; return l[key.includes('.') ? +key.split('.')[1] % l.length : 0]; };
const ohtaniCells = () => Object.fromEntries([['g', { t: S.gm.ohtani.goal }], ...S.gm.ohtani.areas.flatMap(([t, acts], a) => [['a' + a, { t }], ...acts.map((x, n) => [`a${a}.${n}`, { t: x }])])]);
const dueText = d => S.gm.dueIn(W.dueDays(d, new Date()));
const dueClass = (c) => { const n = W.dueDays(c.d, new Date()); return c.s === 'done' ? '' : n < 0 ? ' late' : n <= 7 ? ' soon' : ''; };
const goalWhere = (cells, key) => {
  const a = W.goalArea(key), kind = W.goalKind(key), name = a >= 0 ? W.goalCell(cells, 'a' + a).t || S.gm.areaN(a + 1) : '';
  return kind === 'goal' ? S.gm.kind.goal : kind === 'area' ? S.gm.areaN(a + 1) : S.gm.where(name, +key.split('.')[1] + 1);
};
const goalMeter = (done, total) => { const m = h('i', { class: 'gm-meter' }, h('i')); m.firstChild.style.width = (total ? done / total * 100 : 0) + '%'; return m; };

// The board itself, shared by the tile and the editor. `rows` are rows of keys; cells are painted in place, so focus survives.
function goalBoard(view) {
  const at = [], el = h('div', { class: 'gm-b', role: 'group', 'aria-label': S.gm.board, 'data-view': view });
  const cell = (key, r, c) => {
    const e = h('div', { class: 'gm-c', role: 'button', tabindex: '-1', 'data-k': key, 'data-kind': W.goalKind(key) }, h('span', { class: 'gm-x' }), h('i', { class: 'gm-m' }));
    (at[r] = at[r] || [])[c] = e;
    return e;
  };
  if (view === 'areas') for (let i = 0; i < 9; i++) el.append(cell(W.goalKeyAt(3 + Math.floor(i / 3), 3 + i % 3), Math.floor(i / 3), i % 3));
  else for (let b = 0; b < 9; b++) {
    const block = h('div', { class: 'gm-k' + (b === 4 ? ' mid' : '') });
    for (let i = 0; i < 9; i++) { const r = Math.floor(b / 3) * 3 + Math.floor(i / 3), c = (b % 3) * 3 + i % 3; block.append(cell(W.goalKeyAt(r, c), r, c)); }
    el.append(block);
  }
  const all = at.flat();
  const paint = (cells, ghost, links = {}) => {                       // links: habits that track an action, see W.goalHabits
    const p = W.goalProgress(cells);
    for (const e of all) {
      const key = e.dataset.k, kind = e.dataset.kind, a = W.goalArea(key), c = W.goalCell(cells, key), t = c.t.trim(), ar = p.areas[a];
      const lit = kind === 'action' ? c.s : kind === 'area' ? (ar.total && ar.done === ar.total ? 'done' : '') : p.total && p.done === p.total ? 'done' : '';
      e.className = 'gm-c' + (t ? '' : ' nil') + (lit ? ' ' + lit : '') + (e.classList.contains('sel') ? ' sel' : '') + (e.classList.contains('edit') ? ' edit' : '');
      if (a >= 0) e.style.setProperty('--c', `var(--${W.goalHue(cells, a)})`);
      e.firstChild.textContent = t || (ghost ? S.gm.empty[kind] : '');
      e.firstChild.dataset.len = t.length > 34 ? 'l' : t.length > 16 ? 'm' : 's';
      e.firstChild.style.setProperty('--w', Math.max(1, ...(t || S.gm.empty[kind]).split(/[\s-]+/).map(x => x.length)));   // the longest word limits the type size
      e.children[1].className = 'gm-m' + (c.d ? ' d' + dueClass(c) : '') + (c.n.trim() ? ' n' : '');
      const m = e.querySelector('.gm-meter'), hb = kind === 'action' && t ? links[key] : null; if (m) m.remove();
      if (kind === 'area' && ar.total) e.append(goalMeter(ar.done, ar.total)); else if (hb) e.append(goalMeter(hb.now.got, hb.now.plan));
      e.classList.toggle('hab', !!hb);
      e.setAttribute('aria-label', [goalWhere(cells, key), t || S.gm.empty[kind], kind === 'action' && t ? S.gm.states[c.s] : kind === 'area' && ar.total ? S.gm.progress(ar.done, ar.total) : '', hb ? S.hb.week(hb.now.got, hb.now.plan) : '', c.d ? S.gm.has.due + ' ' + dueText(c.d) : '', c.n.trim() ? S.gm.has.note : ''].filter(Boolean).join(', '));
    }
    return p;
  };
  const find = e => { for (let r = 0; r < at.length; r++) { const c = at[r].indexOf(e); if (c >= 0) return [r, c]; } return null; };
  const step = (e, dir) => { const p = find(e), [dx, dy] = STEP[dir]; return p ? at[clamp(p[0] + dy, 0, at.length - 1)][clamp(p[1] + dx, 0, at.length - 1)] : null; };
  // the cell for a key; `near` keeps an area in the block the user is already in
  const cellOf = (key, near) => (near && near.dataset.k === key ? near : null) || (view === 'areas' ? all.find(e => e.dataset.k === key) : at[W.goalPos(key)[0]][W.goalPos(key)[1]]);
  return { el, all, paint, step, cellOf };
}

function goalTip(cellEl, cells, overview, keys, links = {}) {
  const hb = links[cellEl.dataset.k];
  const key = cellEl.dataset.k, kind = W.goalKind(key), c = W.goalCell(cells, key), a = W.goalArea(key), p = W.goalProgress(cells);
  const acts = kind === 'area' ? W.HUES.map((_, n) => W.goalCell(cells, `a${a}.${n}`)).filter(x => x.t.trim()) : [];
  const [d, t] = kind === 'goal' ? [p.done, p.total] : kind === 'area' ? [p.areas[a].done, p.areas[a].total] : [0, 0];
  showTip(cellEl, a >= 0 ? W.goalHue(cells, a) : 'hot',
    h('div', { class: 'tip-k', text: goalWhere(cells, key) }),
    c.t.trim() ? h('div', { class: 'tip-t', text: c.t }) : h('div', { class: 'tip-q', text: S.gm.ask[kind] }),
    c.t.trim() ? null : h('div', { class: 'tip-n', text: goalHint(key) }),
    (kind === 'action' && c.t.trim()) || c.d ? h('div', { class: 'tip-r' }, kind === 'action' && c.t.trim() ? h('span', { class: 'pill ' + c.s, text: S.gm.states[c.s] }) : null,
      c.d ? h('span', { class: 'pill' + dueClass(c), text: shortDate(c.d) + ' · ' + dueText(c.d) }) : null) : null,
    hb ? h('div', { class: 'tip-p' }, goalMeter(hb.now.got, hb.now.plan), h('span', { text: S.hb.week(hb.now.got, hb.now.plan) })) : null,
    c.n.trim() ? h('div', { class: 'tip-n', text: c.n }) : null,
    t ? h('div', { class: 'tip-p' }, goalMeter(d, t), h('span', { text: S.gm.progress(d, t) })) : null,
    overview && acts.length ? h('ul', { class: 'tip-l' }, acts.map(x => h('li', { class: x.s, text: x.t }))) : null,
    keys ? h('div', { class: 'tip-f', text: c.t.trim() ? S.gm.tipKeys[kind] : S.gm.tipEmpty }) : null);
}
const shortDate = d => dtf({ day: 'numeric', month: 'short', year: 'numeric' }).format(W.parseLocal(d, ''));

const goalRead = id => W.goalCells(state.data[id]);
const goalWrite = (id, cells) => { state.data[id] = { ...state.data[id], cells }; save(); };
const goalLinks = id => W.goalHabits(state, id, W.dayKey(new Date()));
const goalStatus = s => ({ s, f: s === 'done' ? W.dayKey(new Date()) : '' });      // f: the day it was finished, for the weekly review
// Turn an action into a habit: into a habits tile that has room, or a new one next to the map.
function trackGoal(goalTile, key) {
  const cells = goalRead(goalTile), t = W.goalCell(cells, key).t.trim(), at = w => w.items.find(i => i.type === 'habits' && W.habitsData(state.data[i.id]).habits.length < W.HABITS_MAX);
  let it = at(ws()) || state.ws.map(at).find(Boolean);
  if (!it) { const [w, hh] = META.habits.def; it = { id: uid(), type: 'habits', ...firstFree(ws().items, w, hh), w, h: hh, cfg: {} }; ws().items.push(it); buildTile(it); setFocus(focusId); layoutAll(); }
  const x = { id: uid(), name: t.slice(0, 60), color: W.goalHue(cells, W.goalArea(key)), target: 1, ...W.guessWhen(t, VEGA.words.when), goal: { tile: goalTile, key } };
  const d = isObjGuard(state.data[it.id]) ? state.data[it.id] : {};
  state.data[it.id] = { ...d, habits: [...(Array.isArray(d.habits) ? d.habits : []), x] };
  habitEdited(it.id);
}
const habitEdited = tile => { save(); const r = tiles.get(tile); if (r && r.api.refresh) r.api.refresh(); };
const patchHabit = (tile, own, patch) => { const d = state.data[tile]; state.data[tile] = { ...d, habits: d.habits.map(x => x.id === own ? { ...x, ...patch } : x) }; habitEdited(tile); };
const bumpHabit = (tile, own) => { if (VEGA.notices.bump(state, tile, own, W.dayKey(new Date()))) habitEdited(tile); };
// How often a habit is due: a menu, plus seven day buttons when the days are chosen one by one.
function whenPicker(x, onPick) {
  const L = S.hb, work = [0, 1, 2, 3, 4], cur = x.per ? 'p' + x.per : !x.days ? '' : x.days.join() === work.join() ? 'work' : 'days';
  let days = x.days || [0, 2, 4];
  const sel = mkSel(L.when, [['', L.daily], ['work', L.workdays], ...[1, 2, 3, 4, 5, 6].map(n => ['p' + n, L.per(n)]), ['days', L.custom]], cur); sel.title = L.when;
  const read = () => { const v = sel.value; return { per: v[0] === 'p' ? +v[1] : undefined, days: v === 'work' ? work : v === 'days' && days.length && days.length < 7 ? days : undefined }; };
  const row = h('div', { class: 'wdays', role: 'group', 'aria-label': L.custom }, L.dayInitials.map((t, i) => h('button', { type: 'button', title: L.stat.weekdaysLong[i], 'aria-label': L.stat.weekdaysLong[i], 'aria-pressed': String(days.includes(i)),
    onclick: e => { days = days.includes(i) ? days.filter(d => d !== i) : [...days, i].sort(); e.currentTarget.setAttribute('aria-pressed', String(days.includes(i))); if (onPick) onPick(read()); } }, t)));
  row.hidden = cur !== 'days';
  sel.addEventListener('change', () => { row.hidden = sel.value !== 'days'; if (onPick) onPick(read()); });
  return { el: h('div', { class: 'when' }, sel, row), read };
}
const goalNextState = s => W.GOAL_STATES[(W.GOAL_STATES.indexOf(s) + 1) % W.GOAL_STATES.length];

// The editor: the whole map, large. Click or type to write straight into a cell; the panel holds its date, note and hints.
// Everything is saved as you go, like a note, so there is nothing to confirm at the end.
function openGoalEditor(it, ctx, startKey, opts = {}) {
  const id = it.id, L = S.gm;
  let cells = goalRead(id), key = startKey || W.GOAL_ORDER.find(k => !W.goalCell(cells, k).t) || 'g', demo = false, inline = null;
  const board = goalBoard('map'), side = h('aside', { class: 'gm-s' }), root = h('div', { class: 'gm-ed' }, h('div', { class: 'gm-w' }, board.el), side);
  let cur = board.cellOf(key);
  const paint = () => { board.paint(cells, !demo, demo ? {} : goalLinks(id)); board.el.classList.toggle('demo', demo); mark(); };
  const mark = () => {
    const block = cur.parentElement;
    for (const e of board.all) { e.classList.toggle('sel', e === cur); e.classList.toggle('twin', e !== cur && e.dataset.k === key); e.tabIndex = e === cur ? 0 : -1; }
    for (const b of board.el.children) b.classList.toggle('act', b === block);
  };
  const set = patch => { cells = W.goalSet(cells, key, patch); goalWrite(id, cells); paint(); steps(); };
  const select = (el, focus = true) => { endInline(); hideTip(); cur = el; key = el.dataset.k; mark(); panel(); if (focus) cur.focus(); };
  const go = n => { const i = W.GOAL_ORDER.indexOf(key) + n; if (W.GOAL_ORDER[i]) select(board.cellOf(W.GOAL_ORDER[i])); return !!W.GOAL_ORDER[i]; };

  // writing inside the cell
  function endInline() {
    if (!inline) return;
    const { ta, el } = inline; inline = null;
    ta.remove(); el.classList.remove('edit');
    paint();
    const f = side.querySelector('.gm-title'); if (f) f.value = W.goalCell(cells, key).t;
  }
  function startInline(all) {
    if (demo || inline) return;
    hideTip();
    const old = W.goalCell(cells, key).t, el = cur;
    const ta = h('textarea', { class: 'gm-in', maxlength: 90, 'aria-label': L.titleLabel[W.goalKind(key)], spellcheck: 'false' });
    ta.value = old; inline = { ta, el };
    el.classList.add('edit'); el.append(ta); ta.focus();
    if (all) ta.select(); else ta.setSelectionRange(old.length, old.length);
    ta.addEventListener('input', () => { ta.value = ta.value.replace(/\n+/g, ' '); set({ t: ta.value }); const f = side.querySelector('.gm-title'); if (f) f.value = ta.value; ideas(); drawHabit(); });
    ta.addEventListener('blur', () => endInline());
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); endInline(); cur.focus(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); endInline(); if (go(e.shiftKey ? -1 : 1)) startInline(true); else cur.focus(); }
    });
  }
  const clear = () => {
    const was = cells[key], k = key;
    if (!was) return;
    cells = { ...cells }; delete cells[k]; goalWrite(id, cells); paint(); panel();
    pushUndo(() => {
      if (!state.ws.some(w => w.items.some(i => i.id === id))) return;
      goalWrite(id, { ...goalRead(id), [k]: was }); cells = goalRead(id);
      if (root.isConnected) { paint(); panel(); } else refresh('goals');
    });
    toast(L.cleared, S.undo, undo, 8000);
  };

  // the panel
  const stepBox = h('div', { class: 'gm-steps' }), ideaBox = h('div', { class: 'gm-ideas' }), body = h('div', { class: 'gm-p' });
  const steps = () => {
    const p = W.goalProgress(cells), n = p.step;
    stepBox.replaceChildren(h('ol', {}, L.steps.map((s, i) => h('li', { class: i + 1 < n ? 'ok' : i + 1 === n ? 'now' : '', text: s }))),
      h('p', { text: n === 1 || n === 5 ? L.stepText[n] : n === 2 ? L.stepText[2](p.named) : n === 3 ? L.stepText[3](p.total) : L.stepText[4](p.done, p.total) }));
  };
  const ideas = () => {
    const kind = W.goalKind(key), a = W.goalArea(key);
    ideaBox.replaceChildren();
    if (W.goalCell(cells, key).t.trim() || kind === 'goal') return;
    const used = new Set(Object.keys(cells).map(k => W.goalCell(cells, k).t.trim().toLowerCase()));
    const area = kind === 'action' ? goalIdeas(W.goalCell(cells, 'a' + a).t) : null;
    const list = (kind === 'area' ? L.ideas.map(i => i.name) : area ? area.acts : []).filter(x => !used.has(x.toLowerCase()));
    if (!list.length) return;
    ideaBox.append(h('div', { class: 'note', text: kind === 'area' ? L.ideasArea : L.ideasFor(W.goalCell(cells, 'a' + a).t) }),
      h('div', { class: 'chips' }, list.map(x => h('button', { class: 'chip', type: 'button', onclick: () => { set({ t: x }); if (!go(1)) panel(); } }, x))));
  };
  function panel() {
    const kind = W.goalKind(key), a = W.goalArea(key), c = W.goalCell(cells, key);
    side.style.setProperty('--c', a >= 0 ? `var(--${W.goalHue(cells, a)})` : 'var(--hot)');
    const head = h('div', { class: 'gm-h', text: goalWhere(cells, key) });
    if (demo) {
      side.replaceChildren(...[h('p', { class: 'gm-about', text: L.ohtani.about }), head, h('div', { class: 'gm-read', text: c.t }), a === 6 ? h('p', { class: 'note', text: L.ohtani.luck }) : null,
        h('button', { class: 'btn main', type: 'button', onclick: () => toggleDemo() }, L.exampleBack)].filter(Boolean));
      return;
    }
    const title = h('textarea', { class: 'fi gm-title', rows: 2, maxlength: 90, placeholder: L.ask[kind], 'aria-label': L.titleLabel[kind], spellcheck: 'false' });
    title.value = c.t;
    title.addEventListener('input', () => { title.value = title.value.replace(/\n+/g, ' '); set({ t: title.value }); ideas(); drawHabit(); });
    title.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); cur.focus(); } });
    const rel = h('span', { class: 'note', text: c.d ? dueText(c.d) : '' });
    const date = h('input', { class: 'fi', type: 'date', value: c.d, 'aria-label': L.due, onchange: () => { set({ d: date.value }); rel.textContent = date.value ? dueText(date.value) : ''; } });
    const note = h('textarea', { class: 'fi gm-note', rows: 4, placeholder: L.notePh, 'aria-label': L.note });
    note.value = c.n; note.addEventListener('input', () => set({ n: note.value }));
    const seg = kind === 'action' ? h('div', { class: 'seg3', role: 'group', 'aria-label': L.status }, W.GOAL_STATES.map(s => h('button', { type: 'button', class: s, 'data-s': s, 'aria-pressed': String(c.s === s), onclick: () => status(s) }, L.states[s]))) : null;
    const hue = kind === 'area' ? huePicker(W.goalHue(cells, a), v => { set({ c: v === W.HUES[a] ? '' : v }); side.style.setProperty('--c', `var(--${v})`); }) : null;
    const nameF = kind === 'goal' ? mkText(L.tileName, it.cfg.name, S.cf.namePh, 40) : null;
    const viewF = kind === 'goal' ? mkSel(L.view, W.GOAL_VIEWS.map(v => [v, L.views[v]]), W.goalsCfg(it.cfg).view) : null;
    const cfg = () => applyCfg(it, ctx, { name: nameF.value.trim(), view: viewF.value === 'map' ? undefined : viewF.value });
    if (nameF) { nameF.addEventListener('input', cfg); viewF.addEventListener('change', cfg); }
    body.replaceChildren(...[head, title, c.t.trim() ? null : h('p', { class: 'gm-hint', text: goalHint(key) }), ideaBox, seg,
      hue ? h('div', { class: 'gm-f' }, h('span', { text: L.color }), hue.el) : null,
      h('div', { class: 'gm-f' }, h('span', { text: L.due }), date, rel), note,
      h('div', { class: 'row' }, kind === 'area' ? h('button', { class: 'btn', type: 'button', onclick: () => { const k = W.HUES.map((_, n) => `a${a}.${n}`); select(board.cellOf(k.find(x => !W.goalCell(cells, x).t) || k[0])); } }, L.fill) : null,
        cells[key] ? h('button', { class: 'btn', type: 'button', onclick: () => { clear(); cur.focus(); } }, L.clear) : null),
      nameF ? h('div', { class: 'gm-f sep' }, h('span', { text: L.tileName }), nameF) : null, viewF ? h('div', { class: 'gm-f' }, h('span', { text: L.view }), viewF) : null].filter(Boolean));
    if (kind === 'action') body.append(habitBox);
    drawHabit();
    side.replaceChildren(stepBox, body, h('div', { class: 'gm-keys' }, L.keys.map(([k, t]) => h('span', {}, h('kbd', { text: k }), t))));
    steps(); ideas();
  }
  const habitBox = h('div', { class: 'gm-hb' });
  function drawHabit() {
    const c = W.goalCell(cells, key), hb = goalLinks(id)[key], again = () => { paint(); drawHabit(); };
    if (W.goalKind(key) !== 'action' || !c.t.trim()) return habitBox.replaceChildren();
    if (!hb) return habitBox.replaceChildren(h('button', { class: 'btn', type: 'button', onclick: () => { trackGoal(id, key); if (!c.s) status('doing'); again(); toast(L.trackedIn); const b = habitBox.querySelector('button'); if (b) b.focus(); } }, L.track), h('span', { class: 'note', text: L.trackNote }));
    const { x, now, st } = hb;
    habitBox.replaceChildren(h('div', { class: 'gm-hh' }, h('b', { text: L.tracked }), h('span', { text: S.hb.week(now.got, now.plan) + (st.streak ? ' · ' + S.hb.span(st.streak, W.habitUnit(x)) : '') })), goalMeter(now.got, now.plan),
      whenPicker(x, w => { patchHabit(x.tile, x.own, w); paint(); const t = goalLinks(id)[key]; if (t) habitBox.querySelector('.gm-hh span').textContent = S.hb.week(t.now.got, t.now.plan); }).el,
      h('div', { class: 'row' }, h('button', { class: 'btn' + (now.done ? '' : ' main'), type: 'button', 'aria-pressed': String(now.done), onclick: () => { bumpHabit(x.tile, x.own); again(); habitBox.querySelector('.row .btn').focus(); } }, now.done ? '✓ ' + L.doneToday : x.target > 1 ? `${L.markToday} (${now.count}/${x.target})` : L.markToday),
        h('button', { class: 'btn', type: 'button', title: L.untrackNote, onclick: () => { patchHabit(x.tile, x.own, { goal: undefined }); again(); toast(L.untrackNote); } }, L.untrack)));
  }
  const status = s => { set(goalStatus(s)); for (const b of side.querySelectorAll('.seg3 button')) b.setAttribute('aria-pressed', String(b.dataset.s === s)); };
  const exBtn = h('button', { class: 'btn', type: 'button', onclick: () => toggleDemo() }, L.example);
  const toggleDemo = () => { endInline(); demo = !demo; cells = demo ? ohtaniCells() : goalRead(id); exBtn.textContent = demo ? L.exampleBack : L.example; paint(); panel(); cur.focus(); };

  board.el.addEventListener('mousedown', e => { const c = e.target.closest('.gm-c'); if (!c || (inline && c === inline.el)) return; e.preventDefault(); select(c); });
  board.el.addEventListener('click', e => { const c = e.target.closest('.gm-c'); if (!c || inline) return; if (c !== cur) select(c); startInline(); });
  board.el.addEventListener('pointerover', e => { const c = e.target.closest('.gm-c'); if (c && !inline && c !== cur && e.pointerType !== 'touch' && W.goalCell(cells, c.dataset.k).t) goalTip(c, cells, false, false); else hideTip(); });
  board.el.addEventListener('pointerleave', hideTip);
  board.el.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !e.target.classList.contains('gm-c')) return;
    const dir = e.key.startsWith('Arrow') ? DIRS[e.key] : null;
    if (dir) { e.preventDefault(); select(board.step(cur, dir)); }
    else if (demo) { if (e.key === 'Escape') { e.stopPropagation(); toggleDemo(); } }
    else if (e.key === 'Enter') { e.preventDefault(); startInline(); }
    else if (e.code === 'Space') { e.preventDefault(); if (W.goalKind(key) === 'action' && W.goalCell(cells, key).t.trim()) status(goalNextState(W.goalCell(cells, key).s)); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear(); }
    else if (e.key.length === 1) startInline(true);                // the typed letter lands in the new field, in any layout
  });

  openModal(it.cfg.name || L.title, [root], [exBtn, h('button', { class: 'btn main', type: 'button', onclick: closeLayer }, L.done)]);
  layer.el.classList.add('gm-layer');
  layer.onClose = () => { endInline(); hideTip(); if (opts.onClose) opts.onClose(key); };
  if (opts.demo) toggleDemo(); else { paint(); panel(); cur.focus(); }
}

MODULES.goals.render = (body, ctx) => {
  const it = ctx.it, id = it.id, root = h('div', { class: 'gm' });
  body.append(root);
  let board = null, legend = h('div', { class: 'gm-lg' }), cur = null, day = W.dayKey(new Date()), links = {};
  const cells = () => goalRead(id);
  const open = (key, byKeyboard, demo) => openGoalEditor(it, ctx, key, { demo, onClose: k => { draw(k); if (byKeyboard) enterTile(id); } });
  const focus = el => { for (const e of board.all) e.tabIndex = e === el ? 0 : -1; cur = el; el.focus(); };
  const update = () => {
    links = goalLinks(id);
    const c = cells(), p = board.paint(c, false, links);
    ctx.setStatus(p.total ? `${p.done}/${p.total}` : '');
    legend.replaceChildren(h('b', { text: W.goalCell(c, 'g').t || S.gm.empty.goal }), ...p.areas.map((a, i) => {
      const e = h('div', { class: 'gm-lr' }, h('span', { text: W.goalCell(c, 'a' + i).t || S.gm.areaN(i + 1) }), h('small', { text: a.total ? `${a.done}/${a.total}` : '' }), goalMeter(a.done, a.total));
      e.style.setProperty('--c', `var(--${W.goalHue(c, i)})`);
      return e;
    }));
  };
  const draw = key => {
    hideTip();
    board = goalBoard(W.goalsCfg(it.cfg).view);
    const el = board.el, blank = !W.GOAL_ORDER.some(k => W.goalCell(cells(), k).t.trim());
    cur = board.cellOf(key && (W.goalKind(key) !== 'action' || el.dataset.view === 'map') ? key : 'g');
    el.addEventListener('click', e => { const c = e.target.closest('.gm-c'); if (c) open(c.dataset.k); });
    el.addEventListener('pointerover', e => { const c = e.target.closest('.gm-c'); if (c && e.pointerType !== 'touch') goalTip(c, cells(), el.dataset.view === 'areas', false, links); });
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focusin', e => { if (inner === id) goalTip(e.target, cells(), el.dataset.view === 'areas', true, links); });
    el.addEventListener('focusout', hideTip);
    el.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const dir = DIRS[e.code], k = cur.dataset.k;
      if (dir) { e.preventDefault(); focus(board.step(cur, dir)); }
      else if (e.key === 'Enter') { e.preventDefault(); open(k, true); }
      else if (e.code === 'Space') {
        e.preventDefault();
        const c = W.goalCell(cells(), k);
        if (W.goalKind(k) === 'action' && c.t.trim()) { goalWrite(id, W.goalSet(cells(), k, goalStatus(goalNextState(c.s)))); update(); goalTip(cur, cells(), false, true, links); }
      }
    });
    root.classList.toggle('blank', blank);
    root.replaceChildren(...[el, blank ? h('div', { class: 'gm-start' }, h('p', { text: S.gm.start }), h('div', { class: 'row' }, h('button', { class: 'btn main', type: 'button', onclick: e => open('g', !e.detail) }, S.gm.startBtn), h('button', { class: 'btn', type: 'button', onclick: e => open('g', !e.detail, true) }, S.gm.example))) : legend].filter(Boolean));
    update();
  };
  draw();
  return {
    show: key => open(W.GOAL_ORDER.includes(key) ? key : 'g', true), links: () => { if (JSON.stringify(goalLinks(id)) !== JSON.stringify(links)) update(); },
    refresh: () => draw(cur && cur.dataset.k), configure: () => open('g'), destroy: hideTip,
    tick: () => { const d = W.dayKey(new Date()); if (d !== day) { day = d; update(); } },          // "in 3 days" moves on at midnight
    enter: () => {
      const b = root.querySelector('.gm-start .btn');
      if (b) { b.focus(); return; }
      inner = id;                                                     // before focusing, so the hint card comes up with it
      focus(cur);
    },
  };
};

/* ═════════════ habit statistics: a page of charts over one tile's habits ═════════════ */
// Columns on a 0–100% scale. Point at a column, or focus the chart and use the arrow keys, to read it.
function statBars(label, items, color, every = 1) {
  const cols = items.map((x, i) => {
    const bar = h('i', { class: x.v === null ? 'none' : x.v === 0 ? 'zero' : '' }); if (x.v) bar.style.height = x.v * 100 + '%';
    return h('div', { class: 'hs-col' }, h('div', { class: 'hs-hit' }, bar), h('span', { text: (items.length - 1 - i) % every === 0 ? x.x : '' }));
  });
  const el = h('div', { class: 'hs-bars', role: 'group', tabindex: '0', 'aria-label': `${label}. ${items.map(x => `${x.x}: ${S.hb.stat.pct(x.v)}`).join(', ')}` },
    h('div', { class: 'hs-y', 'aria-hidden': 'true' }, [100, 50, 0].map(n => h('span', { text: n + '%' }))), h('div', { class: 'hs-plot' }, cols));
  el.style.setProperty('--c', `var(--${color})`);
  let cur = -1;
  const show = i => { off(); cur = i; cols[i].classList.add('on'); showTip(cols[i].querySelector('i'), color, h('div', { class: 'tip-k', text: items[i].name }), h('div', { class: 'tip-t', text: S.hb.stat.pct(items[i].v) }), h('div', { class: 'tip-n', text: items[i].note })); };
  const off = () => { if (cur >= 0) cols[cur].classList.remove('on'); cur = -1; hideTip(); };
  el.addEventListener('pointerover', e => { const i = cols.indexOf(e.target.closest('.hs-col')); if (i >= 0) show(i); });
  el.addEventListener('pointerleave', off); el.addEventListener('blur', off);
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) show(items.length - 1); });
  el.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); show(clamp((cur < 0 ? items.length : cur) + d, 0, items.length - 1)); } });
  return el;
}
// Advice facts -> [title, text]
function tipWords(f) {
  const L = S.hb.stat, p = {};
  for (const k of ['rate', 'now', 'was', 'rest', 'withIt', 'without']) if (k in f) p[k] = L.pct(f[k]);
  return L.tips[f.kind]({ ...f, ...p, run: f.unit && S.hb.span(f.n, f.unit), name: f.x && f.x.name, other: f.y && f.y.name, day: L.weekdaysLong[f.day] });
}
function openHabitStats(id, start) {
  const L = S.hb.stat, { habits, log } = W.habitsData(state.data[id]), today = W.dayKey(new Date());
  let pick = start || '', weeks = 8;
  const root = h('div', { class: 'hs' });
  const short = d => dtf({ day: 'numeric', month: 'short' }).format(W.parseLocal(d, ''));
  const facts = t => t.days ? L.done(t.done, t.days) : L.noData;
  const delta = (now, prev) => {
    const a = W.rateOf(now), b = prev.days >= 7 ? W.rateOf(prev) : null;
    if (a === null || b === null) return null;
    const n = Math.round(a * 100) - Math.round(b * 100);
    return h('span', { class: 'hs-d ' + (n > 0 ? 'up' : n < 0 ? 'dn' : ''), text: L.points(n) });
  };
  const kpi = (name, value, ...note) => h('div', { class: 'hs-kpi' }, h('span', { text: name }), h('b', { text: value }), h('small', {}, note));
  const card = (cls, title, ...kids) => h('section', { class: 'hs-card ' + cls }, h('h3', { text: title }), ...kids);
  const choose = v => { pick = v; draw(); const b = root.querySelector('.hs-f [aria-pressed="true"]'); if (b) b.focus(); };
  const heat = x => {
    const cols = W.habitWeeks(today, 53);
    let month = '';
    const months = cols.map((c, i) => { const m = dtf({ month: 'short' }).format(W.parseLocal(c[0], '')), t = m !== month && i < 51 ? m : ''; month = m; return h('span', { text: t }); });
    if (months[0].textContent && months.slice(1, 3).some(m => m.textContent)) months[0].textContent = '';      // no room for a sliver of a month
    const sq = h('div', { class: 'hs-sq' }, cols.flat().map(k => { const n = k ? W.habitCount(log, x.id, k) : 0; return h('i', k ? { 'data-d': k, class: 'l' + W.habitLevel(n, x.target) } : { class: 'off' }); }));
    sq.addEventListener('pointerover', e => { const k = e.target.dataset.d; if (k) showTip(e.target, x.color, h('div', { class: 'tip-k', text: x.name }), h('div', { class: 'tip-t', text: shortDate(k) }), h('div', { class: 'tip-n', text: S.hb.tip(W.habitCount(log, x.id, k), x.target) })); else hideTip(); });
    sq.addEventListener('pointerleave', hideTip);
    const el = h('div', { class: 'hs-heat hb-h', role: 'img', 'aria-label': `${L.year}: ${S.hb.span(W.habitStats(log, x, today).total, 'day')}` }, h('div', { class: 'hs-mo' }, months), sq,
      x.target > 1 ? h('div', { class: 'hs-key' }, L.less, [0, 1, 2, 3, 4].map(n => h('i', { class: 'l' + n })), L.more) : null);
    el.style.setProperty('--c', `var(--${x.color})`);
    return el;
  };
  const advice = shown => {
    const list = W.habitAdvice(shown, log, today);
    return card('hs-adv', L.advice, h('ul', {}, list.map(f => {
      const [t, text] = tipWords(f);
      const li = h('li', {}, h('b', { text: t }), h('p', { text }));
      if (f.x) li.style.setProperty('--c', `var(--${f.x.color})`);
      return li;
    })), h('p', { class: 'note', text: L.how }));
  };
  const draw = () => {
    hideTip();
    const one = habits.find(x => x.id === pick), shown = one ? [one] : habits, color = one ? one.color : 'hot', r = W.habitReport(shown, log, today, weeks);
    const stats = shown.map(x => ({ x, ...W.habitStats(log, x, today), k: x.per ? 7 : 1 })), top = [...stats].sort((a, b) => b.streak * b.k - a.streak * a.k)[0], best = [...stats].sort((a, b) => b.best - a.best)[0];
    const seg = (cls, label, opts, cur, on) => h('div', { class: cls, role: 'group', 'aria-label': label }, opts.map(([v, t, c]) => { const b = h('button', { type: 'button', 'aria-pressed': String(v === cur), onclick: () => on(v) }, c ? h('i') : null, t); if (c) b.style.setProperty('--c', `var(--${c})`); return b; }));
    const filters = h('div', { class: 'hs-top' }, seg('hs-f', L.filter, [['', L.all], ...habits.map(x => [x.id, x.name, x.color])], one ? one.id : '', choose),
      seg('seg3 hs-r', L.range, W.HABIT_RANGES.map(n => [n, L.ranges[n]]), weeks, n => { weeks = n; draw(); root.querySelector('.hs-r [aria-pressed="true"]').focus(); }));
    const d = delta(r.now, r.prev);
    const kpis = h('div', { class: 'hs-kpis' },
      kpi(L.completion, L.pct(W.rateOf(r.now)), d, ' ' + (d ? L.before : L.noBefore)),
      one ? kpi(L.streak, S.hb.span(top.streak, W.habitUnit(top.x))) : kpi(L.perfect, r.free ? '–' : String(r.perfect.done), r.free ? L.noData : L.ofDays(r.perfect.days) + ' · ' + L.perfectNote),
      one ? kpi(L.best, S.hb.span(best.best, W.habitUnit(best.x)), L.bestNote) : kpi(L.longestNow, S.hb.span(top.streak, W.habitUnit(top.x)), top.streak ? top.x.name : ''),
      kpi(one ? L.checks : L.checksAll, String(r.now.done), one ? L.ofDays(r.now.days) : L.times(r.now.days)));
    const weekItems = r.weeks.map(w => ({ x: short(w.from), name: L.week(short(w.from)), v: W.rateOf(w), note: facts(w) }));
    const dayItems = r.weekdays.map((t, i) => ({ x: L.weekdays[i], name: L.weekdaysLong[i], v: W.rateOf(t), note: facts(t) }));
    const runs = one ? W.habitRuns(log, one, today).filter(x => x.n > 1).slice(0, 5) : [];
    const row = (cls, name, share, value, extra, c, onclick) => { const bar = h('i'); bar.style.width = share * 100 + '%'; const e = h(onclick ? 'button' : 'div', { class: 'hs-row ' + cls, type: onclick ? 'button' : null, onclick }, h('span', { text: name }), h('div', { class: 'hs-track' }, bar), h('b', { text: value }), h('small', {}, extra)); e.style.setProperty('--c', `var(--${c})`); return e; };
    const compare = one
      ? card('', L.runs, runs.length ? runs.map(x => row('', `${short(x.from)} – ${x.live ? L.now : short(x.to)}`, x.n / runs[0].n, S.hb.span(x.n, W.habitUnit(one)), null, one.color)) : h('p', { class: 'note', text: L.noRuns }))
      : card('', L.byHabit, [...r.habits].sort((a, b) => (W.rateOf(b.now) ?? -1) - (W.rateOf(a.now) ?? -1)).map(x => row('', x.x.name, W.rateOf(x.now) || 0, L.pct(W.rateOf(x.now)), delta(x.now, x.prev), x.x.color, () => choose(x.x.id))));
    const table = h('details', { class: 'hs-t' }, h('summary', { text: L.table }), h('table', {}, h('thead', {}, h('tr', {}, [L.colPeriod, L.colDone, L.colRate].map(t => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, [...r.weeks.map(w => [L.week(short(w.from)), w]), ...r.weekdays.map((t, i) => [L.weekdaysLong[i], t]), ...(one ? [] : r.habits.map(x => [x.x.name, x.now]))].map(([n, t]) => h('tr', {}, h('th', { scope: 'row', text: n }), h('td', { text: t.days ? `${t.done}/${t.days}` : '–' }), h('td', { text: L.pct(W.rateOf(t)) }))))));
    root.replaceChildren(...[filters, kpis, h('div', { class: 'hs-g' }, card('hs-wide', L.byWeek, statBars(L.byWeek, weekItems, color, Math.ceil(weeks / 8))), advice(shown), card('', r.free ? L.whichDays : L.byDay, statBars(r.free ? L.whichDays : L.byDay, dayItems, color)), compare),
      one ? card('', L.year, heat(one)) : null, table].filter(Boolean));
  };
  draw();
  openModal(L.title, [root], [h('button', { class: 'btn main', type: 'button', onclick: closeLayer }, S.close)]);
  layer.el.classList.add('hs-layer');
  layer.onClose = () => { hideTip(); if (inner === id || tiles.has(id) && start) enterTile(id); };
  root.querySelector('.hs-f [aria-pressed="true"]').focus();
}

/* ═════════════ notifications: the bell, its panel, the tile (the list itself is in notices.js) ═════════════ */
const N = VEGA.notices;
let bellSig = '', bellList = [];
// Work the list out again and bring everything that shows it up to date: after every save, once a minute, and after a sync.
// Is the user looking at this page? A new tab in Firefox leaves the focus in the address bar, so a page just opened counts too.
const inFront = () => document.visibilityState === 'visible' && (document.hasFocus() || performance.now() < 6e4);
function syncBell() {
  bellList = W.notices(state, new Date(), N.events(), N.github());
  const sig = JSON.stringify(bellList), fresh = bellList.filter(n => n.fresh).length, b = $('#bell');
  for (const r of tiles.values()) if (r.api.links) r.api.links();       // a habit marked anywhere moves its goal
  N.mirror(isExt ? api : null, state, bellList, inFront());
  if (sig === bellSig && b.firstChild) return;
  bellSig = sig;
  const more = fresh > +(b.dataset.n || 0);
  b.dataset.n = fresh; b.className = fresh ? 'new' : bellList.length ? 'some' : '';
  b.replaceChildren(...[N.icon('bell'), fresh ? h('b', { text: fresh }) : null].filter(Boolean));
  b.title = S.nt.bell(fresh); b.setAttribute('aria-label', b.title);
  if (more) { b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); }
  N.badge(isExt ? api : null, W.notifyCfg(state.settings.notify).badge ? fresh : 0);
  refresh('inbox');
}
const inbox = (what, ids) => { state.inbox = W.inboxMark(state.inbox, what, ids, W.dayKey(new Date())); save(); };
// `again` redraws whoever shows the list, right after the change.
const noticeActions = again => ({
  open: n => { closeLayer(); goTo(N.target(n)); },
  mark: n => { if (N.mark(state, n, W.dayKey(new Date()))) { if (n.kind === 'task') tasksChanged(); else habitEdited(n.tile); } again(); },
  dismiss: n => { inbox('gone', [n.id]); again(); },
});
function clearNotices(list, again) {
  const was = state.inbox; inbox('gone', list.map(n => n.id)); again();
  const back = () => { state.inbox = was; save(); syncBell(); };
  pushUndo(back); toast(S.nt.cleared, S.undo, () => { const i = undoStack.indexOf(back); if (i >= 0) undoStack.splice(i, 1); back(); again(); }, 8000);
}
// 'week', 'week:<monday>' or 'tile:<id>:<habit id or goal cell>': also what the toolbar popup sends.
function goTo(to) {
  const [what, id, ref] = to.split(':');
  if (what === 'list') return openBell();
  if (what === 'week') return openReview(W.parseLocal(id, '') ? id : undefined);
  if (what === 'task') return openTask(id);
  if (what === 'tasks') { const all = state.ws.flatMap(w => w.items), t = all.find(x => x.type === 'tasks') || all.find(x => x.type === 'board'); if (t) goTo(`tile:${t.id}:`); return; }
  const i = state.ws.findIndex(w => w.items.some(t => t.id === id));
  if (what !== 'tile' || i < 0) return;
  closeLayer();
  if (i !== state.active) switchWs(i);
  setFocus(id);
  const r = tiles.get(id); if (!r) return;
  if (r.el.scrollIntoView) r.el.scrollIntoView({ block: 'nearest' });
  if (r.api.show) r.api.show(ref); else enterTile(id);
}
function openBell() {
  const again = layer && layer.bell; closeLayer(); if (again) return;
  const L = S.nt, box = h('div', { class: 'nt-p', role: 'dialog', 'aria-label': L.title }), opener = document.activeElement;
  let list = W.notices(state, new Date(), N.events(), N.github());
  const news = new Set(list.filter(n => n.fresh).map(n => n.id));                // stays marked as new while the panel is open
  const draw = () => {
    const now = new Date(), row = N.rowOf(box), held = document.activeElement.dataset.id;
    list = W.notices(state, now, N.events(), N.github()).map(n => ({ ...n, fresh: news.has(n.id) }));
    const habits = N.habits(state, now, x => { bumpHabit(x.tile, x.own); draw(); });
    box.replaceChildren(...[
      h('div', { class: 'nt-t' }, h('b', { text: L.title }), list.length ? h('button', { class: 'btn', type: 'button', onclick: () => clearNotices(list, () => { if (box.isConnected) draw(); }) }, L.clearAll) : null,
        h('button', { class: 'nt-g', type: 'button', title: L.settings, 'aria-label': L.settings, onclick: () => { openSettings(); const t = $('#set-notify'); if (t && t.scrollIntoView) t.scrollIntoView(); } }, N.icon('gear'))),
      habits.children.length ? h('div', { class: 'nt-s' }, h('span', { text: L.today }), habits) : null,
      list.length ? N.list(list, noticeActions(draw)) : h('p', { class: 'nt-0', text: L.none }),
      W.collect(state).habits.length ? h('div', { class: 'nt-f' }, h('button', { class: 'btn', type: 'button', onclick: () => openReview() }, S.rv.short)) : null].filter(Boolean));
    if (row >= 0 && N.focusRow(box, row)) return;
    const b = held && [...box.querySelectorAll('.nt-hb')].find(x => x.dataset.id === held); if (b) b.focus(); else if (row >= 0) box.querySelector('button').focus();
  };
  const el = h('div', { class: 'layer mlayer', onmousedown: e => { if (e.target === el) closeLayer(); } }, box);
  document.body.append(el); layer = { el, opener, bell: true };
  draw();
  if (!N.focusRow(box, 0)) box.querySelector('button').focus();
  // from the header or the habits, arrow keys lead into the list
  box.addEventListener('keydown', e => { if (e.code === 'KeyN' || (e.key === 'Tab' && !e.shiftKey && e.target === [...box.querySelectorAll('button')].pop())) { e.preventDefault(); e.stopPropagation(); closeLayer(); } else if (e.key === 'ArrowDown' && N.rowOf(box) < 0) { e.preventDefault(); N.focusRow(box, 0); } });
  if (news.size) inbox('seen', [...news]);
}
$('#bell').addEventListener('click', openBell);

MODULES.inbox.render = (body, ctx) => {
  const id = ctx.it.id, box = h('div', { class: 'nt-w' }); body.append(box);
  let sig = '';
  const draw = () => {
    const list = W.notices(state, new Date(), N.events(), N.github()), row = N.rowOf(box), next = JSON.stringify(list);
    if (next === sig) return;
    sig = next;
    ctx.setStatus(list.length ? String(list.length) : '');
    box.classList.toggle('blank', !list.length);
    box.replaceChildren(list.length ? N.list(list, noticeActions(draw)) : h('p', { class: 'nt-0', text: W.collect(state).habits.length ? S.nt.none : S.nt.start }));
    if (row >= 0 && !N.focusRow(box, row)) leaveTile();
  };
  draw();
  // on screen and looked at: moving onto the list counts as seeing it
  const seen = () => { const ids = W.notices(state, new Date(), N.events(), N.github()).filter(n => n.fresh).map(n => n.id); if (ids.length) inbox('seen', ids); };
  box.addEventListener('focusin', seen); box.addEventListener('pointerleave', seen);
  return {
    refresh: draw, configure: () => { openSettings(); const t = $('#set-notify'); if (t && t.scrollIntoView) t.scrollIntoView(); },
    extra: () => [...(W.collect(state).habits.length ? [{ label: S.rv.short, hint: '', run: () => openReview() }] : []), ...(W.notices(state, new Date(), N.events(), N.github()).length ? [{ label: S.nt.clearAll, hint: '', run: () => clearNotices(W.notices(state, new Date(), N.events(), N.github()), draw) }] : [])],
    enter: () => { inner = id; if (!N.focusRow(box, 0)) { inner = null; return false; } },
  };
};

/* ═════════════ the weekly review ═════════════ */
function openReview(start) {
  const L = S.rv, P = S.hb.stat, today = W.dayKey(new Date()), last = W.mondayOf(today), root = h('div', { class: 'hs rv' });
  let mon = start ? W.mondayOf(start) : W.reviewWeek(today);
  const fmt = d => dtf({ day: 'numeric', month: 'long' }).format(W.parseLocal(d, ''));
  const card = (cls, title, ...kids) => h('section', { class: 'hs-card ' + cls }, h('h3', { text: title }), kids.flat());
  const hue = (e, c) => { e.style.setProperty('--c', `var(--${c})`); return e; };
  const none = text => h('p', { class: 'note', text });
  const draw = () => {
    const board = W.collect(state), r = W.weekReview(board, mon, today), rate = W.rateOf(r.now), was = r.prev.days ? W.rateOf(r.prev) : null, n = was === null || rate === null ? null : Math.round(rate * 100) - Math.round(was * 100);
    const nav = (d, text, sign) => h('button', { class: 'btn', type: 'button', 'data-nav': sign, disabled: d > last, title: text, 'aria-label': text, onclick: () => { mon = d; draw(); const b = root.querySelector(`[data-nav="${sign}"]`); (b.disabled ? root.querySelector('[data-nav]') : b).focus(); } }, sign);
    const lines = (list, kind) => h('ul', { class: 'rv-l' }, list.slice(0, 5).map(x => hue(h('li', {}, h('b', { text: x.x.name }), h('span', { text: x.full ? L.all : x.was !== null && x.rate > x.was ? L.up(P.pct(x.rate)) : x.was !== null && x.rate < x.was ? L.down(P.pct(x.rate)) : P.pct(x.rate) })), x.x.color)));
    const goals = (title, list) => list.length ? [h('h4', { text: title }), h('ul', { class: 'rv-l' }, list.slice(0, 6).map(g => hue(h('li', {}, h('b', { text: g.cell.t }), h('span', { text: g.cell.s === 'done' ? '✓' : fmt(g.cell.d) })), g.hue)))] : [];
    const tip = r.focus && mon === W.reviewWeek(today) ? tipWords(r.focus) : null;
    root.replaceChildren(...[
      h('div', { class: 'rv-h' }, nav(W.addDays(mon, -7), L.prev, '←'), h('div', {}, h('small', { text: `${fmt(r.monday)} – ${fmt(r.end)}` }), h('b', { text: P.pct(rate) }),
        h('span', {}, r.now.days ? L.kept(r.now.done, r.now.days) : L.noWeek, n === null ? null : [' · ', h('span', { class: 'hs-d ' + (n > 0 ? 'up' : n < 0 ? 'dn' : ''), text: P.points(n) }), ' ' + L.before])), nav(W.addDays(mon, 7), L.next, '→')),
      r.rows.length ? card('', L.habits, h('table', { class: 'rv-t' }, h('thead', {}, h('tr', {}, h('td'), P.weekdays.map((d, i) => h('th', { scope: 'col', class: W.addDays(mon, i) === today ? 'now' : '', text: d })), h('td'))),
        h('tbody', {}, r.rows.map(x => hue(h('tr', {}, h('th', { scope: 'row', text: x.x.name, title: x.x.name }), x.cells.map(c => h('td', {}, h('i', { class: c, title: L.states[c], role: 'img', 'aria-label': L.states[c] }, c === 'done' ? '✓' : ''))), h('td', { class: 'rv-n', text: x.now.days ? `${x.now.done}/${x.now.days}` : '–' })), x.x.color))))) : null,
      r.rows.length ? h('div', { class: 'rv-2' }, card('', L.wins, r.wins.length ? lines(r.wins) : none(L.noWins)), card('', L.slips, r.slips.length ? lines(r.slips) : none(L.noSlips))) : null,
      h('div', { class: 'rv-2' }, r.rows.length && mon >= W.reviewWeek(today) ? hue(card('rv-f', L.focus, tip ? [h('b', { text: tip[0] }), h('p', { text: tip[1] })] : h('b', { text: L.noFocus })), r.focus && r.focus.x ? r.focus.x.color : 'hot') : null,
        board.goals.length ? card('', L.goals, r.finished.length || r.next.length ? [...goals(L.finished, r.finished), ...goals(L.next7, r.next)] : none(L.noGoals)) : null)].filter(Boolean));
  };
  draw();
  openModal(L.title, [root], [h('button', { class: 'btn main', type: 'button', onclick: closeLayer }, S.close)]);
  layer.el.classList.add('rv-layer');
  root.addEventListener('keydown', e => { const d = e.key === 'ArrowLeft' ? '←' : e.key === 'ArrowRight' ? '→' : ''; if (d) { e.preventDefault(); root.querySelector(`[data-nav="${d}"]`).click(); } });
  root.querySelector('[data-nav]').focus();
}

/* ═════════════ habits: one check a day, a year at a glance ═════════════ */
MODULES.habits.render = (body, ctx) => {
  const it = ctx.it, id = it.id, L = S.hb, root = h('div', { class: 'hb' });
  body.append(root);
  let day = W.dayKey(new Date()), size = { w: 0, h: 0 }, cards = [], pos = 0, back = 0;
  const data = () => W.habitsData(state.data[id]);
  const write = patch => { state.data[id] = { ...state.data[id], ...patch }; save(); };
  const nice = k => dtf({ weekday: 'short', day: 'numeric', month: 'short' }).format(W.parseLocal(k, ''));
  // As many weeks as fit: big squares for a few habits, small ones (or a single row of days) when space is short.
  const layout = n => {
    const w = size.w || 320, hh = size.h || 300, most = clamp(Math.floor((w + 10) / 230), 1, n);
    const freeH = c => { const rows = Math.ceil(n / c); return (hh - 10 * rows) / rows - 64; };       // height left for the squares of one card
    let cols = 1; while (cols < most && freeH(cols) < 95) cols++;                                       // few columns = a longer history in each
    const cw = (w - 10 * (cols - 1)) / cols - 22, free = freeH(cols), strip = free < 80;
    const cell = strip ? 15 : clamp(Math.min(Math.floor(free / 7), Math.floor(cw / 22)) - 3, 9, 20);
    return { cols, strip, cell, n: Math.max(4, Math.min(strip ? 60 : 53, Math.floor((cw + 3) / (cell + 3)))) };
  };
  const tip = (x, k, anchor, kbd) => { const n = W.habitCount(data().log, x.id, k); showTip(anchor, x.color, h('div', { class: 'tip-k', text: x.name }), h('div', { class: 'tip-t', text: nice(k) }), h('div', { class: 'tip-r' }, h('span', { class: 'pill' + (n >= x.target ? ' done' : ''), text: L.tip(n, x.target) })), forGoal(x), h('div', { class: 'tip-f', text: kbd ? L.tipKbd : L.tipKeys })); };
  const forGoal = x => { const t = x.goal && W.goalCell(goalRead(x.goal.tile), x.goal.key.split('.')[0]).t.trim(); return t ? h('div', { class: 'tip-n', text: L.forGoal(t) }) : null; };
  const status = () => { const { habits, log } = data(), now = habits.map(x => W.habitNow(log, x, day)); ctx.setStatus(habits.length ? L.today(now.filter(n => n.done).length, now.filter(n => n.done || n.must).length) : ''); };
  const bump = (card, k) => { write({ log: W.habitBump(data().log, card.x.id, k, card.x.target) }); card.paint(); status(); };
  const makeCard = (x, lay) => {
    const btn = h('button', { class: 'hb-c', type: 'button' }), num = h('b'), stats = h('small'), heat = h('div', { class: 'hb-h' + (lay.strip ? ' strip' : ''), 'aria-hidden': 'true' });
    const el = h('section', { class: 'hb-k' }, h('div', { class: 'hb-t' }, h('div', { class: 'hb-n' }, h('span', { text: x.name, title: x.name }), h('div', { class: 'hb-m' }, num, stats)), btn), heat);
    el.style.setProperty('--c', `var(--${x.color})`); el.style.setProperty('--s', lay.cell + 'px');
    const days = lay.strip ? Array.from({ length: lay.n }, (_, i) => W.addDays(day, i - lay.n + 1)) : W.habitWeeks(day, lay.n).flat();
    const sq = new Map();
    heat.append(...days.map(k => { const e = h('i', k ? { 'data-d': k } : { class: 'off' }); if (k) sq.set(k, e); return e; }));
    const card = { x, btn, sq, paint() {
      const { log } = data(), now = W.habitNow(log, x, day), n = now.count, st = W.habitStats(log, x, day);
      for (const [k, e] of sq) e.className = 'l' + W.habitLevel(W.habitCount(log, x.id, k), x.target) + (k === day ? ' now' : '') + (x.days && !W.habitDue(x, W.dayNo(k)) ? ' rest' : '');
      btn.classList.toggle('on', n >= x.target);
      btn.textContent = x.target > 1 && n < x.target ? `${n}/${x.target}` : '✓';
      num.textContent = st.streak ? L.span(st.streak, W.habitUnit(x)) : now.off ? L.rest : L.noStreak; num.className = st.streak ? 'on' : '';
      stats.textContent = [x.per ? L.week(now.got, now.plan) : now.off && st.streak ? L.rest : '', st.total ? L.stats(st.best, st.total) : ''].filter(Boolean).join(' · ');
      card.cursor();
    }, cursor() {
      const k = W.addDays(day, -back), own = cards[pos] === card && document.activeElement === btn;
      for (const e of sq.values()) e.classList.remove('cur');
      const on = own && back ? k : day; if (own && sq.has(on)) sq.get(on).classList.add('cur');
      btn.setAttribute('aria-label', L.mark(x.name, nice(on), W.habitCount(data().log, x.id, on), x.target));
      if (own && inner === id && sq.has(on)) tip(x, on, sq.get(on), true);
    } };
    btn.addEventListener('click', () => bump(card, W.addDays(day, document.activeElement === btn ? -back : 0)));
    btn.addEventListener('focus', () => { if (cards[pos] !== card) back = 0; pos = cards.indexOf(card); card.cursor(); });
    btn.addEventListener('blur', () => { back = 0; hideTip(); for (const e of sq.values()) e.classList.remove('cur'); });
    heat.addEventListener('click', e => { const k = e.target.dataset.d; if (k) { bump(card, k); tip(x, k, e.target); } });
    heat.addEventListener('pointerover', e => { const k = e.target.dataset.d; if (k && e.pointerType !== 'touch') tip(x, k, e.target); else hideTip(); });
    heat.addEventListener('pointerleave', hideTip);
    return { card, el };
  };
  const draw = () => {
    hideTip();
    const { habits } = data();
    if (!habits.length) {
      cards = []; status();
      root.className = 'hb blank';
      root.replaceChildren(h('p', { text: L.start }), h('div', { class: 'chips' }, L.ideas.map((name, i) => { const b = h('button', { class: 'chip', type: 'button', onclick: () => { write({ habits: [{ id: uid(), name, color: W.HUES[(i * 3 + 4) % 8], target: 1 }] }); draw(); enterTile(id); } }, name); b.style.setProperty('--c', `var(--${W.HUES[(i * 3 + 4) % 8]})`); return b; }), h('button', { class: 'chip', type: 'button', onclick: configure }, L.own)));
      return;
    }
    const held = cards.some(c => c.btn === document.activeElement), lay = layout(habits.length);
    root.className = 'hb'; root.style.setProperty('--n', lay.cols);
    const made = habits.map(x => makeCard(x, lay));
    cards = made.map(m => m.card); pos = clamp(pos, 0, cards.length - 1);
    root.replaceChildren(...made.map(m => m.el)); cards.forEach(c => c.paint()); status();
    if (held) cards[pos].btn.focus();
  };
  root.addEventListener('keydown', e => {
    const c = cards[pos]; if (!c || e.target !== c.btn || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyS') { e.preventDefault(); openHabitStats(id, c.x.id); return; }
    const dir = DIRS[e.code]; if (!dir) return;
    e.preventDefault();
    if (dir === 'u' || dir === 'd') { const n = clamp(pos + (dir === 'd' ? 1 : -1), 0, cards.length - 1); if (n !== pos) { cards[n].btn.focus(); cards[n].btn.scrollIntoView({ block: 'nearest' }); } }
    else { back = clamp(back + (dir === 'l' ? 1 : -1), 0, c.sq.size - 1); if (!c.sq.has(W.addDays(day, -back))) back--; c.cursor(); }
  });
  const configure = () => {
    const d = data(), name = mkText(S.cf.name, it.cfg.name, S.cf.namePh, 40);
    const ed = listEditor(d.habits, x => {
      const n = mkText(L.name, x.name, L.namePh, 60), t = h('input', { class: 'fi hb-num', type: 'number', min: 1, max: 20, value: x.target, 'aria-label': L.target, title: L.target }), hue = huePicker(x.color), when = whenPicker(x);
      return { el: h('div', { class: 'led-f' }, n, hue.el, when.el, t), read: () => ({ ...x, ...when.read(), id: x.id, name: n.value.trim(), color: hue.read(), target: clamp(parseInt(t.value, 10) || 1, 1, 20) }), focus: () => n.focus() };
    }, () => ({ id: uid(), name: '', color: W.HUES[(ed.read().length * 3 + 4) % 8], target: 1 }), W.HABITS_MAX);
    cfgModal(MODULES.habits.title, [fld(S.cf.name, name), h('h3', { text: L.habits }), h('div', { class: 'note', text: L.hint }), ed.el], () => {
      const old = state.data[id], habits = ed.read().filter(x => x.name), gone = d.habits.filter(x => !habits.some(y => y.id === x.id));
      const log = { ...d.log }; for (const x of gone) delete log[x.id];
      write({ habits, log }); applyCfg(it, ctx, { name: name.value.trim() });
      closeLayer(); draw();
      if (gone.length) {
        pushUndo(() => { if (!state.ws.some(w => w.items.some(i => i.id === id))) return; state.data[id] = old; save(); renderAll(); });
        toast(L.removed, S.undo, undo, 8000);
      }
    });
    if (!d.habits.length) ed.add({ id: uid(), name: '', color: W.HUES[4], target: 1 }, true);
  };
  draw();
  const ro = globalThis.ResizeObserver ? new ResizeObserver(([e]) => { const { width: w, height: hh } = e.contentRect; if (Math.abs(w - size.w) > 1 || Math.abs(hh - size.h) > 1) { size = { w, h: hh }; if (cards.length) draw(); } }) : null;
  if (ro) ro.observe(root);
  return {
    extra: () => data().habits.length ? [{ label: L.stat.menu, hint: '', run: () => openHabitStats(id) }] : [],      // more entries for the tile menu and the command bar
    refresh: draw, configure, destroy: () => { if (ro) ro.disconnect(); hideTip(); },
    tick: () => { const d = W.dayKey(new Date()); if (d !== day) { day = d; back = 0; draw(); } },
    show: own => { const i = cards.findIndex(c => c.x.id === own); if (i >= 0) pos = i; enterTile(id); if (cards[pos] && root.scrollIntoView) cards[pos].btn.scrollIntoView({ block: 'nearest' }); },
    enter: () => { const b = cards.length ? cards[pos].btn : root.querySelector('.chip'); if (!b) return false; inner = id; b.focus(); if (cards.length) cards[pos].cursor(); },
  };
};

/* ═════════════ rates: NBU official rates, Monobank buy/sell, crypto (Binance bid/ask) ═════════════ */
const NBU_ORIGIN = 'https://bank.gov.ua/*', MONO_ORIGIN = 'https://api.monobank.ua/*', BINANCE_ORIGIN = 'https://data-api.binance.vision/*', RKEY = 'hud.rates';
const RATE_ORIGIN = { nbu: NBU_ORIGIN, mono: MONO_ORIGIN, crypto: BINANCE_ORIGIN };
const RATE_TTL = { nbu: 3600e3, mono: 300e3, crypto: 60e3 };             // Monobank allows one request a minute
const ratesCache = {
  read() {                                                              // one entry per source; the 0.5 single-source shape is still understood
    try { const j = JSON.parse(localStorage.getItem(RKEY)); if (!j) return {}; return j.today ? { nbu: j } : j; } catch { return {}; }
  },
  write(v) { try { localStorage.setItem(RKEY, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const getJson = async url => { const r = await fetch(url); if (!r.ok) throw new Error(r.status); return r.json(); };
async function fetchNbu() {
  const today = W.parseNbu(await getJson(W.NBU));
  if (!today) throw new Error('empty');
  let prev = null;
  try {
    const y = new Date(); y.setDate(y.getDate() - 1);
    prev = W.parseNbu(await getJson(`${W.NBU}&date=${W.nbuDate(y)}`));
    if (prev && prev.date === today.date) prev = null;          // weekends and holidays repeat the last published day
  } catch { /* the change column is optional */ }
  return { ts: Date.now(), today, prev };
}
async function fetchMono() {
  const rows = W.parseMono(await getJson(W.MONO));
  if (!rows) throw new Error('empty');
  return { ts: Date.now(), rows };
}
async function fetchCrypto(coins, quote) {
  const rows = {};
  await Promise.all(coins.map(async c => { try { const t = W.parseTicker(await getJson(W.BINANCE + c + quote)); if (t) rows[c] = t; } catch { /* a pair that does not exist is simply left out */ } }));
  if (!Object.keys(rows).length) throw new Error('empty');
  return { ts: Date.now(), quote, rows };
}
const currencyName = code => { try { return new Intl.DisplayNames([S.lang], { type: 'currency' }).of(code) || code; } catch { return code; } };

MODULES.rates.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'fx' });
  body.append(root);
  let cache = ratesCache.read(), dead = false, failed = false, needAccess = false, loading = false;
  const c = () => W.ratesCfg(it.cfg);
  const num = (v, d) => new Intl.NumberFormat(S.locale, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  // rows for the current source: { label, title, buy, sell, value, pct, unit }
  const build = x => {
    if (x.source === 'nbu') {
      const e = cache.nbu; if (!e) return null;
      return { stamp: S.fx.src.nbu + ' ' + (e.today.date || ''), rows: x.codes.filter(k => k !== x.base).map(k => {
        const v = W.convert(e.today.rates, x.amount, k, x.base), pv = e.prev ? W.convert(e.prev.rates, x.amount, k, x.base) : null;
        return { label: k, title: currencyName(k), value: v, pct: x.change && v !== null && pv ? (v - pv) / pv * 100 : null, unit: x.base };
      }) };
    }
    if (x.source === 'mono') {
      const e = cache.mono; if (!e) return null;
      return { stamp: S.fx.src.mono, rows: x.codes.filter(k => k !== 'UAH').map(k => {
        const r = e.rows[k] || {};
        return { label: k, title: currencyName(k), buy: r.buy ? r.buy * x.amount : null, sell: r.sell ? r.sell * x.amount : null, value: r.cross ? r.cross * x.amount : null, unit: 'UAH' };
      }), pair: true };
    }
    const e = cache.crypto; if (!e || e.quote !== x.quote) return null;
    return { stamp: S.fx.src.crypto, rows: x.coins.map(k => {
      const r = e.rows[k];
      return { label: k, title: k + '/' + x.quote, buy: r && r.bid ? r.bid * x.amount : null, sell: r && r.ask ? r.ask * x.amount : null, value: r ? r.last * x.amount : null, pct: r && x.change ? r.change : null, unit: x.quote };
    }), pair: true };
  };
  const draw = () => {
    const x = c(), view = build(x);
    if (!view) {
      const msg = needAccess ? S.fx.setupHint : failed ? S.fx.fail : S.fx.loading;
      return root.replaceChildren(h('div', { class: 'fx-empty' }, h('div', { class: 'note', text: msg }),
        needAccess ? h('button', { class: 'btn main', onclick: configure }, S.fx.setup) : failed ? h('button', { class: 'btn', onclick: () => load(true) }, S.fx.retry) : null));
    }
    if (!view.rows.length) return root.replaceChildren(h('div', { class: 'empty', text: S.fx.empty }));
    const two = view.pair && view.rows.some(r => r.buy !== null || r.sell !== null);
    root.style.setProperty('--fxn', two ? 2 : 1);
    const price = (v, r) => v === null ? '—' : num(v, x.decimals);
    root.toggleAttribute('data-two', two);
    root.replaceChildren(
      ...[two ? h('div', { class: 'fx-r fx-h' }, h('span'), h('span', { text: S.fx.buy, title: S.fx.buyHint }), h('span', { text: S.fx.sell, title: S.fx.sellHint }), h('span')) : null].filter(Boolean),
      ...view.rows.map(r => {
        const pct = r.pct;
        const cells = two
          ? [h('b', { class: 'fx-v' }, price(r.buy !== null ? r.buy : r.value, r)), h('b', { class: 'fx-v' }, price(r.sell !== null ? r.sell : r.value, r))]
          : [h('b', { class: 'fx-v' }, price(r.value, r), h('small', { text: ' ' + r.unit }))];
        return h('div', { class: 'fx-r', title: r.title },
          h('span', { class: 'fx-c' }, x.amount !== 1 ? num(x.amount, 0) + ' ' : '', r.label), ...cells,
          h('span', { class: 'fx-d ' + (pct === null || pct === undefined || Math.abs(pct) < 0.005 ? '' : pct > 0 ? 'up' : 'dn') }, pct === null || pct === undefined ? '' : (pct > 0 ? '▲ ' : pct < 0 ? '▼ ' : '') + num(Math.abs(pct), 2) + '%'));
      }));
    ctx.setStatus(`${view.stamp}${two ? ' · ' + S.fx.unit(view.rows[0].unit) : ''}${failed ? ' · ' + S.fx.offline : ''}`);
  };
  const load = async force => {
    if (loading) return;
    const x = c(), e = cache[x.source];
    const fresh = e && Date.now() - e.ts < RATE_TTL[x.source] && !force && (x.source !== 'crypto' || (e.quote === x.quote && x.coins.every(k => e.rows[k])));
    if (fresh) return;
    loading = true;
    try {
      if (!(await hasOrigin(RATE_ORIGIN[x.source]))) { needAccess = true; return; }
      needAccess = false;
      cache[x.source] = x.source === 'nbu' ? await fetchNbu() : x.source === 'mono' ? await fetchMono() : await fetchCrypto(x.coins, x.quote);
      ratesCache.write(cache); failed = false;
    } catch { failed = true; }
    finally { loading = false; if (!dead) draw(); }
  };
  const configure = () => {
    const x = c();
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const source = mkSel(S.fx.source, ['nbu', 'mono', 'crypto'].map(v => [v, S.fx.srcLong[v]]), x.source);
    const known = () => source.value === 'mono' && cache.mono ? Object.keys(cache.mono.rows).sort() : cache.nbu ? Object.keys(cache.nbu.today.rates).sort() : [];
    const list = h('datalist', { id: 'fx-codes' }, known().map(k => h('option', { value: k, label: currencyName(k) })));
    const codeEd = listEditor(x.codes, k => {
      const i = h('input', { class: 'fi fx-code', value: k, list: 'fx-codes', maxlength: 3, placeholder: S.fx.codePh, 'aria-label': S.fx.codes, autocomplete: 'off', spellcheck: 'false' });
      return { el: i, read: () => i.value.trim().toUpperCase(), focus: () => i.focus() };
    }, () => '', 8);
    const coinEd = listEditor(x.coins, k => {
      const i = h('input', { class: 'fi fx-code', value: k, maxlength: 10, placeholder: S.fx.coinPh, 'aria-label': S.fx.coins, autocomplete: 'off', spellcheck: 'false' });
      return { el: i, read: () => i.value.trim().toUpperCase(), focus: () => i.focus() };
    }, () => '', 8);
    const base = h('input', { class: 'fi', value: x.base, list: 'fx-codes', maxlength: 3, 'aria-label': S.fx.base, autocomplete: 'off', spellcheck: 'false' });
    const quote = mkSel(S.fx.quote, W.QUOTES.map(q => [q, q]), x.quote);
    const amount = h('input', { class: 'fi', type: 'number', min: '0.000001', step: 'any', value: String(x.amount), 'aria-label': S.fx.amount });
    const dec = mkSel(S.fx.decimals, [0, 1, 2, 3, 4, 5, 6].map(n => [n, String(n)]), x.decimals), chg = mkChk(x.change);
    const fiat = h('div', { class: 'fx-p' }, h('h3', { text: S.fx.codes }), h('div', { class: 'note', text: S.fx.pickHint }), codeEd.el);
    const nbuOnly = h('div', { class: 'fx-p' }, fld(S.fx.base, base));
    const monoNote = h('div', { class: 'note fx-p', text: S.fx.monoNote });
    const crypto = h('div', { class: 'fx-p' }, h('h3', { text: S.fx.coins }), h('div', { class: 'note', text: S.fx.coinHint }), coinEd.el, fld(S.fx.quote, quote));
    const show = () => { const s = source.value; fiat.hidden = s === 'crypto'; nbuOnly.hidden = s !== 'nbu'; monoNote.hidden = s !== 'mono'; crypto.hidden = s !== 'crypto'; };
    source.addEventListener('change', show); show();
    cfgModal(MODULES.rates.title, [fld(S.cf.name, name), fld(S.fx.source, source), nbuOnly, monoNote, fiat, crypto, list,
      fld(S.fx.amount, amount), fld(S.fx.decimals, dec), chkRow(S.fx.change, chg)], async () => {
      const s = source.value, b = base.value.trim().toUpperCase(), codes = codeEd.read().filter(Boolean), coins = coinEd.read().filter(Boolean);
      const kn = known();
      const bad = s === 'crypto' ? coins.find(k => !/^[A-Z0-9]{2,10}$/.test(k))
        : [...(s === 'nbu' ? [b] : []), ...codes].find(k => !/^[A-Z]{3}$/.test(k) || (kn.length && !kn.includes(k) && k !== 'UAH'));
      if (bad) return toast(S.fx.badCode(bad));
      if (!(await ensureOrigin(RATE_ORIGIN[s]))) return toast(S.fx.denied);
      applyCfg(it, ctx, { name: name.value.trim(), source: s, base: b || 'UAH', codes, coins, quote: quote.value, amount: +amount.value > 0 ? +amount.value : 1, decimals: +dec.value, change: chg.checked });
      closeLayer(); needAccess = false; failed = false; draw(); load(true);
    });
  };
  draw(); load(false);
  const iv = setInterval(() => load(false), 60e3);
  return { destroy() { dead = true; clearInterval(iv); }, refresh: () => load(true), configure, enter: () => { if (needAccess) configure(); else load(true); return false; } };
};

/* ═════════════ ambient sounds ═════════════ */
// Engines outlive the tile's DOM: switching workspace or saving settings redraws the tiles, but the sound keeps playing.
const ambient = new Map();                          // tile id -> { eng, it, sleepAt, lastRun }
function ambientRec(it) {
  let r = ambient.get(it.id);
  if (!r) { r = { eng: W.createAmbient(window.AudioContext || window.webkitAudioContext, () => new Audio()), it, sleepAt: 0, lastRun: !!state.timer.running, onChange: null };
    r.eng.onChange = () => r.onChange && r.onChange();
    ambient.set(it.id, r); }
  r.it = it;
  return r;
}
const stopAmbient = (r, id) => { r.eng.destroy(); ambient.delete(id); };
async function ambientPlay(r, c) {
  try { await r.eng.play(); r.sleepAt = c.sleepMin ? Date.now() + c.sleepMin * 60e3 : 0; return true; }
  catch { toast(S.am.blocked); return false; }
}
function ambientTick() {
  for (const [id, r] of ambient) {
    if (!state.ws.some(w => w.items.some(i => i.id === id))) { stopAmbient(r, id); continue; }   // tile was deleted
    const c = W.ambientCfg(r.it.cfg), running = !!state.timer.running;
    if (c.withTimer && running !== r.lastRun) { if (running) ambientPlay(r, c); else r.eng.pause().catch(() => {}); }
    r.lastRun = running;
    if (r.eng.playing && r.sleepAt) {
      const left = r.sleepAt - Date.now();
      if (left <= 0) { r.sleepAt = 0; r.eng.setMaster(c.master); r.eng.pause().catch(() => {}); }
      else if (left < 10e3) r.eng.setMaster(c.master * left / 10e3);        // fade out over the last ten seconds
    }
  }
}

MODULES.ambient.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'am' });
  body.append(root);
  const rec = ambientRec(it);
  let c = W.ambientCfg(it.cfg), go, info, master, rows = {};
  const nameOf = id => S.am.names[id] || (c.custom.find(x => x.id === id) || {}).name || id;
  const sync = () => {
    for (const [id, row] of Object.entries(rows)) { const bad = rec.eng.failed(id); row.classList.toggle('bad', bad); row.title = bad ? S.am.loadFail : (S.am.credit[id] || ''); }
    const on = rec.eng.playing;
    go.textContent = on ? S.am.pause : S.am.play;
    go.classList.toggle('main', !on);
    const left = on && rec.sleepAt ? Math.max(0, Math.ceil((rec.sleepAt - Date.now()) / 60e3)) : 0;
    info.textContent = left ? S.am.sleepIn(left) : '';
    root.classList.toggle('on', on);
  };
  const draw = () => {
    c = W.ambientCfg(it.cfg);
    rec.eng.setSources(c.custom); rec.eng.setLevels(c.levels); rec.onChange = () => sync();
    if (!rec.sleepAt || !rec.eng.playing) rec.eng.setMaster(c.master);
    go = h('button', { class: 'btn main am-go', type: 'button', onclick: async () => { if (rec.eng.playing) await rec.eng.pause(); else await ambientPlay(rec, W.ambientCfg(it.cfg)); sync(); } }, S.am.play);
    info = h('span', { class: 'am-i' });
    master = h('input', { type: 'range', min: 0, max: 100, step: 5, value: String(Math.round(c.master * 100)), 'aria-label': S.am.master, class: 'am-m' });
    master.addEventListener('input', () => rec.eng.setMaster(master.value / 100));
    master.addEventListener('change', () => { it.cfg.master = master.value / 100; save(); });
    rows = {};
    const rowEls = c.sounds.map(id => {
      const r = h('input', { type: 'range', min: 0, max: 100, step: 5, value: String(Math.round(c.levels[id] * 100)), 'aria-label': S.am.level(nameOf(id)) });
      r.addEventListener('input', () => rec.eng.setLevel(id, r.value / 100));
      r.addEventListener('change', () => { it.cfg.levels = { ...W.ambientCfg(it.cfg).levels, [id]: r.value / 100 }; save(); });
      const row = h('label', { class: 'am-r' }, h('span', { class: 'am-n', text: nameOf(id) }), r);
      rows[id] = row;
      return row;
    });
    root.replaceChildren(h('div', { class: 'am-top' }, go, h('label', { class: 'am-v', title: S.am.master }, master), info), ...(rowEls.length ? rowEls : [h('div', { class: 'empty', text: S.am.empty })]));
    sync();
  };
  const configure = () => {
    const x = W.ambientCfg(it.cfg);
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const boxes = W.SOUNDS.map(id => ({ id, el: mkChk(x.sounds.includes(id)) }));
    const ed = listEditor(x.custom, cu => {
      const n = mkText(S.am.customName, cu.name, S.am.customName, 24), u = mkText(S.am.customUrl, cu.url, S.am.customUrl, 500);
      return { el: h('div', { class: 'led-f' }, n, u), read: () => ({ id: cu.id, name: n.value.trim(), url: u.value.trim() }), focus: () => n.focus() };
    }, () => ({ id: 'c' + uid().slice(0, 5), name: '', url: '' }), W.CUSTOM_MAX);
    const sleep = mkSel(S.am.sleep, W.SLEEP_OPTIONS.map(m => [m, m ? S.am.sleepOpt(m) : S.am.sleepOff]), x.sleepMin), wt = mkChk(x.withTimer);
    cfgModal(MODULES.ambient.title, [fld(S.cf.name, name), h('h3', { text: S.am.sounds }), h('div', { class: 'note', text: S.am.streamNote }), ...boxes.map(b => chkRow(S.am.names[b.id], b.el)),
      h('h3', { text: S.am.custom }), h('div', { class: 'note', text: S.am.customNote }), ed.el, h('h3', { text: S.am.options }), fld(S.am.sleep, sleep), chkRow(S.am.withTimer, wt)], () => {
      const custom = ed.read().filter(z => z.name || z.url);
      if (custom.some(z => !z.name || !/^https:\/\/[^\s/]+\S*$/i.test(z.url))) return toast(S.am.badCustom);
      const keep = x.sounds.filter(id => custom.some(z => z.id === id));                 // custom sounds already shown stay shown
      const added = custom.map(z => z.id).filter(id => !keep.includes(id));
      applyCfg(it, ctx, { name: name.value.trim(), custom, sounds: [...boxes.filter(b => b.el.checked).map(b => b.id), ...keep, ...added], sleepMin: +sleep.value, withTimer: wt.checked });
      draw(); closeLayer();
    });
  };
  draw();
  return {
    tick: sync, refresh: draw, configure,
    enter: () => { go.focus(); },
  };
};

/* ═════════════ air-raid alerts (Ukraine): alert status per oblast (two interchangeable sources), a schematic
   map, and an estimate derived from how the alert area has been spreading. Optionally, live drone/missile tracks
   from kudyletyt.com, an independent, unofficial OSINT project (off by default) — see docs/WIDGETS.md for what
   both the sources and the estimate can and cannot tell you. ═════════════ */
const ALERTS_ORIGIN = 'https://api.alerts.in.ua/*', KUDYLETYT_ORIGIN = 'https://api.kudyletyt.com/*';
const AKEY = 'hud.alerts', ALERTS_POLL = 30e3, TRACKS_POLL = 20e3;
const alertsCache = {
  read() { try { const j = JSON.parse(localStorage.getItem(AKEY)); return j && isObjGuard(j) ? j : {}; } catch { return {}; } },
  write(v) { try { localStorage.setItem(AKEY, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const isObjGuard = v => v && typeof v === 'object' && !Array.isArray(v);
async function fetchAlerts(token) {
  const r = await fetch(W.ALERTS_ENDPOINT, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error(r.status);
  const raw = JSON.parse(await r.text());                        // the body is itself a JSON string, e.g. "RNNNN…"
  if (typeof raw !== 'string' || raw.length !== W.OBLASTS.length) throw new Error('shape');
  return { ts: Date.now(), raw };
}
// kudyletyt.com's own mirror of the official feed: an "active alerts only" list, at State (oblast), District (raion)
// or Community (hromada) granularity, with no parent-oblast field of its own — resolved below via the id lookup.
// Every region id kudyletyt.com's /regions hierarchy lists (oblast, raion and hromada), mapped to the oblast it
// sits in. Built once from that endpoint's own data (not fetched live: a ~1600-entry lookup baked in here keeps
// every poll to a single request). A raion/hromada alert is real partial status, not a whole-oblast one — the
// gap this closes versus matching by name alone (which could only ever see whole-oblast rows).
const KUDYLETYT_REGION_OBLAST = {'3':'khmelnytskyi', '4':'vinnytsia', '5':'rivne', '8':'volyn', '9':'dnipropetrovsk', '10':'zhytomyr', '11':'zakarpattia', '12':'zaporizhzhia', '13':'ivano-frankivsk', '14':'kyiv-oblast', '15':'kirovohrad', '16':'luhansk', '17':'mykolaiv', '18':'odesa', '19':'poltava', '20':'sumy', '21':'ternopil', '22':'kharkiv', '23':'kherson', '24':'cherkasy', '25':'chernihiv', '26':'chernivtsi', '27':'lviv', '28':'donetsk', '31':'kyiv-city', '32':'vinnytsia', '33':'vinnytsia', '34':'vinnytsia', '35':'vinnytsia', '36':'vinnytsia', '37':'vinnytsia', '38':'volyn', '39':'volyn', '40':'volyn', '41':'volyn', '42':'dnipropetrovsk', '43':'dnipropetrovsk', '44':'dnipropetrovsk', '45':'dnipropetrovsk', '46':'dnipropetrovsk', '47':'dnipropetrovsk', '48':'dnipropetrovsk', '49':'donetsk', '50':'donetsk', '51':'donetsk', '52':'donetsk', '53':'donetsk', '54':'donetsk', '55':'donetsk', '56':'donetsk', '57':'zhytomyr', '58':'zhytomyr', '59':'zhytomyr', '60':'zhytomyr', '61':'zakarpattia', '62':'zakarpattia', '63':'zakarpattia', '64':'zakarpattia', '65':'zakarpattia', '66':'zakarpattia', '67':'ivano-frankivsk', '68':'ivano-frankivsk', '69':'ivano-frankivsk', '70':'ivano-frankivsk', '71':'ivano-frankivsk', '72':'ivano-frankivsk', '73':'kyiv-oblast', '74':'kyiv-oblast', '75':'kyiv-oblast', '76':'kyiv-oblast', '77':'kyiv-oblast', '78':'kyiv-oblast', '79':'kyiv-oblast', '80':'kirovohrad', '81':'kirovohrad', '82':'kirovohrad', '83':'kirovohrad', '84':'luhansk', '85':'luhansk', '86':'luhansk', '87':'luhansk', '88':'lviv', '89':'lviv', '90':'lviv', '91':'lviv', '92':'lviv', '93':'lviv', '94':'lviv', '95':'mykolaiv', '96':'mykolaiv', '97':'mykolaiv', '98':'mykolaiv', '99':'odesa', '100':'odesa', '101':'odesa', '102':'odesa', '103':'odesa', '104':'odesa', '105':'odesa', '106':'poltava', '107':'poltava', '108':'poltava', '109':'poltava', '110':'rivne', '111':'rivne', '112':'rivne', '113':'rivne', '114':'sumy', '115':'sumy', '116':'sumy', '117':'sumy', '118':'sumy', '119':'ternopil', '120':'ternopil', '121':'ternopil', '122':'kharkiv', '123':'kharkiv', '124':'kharkiv', '125':'kharkiv', '126':'kharkiv', '127':'kharkiv', '128':'kharkiv', '129':'kherson', '130':'kherson', '131':'kherson', '132':'kherson', '133':'kherson', '134':'khmelnytskyi', '135':'khmelnytskyi', '136':'khmelnytskyi', '137':'chernivtsi', '138':'chernivtsi', '139':'chernivtsi', '140':'chernihiv', '141':'chernihiv', '142':'chernihiv', '143':'chernihiv', '144':'chernihiv', '145':'zaporizhzhia', '146':'zaporizhzhia', '147':'zaporizhzhia', '148':'zaporizhzhia', '149':'zaporizhzhia', '150':'cherkasy', '151':'cherkasy', '152':'cherkasy', '153':'cherkasy', '154':'vinnytsia', '155':'vinnytsia', '156':'vinnytsia', '157':'vinnytsia', '158':'vinnytsia', '159':'vinnytsia', '160':'vinnytsia', '161':'vinnytsia', '162':'vinnytsia', '163':'vinnytsia', '164':'vinnytsia', '165':'vinnytsia', '166':'vinnytsia', '167':'vinnytsia', '168':'vinnytsia', '169':'vinnytsia', '170':'vinnytsia', '171':'vinnytsia', '172':'vinnytsia', '173':'vinnytsia', '174':'vinnytsia', '175':'vinnytsia', '176':'vinnytsia', '177':'vinnytsia', '178':'vinnytsia', '179':'vinnytsia', '180':'vinnytsia', '181':'vinnytsia', '182':'vinnytsia', '183':'vinnytsia', '184':'vinnytsia', '185':'vinnytsia', '186':'vinnytsia', '187':'vinnytsia', '188':'vinnytsia', '189':'vinnytsia', '190':'vinnytsia', '191':'vinnytsia', '192':'vinnytsia', '193':'vinnytsia', '194':'vinnytsia', '195':'vinnytsia', '196':'vinnytsia', '197':'vinnytsia', '198':'vinnytsia', '199':'vinnytsia', '200':'vinnytsia', '201':'vinnytsia', '202':'vinnytsia', '203':'vinnytsia', '204':'vinnytsia', '205':'vinnytsia', '206':'vinnytsia', '207':'vinnytsia', '208':'vinnytsia', '209':'vinnytsia', '210':'vinnytsia', '211':'vinnytsia', '212':'vinnytsia', '213':'vinnytsia', '214':'vinnytsia', '215':'vinnytsia', '216':'vinnytsia', '217':'volyn', '218':'volyn', '219':'volyn', '220':'volyn', '221':'volyn', '222':'volyn', '223':'volyn', '224':'volyn', '225':'volyn', '226':'volyn', '227':'volyn', '228':'volyn', '229':'volyn', '230':'volyn', '231':'volyn', '232':'volyn', '233':'volyn', '234':'volyn', '235':'volyn', '236':'volyn', '237':'volyn', '238':'volyn', '239':'volyn', '240':'volyn', '241':'volyn', '242':'volyn', '243':'volyn', '244':'volyn', '245':'volyn', '246':'volyn', '247':'volyn', '248':'volyn', '249':'volyn', '250':'volyn', '251':'volyn', '252':'volyn', '253':'volyn', '254':'volyn', '255':'volyn', '256':'volyn', '257':'volyn', '258':'volyn', '259':'volyn', '260':'volyn', '261':'volyn', '262':'volyn', '263':'volyn', '264':'volyn', '265':'volyn', '266':'volyn', '267':'volyn', '268':'volyn', '269':'volyn', '270':'volyn', '271':'dnipropetrovsk', '272':'dnipropetrovsk', '273':'dnipropetrovsk', '274':'dnipropetrovsk', '275':'dnipropetrovsk', '276':'dnipropetrovsk', '277':'dnipropetrovsk', '278':'dnipropetrovsk', '279':'dnipropetrovsk', '280':'dnipropetrovsk', '281':'dnipropetrovsk', '282':'dnipropetrovsk', '283':'dnipropetrovsk', '284':'dnipropetrovsk', '285':'dnipropetrovsk', '286':'dnipropetrovsk', '287':'dnipropetrovsk', '288':'dnipropetrovsk', '289':'dnipropetrovsk', '290':'dnipropetrovsk', '291':'dnipropetrovsk', '292':'dnipropetrovsk', '293':'dnipropetrovsk', '294':'dnipropetrovsk', '295':'dnipropetrovsk', '296':'dnipropetrovsk', '297':'dnipropetrovsk', '298':'dnipropetrovsk', '299':'dnipropetrovsk', '300':'dnipropetrovsk', '301':'dnipropetrovsk', '302':'dnipropetrovsk', '303':'dnipropetrovsk', '304':'dnipropetrovsk', '305':'dnipropetrovsk', '306':'dnipropetrovsk', '307':'dnipropetrovsk', '308':'dnipropetrovsk', '309':'dnipropetrovsk', '310':'dnipropetrovsk', '311':'dnipropetrovsk', '312':'dnipropetrovsk', '313':'dnipropetrovsk', '314':'dnipropetrovsk', '315':'dnipropetrovsk', '316':'dnipropetrovsk', '317':'dnipropetrovsk', '318':'dnipropetrovsk', '319':'dnipropetrovsk', '320':'dnipropetrovsk', '321':'dnipropetrovsk', '322':'dnipropetrovsk', '323':'dnipropetrovsk', '324':'dnipropetrovsk', '325':'dnipropetrovsk', '326':'dnipropetrovsk', '327':'dnipropetrovsk', '328':'dnipropetrovsk', '329':'dnipropetrovsk', '330':'dnipropetrovsk', '331':'dnipropetrovsk', '332':'dnipropetrovsk', '333':'dnipropetrovsk', '334':'dnipropetrovsk', '335':'dnipropetrovsk', '336':'dnipropetrovsk', '337':'dnipropetrovsk', '338':'dnipropetrovsk', '339':'dnipropetrovsk', '340':'dnipropetrovsk', '341':'dnipropetrovsk', '342':'dnipropetrovsk', '343':'dnipropetrovsk', '344':'dnipropetrovsk', '345':'dnipropetrovsk', '346':'dnipropetrovsk', '347':'dnipropetrovsk', '348':'dnipropetrovsk', '349':'dnipropetrovsk', '350':'dnipropetrovsk', '351':'dnipropetrovsk', '352':'dnipropetrovsk', '353':'dnipropetrovsk', '354':'dnipropetrovsk', '355':'dnipropetrovsk', '356':'dnipropetrovsk', '357':'donetsk', '358':'donetsk', '359':'donetsk', '360':'donetsk', '361':'donetsk', '362':'donetsk', '363':'donetsk', '364':'donetsk', '365':'donetsk', '366':'donetsk', '367':'donetsk', '368':'donetsk', '369':'donetsk', '370':'donetsk', '371':'donetsk', '372':'donetsk', '373':'donetsk', '374':'donetsk', '375':'donetsk', '376':'donetsk', '377':'donetsk', '378':'donetsk', '379':'donetsk', '380':'donetsk', '381':'donetsk', '382':'donetsk', '383':'donetsk', '384':'donetsk', '385':'donetsk', '386':'donetsk', '387':'donetsk', '388':'donetsk', '389':'donetsk', '390':'donetsk', '391':'donetsk', '392':'donetsk', '393':'donetsk', '394':'donetsk', '395':'donetsk', '396':'donetsk', '397':'donetsk', '398':'donetsk', '399':'donetsk', '400':'donetsk', '401':'donetsk', '402':'donetsk', '403':'donetsk', '404':'donetsk', '405':'donetsk', '406':'donetsk', '407':'donetsk', '408':'donetsk', '409':'donetsk', '410':'donetsk', '411':'donetsk', '412':'donetsk', '413':'donetsk', '414':'donetsk', '415':'donetsk', '416':'donetsk', '417':'donetsk', '418':'donetsk', '419':'donetsk', '420':'donetsk', '421':'donetsk', '422':'donetsk', '423':'zhytomyr', '424':'zhytomyr', '425':'zhytomyr', '426':'zhytomyr', '427':'zhytomyr', '428':'zhytomyr', '429':'zhytomyr', '430':'zhytomyr', '431':'zhytomyr', '432':'zhytomyr', '433':'zhytomyr', '434':'zhytomyr', '435':'zhytomyr', '436':'zhytomyr', '437':'zhytomyr', '438':'zhytomyr', '439':'zhytomyr', '440':'zhytomyr', '441':'zhytomyr', '442':'zhytomyr', '443':'zhytomyr', '444':'zhytomyr', '445':'zhytomyr', '446':'zhytomyr', '447':'zhytomyr', '448':'zhytomyr', '449':'zhytomyr', '450':'zhytomyr', '451':'zhytomyr', '452':'zhytomyr', '453':'zhytomyr', '454':'zhytomyr', '455':'zhytomyr', '456':'zhytomyr', '457':'zhytomyr', '458':'zhytomyr', '459':'zhytomyr', '460':'zhytomyr', '461':'zhytomyr', '462':'zhytomyr', '463':'zhytomyr', '464':'zhytomyr', '465':'zhytomyr', '466':'zhytomyr', '467':'zhytomyr', '468':'zhytomyr', '469':'zhytomyr', '470':'zhytomyr', '471':'zhytomyr', '472':'zhytomyr', '473':'zhytomyr', '474':'zhytomyr', '475':'zhytomyr', '476':'zhytomyr', '477':'zhytomyr', '478':'zhytomyr', '479':'zhytomyr', '480':'zhytomyr', '481':'zhytomyr', '482':'zhytomyr', '483':'zhytomyr', '484':'zhytomyr', '485':'zhytomyr', '486':'zhytomyr', '487':'zhytomyr', '488':'zhytomyr', '489':'zakarpattia', '490':'zakarpattia', '491':'zakarpattia', '492':'zakarpattia', '493':'zakarpattia', '494':'zakarpattia', '495':'zakarpattia', '496':'zakarpattia', '497':'zakarpattia', '498':'zakarpattia', '499':'zakarpattia', '500':'zakarpattia', '501':'zakarpattia', '502':'zakarpattia', '503':'zakarpattia', '504':'zakarpattia', '505':'zakarpattia', '506':'zakarpattia', '507':'zakarpattia', '508':'zakarpattia', '509':'zakarpattia', '510':'zakarpattia', '511':'zakarpattia', '512':'zakarpattia', '513':'zakarpattia', '514':'zakarpattia', '515':'zakarpattia', '516':'zakarpattia', '517':'zakarpattia', '518':'zakarpattia', '519':'zakarpattia', '520':'zakarpattia', '521':'zakarpattia', '522':'zakarpattia', '523':'zakarpattia', '524':'zakarpattia', '525':'zakarpattia', '526':'zakarpattia', '527':'zakarpattia', '528':'zakarpattia', '529':'zakarpattia', '530':'zakarpattia', '531':'zakarpattia', '532':'zakarpattia', '533':'zakarpattia', '534':'zakarpattia', '535':'zakarpattia', '536':'zakarpattia', '537':'zakarpattia', '538':'zakarpattia', '539':'zakarpattia', '540':'zakarpattia', '541':'zakarpattia', '542':'zakarpattia', '543':'zakarpattia', '544':'zakarpattia', '545':'zakarpattia', '546':'zakarpattia', '547':'zakarpattia', '548':'zakarpattia', '549':'zakarpattia', '550':'zakarpattia', '551':'zakarpattia', '552':'zakarpattia', '553':'zaporizhzhia', '554':'zaporizhzhia', '555':'zaporizhzhia', '556':'zaporizhzhia', '557':'zaporizhzhia', '558':'zaporizhzhia', '559':'zaporizhzhia', '560':'zaporizhzhia', '561':'zaporizhzhia', '562':'zaporizhzhia', '563':'zaporizhzhia', '564':'zaporizhzhia', '565':'zaporizhzhia', '566':'zaporizhzhia', '567':'zaporizhzhia', '568':'zaporizhzhia', '569':'zaporizhzhia', '570':'zaporizhzhia', '571':'zaporizhzhia', '572':'zaporizhzhia', '573':'zaporizhzhia', '574':'zaporizhzhia', '575':'zaporizhzhia', '576':'zaporizhzhia', '577':'zaporizhzhia', '578':'zaporizhzhia', '579':'zaporizhzhia', '580':'zaporizhzhia', '581':'zaporizhzhia', '582':'zaporizhzhia', '583':'zaporizhzhia', '584':'zaporizhzhia', '585':'zaporizhzhia', '586':'zaporizhzhia', '587':'zaporizhzhia', '588':'zaporizhzhia', '589':'zaporizhzhia', '590':'zaporizhzhia', '591':'zaporizhzhia', '592':'zaporizhzhia', '593':'zaporizhzhia', '594':'zaporizhzhia', '595':'zaporizhzhia', '596':'zaporizhzhia', '597':'zaporizhzhia', '598':'zaporizhzhia', '599':'zaporizhzhia', '600':'zaporizhzhia', '601':'zaporizhzhia', '602':'zaporizhzhia', '603':'zaporizhzhia', '604':'zaporizhzhia', '605':'zaporizhzhia', '606':'zaporizhzhia', '607':'zaporizhzhia', '608':'zaporizhzhia', '609':'zaporizhzhia', '610':'zaporizhzhia', '611':'zaporizhzhia', '612':'zaporizhzhia', '613':'zaporizhzhia', '614':'zaporizhzhia', '615':'zaporizhzhia', '616':'zaporizhzhia', '617':'zaporizhzhia', '618':'zaporizhzhia', '619':'zaporizhzhia', '620':'ivano-frankivsk', '621':'ivano-frankivsk', '622':'ivano-frankivsk', '623':'ivano-frankivsk', '624':'ivano-frankivsk', '625':'ivano-frankivsk', '626':'ivano-frankivsk', '627':'ivano-frankivsk', '628':'ivano-frankivsk', '629':'ivano-frankivsk', '630':'ivano-frankivsk', '631':'ivano-frankivsk', '632':'ivano-frankivsk', '633':'ivano-frankivsk', '634':'ivano-frankivsk', '635':'ivano-frankivsk', '636':'ivano-frankivsk', '637':'ivano-frankivsk', '638':'ivano-frankivsk', '639':'ivano-frankivsk', '640':'ivano-frankivsk', '641':'ivano-frankivsk', '642':'ivano-frankivsk', '643':'ivano-frankivsk', '644':'ivano-frankivsk', '645':'ivano-frankivsk', '646':'ivano-frankivsk', '647':'ivano-frankivsk', '648':'ivano-frankivsk', '649':'ivano-frankivsk', '650':'ivano-frankivsk', '651':'ivano-frankivsk', '652':'ivano-frankivsk', '653':'ivano-frankivsk', '654':'ivano-frankivsk', '655':'ivano-frankivsk', '656':'ivano-frankivsk', '657':'ivano-frankivsk', '658':'ivano-frankivsk', '659':'ivano-frankivsk', '660':'ivano-frankivsk', '661':'ivano-frankivsk', '662':'ivano-frankivsk', '663':'ivano-frankivsk', '664':'ivano-frankivsk', '665':'ivano-frankivsk', '666':'ivano-frankivsk', '667':'ivano-frankivsk', '668':'ivano-frankivsk', '669':'ivano-frankivsk', '670':'ivano-frankivsk', '671':'ivano-frankivsk', '672':'ivano-frankivsk', '673':'ivano-frankivsk', '674':'ivano-frankivsk', '675':'ivano-frankivsk', '676':'ivano-frankivsk', '677':'ivano-frankivsk', '678':'ivano-frankivsk', '679':'ivano-frankivsk', '680':'ivano-frankivsk', '681':'ivano-frankivsk', '682':'kyiv-oblast', '683':'kyiv-oblast', '684':'kyiv-oblast', '685':'kyiv-oblast', '686':'kyiv-oblast', '687':'kyiv-oblast', '688':'kyiv-oblast', '689':'kyiv-oblast', '690':'kyiv-oblast', '691':'kyiv-oblast', '692':'kyiv-oblast', '693':'kyiv-oblast', '694':'kyiv-oblast', '695':'kyiv-oblast', '696':'kyiv-oblast', '697':'kyiv-oblast', '698':'kyiv-oblast', '699':'kyiv-oblast', '700':'kyiv-oblast', '701':'kyiv-oblast', '702':'kyiv-oblast', '703':'kyiv-oblast', '704':'kyiv-oblast', '705':'kyiv-oblast', '706':'kyiv-oblast', '707':'kyiv-oblast', '708':'kyiv-oblast', '709':'kyiv-oblast', '710':'kyiv-oblast', '711':'kyiv-oblast', '712':'kyiv-oblast', '713':'kyiv-oblast', '714':'kyiv-oblast', '715':'kyiv-oblast', '716':'kyiv-oblast', '717':'kyiv-oblast', '718':'kyiv-oblast', '719':'kyiv-oblast', '720':'kyiv-oblast', '721':'kyiv-oblast', '722':'kyiv-oblast', '723':'kyiv-oblast', '724':'kyiv-oblast', '725':'kyiv-oblast', '726':'kyiv-oblast', '727':'kyiv-oblast', '728':'kyiv-oblast', '729':'kyiv-oblast', '730':'kyiv-oblast', '731':'kyiv-oblast', '732':'kyiv-oblast', '733':'kyiv-oblast', '734':'kyiv-oblast', '735':'kyiv-oblast', '736':'kyiv-oblast', '737':'kyiv-oblast', '738':'kyiv-oblast', '739':'kyiv-oblast', '740':'kyiv-oblast', '741':'kyiv-oblast', '742':'kyiv-oblast', '743':'kyiv-oblast', '744':'kyiv-oblast', '745':'kyiv-oblast', '746':'kyiv-oblast', '747':'kyiv-oblast', '748':'kyiv-oblast', '749':'kyiv-oblast', '750':'kyiv-oblast', '751':'kirovohrad', '752':'kirovohrad', '753':'kirovohrad', '754':'kirovohrad', '755':'kirovohrad', '756':'kirovohrad', '757':'kirovohrad', '758':'kirovohrad', '759':'kirovohrad', '760':'kirovohrad', '761':'kirovohrad', '762':'kirovohrad', '763':'kirovohrad', '764':'kirovohrad', '765':'kirovohrad', '766':'kirovohrad', '767':'kirovohrad', '768':'kirovohrad', '769':'kirovohrad', '770':'kirovohrad', '771':'kirovohrad', '772':'kirovohrad', '773':'kirovohrad', '774':'kirovohrad', '775':'kirovohrad', '776':'kirovohrad', '777':'kirovohrad', '778':'kirovohrad', '779':'kirovohrad', '780':'kirovohrad', '781':'kirovohrad', '782':'kirovohrad', '783':'kirovohrad', '784':'kirovohrad', '785':'kirovohrad', '786':'kirovohrad', '787':'kirovohrad', '788':'kirovohrad', '789':'kirovohrad', '790':'kirovohrad', '791':'kirovohrad', '792':'kirovohrad', '793':'kirovohrad', '794':'kirovohrad', '795':'kirovohrad', '796':'kirovohrad', '797':'kirovohrad', '798':'kirovohrad', '799':'kirovohrad', '800':'luhansk', '801':'luhansk', '802':'luhansk', '803':'luhansk', '804':'luhansk', '805':'luhansk', '806':'luhansk', '807':'luhansk', '808':'luhansk', '809':'luhansk', '810':'luhansk', '811':'luhansk', '812':'luhansk', '813':'luhansk', '814':'luhansk', '815':'luhansk', '816':'luhansk', '817':'luhansk', '818':'luhansk', '819':'luhansk', '820':'luhansk', '821':'luhansk', '822':'luhansk', '823':'luhansk', '824':'luhansk', '825':'luhansk', '826':'lviv', '827':'lviv', '828':'lviv', '829':'lviv', '830':'lviv', '831':'lviv', '832':'lviv', '833':'lviv', '834':'lviv', '835':'lviv', '836':'lviv', '837':'lviv', '838':'lviv', '839':'lviv', '840':'lviv', '841':'lviv', '842':'lviv', '843':'lviv', '844':'lviv', '845':'lviv', '846':'lviv', '847':'lviv', '848':'lviv', '849':'lviv', '850':'lviv', '851':'lviv', '852':'lviv', '853':'lviv', '854':'lviv', '855':'lviv', '856':'lviv', '857':'lviv', '858':'lviv', '859':'lviv', '860':'lviv', '861':'lviv', '862':'lviv', '863':'lviv', '864':'lviv', '865':'lviv', '866':'lviv', '867':'lviv', '868':'lviv', '869':'lviv', '870':'lviv', '871':'lviv', '872':'lviv', '873':'lviv', '874':'lviv', '875':'lviv', '876':'lviv', '877':'lviv', '878':'lviv', '879':'lviv', '880':'lviv', '881':'lviv', '882':'lviv', '883':'lviv', '884':'lviv', '885':'lviv', '886':'lviv', '887':'lviv', '888':'lviv', '889':'lviv', '890':'lviv', '891':'lviv', '892':'lviv', '893':'lviv', '894':'lviv', '895':'lviv', '896':'lviv', '897':'lviv', '898':'lviv', '899':'mykolaiv', '900':'mykolaiv', '901':'mykolaiv', '902':'mykolaiv', '903':'mykolaiv', '904':'mykolaiv', '905':'mykolaiv', '906':'mykolaiv', '907':'mykolaiv', '908':'mykolaiv', '909':'mykolaiv', '910':'mykolaiv', '911':'mykolaiv', '912':'mykolaiv', '913':'mykolaiv', '914':'mykolaiv', '915':'mykolaiv', '916':'mykolaiv', '917':'mykolaiv', '918':'mykolaiv', '919':'mykolaiv', '920':'mykolaiv', '921':'mykolaiv', '922':'mykolaiv', '923':'mykolaiv', '924':'mykolaiv', '925':'mykolaiv', '926':'mykolaiv', '927':'mykolaiv', '928':'mykolaiv', '929':'mykolaiv', '930':'mykolaiv', '931':'mykolaiv', '932':'mykolaiv', '933':'mykolaiv', '934':'mykolaiv', '935':'mykolaiv', '936':'mykolaiv', '937':'mykolaiv', '938':'mykolaiv', '939':'mykolaiv', '940':'mykolaiv', '941':'mykolaiv', '942':'mykolaiv', '943':'mykolaiv', '944':'mykolaiv', '945':'mykolaiv', '946':'mykolaiv', '947':'mykolaiv', '948':'mykolaiv', '949':'mykolaiv', '950':'mykolaiv', '951':'odesa', '952':'odesa', '953':'odesa', '954':'odesa', '955':'odesa', '956':'odesa', '957':'odesa', '958':'odesa', '959':'odesa', '960':'odesa', '961':'odesa', '962':'odesa', '963':'odesa', '964':'odesa', '965':'odesa', '966':'odesa', '967':'odesa', '968':'odesa', '969':'odesa', '970':'odesa', '971':'odesa', '972':'odesa', '973':'odesa', '974':'odesa', '975':'odesa', '976':'odesa', '977':'odesa', '978':'odesa', '979':'odesa', '980':'odesa', '981':'odesa', '982':'odesa', '983':'odesa', '984':'odesa', '985':'odesa', '986':'odesa', '987':'odesa', '988':'odesa', '989':'odesa', '990':'odesa', '991':'odesa', '992':'odesa', '993':'odesa', '994':'odesa', '995':'odesa', '996':'odesa', '997':'odesa', '998':'odesa', '999':'odesa', '1000':'odesa', '1001':'odesa', '1002':'odesa', '1003':'odesa', '1004':'odesa', '1005':'odesa', '1006':'odesa', '1007':'odesa', '1008':'odesa', '1009':'odesa', '1010':'odesa', '1011':'odesa', '1012':'odesa', '1013':'odesa', '1014':'odesa', '1015':'odesa', '1016':'odesa', '1017':'odesa', '1018':'odesa', '1019':'odesa', '1020':'odesa', '1021':'odesa', '1022':'odesa', '1023':'odesa', '1024':'odesa', '1025':'odesa', '1026':'odesa', '1027':'odesa', '1028':'odesa', '1029':'odesa', '1030':'odesa', '1031':'odesa', '1032':'odesa', '1033':'odesa', '1034':'odesa', '1035':'odesa', '1036':'odesa', '1037':'odesa', '1038':'odesa', '1039':'odesa', '1040':'odesa', '1041':'odesa', '1042':'poltava', '1043':'poltava', '1044':'poltava', '1045':'poltava', '1046':'poltava', '1047':'poltava', '1048':'poltava', '1049':'poltava', '1050':'poltava', '1051':'poltava', '1052':'poltava', '1053':'poltava', '1054':'poltava', '1055':'poltava', '1056':'poltava', '1057':'poltava', '1058':'poltava', '1059':'poltava', '1060':'poltava', '1061':'poltava', '1062':'poltava', '1063':'poltava', '1064':'poltava', '1065':'poltava', '1066':'poltava', '1067':'poltava', '1068':'poltava', '1069':'poltava', '1070':'poltava', '1071':'poltava', '1072':'poltava', '1073':'poltava', '1074':'poltava', '1075':'poltava', '1076':'poltava', '1077':'poltava', '1078':'poltava', '1079':'poltava', '1080':'poltava', '1081':'poltava', '1082':'poltava', '1083':'poltava', '1084':'poltava', '1085':'poltava', '1086':'poltava', '1087':'poltava', '1088':'poltava', '1089':'poltava', '1090':'poltava', '1091':'poltava', '1092':'poltava', '1093':'poltava', '1094':'poltava', '1095':'poltava', '1096':'poltava', '1097':'poltava', '1098':'poltava', '1099':'poltava', '1100':'poltava', '1101':'poltava', '1102':'rivne', '1103':'rivne', '1104':'rivne', '1105':'rivne', '1106':'rivne', '1107':'rivne', '1108':'rivne', '1109':'rivne', '1110':'rivne', '1111':'rivne', '1112':'rivne', '1113':'rivne', '1114':'rivne', '1115':'rivne', '1116':'rivne', '1117':'rivne', '1118':'rivne', '1119':'rivne', '1120':'rivne', '1121':'rivne', '1122':'rivne', '1123':'rivne', '1124':'rivne', '1125':'rivne', '1126':'rivne', '1127':'rivne', '1128':'rivne', '1129':'rivne', '1130':'rivne', '1131':'rivne', '1132':'rivne', '1133':'rivne', '1134':'rivne', '1135':'rivne', '1136':'rivne', '1137':'rivne', '1138':'rivne', '1139':'rivne', '1140':'rivne', '1141':'rivne', '1142':'rivne', '1143':'rivne', '1144':'rivne', '1145':'rivne', '1146':'rivne', '1147':'rivne', '1148':'rivne', '1149':'rivne', '1150':'rivne', '1151':'rivne', '1152':'rivne', '1153':'rivne', '1154':'rivne', '1155':'rivne', '1156':'rivne', '1157':'rivne', '1158':'rivne', '1159':'rivne', '1160':'rivne', '1161':'rivne', '1162':'rivne', '1163':'rivne', '1164':'rivne', '1165':'rivne', '1166':'sumy', '1167':'sumy', '1168':'sumy', '1169':'sumy', '1170':'sumy', '1171':'sumy', '1172':'sumy', '1173':'sumy', '1174':'sumy', '1175':'sumy', '1176':'sumy', '1177':'sumy', '1178':'sumy', '1179':'sumy', '1180':'sumy', '1182':'sumy', '1183':'sumy', '1184':'sumy', '1185':'sumy', '1186':'sumy', '1187':'sumy', '1188':'sumy', '1189':'sumy', '1190':'sumy', '1191':'sumy', '1192':'sumy', '1193':'sumy', '1194':'sumy', '1195':'sumy', '1196':'sumy', '1197':'sumy', '1198':'sumy', '1199':'sumy', '1200':'sumy', '1201':'sumy', '1202':'sumy', '1203':'sumy', '1204':'sumy', '1205':'sumy', '1206':'sumy', '1207':'sumy', '1208':'sumy', '1209':'sumy', '1210':'sumy', '1211':'sumy', '1212':'sumy', '1213':'sumy', '1214':'sumy', '1215':'sumy', '1216':'sumy', '1217':'ternopil', '1218':'ternopil', '1219':'ternopil', '1220':'ternopil', '1221':'ternopil', '1222':'ternopil', '1223':'ternopil', '1224':'ternopil', '1225':'ternopil', '1226':'ternopil', '1227':'ternopil', '1228':'ternopil', '1229':'ternopil', '1230':'ternopil', '1231':'ternopil', '1232':'ternopil', '1233':'ternopil', '1234':'ternopil', '1235':'ternopil', '1236':'ternopil', '1237':'ternopil', '1238':'ternopil', '1239':'ternopil', '1240':'ternopil', '1241':'ternopil', '1242':'ternopil', '1243':'ternopil', '1244':'ternopil', '1245':'ternopil', '1246':'ternopil', '1247':'ternopil', '1248':'ternopil', '1249':'ternopil', '1250':'ternopil', '1251':'ternopil', '1252':'ternopil', '1253':'ternopil', '1254':'ternopil', '1255':'ternopil', '1256':'ternopil', '1257':'ternopil', '1258':'ternopil', '1259':'ternopil', '1260':'ternopil', '1261':'ternopil', '1262':'ternopil', '1263':'ternopil', '1264':'ternopil', '1265':'ternopil', '1266':'ternopil', '1267':'ternopil', '1268':'ternopil', '1269':'ternopil', '1270':'ternopil', '1271':'ternopil', '1272':'kharkiv', '1273':'kharkiv', '1274':'kharkiv', '1275':'kharkiv', '1276':'kharkiv', '1277':'kharkiv', '1278':'kharkiv', '1279':'kharkiv', '1280':'kharkiv', '1281':'kharkiv', '1282':'kharkiv', '1283':'kharkiv', '1284':'kharkiv', '1285':'kharkiv', '1286':'kharkiv', '1287':'kharkiv', '1288':'kharkiv', '1289':'kharkiv', '1290':'kharkiv', '1291':'kharkiv', '1292':'kharkiv', '1293':'kharkiv', '1294':'kharkiv', '1295':'kharkiv', '1296':'kharkiv', '1297':'kharkiv', '1298':'kharkiv', '1299':'kharkiv', '1300':'kharkiv', '1301':'kharkiv', '1302':'kharkiv', '1303':'kharkiv', '1304':'kharkiv', '1305':'kharkiv', '1306':'kharkiv', '1307':'kharkiv', '1308':'kharkiv', '1309':'kharkiv', '1310':'kharkiv', '1311':'kharkiv', '1312':'kharkiv', '1313':'kharkiv', '1314':'kharkiv', '1315':'kharkiv', '1316':'kharkiv', '1317':'kharkiv', '1318':'kharkiv', '1319':'kharkiv', '1320':'kharkiv', '1321':'kharkiv', '1322':'kharkiv', '1323':'kharkiv', '1324':'kharkiv', '1325':'kharkiv', '1326':'kharkiv', '1327':'kharkiv', '1328':'kherson', '1329':'kherson', '1330':'kherson', '1331':'kherson', '1332':'kherson', '1333':'kherson', '1334':'kherson', '1335':'kherson', '1336':'kherson', '1337':'kherson', '1338':'kherson', '1339':'kherson', '1340':'kherson', '1341':'kherson', '1342':'kherson', '1343':'kherson', '1344':'kherson', '1345':'kherson', '1346':'kherson', '1347':'kherson', '1348':'kherson', '1349':'kherson', '1350':'kherson', '1351':'kherson', '1352':'kherson', '1353':'kherson', '1354':'kherson', '1355':'kherson', '1356':'kherson', '1357':'kherson', '1358':'kherson', '1359':'kherson', '1360':'kherson', '1361':'kherson', '1362':'kherson', '1363':'kherson', '1364':'kherson', '1365':'kherson', '1366':'kherson', '1367':'kherson', '1368':'kherson', '1369':'kherson', '1370':'kherson', '1371':'kherson', '1372':'kherson', '1373':'kherson', '1374':'kherson', '1375':'kherson', '1376':'kherson', '1377':'khmelnytskyi', '1378':'khmelnytskyi', '1379':'khmelnytskyi', '1380':'khmelnytskyi', '1381':'khmelnytskyi', '1382':'khmelnytskyi', '1383':'khmelnytskyi', '1384':'khmelnytskyi', '1385':'khmelnytskyi', '1386':'khmelnytskyi', '1387':'khmelnytskyi', '1388':'khmelnytskyi', '1389':'khmelnytskyi', '1390':'khmelnytskyi', '1391':'khmelnytskyi', '1392':'khmelnytskyi', '1393':'khmelnytskyi', '1394':'khmelnytskyi', '1395':'khmelnytskyi', '1396':'khmelnytskyi', '1397':'khmelnytskyi', '1398':'khmelnytskyi', '1399':'khmelnytskyi', '1400':'khmelnytskyi', '1401':'khmelnytskyi', '1402':'khmelnytskyi', '1403':'khmelnytskyi', '1404':'khmelnytskyi', '1405':'khmelnytskyi', '1406':'khmelnytskyi', '1407':'khmelnytskyi', '1408':'khmelnytskyi', '1409':'khmelnytskyi', '1410':'khmelnytskyi', '1411':'khmelnytskyi', '1412':'khmelnytskyi', '1413':'khmelnytskyi', '1414':'khmelnytskyi', '1415':'khmelnytskyi', '1416':'khmelnytskyi', '1417':'khmelnytskyi', '1418':'khmelnytskyi', '1419':'khmelnytskyi', '1420':'khmelnytskyi', '1421':'khmelnytskyi', '1422':'khmelnytskyi', '1423':'khmelnytskyi', '1424':'khmelnytskyi', '1425':'khmelnytskyi', '1426':'khmelnytskyi', '1427':'khmelnytskyi', '1428':'khmelnytskyi', '1429':'khmelnytskyi', '1430':'khmelnytskyi', '1431':'khmelnytskyi', '1432':'khmelnytskyi', '1433':'khmelnytskyi', '1434':'khmelnytskyi', '1435':'khmelnytskyi', '1436':'khmelnytskyi', '1437':'cherkasy', '1438':'cherkasy', '1439':'cherkasy', '1440':'cherkasy', '1441':'cherkasy', '1442':'cherkasy', '1443':'cherkasy', '1444':'cherkasy', '1445':'cherkasy', '1446':'cherkasy', '1447':'cherkasy', '1448':'cherkasy', '1449':'cherkasy', '1450':'cherkasy', '1451':'cherkasy', '1452':'cherkasy', '1453':'cherkasy', '1454':'cherkasy', '1455':'cherkasy', '1456':'cherkasy', '1457':'cherkasy', '1458':'cherkasy', '1459':'cherkasy', '1460':'cherkasy', '1461':'cherkasy', '1462':'cherkasy', '1463':'cherkasy', '1464':'cherkasy', '1465':'cherkasy', '1466':'cherkasy', '1467':'cherkasy', '1468':'cherkasy', '1469':'cherkasy', '1470':'cherkasy', '1471':'cherkasy', '1472':'cherkasy', '1473':'cherkasy', '1474':'cherkasy', '1475':'cherkasy', '1476':'cherkasy', '1477':'cherkasy', '1478':'cherkasy', '1479':'cherkasy', '1480':'cherkasy', '1481':'cherkasy', '1482':'cherkasy', '1483':'cherkasy', '1484':'cherkasy', '1485':'cherkasy', '1486':'cherkasy', '1487':'cherkasy', '1488':'cherkasy', '1489':'cherkasy', '1490':'cherkasy', '1491':'cherkasy', '1492':'cherkasy', '1493':'cherkasy', '1494':'cherkasy', '1495':'cherkasy', '1496':'cherkasy', '1497':'cherkasy', '1498':'cherkasy', '1499':'cherkasy', '1500':'cherkasy', '1501':'cherkasy', '1502':'cherkasy', '1503':'chernivtsi', '1504':'chernivtsi', '1505':'chernivtsi', '1506':'chernivtsi', '1507':'chernivtsi', '1508':'chernivtsi', '1509':'chernivtsi', '1510':'chernivtsi', '1511':'chernivtsi', '1512':'chernivtsi', '1513':'chernivtsi', '1514':'chernivtsi', '1515':'chernivtsi', '1516':'chernivtsi', '1517':'chernivtsi', '1518':'chernivtsi', '1519':'chernivtsi', '1520':'chernivtsi', '1521':'chernivtsi', '1522':'chernivtsi', '1523':'chernivtsi', '1524':'chernivtsi', '1525':'chernivtsi', '1526':'chernivtsi', '1527':'chernivtsi', '1528':'chernivtsi', '1529':'chernivtsi', '1530':'chernivtsi', '1531':'chernivtsi', '1532':'chernivtsi', '1533':'chernivtsi', '1534':'chernivtsi', '1535':'chernivtsi', '1536':'chernivtsi', '1537':'chernivtsi', '1538':'chernivtsi', '1539':'chernivtsi', '1540':'chernivtsi', '1541':'chernivtsi', '1542':'chernivtsi', '1543':'chernivtsi', '1544':'chernivtsi', '1545':'chernivtsi', '1546':'chernivtsi', '1547':'chernivtsi', '1548':'chernivtsi', '1549':'chernivtsi', '1550':'chernivtsi', '1551':'chernivtsi', '1552':'chernivtsi', '1553':'chernivtsi', '1554':'chernivtsi', '1555':'chernihiv', '1556':'chernihiv', '1557':'chernihiv', '1558':'chernihiv', '1559':'chernihiv', '1560':'chernihiv', '1561':'chernihiv', '1562':'chernihiv', '1563':'chernihiv', '1564':'chernihiv', '1565':'chernihiv', '1566':'chernihiv', '1567':'chernihiv', '1568':'chernihiv', '1569':'chernihiv', '1570':'chernihiv', '1571':'chernihiv', '1572':'chernihiv', '1573':'chernihiv', '1574':'chernihiv', '1575':'chernihiv', '1576':'chernihiv', '1577':'chernihiv', '1578':'chernihiv', '1579':'chernihiv', '1580':'chernihiv', '1581':'chernihiv', '1582':'chernihiv', '1583':'chernihiv', '1584':'chernihiv', '1585':'chernihiv', '1586':'chernihiv', '1587':'chernihiv', '1588':'chernihiv', '1589':'chernihiv', '1590':'chernihiv', '1591':'chernihiv', '1592':'chernihiv', '1593':'chernihiv', '1594':'chernihiv', '1595':'chernihiv', '1596':'chernihiv', '1597':'chernihiv', '1598':'chernihiv', '1599':'chernihiv', '1600':'chernihiv', '1601':'chernihiv', '1602':'chernihiv', '1603':'chernihiv', '1604':'chernihiv', '1605':'chernihiv', '1606':'chernihiv', '1607':'chernihiv', '1608':'chernihiv', '1609':'chernihiv', '1610':'chernihiv', '1611':'chernihiv', '9999':'crimea'};
async function fetchKudyletytAlerts() {
  const r = await fetch(W.KUDYLETYT_ALERTS_ENDPOINT, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(r.status);
  const list = await r.json();
  if (!Array.isArray(list)) throw new Error('shape');
  const codes = Array(W.OBLASTS.length).fill('N');
  const raions = {};                                                   // regionId -> 'R'/'Y', raions we have geometry for only
  const levelOf = e => {
    const levels = e.activeAlerts.flatMap(a => (a && Array.isArray(a.levels) ? a.levels : []).map(l => l && l.level));
    return levels.includes('Red') ? 'R' : 'Y';
  };
  const rows = list.filter(e => isObjGuard(e) && Array.isArray(e.activeAlerts) && e.activeAlerts.length && KUDYLETYT_REGION_OBLAST[String(e.regionId)]);
  for (const e of rows) if (e.regionType === 'State') codes[W.OBLAST_BY_ID[KUDYLETYT_REGION_OBLAST[String(e.regionId)]]] = levelOf(e);
  for (const e of rows) if (e.regionType !== 'State') {                 // a raion/hromada alert: partial, unless that oblast already has a whole-oblast one
    const idx = W.OBLAST_BY_ID[KUDYLETYT_REGION_OBLAST[String(e.regionId)]];
    if (codes[idx] === 'N') codes[idx] = 'P';
    const rid = String(e.regionId);
    if (e.regionType === 'District' && W.GEO_RAION_PATHS[rid]) raions[rid] = levelOf(e);
  }
  return { ts: Date.now(), raw: W.upgradeFullyCoveredOblasts(codes, raions, KUDYLETYT_REGION_OBLAST).join(''), raions };
}
async function fetchTracks() {
  const r = await fetch(W.TRACKS_ENDPOINT, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(r.status);
  const parsed = W.parseTracks(await r.json());
  if (!parsed) throw new Error('shape');
  return parsed;
}
function alertChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, .18, .36].forEach(d => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 660; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(.18, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + d + .15);
      o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + .16);
    });
  } catch { /* audio blocked until the first interaction */ }
}
function notifyPinned(name) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    new Notification(S.al.notifyTitle, { body: S.al.notifyBody(name) });
  } catch { /* notifications blocked */ }
}

MODULES.alerts.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'al' });
  body.append(root);
  let saved = alertsCache.read();
  let oblastCache = saved.oblast || null, tracksCache = saved.tracks || null;
  let dead = false, failed = false, tracksFailed = false, needAccess = false, loading = false, loadingTracks = false;
  let events = [], prevActive = null;                            // events: {idx, at} — in-memory, reset on reload
  let pinEls = [], placeEls = [], noteEl = null;
  let mapSvg = null, zoomG = null;              // persist across redraws so the zoom-to-selection transform can animate
  const PROJ = W.projectOblasts();
  const c = () => W.alertsCfg(it.cfg);
  const writeCache = () => alertsCache.write({ oblast: oblastCache, tracks: tracksCache });
  const oblastOrigin = x => x.source === 'kudyletyt' ? KUDYLETYT_ORIGIN : ALERTS_ORIGIN;
  // Pin/unpin an oblast (clicking it on the map, or the × next to its name below the map — the map click targets a
  // raion once any are drawn over it, so the × is the one way to unpin the oblast itself without opening Configure).
  const toggleOblast = id => {
    const prev = c(), cur = prev.pinned, unpinning = cur.includes(id);
    const next = unpinning ? cur.filter(i => i !== id) : cur.length < W.ALERTS_PINNED_MAX ? [...cur, id] : cur;
    it.cfg.pinned = next;
    if (unpinning) it.cfg.pinnedRaions = prev.pinnedRaions.filter(rid => KUDYLETYT_REGION_OBLAST[rid] !== id);
    save(); draw();
  };
  const toggleRaion = rid => {
    const cur = c().pinnedRaions;
    const next = cur.includes(rid) ? cur.filter(i => i !== rid) : cur.length < W.RAION_PINNED_MAX ? [...cur, rid] : cur;
    it.cfg.pinnedRaions = next; save(); draw();
  };

  // The best current estimate across every source: the alert-spread heuristic, a hand-marked threat, and (if
  // enabled) live tracks whose heading points roughly at the oblast. Always returns a point to draw the line from.
  // One estimate per PINNED oblast (not just the single most urgent): a threat can be heading towards more than
  // one of your places at once, and each should show its own line and its own countdown, not just whichever is
  // soonest overall.
  function estimatesByOblast(x, now) {
    const pins = x.pinned.map(id => W.OBLAST_BY_ID[id]);
    const manual = x.manualFrom && x.manualSetAt ? { idx: W.OBLAST_BY_ID[x.manualFrom], setAt: x.manualSetAt } : null;
    const out = new Map();
    for (const t of pins) {
      let best = null;
      const take = (e, from, label) => { if (e && (!best || e.minLeft < best.minLeft)) best = { minLeft: e.minLeft, maxLeft: e.maxLeft, from, label }; };
      const a = W.estimateFromEvents(events, t, x.speeds[x.threat], now);
      if (a) take(a, PROJ[a.fromIdx], S.al.autoTag);
      if (manual && manual.idx !== t) { const m = W.estimateFromManual(manual, t, x.speeds[x.threat], now); if (m) take(m, PROJ[manual.idx], S.al.manualTag); }
      if (x.useTracks && tracksCache) for (const tr of tracksCache.tracks) {
        const e = W.estimateFromTrack(tr, t, x.trackSpeeds[tr.type], now);
        if (e) take(e, W.projectPoint(tr.lat, tr.lon), S.al.trackTag(S.al.trackNames[tr.type]));
      }
      if (best) out.set(t, best);
    }
    return out;
  }
  // The single soonest estimate across every pinned oblast — used only for the trip planner (the pessimistic,
  // "earliest I'd need to act" end), not for display: each oblast shows its own estimate, not just this one.
  const soonest = estMap => { let best = null; for (const e of estMap.values()) if (!best || e.minLeft < best.minLeft) best = e; return best; };

  // The map keeps the same <svg>/<g> nodes across redraws (only their contents and the zoom transform change),
  // so that transform can transition smoothly instead of popping — recreating the group would give CSS nothing
  // to animate from.
  const buildMap = (x, rows, raionStatus) => {
    if (!mapSvg) {
      mapSvg = svgEl('svg', { viewBox: `0 0 ${W.ALERTS_SPACE.w} ${W.ALERTS_SPACE.h}`, class: 'al-map', role: 'img', 'aria-label': S.al.mapLabel });
      zoomG = svgEl('g', { class: 'al-zoom' });
      mapSvg.append(zoomG);
    }
    zoomG.replaceChildren();
    const pinnedIdx = x.pinned.map(id => W.OBLAST_BY_ID[id]);
    for (const o of PROJ) {
      const row = rows && rows[o.idx];
      let level = row && row.active ? row.level || 'partial' : 'none';
      // kudyletyt.com always draws real raion-level detail below (for every oblast, not just a pinned one), so its
      // own "partial" placeholder — a wash over the whole shape, standing in for "somewhere in here" — would only
      // ever contradict that detail (e.g. colouring a quiet half of the oblast) instead of adding to it. Dropped in
      // favour of showing nothing at the oblast level and letting the raion shapes speak for themselves.
      if (level === 'partial' && x.source === 'kudyletyt') level = 'none';
      const pinned = pinnedIdx.includes(o.idx);
      const dist = x.focus ? W.nearestPinnedKm(o.idx, pinnedIdx) : null;
      // Falls off fast (not linearly): a neighbouring oblast should already read as background, not still half-bright.
      // Never dims an oblast that actually has a status, though — fading a real red down to near-invisible would
      // read as "nothing going on" rather than "elsewhere", which is worse than not dimming it at all.
      const op = pinned || dist === null || level !== 'none' ? 1 : Math.max(.05, Math.exp(-dist / 120));
      const g = svgEl('path', { d: W.GEO_PATHS[o.id], 'fill-rule': 'evenodd', 'vector-effect': 'non-scaling-stroke', class: 'al-o ' + (level === 'red' ? 'r' : level === 'yellow' ? 'y' : level === 'partial' ? 'p' : 'n') + (pinned ? ' pin' : ''), tabindex: '0', role: 'button', 'aria-label': `${o.name}: ${S.al.level[level]}` });
      g.style.opacity = op.toFixed(2);
      g.append(svgEl('title', {}));
      g.lastChild.textContent = o.name + ' — ' + S.al.level[level];
      g.addEventListener('click', () => toggleOblast(o.id));
      g.addEventListener('keydown', e => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); toggleOblast(o.id); } });
      zoomG.append(g);
    }
    // Raion-level status, drawn for every oblast the source can tell it for (kudyletyt.com only), not just a pinned
    // one — the oblast itself no longer carries a "partial" wash, so this is the only place that status shows up.
    // Each raion is its own shape with its own colour, transparent where it is quiet (nothing invented for it).
    // Always visible — but only clickable/pinnable with "pick individual raions" on (Configure). Off (the default),
    // the shapes are purely informational: `pointer-events: none` lets a click pass straight through to the oblast
    // underneath, so the plain one-click oblast toggle stays that simple for anyone who has not turned it on.
    const liveRaions = x.raionMode ? x.pinnedRaions.filter(rid => x.pinned.includes(KUDYLETYT_REGION_OBLAST[rid])) : [];
    if (x.source === 'kudyletyt') {
      for (const rid of Object.keys(W.GEO_RAION_PATHS)) {
        const code = (raionStatus && raionStatus[rid]) || 'N';
        const level = code === 'R' ? 'red' : code === 'Y' ? 'yellow' : 'none';
        const pinned = liveRaions.includes(rid);
        const cls = 'al-r ' + (code === 'R' ? 'r' : code === 'Y' ? 'y' : 'n') + (pinned ? ' pin' : '') + (x.raionMode ? ' pick' : '');
        const attrs = { d: W.GEO_RAION_PATHS[rid], 'vector-effect': 'non-scaling-stroke', class: cls, 'aria-label': `${raionName(rid)}: ${S.al.level[level]}` };
        if (x.raionMode) { attrs.tabindex = '0'; attrs.role = 'button'; }
        const rp = svgEl('path', attrs);
        rp.append(svgEl('title', {}));
        rp.lastChild.textContent = raionName(rid) + ' — ' + S.al.level[level];
        if (x.raionMode) {
          rp.addEventListener('click', () => toggleRaion(rid));
          rp.addEventListener('keydown', e => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); toggleRaion(rid); } });
        }
        zoomG.append(rp);
      }
    }
    // Administrative borders, drawn last so they stay on top of every fill colour: a coloured shape's own stroke
    // matches its fill (to bridge tiny gaps between independently-simplified neighbours that do not quite tile),
    // so it cannot double as a border colour too — two same-status neighbours would otherwise share an invisible
    // seam. Purely visual (`pointer-events: none`): clicks still land on the oblast/raion shapes underneath.
    // A pinned oblast/raion gets this pass's own accent-coloured, thicker border (never just left to the fill
    // shape's own stroke underneath) — that stroke is what actually says "this is one of the ones you're watching",
    // so it has to win here too, not just be the first thing this top layer paints over.
    for (const o of PROJ) zoomG.append(svgEl('path', { d: W.GEO_PATHS[o.id], 'fill-rule': 'evenodd', 'vector-effect': 'non-scaling-stroke', class: 'al-ob' + (pinnedIdx.includes(o.idx) ? ' pin' : '') }));
    if (x.source === 'kudyletyt') for (const rid of Object.keys(W.GEO_RAION_PATHS)) zoomG.append(svgEl('path', { d: W.GEO_RAION_PATHS[rid], 'vector-effect': 'non-scaling-stroke', class: 'al-rb' + (liveRaions.includes(rid) ? ' pin' : '') }));
    if (x.useTracks && tracksCache) for (const tr of tracksCache.tracks) {
      const p = W.projectPoint(tr.lat, tr.lon);
      const mk = svgEl('path', { d: 'M0,-9 L6,7 L0,3 L-6,7 Z', 'vector-effect': 'non-scaling-stroke', class: 'al-tr al-tr-' + tr.type + (tr.active ? '' : ' stale'), transform: `translate(${p.x.toFixed(1)},${p.y.toFixed(1)}) rotate(${(tr.heading || 0).toFixed(0)})` });
      mk.append(svgEl('title', {}));
      mk.lastChild.textContent = `${S.al.trackNames[tr.type]} (${tr.active ? S.al.trackActive : S.al.trackEnded})${tr.toward ? ' → ' + tr.toward : ''}`;
      zoomG.append(mk);
    }
    const now = Date.now(), estMap = estimatesByOblast(x, now);
    for (const [idx, est] of estMap) {
      const to = PROJ[idx];
      zoomG.append(svgEl('line', { x1: est.from.x.toFixed(1), y1: est.from.y.toFixed(1), x2: to.x.toFixed(1), y2: to.y.toFixed(1), 'vector-effect': 'non-scaling-stroke', class: 'al-line' }));
    }
    // Zoom and pan so every pinned oblast is in view (the whole country when none are pinned, or focus is off) — or,
    // once one or more raions are pinned, zoom to just those instead, closer still.
    const [bx0, by0, bx1, by1] = W.fitBounds(x.focus ? (liveRaions.length ? liveRaions : x.pinned) : []);
    const { w: sw, h: sh } = W.ALERTS_SPACE;
    // Capped, not uncapped: a single small oblast should fill the tile, but Configure's oblast list (not just the
    // map) is always there to add a far-away one once you're zoomed in this close.
    const scale = Math.min(sw / (bx1 - bx0), sh / (by1 - by0), 6);
    const tx = sw / 2 - scale * (bx0 + bx1) / 2, ty = sh / 2 - scale * (by0 + by1) / 2;
    zoomG.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${scale.toFixed(4)})`;
    return mapSvg;
  };

  const draw = () => {
    const x = c();
    if (x.source === 'alertsinua' && !x.token) { root.replaceChildren(h('div', { class: 'al-empty' }, h('div', { class: 'note', text: S.al.setupHint }), h('button', { class: 'btn main', onclick: configure }, S.al.setup))); return; }
    const rows = oblastCache && W.parseOblastString(oblastCache.raw);
    if (oblastCache && !rows) { oblastCache = null; failed = true; }              // corrupt or pre-0.6 cache: treat as missing
    if (!oblastCache) {
      const msg = needAccess ? S.al.setupHint : failed ? S.al.fail : S.al.loading;
      root.replaceChildren(h('div', { class: 'al-empty' }, h('div', { class: 'note', text: msg }), needAccess ? h('button', { class: 'btn main', onclick: configure }, S.al.setup) : failed ? h('button', { class: 'btn', onclick: () => load(true) }, S.al.retry) : null));
      return;
    }
    // The map is shown as soon as data loads, pinned or not: clicking an oblast on it is how you pin your first one.
    const now = Date.now(), estMap = estimatesByOblast(x, now);
    noteEl = h('div', { class: 'note al-note', text: x.manualFrom && x.manualSetAt ? S.al.manualNote(uaName(W.OBLASTS[W.OBLAST_BY_ID[x.manualFrom]].name), Math.round((now - x.manualSetAt) / 60000)) : S.al.disclaimer });
    placeEls = x.places.map(p => {
      const badge = h('span', { class: 'al-badge' });
      return { p, row: h('div', { class: 'al-p-row' }, h('span', { text: p.name }), badge), badge };
    });
    // Each pinned oblast shows its own status and, if something is heading its way, its own countdown — a threat
    // approaching one of your places must never be hidden just because another is even closer.
    pinEls = x.pinned.map(id => {
      const idx = W.OBLAST_BY_ID[id], row = rows[idx], level = row.active ? row.level || 'partial' : 'none';
      const eta = h('div', { class: 'al-eta dim', text: S.al.etaNone });
      // A visible, always-clickable way to unpin: once a raion is drawn over this oblast on the map, the oblast's
      // own shape no longer gets the click (the raion on top does), so the map alone can no longer remove it.
      const unpin = h('button', { class: 'al-x', type: 'button', 'aria-label': S.al.unpin(uaName(W.OBLASTS[idx].name)), onclick: () => toggleOblast(id) }, '×');
      return { idx, active: row.active, name: h('span', { class: 'al-pin al-' + level, text: uaName(W.OBLASTS[idx].name) + ': ' + S.al.level[level] }), eta, unpin };
    });
    // A raion pinned by clicking it on the drilled-in map: its own status row, no separate ETA (the estimate stays
    // oblast-level — a raion is too small to honestly give its own arrival estimate from this data).
    const raionStatus = oblastCache.raions || {};
    const liveRaions = x.raionMode ? x.pinnedRaions.filter(rid => x.pinned.includes(KUDYLETYT_REGION_OBLAST[rid])) : [];
    const raionRows = liveRaions.map(rid => {
      const code = raionStatus[rid] || 'N', level = code === 'R' ? 'red' : code === 'Y' ? 'yellow' : 'none';
      const unpin = h('button', { class: 'al-x', type: 'button', 'aria-label': S.al.unpin(raionName(rid)), onclick: () => toggleRaion(rid) }, '×');
      return h('div', { class: 'al-pin-row' }, h('span', { class: 'al-pin al-' + level, text: raionName(rid) + ': ' + S.al.level[level] }), unpin);
    });
    root.replaceChildren(
      buildMap(x, rows, raionStatus),
      h('div', { class: 'al-credit', text: S.al.mapCredit }),
      h('div', { class: 'al-info' },
        x.pinned.length
          ? h('div', { class: 'al-pins' }, pinEls.map(pe => h('div', { class: 'al-pin-row' }, pe.name, pe.eta, pe.unpin)), raionRows)
          : h('div', { class: 'note al-note', text: S.al.pickHint }),
        noteEl,
        placeEls.length ? h('div', { class: 'al-places' }, placeEls.map(pe => pe.row)) : null));
    tick();
    const bits = [S.al.sourceLabel[x.source], S.al.updated(Math.max(0, Math.round((now - oblastCache.ts) / 60000)))];
    if (failed) bits.push(S.al.offline);
    if (x.useTracks) bits.push(tracksCache ? S.al.tracksSource : tracksFailed ? S.al.tracksOffline : S.al.loading);
    ctx.setStatus(bits.join(' · '));
  };

  const tick = () => {
    const x = c(); if (!oblastCache || !x.pinned.length) return;
    const now = Date.now(), estMap = estimatesByOblast(x, now);
    for (const pe of pinEls) {
      const est = estMap.get(pe.idx);
      // Once an oblast's own alert is already active, an incoming estimate is no longer "the alert might start" —
      // it is a further target that might still be inbound, so the wording says that instead.
      const etaText = pe.active ? S.al.etaTarget : S.al.eta;
      pe.eta.textContent = est ? etaText(est.minLeft, est.maxLeft) + (est.label ? ' — ' + est.label : '') : S.al.etaNone;
      pe.eta.classList.toggle('dim', !est);
    }
    const best = soonest(estMap);
    for (const { p, badge } of placeEls) {
      const v = W.tripCompare(best ? best.minLeft : null, p.minutes);
      badge.textContent = S.al.trip[v]; badge.className = 'al-badge al-' + v;
    }
  };

  const detectTransitions = next => {
    const rows = W.parseOblastString(next.raw); if (!rows) return;
    const now = Date.now(), activeSet = new Set(rows.filter(r => r.active).map(r => r.idx));
    const x = c(), watched = new Set(x.pinned.map(id => W.OBLAST_BY_ID[id]));
    if (prevActive) for (const idx of activeSet) if (!prevActive.has(idx)) {
      events.push({ idx, at: now });
      if (watched.has(idx)) { if (x.notify) notifyPinned(uaName(W.OBLASTS[idx].name)); if (x.sound) alertChime(); }
    }
    prevActive = activeSet;
    events = events.filter(e => (now - e.at) / 60000 <= W.ALERTS_FRESH_MIN + 5);
  };

  const load = async force => {
    if (loading) return;
    const x = c();
    if (x.source === 'alertsinua' && !x.token) { needAccess = false; return; }
    const fresh = oblastCache && Date.now() - oblastCache.ts < ALERTS_POLL * .9 && !force;
    if (!fresh) {
      loading = true;
      try {
        if (!(await hasOrigin(oblastOrigin(x)))) { needAccess = true; return; }
        needAccess = false;
        const next = x.source === 'alertsinua' ? await fetchAlerts(x.token) : await fetchKudyletytAlerts();
        detectTransitions(next);
        oblastCache = next; writeCache(); failed = false;
      } catch { failed = true; }
      finally { loading = false; }
    }
    if (x.useTracks) await loadTracks(force);
    if (!dead) draw();
  };
  // Independent of the oblast-status poll: the only call that always goes to kudyletyt.com regardless of source.
  const loadTracks = async force => {
    if (loadingTracks) return;
    const fresh = tracksCache && Date.now() - tracksCache.ts < TRACKS_POLL * .9 && !force;
    if (fresh) return;
    loadingTracks = true;
    try {
      if (!(await ensureOrigin(KUDYLETYT_ORIGIN))) { tracksFailed = true; return; }
      tracksCache = await fetchTracks(); writeCache(); tracksFailed = false;
    } catch { tracksFailed = true; }
    finally { loadingTracks = false; }
  };

  const configure = () => {
    const x = c();
    const name = mkText(S.cf.name, x.name, S.cf.namePh, 40);
    const source = mkSel(S.al.source, W.ALERTS_SOURCES.map(s => [s, S.al.sourceNames[s]]), x.source);
    const token = h('input', { class: 'fi', type: 'password', value: x.token, placeholder: S.al.tokenPh, 'aria-label': S.al.token, autocomplete: 'off', spellcheck: 'false' });
    const tokenRow = fld(S.al.token, token), tokenHelp = h('div', { class: 'note', text: S.al.tokenHelp });
    const kudyNote = h('div', { class: 'note', text: S.al.kudyletytNote });
    // Off by default: a raion's shape would sit on top of its oblast's on the map, so the plain one-click oblast
    // toggle only stays that simple for everyone when this is off. Only someone who turns it on pays that cost.
    const raionMode = mkChk(x.raionMode), raionModeRow = chkRow(S.al.raionModeLabel, raionMode);
    const showRaion = () => { const show = source.value === 'kudyletyt' && raionMode.checked; raionHeading.hidden = !show; raionList.hidden = !show; };
    const showSource = () => { const kudy = source.value === 'kudyletyt'; tokenRow.hidden = kudy; tokenHelp.hidden = kudy; kudyNote.hidden = !kudy; raionModeRow.hidden = !kudy; showRaion(); };
    source.addEventListener('change', showSource);
    raionMode.addEventListener('change', showRaion);
    const boxes = W.OBLASTS.map(o => ({ id: o.id, el: h('input', { type: 'checkbox', checked: x.pinned.includes(o.id), disabled: !x.pinned.includes(o.id) && x.pinned.length >= W.ALERTS_PINNED_MAX ? '' : null, 'aria-label': uaName(o.name) }) }));
    const pickList = h('div', { class: 'lc-groups' }, boxes.map((b, i) => h('label', { class: 'lc-g' }, b.el, h('span', { text: uaName(W.OBLASTS[i].name) }))));
    const focus = mkChk(x.focus);
    // A raion picker, one group per oblast checked above. Rebuilt whenever an oblast is (un)checked; a raion
    // already checked stays checked even while its group, or the whole picker, is hidden.
    const checkedRaions = new Set(x.pinnedRaions);
    const raionHeading = h('h3', { text: S.al.raions }), raionList = h('div', {});
    const rebuildRaions = () => {
      const groups = boxes.filter(b => b.el.checked).map(b => {
        const rids = W.raionsInOblast(b.id, KUDYLETYT_REGION_OBLAST);
        if (!rids.length) return null;
        const rows = rids.map(rid => {
          const el = h('input', { type: 'checkbox', checked: checkedRaions.has(rid), 'aria-label': raionName(rid) });
          el.addEventListener('change', () => { if (el.checked) checkedRaions.add(rid); else checkedRaions.delete(rid); });
          return h('label', { class: 'lc-g' }, el, h('span', { text: raionName(rid) }));
        });
        return h('div', {}, h('div', { class: 'note', text: uaName(W.OBLASTS[W.OBLAST_BY_ID[b.id]].name) }), h('div', { class: 'lc-groups' }, rows));
      }).filter(Boolean);
      raionList.replaceChildren(...(groups.length ? groups : [h('div', { class: 'note', text: S.al.raionsHint })]));
    };
    for (const b of boxes) b.el.addEventListener('change', rebuildRaions);
    rebuildRaions(); showSource();
    const threat = mkSel(S.al.threat, W.THREAT_TYPES.map(t => [t, S.al.threatNames[t]]), x.threat);
    const speeds = Object.fromEntries(W.THREAT_TYPES.map(t => [t, h('input', { class: 'fi', type: 'number', min: 1, max: 30000, step: 1, value: String(x.speeds[t]), 'aria-label': S.al.speedLabel(S.al.threatNames[t]) })]));
    const mFrom = mkSel(S.al.manualFrom, [['', S.al.manualNone], ...W.OBLASTS.map(o => [o.id, uaName(o.name)])], x.manualFrom);
    const mMark = mkChk(false);
    const ed = listEditor(x.places, p => {
      const n = mkText(S.al.placeName, p.name, S.al.placeName, 30);
      const m = h('input', { class: 'fi', type: 'number', min: 1, max: 600, value: String(p.minutes || ''), 'aria-label': S.al.placeMinutes });
      return { el: h('div', { class: 'led-f' }, n, m), read: () => ({ id: p.id, name: n.value.trim(), minutes: +m.value }), focus: () => n.focus() };
    }, () => ({ id: '', name: '', minutes: '' }), W.ALERTS_PLACES_MAX);
    const notify = mkChk(x.notify), sound = mkChk(x.sound);
    const useTracks = mkChk(x.useTracks);
    const trackSpeeds = Object.fromEntries(W.TRACK_TYPES.map(t => [t, h('input', { class: 'fi', type: 'number', min: 1, max: 30000, step: 1, value: String(x.trackSpeeds[t]), 'aria-label': S.al.speedLabel(S.al.trackNames[t]) })]));
    cfgModal(MODULES.alerts.title, [
      fld(S.cf.name, name), fld(S.al.source, source), tokenRow, tokenHelp, kudyNote, raionModeRow,
      h('h3', { text: S.al.oblasts }), pickList, chkRow(S.al.focus, focus),
      raionHeading, raionList,
      h('h3', { text: S.al.estimate }), fld(S.al.threat, threat),
      ...W.THREAT_TYPES.map(t => fld(S.al.speedLabel(S.al.threatNames[t]), speeds[t])),
      fld(S.al.manualFrom, mFrom), chkRow(S.al.manualMark, mMark),
      h('h3', { text: S.al.tracksHeading }), h('div', { class: 'note', text: S.al.tracksNote }), chkRow(S.al.tracksUse, useTracks),
      ...W.TRACK_TYPES.map(t => fld(S.al.speedLabel(S.al.trackNames[t]), trackSpeeds[t])),
      h('h3', { text: S.al.places }), ed.el,
      h('h3', { text: S.al.notifyHeading }), chkRow(S.al.notify, notify), chkRow(S.al.sound, sound),
    ], async () => {
      const pinned = boxes.filter(b => b.el.checked).map(b => b.id);
      const places = ed.read().filter(p => p.name || p.minutes);
      if (places.some(p => !p.name || !(+p.minutes > 0))) return toast(S.al.badPlace);
      const needKudy = source.value === 'kudyletyt' || useTracks.checked;
      if (needKudy && !(await ensureOrigin(KUDYLETYT_ORIGIN))) return toast(S.al.denied);
      const sp = {}; for (const t of W.THREAT_TYPES) sp[t] = +speeds[t].value;
      const tsp = {}; for (const t of W.TRACK_TYPES) tsp[t] = +trackSpeeds[t].value;
      if (notify.checked && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
      applyCfg(it, ctx, {
        name: name.value.trim(), source: source.value, token: token.value.trim(), pinned, pinnedRaions: [...checkedRaions], raionMode: raionMode.checked, focus: focus.checked, threat: threat.value, speeds: sp,
        useTracks: useTracks.checked, trackSpeeds: tsp,
        manualFrom: mFrom.value, manualSetAt: mMark.checked ? Date.now() : (mFrom.value === x.manualFrom ? x.manualSetAt : undefined),
        places, notify: notify.checked, sound: sound.checked,
      });
      closeLayer(); failed = false; needAccess = false; draw(); load(true);
    });
  };

  draw(); load(false);
  const iv = setInterval(() => load(false), ALERTS_POLL);
  return {
    tick, refresh: () => load(true), configure,
    destroy() { dead = true; clearInterval(iv); },
    enter: () => { const f = root.querySelector('.al-o, .btn'); if (!f) return false; f.focus(); },
  };
};
/* ═════════════ outages: bezsvitla.com.ua (all regions), Yasno, or pasted schedule ═════════════ */
const OU = VEGA.outage;
const BEZSVITLA = OU.BEZSVITLA_BASE, BEZSVITLA_ORIGIN = 'https://bezsvitla.com.ua/*';
const YASNO = 'https://app.yasno.ua/api/blackout-service/public/shutdowns', YASNO_ORIGIN = 'https://app.yasno.ua/*';
const OKEY = 'hud.outage';                                      // cache: { "<key>": { ts, data } }
const outageCache = {
  read() { try { return JSON.parse(localStorage.getItem(OKEY)) || {}; } catch { return {}; } },
  write(c) { try { localStorage.setItem(OKEY, JSON.stringify(c)); } catch { /* storage full or blocked */ } },
};
const hasOrigin = origin => !isExt || !api.permissions || !api.permissions.contains
  ? Promise.resolve(true)
  : api.permissions.contains({ origins: Array.isArray(origin) ? origin : [origin] }).catch(() => false);

function ouIcon(type) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 16 16');
  s.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    s.append(el);
  };
  if (type === 'on') {
    add('path', { d: 'M8 2.2v1.2M3.8 4l.8.8M12.2 4l-.8.8M5.4 10.6c-.9-.7-1.4-1.7-1.4-2.8a4 4 0 1 1 8 0c0 1.1-.5 2.1-1.4 2.8-.4.3-.6.8-.6 1.3H6c0-.5-.2-1-.6-1.3Z' });
    add('path', { d: 'M6.4 13.8h3.2' });
  } else if (type === 'off') {
    add('path', { d: 'M9.3 2 5.4 8h3.2l-1.9 6 4.7-6.3H8.3L9.3 2Z' });
    add('path', { d: 'M2.5 2.5 13.5 13.5' });
  } else {
    add('circle', { cx: '8', cy: '8', r: '5.5' });
    add('path', { d: 'M8 5.2v3.3M8 10.8v.2' });
  }
  return s;
}

async function loadBezsvitla(cfg, force) {
  const cache = outageCache.read(), k = `bz.${cfg.regionSlug}.${cfg.queue}`, hit = cache[k];
  if (hit && !force && Date.now() - hit.ts < 15 * 60e3) return { data: hit.data, ts: hit.ts };
  try {
    const url = OU.bezsvitlaUrl(cfg.regionSlug, cfg.queue);
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    const html = await res.text();
    const todayDate = OU.kyivNow(Date.now()).date;
    let parsed = OU.fromBezsvitlaHtml(html, cfg.queue, null, todayDate);
    if (!parsed) throw new Error('parse');
    if (parsed.days[1].status === 'waiting') {
      try {
        const tmRes = await fetch(`${url}/grafik-na-zavtra`);
        if (tmRes.ok) {
          const withTm = OU.fromBezsvitlaHtml(html, cfg.queue, await tmRes.text(), todayDate);
          if (withTm) parsed = withTm;
        }
      } catch { /* tomorrow page may be unpublished */ }
    }
    cache[k] = { ts: Date.now(), data: parsed };
    for (const old of Object.keys(cache).sort((a, b) => cache[b].ts - cache[a].ts).slice(8)) delete cache[old];
    outageCache.write(cache);
    return { data: parsed, ts: cache[k].ts };
  } catch { return hit ? { data: hit.data, ts: hit.ts, stale: true } : null; }
}

async function loadYasno(cfg, force) {
  const cache = outageCache.read(), k = `${cfg.region}.${cfg.dso}.${cfg.group}`, hit = cache[k];
  if (hit && !force && Date.now() - hit.ts < 15 * 60e3) return { json: hit.data, ts: hit.ts };
  try {
    const res = await fetch(`${YASNO}/regions/${cfg.region}/dsos/${cfg.dso}/planned-outages`);
    if (!res.ok) throw new Error(res.status);
    const all = await res.json();
    if (!all[cfg.group]) throw new Error('group');
    cache[k] = { ts: Date.now(), data: { [cfg.group]: all[cfg.group] } };
    for (const old of Object.keys(cache).sort((a, b) => cache[b].ts - cache[a].ts).slice(8)) delete cache[old];
    outageCache.write(cache);
    return { json: cache[k].data, ts: cache[k].ts };
  } catch { return hit ? { json: hit.data, ts: hit.ts, stale: true } : null; }   // offline: show the last known schedule
}

function buildTimeline(day, nowMin, showNow, ariaLabel) {
  const slots = day && day.slots && day.slots.length ? day.slots : [{ start: 0, end: OU.DAY, type: 'unknown' }];
  const marker = showNow ? h('i', { class: 'ou-now' }) : null;
  if (marker) marker.style.left = (nowMin / OU.DAY * 100) + '%';
  const bar = h('div', { class: 'ou-bar', role: 'img', 'aria-label': ariaLabel },
    slots.map((x, idx) => {
      const seg = h('i', { class: 'seg ' + x.type + (idx < slots.length - 1 ? ' sep' : ''), title: `${OU.clock(x.start)}–${OU.clockEnd(x.end)}` });
      seg.style.flex = String(x.end - x.start);
      return seg;
    }), marker);
  // Boundary labels at every zone transition (start and end of each slot).
  const pts = [];
  for (const s of slots) {
    if (!pts.length || pts[pts.length - 1] !== s.start) pts.push(s.start);
    if (pts[pts.length - 1] !== s.end) pts.push(s.end);
  }
  let prevTight = -999;
  const bounds = h('div', { class: 'ou-bounds', 'aria-hidden': 'true' }, pts.map((m, idx) => {
    const isStart = idx === 0, isEnd = idx === pts.length - 1;
    const prev = idx > 0 ? pts[idx - 1] : -999;
    const tight = !isStart && !isEnd && (m - prev < 110 || (idx < pts.length - 1 && pts[idx + 1] - m < 110));
    const tier2 = tight && (m - prevTight < 140);
    if (tight) prevTight = m;
    const el = h('span', { class: 'ou-bt' + (isStart ? ' start' : isEnd ? ' end' : '') + (tight ? ' tight' : '') + (tier2 ? ' tier2' : ''), text: OU.clockEnd(m) });
    el.style.left = (m / OU.DAY * 100) + '%';
    return el;
  }));
  return h('div', { class: 'ou-tl' }, bar, bounds);
}

MODULES.outage.render = (body, ctx) => {
  const it = ctx.it, root = h('div', { class: 'ou' });
  body.append(root);
  let remote = null, loading = false, failed = false, dead = false, last = '', viewDay = 0;
  let pillEl = null, liveDays = null, liveSt = null;
  const ready = () => it.cfg.source === 'paste'
    ? !!(it.cfg.paste && it.cfg.paste.date)
    : it.cfg.source === 'yasno'
      ? !!(it.cfg.region && it.cfg.dso && it.cfg.group)
      : it.cfg.source === 'bezsvitla' && !!(it.cfg.regionSlug && it.cfg.queue);

  const schedule = now => {
    if (it.cfg.source === 'paste') return OU.fromPasted(it.cfg.paste, now.date);
    if (!remote) return null;
    if (it.cfg.source === 'yasno') {
      const x = OU.fromYasno(remote.json, it.cfg.group);
      return x && { ...x, days: OU.align(x.days, now.date), offline: !!remote.stale };
    }
    const d = remote.data;
    return d && { ...d, days: OU.align(d.days, now.date), offline: !!remote.stale };
  };
  const rows = d => d.status === 'known'
    ? (OU.intervals(d).map(([a, b]) => `${OU.clock(a)}–${OU.clockEnd(b)}`).join('  ') || S.ou.none)
    : d.status === 'waiting' ? S.ou.waiting : '—';

  const countdownText = (st, now) => {
    if (!st || st.kind === 'unknown') return S.ou.status.unknown;
    if (st.open) return st.kind === 'on' ? S.ou.noMoreToday : S.ou.untilAtLeast(OU.clockEnd(st.endsAt));
    const hms = OU.hms(OU.secondsUntil(st.endsAt, now));
    return st.kind === 'off' ? S.ou.untilOn(hms) : st.kind === 'maybe' ? S.ou.untilMaybe(hms) : S.ou.untilOff(hms);
  };

  const badgeLabel = () => {
    if (!ready()) return '';
    if (it.cfg.source === 'paste') return S.ou.pasted;
    if (it.cfg.source === 'yasno') return S.ou.queue(it.cfg.group);
    const reg = OU.bezsvitlaRegion(it.cfg.regionSlug);
    return reg && reg.kind === 'int12' ? S.ou.groupInt(it.cfg.queue) : S.ou.queue(it.cfg.queue);
  };

  const draw = force => {
    const now = OU.kyivNow(Date.now()), sch = ready() ? schedule(now) : null;
    const key = [now.date, now.minutes, loading, failed, viewDay, it.cfg.source, it.cfg.regionSlug, it.cfg.queue, it.cfg.group, remote && remote.ts, it.cfg.paste && it.cfg.paste.savedAt, sch && sch.days.map(d => d.status + d.slots.length).join()].join('|');
    if (!force && key === last) {
      if (pillEl && liveSt) pillEl.textContent = countdownText(liveSt, now);
      return;
    }
    last = key;
    pillEl = null; liveDays = null; liveSt = null;
    ctx.setStatus(badgeLabel());
    if (!ready()) return root.replaceChildren(h('div', { class: 'ou-empty' }, h('div', { class: 'note', text: S.ou.setupHint }), h('button', { class: 'btn main', onclick: configure }, S.ou.setup)));
    if (!sch || sch.stale) {
      const msg = sch && sch.stale ? S.ou.stalePaste : failed ? S.ou.fail : S.ou.loading;
      return root.replaceChildren(h('div', { class: 'ou-empty' }, h('div', { class: 'note', text: msg }), failed || (sch && sch.stale) ? h('button', { class: 'btn', onclick: sch && sch.stale ? configure : () => load(true) }, sch && sch.stale ? S.ou.setup : S.ou.retry) : null));
    }
    const days = sch.days, st = OU.status(days, now.minutes);
    liveDays = days; liveSt = st;
    if (viewDay === 1 && (!days[1] || days[1].status !== 'known')) viewDay = 0;

    const away = OU.durationText(st.endsAt - now.minutes, S.units);
    const sub = st.kind === 'off'
      ? (st.open ? S.ou.untilAtLeast(OU.clockEnd(st.endsAt)) : (st.endsAt >= OU.DAY ? S.ou.onTomorrowAt : S.ou.onAt)(OU.clock(st.endsAt), away))
      : st.kind === 'on'
        ? (st.open ? S.ou.noMoreToday : (st.endsAt >= OU.DAY ? S.ou.offTomorrowAt : S.ou.offAt)(OU.clock(st.endsAt), away))
        : st.kind === 'maybe' && !st.open
          ? (st.endsAt >= OU.DAY ? S.ou.offTomorrowAt : S.ou.offAt)(OU.clock(st.endsAt), away)
          : '';

    const pillCls = 'ou-pill ' + (st.open && st.kind === 'on' ? 'is-open' : 'st-' + st.kind);
    pillEl = h('div', { class: pillCls, text: countdownText(st, now) });

    // Horizontal view: header + enhanced timeline with explicit boundary times + summary
    const timeline = buildTimeline(days[0], now.minutes, true, S.ou.today + ': ' + rows(days[0]));
    const horz = h('div', { class: 'ou-horz' },
      timeline,
      h('div', { class: 'ou-list' },
        h('div', {}, h('span', { text: S.ou.today }), h('b', { text: rows(days[0]) })),
        h('div', {}, h('span', { text: S.ou.tomorrow }), h('b', { text: rows(days[1]) }))));

    // Vertical view: day tabs (if tomorrow is known) + slot cards matching bezsvitla.com.ua
    const activeDay = days[viewDay] || days[0];
    const tabs = days[1] && days[1].status === 'known'
      ? h('div', { class: 'ou-tabs' },
          h('button', { class: 'ou-tab' + (viewDay === 0 ? ' on' : ''), type: 'button', onclick: () => { viewDay = 0; draw(true); } }, S.ou.today),
          h('button', { class: 'ou-tab' + (viewDay === 1 ? ' on' : ''), type: 'button', onclick: () => { viewDay = 1; draw(true); } }, S.ou.tomorrow))
      : null;
    const slotCards = activeDay.status === 'known' && activeDay.slots.length
      ? activeDay.slots.map(s => {
          const isCur = viewDay === 0 && now.minutes >= s.start && now.minutes < s.end;
          const lbl = s.type === 'off' ? S.ou.slotOff : s.type === 'maybe' ? S.ou.slotMaybe : S.ou.slotOn;
          return h('div', { class: 'ou-slot st-' + s.type + (isCur ? ' now' : ''), title: lbl },
            h('span', { class: 'ou-slot-t', text: `${OU.clock(s.start)} – ${OU.clockEnd(s.end)}` }),
            h('span', { class: 'ou-slot-b st-' + s.type, 'aria-label': lbl }, ouIcon(s.type)));
        })
      : [h('div', { class: 'note ou-noslots', text: activeDay.status === 'waiting' ? S.ou.waiting : S.ou.noSlots })];
    const vert = h('div', { class: 'ou-vert' }, tabs, h('div', { class: 'ou-slots' }, slotCards));

    // Footer: update info + clickable bezsvitla.com.ua source link
    const updMs = sch.updated ? Date.parse(sch.updated) : NaN;
    const updMin = Number.isFinite(updMs) ? Math.round((Date.now() - updMs) / 60e3) : null;
    const metaText = sch.offline ? S.ou.offlineTag
      : updMin !== null && updMin >= 0 ? S.ou.updated(OU.durationText(updMin, S.units))
      : it.cfg.source === 'paste' ? S.ou.pasted : '';
    const srcHref = it.cfg.source === 'bezsvitla'
      ? (it.cfg.sourceUrl || OU.bezsvitlaUrl(it.cfg.regionSlug, it.cfg.queue))
      : it.cfg.source === 'yasno' ? 'https://yasno.ua/' : OU.BEZSVITLA_BASE;
    const srcText = it.cfg.source === 'yasno' ? 'yasno.ua' : S.ou.sourceLink;
    const foot = h('div', { class: 'ou-foot' },
      h('span', { class: 'ou-meta', text: metaText }),
      h('a', { class: 'ou-src', href: safeUrl(srcHref), target: '_blank', rel: 'noopener noreferrer', text: srcText + ' ↗' }));

    root.replaceChildren(
      h('div', { class: 'ou-head' },
        h('i', { class: 'ou-dot ' + st.kind }),
        h('b', { class: 'ou-st', text: S.ou.status[st.kind] }),
        sub ? h('span', { class: 'ou-sub', text: sub }) : null),
      pillEl,
      horz,
      vert,
      foot);
  };

  const load = async force => {
    if (!ready() || it.cfg.source === 'paste') return;
    loading = true; failed = false; draw(true);
    const res = it.cfg.source === 'yasno' ? await loadYasno(it.cfg, force) : await loadBezsvitla(it.cfg, force);
    if (dead) return;
    loading = false; remote = res; failed = !res; draw(true);
  };
  const configure = () => configureOutage(it, () => { ctx.setTitle(it.cfg.name); remote = null; viewDay = 0; save(); load(true); draw(true); });

  draw(true); load(false);
  const iv = setInterval(() => load(false), 15 * 60e3);
  return {
    tick: () => draw(false), refresh: () => load(true), configure,
    enter: () => { if (!ready()) configure(); else load(true); return false; },
    destroy() { dead = true; clearInterval(iv); },
  };
};

// The dialog that picks the source: bezsvitla.com.ua (all Ukraine + address lookup), Yasno, or pasted text.
function configureOutage(it, onSaved) {
  const cfg = it.cfg, now = OU.kyivNow(Date.now());
  const sel = (label, cls) => h('select', { class: 'fi ' + (cls || ''), 'aria-label': label });
  const fill = (el, items, cur) => el.replaceChildren(...items.map(([v, t]) => h('option', { value: v, selected: String(v) === String(cur) }, t)));
  const nameIn = h('input', { class: 'fi', maxlength: 40, value: cfg.name || '', placeholder: S.ou.namePh, 'aria-label': S.ou.name });
  const src = sel(S.ou.source);
  fill(src, [['bezsvitla', S.ou.srcBezsvitla], ['yasno', S.ou.srcYasno], ['paste', S.ou.srcPaste]], cfg.source || 'bezsvitla');

  // --- bezsvitla.com.ua (universal + address lookup + manual fallback)
  const bzReg = sel(S.ou.region), bzQueue = sel(S.ou.queuePick), bzManual = h('input', { class: 'fi', placeholder: S.ou.queueManualPh, 'aria-label': S.ou.queueManual });
  const bzNote = h('div', { class: 'note' });
  let pickedCity = cfg.cityId ? { id: cfg.cityId, name: cfg.cityName || '' } : null;

  fill(bzReg, OU.BEZSVITLA_REGIONS.map(r => [r.slug, r.active ? uaName(r.name) : S.ou.limited(uaName(r.name))]), cfg.regionSlug || 'kyiv');
  const syncQueues = (preferred) => {
    const qs = OU.bezsvitlaQueues(bzReg.value);
    const cur = preferred || cfg.queue || qs[0];
    fill(bzQueue, qs.map(q => [q, q]), qs.includes(cur) ? cur : qs[0]);
    bzManual.value = cur;
  };
  bzQueue.addEventListener('change', () => { bzManual.value = bzQueue.value; });

  // Locality search (/search-locality?q=...)
  const cityIn = h('input', { class: 'fi', placeholder: S.ou.citySearchPh, 'aria-label': S.ou.citySearch });
  if (cfg.cityName) cityIn.value = cfg.cityName;
  const cityRes = h('div', { class: 'city-res' });
  const searchCity = async () => {
    const q = cityIn.value.trim();
    if (q.length < 2) return;
    if (!(await ensureOrigin(BEZSVITLA_ORIGIN))) { bzNote.textContent = S.ou.denied; return; }
    allowBz.hidden = true;
    cityRes.replaceChildren(h('span', { class: 'note', text: S.ou.loading }));
    try {
      const list = await (await fetch(`${BEZSVITLA}/search-locality?q=${encodeURIComponent(q)}`)).json();
      if (!Array.isArray(list) || !list.length) return cityRes.replaceChildren(h('span', { class: 'note', text: S.ou.citySearchNone }));
      cityRes.replaceChildren(...list.slice(0, 8).map(item => h('button', {
        class: 'mi', type: 'button',
        onclick: () => {
          const path = (() => { try { return new URL(item.url).pathname.split('/').filter(Boolean); } catch { return []; } })();
          const slug = path[0] || bzReg.value;
          if (OU.bezsvitlaRegion(slug)) { bzReg.value = slug; syncQueues(); }
          pickedCity = item.type === 'місто' ? { id: item.id, name: item.name } : null;
          cityIn.value = item.name;
          cityRes.replaceChildren();
          refreshAddrUi();
        },
      }, h('span', { text: item.name }), h('span', { class: 'phn', text: item.type || '' }))));
    } catch { cityRes.replaceChildren(h('span', { class: 'note', text: S.ou.loadFail })); }
  };
  const cityBtn = h('button', { class: 'btn', type: 'button', onclick: searchCity }, S.ou.citySearchBtn);
  cityIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchCity(); } });

  // Street & building lookup -> auto-detected subqueue
  const streetIn = h('input', { class: 'fi', placeholder: S.ou.addressStreetPh, 'aria-label': S.ou.addressStreet });
  const streetRes = h('div', { class: 'city-res' }), houseSel = sel(S.ou.addressHouse), multiBox = h('div', { class: 'row' }), addrMsg = h('div', { class: 'note' });
  let streetItems = [], buildingItems = [];
  const applyDetected = q => {
    const norm = OU.normalizeBezsvitlaQueue(bzReg.value, q);
    if (!norm) return;
    const qs = OU.bezsvitlaQueues(bzReg.value);
    if (qs.includes(norm)) bzQueue.value = norm;
    bzManual.value = norm;
    addrMsg.textContent = S.ou.addressDetected(norm);
  };
  const pickStreet = async (stItem) => {
    streetIn.value = stItem.text;
    streetRes.replaceChildren();
    multiBox.replaceChildren();
    addrMsg.textContent = S.ou.loading;
    try {
      const url = bzReg.value === 'kyiv'
        ? `${BEZSVITLA}/street-search-building?id=${encodeURIComponent(stItem.id)}`
        : `${BEZSVITLA}/street-search-city-street-building?id=${encodeURIComponent(stItem.id)}&city_id=${encodeURIComponent(pickedCity.id)}`;
      buildingItems = await (await fetch(url)).json();
      if (!Array.isArray(buildingItems) || !buildingItems.length) {
        houseSel.replaceChildren();
        addrMsg.textContent = S.ou.addressUnavailable;
        return;
      }
      fill(houseSel, [['', S.ou.addressHousePick], ...buildingItems.map((b, i) => [String(i), b.text])], '');
      addrMsg.textContent = '';
    } catch { addrMsg.textContent = S.ou.loadFail; }
  };
  const searchStreet = async () => {
    const term = streetIn.value.trim();
    if (term.length < 2) return;
    if (!(await ensureOrigin(BEZSVITLA_ORIGIN))) { addrMsg.textContent = S.ou.denied; return; }
    allowBz.hidden = true;
    addrMsg.textContent = S.ou.loading;
    multiBox.replaceChildren();
    try {
      const url = bzReg.value === 'kyiv'
        ? `${BEZSVITLA}/street-search-street?term=${encodeURIComponent(term)}`
        : `${BEZSVITLA}/street-search-city-street?term=${encodeURIComponent(term)}&city_id=${encodeURIComponent(pickedCity.id)}`;
      streetItems = await (await fetch(url)).json();
      if (!Array.isArray(streetItems) || !streetItems.length) {
        streetRes.replaceChildren();
        addrMsg.textContent = pickedCity ? S.ou.addressUnavailable : S.ou.citySearchNone;
        return;
      }
      addrMsg.textContent = '';
      streetRes.replaceChildren(...streetItems.slice(0, 8).map(s => h('button', {
        class: 'mi', type: 'button', onclick: () => pickStreet(s),
      }, h('span', { text: s.text }))));
    } catch { addrMsg.textContent = S.ou.loadFail; }
  };
  const streetBtn = h('button', { class: 'btn', type: 'button', onclick: searchStreet }, S.ou.citySearchBtn);
  streetIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchStreet(); } });
  houseSel.addEventListener('change', () => {
    multiBox.replaceChildren();
    const b = buildingItems[+houseSel.value];
    if (!b) return;
    const list = Array.isArray(b.subqueues) && b.subqueues.length ? b.subqueues : b.subqueue ? [b.subqueue] : [];
    if (!list.length) { addrMsg.textContent = S.ou.addressNotFound; return; }
    if (list.length === 1) return applyDetected(list[0]);
    applyDetected(list[0]);
    addrMsg.textContent = S.ou.addressMulti(list);
    multiBox.replaceChildren(...list.map(q => h('button', { class: 'btn', type: 'button', onclick: () => applyDetected(q) }, q)));
  });

  const addrWrap = h('div', { class: 'ou-cfg ou-addr' },
    h('div', { class: 'note', text: S.ou.addressTitle }),
    h('div', { class: 'row ctl' }, streetIn, streetBtn),
    streetRes,
    h('label', { class: 'fr' }, h('span', { text: S.ou.addressHouse }), houseSel),
    multiBox,
    addrMsg);
  const addrHint = h('div', { class: 'note', text: S.ou.addressUnavailable });
  const refreshAddrUi = () => {
    const canAddr = bzReg.value === 'kyiv' || !!(pickedCity && pickedCity.id);
    addrWrap.hidden = !canAddr;
    addrHint.hidden = canAddr;
    streetRes.replaceChildren(); multiBox.replaceChildren(); houseSel.replaceChildren(); addrMsg.textContent = '';
  };
  bzReg.addEventListener('change', () => { pickedCity = null; syncQueues(); refreshAddrUi(); });

  const allowBz = h('button', { class: 'btn main', type: 'button', onclick: async () => {
    if (await ensureOrigin(BEZSVITLA_ORIGIN)) { allowBz.hidden = true; bzNote.textContent = ''; }
    else bzNote.textContent = S.ou.denied;
  } }, S.ou.allowBezsvitla);
  const bzPanel = h('div', { class: 'ou-cfg' },
    allowBz,
    h('label', { class: 'fr' }, h('span', { text: S.ou.region }), bzReg),
    h('label', { class: 'fr' }, h('span', { text: S.ou.citySearch }), h('div', { class: 'row ctl' }, cityIn, cityBtn)),
    cityRes,
    addrWrap,
    addrHint,
    h('label', { class: 'fr' }, h('span', { text: S.ou.queuePick }), bzQueue),
    h('label', { class: 'fr' }, h('span', { text: S.ou.queueManual }), bzManual),
    bzNote);
  syncQueues(cfg.source === 'bezsvitla' ? cfg.queue : '');
  refreshAddrUi();

  // --- Yasno (compatibility fallback)
  const regSel = sel(S.ou.region), dsoSel = sel(S.ou.operator), grpSel = sel(S.ou.groupLabel), ynote = h('div', { class: 'note' });
  let regions = [];
  const loadGroups = async () => {
    if (!regSel.value || !dsoSel.value) return;
    try { fill(grpSel, OU.yasnoGroups(await (await fetch(`${YASNO}/regions/${regSel.value}/dsos/${dsoSel.value}/planned-outages`)).json()).map(g => [g, g]), cfg.group); ynote.textContent = ''; }
    catch { ynote.textContent = S.ou.loadFail; }
  };
  const showDsos = () => { const rg = regions.find(x => String(x.id) === regSel.value); fill(dsoSel, (rg ? rg.dsos : []).map(d => [d.id, d.name]), cfg.dso); return loadGroups(); };
  regSel.addEventListener('change', showDsos); dsoSel.addEventListener('change', loadGroups);
  const loadRegions = async () => {
    try {
      regions = await (await fetch(`${YASNO}/addresses/v2/regions`)).json();
      fill(regSel, regions.map(x => [x.id, x.value]), cfg.region); ynote.textContent = ''; await showDsos(); allowYasno.hidden = true;
    } catch { ynote.textContent = S.ou.loadFail; }
  };
  const allowYasno = h('button', { class: 'btn main', type: 'button', onclick: async () => { if (await ensureOrigin(YASNO_ORIGIN)) loadRegions(); else ynote.textContent = S.ou.denied; } }, S.ou.allowYasno);
  const yasnoPanel = h('div', { class: 'ou-cfg' }, allowYasno, h('label', { class: 'fr' }, h('span', { text: S.ou.region }), regSel), h('label', { class: 'fr' }, h('span', { text: S.ou.operator }), dsoSel),
    h('label', { class: 'fr' }, h('span', { text: S.ou.groupLabel }), grpSel), ynote);

  // --- pasted text (manual fallback)
  const ta = h('textarea', { class: 'fi', rows: 7, spellcheck: 'false', placeholder: S.ou.pastePh, 'aria-label': S.ou.pasteLabel });
  ta.value = (cfg.paste && cfg.paste.raw) || '';
  const meaning = sel(S.ou.meaning); fill(meaning, [['off', S.ou.meaningOff], ['on', S.ou.meaningOn]], (cfg.paste && cfg.paste.meaning) || 'off');
  const found = h('div', { class: 'note' });
  const parse = () => OU.parseSchedule(ta.value, meaning.value);
  const preview = () => {
    const p = parse(), fmt = list => list.map(i => `${OU.clock(i.from)}–${OU.clockEnd(i.to)}`).join(', ');
    found.textContent = S.ou.found(p.found, fmt(p.days.today), fmt(p.days.tomorrow));
  };
  ta.addEventListener('input', preview); meaning.addEventListener('change', preview);
  const pastePanel = h('div', { class: 'ou-cfg' }, h('div', { class: 'note', text: S.ou.pasteHelp }), ta, h('label', { class: 'fr' }, h('span', { text: S.ou.meaning }), meaning), found);

  const showPanel = () => {
    bzPanel.hidden = src.value !== 'bezsvitla';
    yasnoPanel.hidden = src.value !== 'yasno';
    pastePanel.hidden = src.value !== 'paste';
  };
  src.addEventListener('change', showPanel); showPanel(); preview();

  const done = async () => {
    if (src.value === 'bezsvitla') {
      if (!(await ensureOrigin(BEZSVITLA_ORIGIN))) return toast(S.ou.denied);
      const q = OU.normalizeBezsvitlaQueue(bzReg.value, bzManual.value.trim() || bzQueue.value);
      if (!bzReg.value || !q) return toast(S.ou.chooseQueue);
      const reg = OU.bezsvitlaRegion(bzReg.value);
      Object.assign(cfg, {
        source: 'bezsvitla',
        regionSlug: bzReg.value,
        regionName: reg ? reg.name : bzReg.value,
        queue: q,
        cityId: pickedCity ? pickedCity.id : 0,
        cityName: pickedCity ? pickedCity.name : '',
        sourceUrl: OU.bezsvitlaUrl(bzReg.value, q),
      });
    } else if (src.value === 'yasno') {
      if (!(await ensureOrigin(YASNO_ORIGIN))) return toast(S.ou.denied);
      if (!regSel.value || !dsoSel.value || !grpSel.value) return toast(S.ou.chooseAll);
      Object.assign(cfg, { source: 'yasno', region: +regSel.value, dso: +dsoSel.value, group: grpSel.value });
    } else {
      const p = parse();
      if (!p.found) return toast(S.ou.found(0));
      cfg.source = 'paste';
      cfg.paste = { date: now.date, today: p.days.today, tomorrow: p.days.tomorrow, savedAt: new Date().toISOString(), raw: ta.value.slice(0, 4000), meaning: meaning.value };
    }
    cfg.name = nameIn.value.trim().slice(0, 40) || undefined;
    closeLayer(); onSaved();
  };
  openModal(S.ou.title, [h('label', { class: 'fr' }, h('span', { text: S.ou.name }), nameIn), h('label', { class: 'fr' }, h('span', { text: S.ou.source }), src), bzPanel, yasnoPanel, pastePanel],
    [h('button', { class: 'btn', onclick: closeLayer }, S.cancel), h('button', { class: 'btn main', onclick: done }, S.save)]);

  hasOrigin(BEZSVITLA_ORIGIN).then(ok => { allowBz.hidden = ok; });
  hasOrigin(YASNO_ORIGIN).then(ok => { if (ok) loadRegions(); });
}

/* ═════════════ fuzzy search ═════════════ */
function fuzzy(q, s) {
  q = q.toLowerCase(); const t = s.toLowerCase();
  let qi = 0, score = 0, last = -2; const idx = [];
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      idx.push(i); score += 1;
      if (i === last + 1) score += 2;
      if (i === 0 || /[\s\-_/.:]/.test(t[i - 1])) score += 3;
      last = i; qi++;
    }
  }
  if (qi < q.length) return null;
  if (t.startsWith(q)) score += 5;
  return { score: score - t.length * 0.01, idx };
}

// If you typed with the Ukrainian layout by accident, read it as if typed in English.
const UA = 'йцукенгшщзхїфівапролджєячсмитьбюґ', EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.\\";
const deLayout = q => [...q.toLowerCase()].map(ch => { const i = UA.indexOf(ch); return i < 0 ? ch : EN[i]; }).join('');

function hl(label, idx) {
  if (!idx || !idx.length) return label;
  const set = new Set(idx), frag = document.createDocumentFragment();
  let buf = '', on = false;
  const flushBuf = () => { if (!buf) return; frag.append(on ? h('mark', { text: buf }) : buf); buf = ''; };
  [...label].forEach((ch, i) => { const m = set.has(i); if (m !== on) { flushBuf(); on = m; } buf += ch; });
  flushBuf();
  return frag;
}

/* ═════════════ command palette ═════════════ */
// Optional host permission: asked the first time it is needed. request() resolves true at once if it is already granted,
// and is called synchronously from the click handler so the browser still sees the user gesture.
const GEO = 'https://geocoding-api.open-meteo.com/';
async function ensureOrigin(origin) {
  if (!isExt || !api.permissions || !api.permissions.request) return true;
  try { return await api.permissions.request({ origins: Array.isArray(origin) ? origin : [origin] }); }
  catch { return true; }                         // permission API without optional hosts: just try the request
}
async function findCities(q) {
  const r = await fetch(`${GEO}v1/search?name=${encodeURIComponent(q)}&count=8&language=${S.lang}&format=json`);
  if (!r.ok) throw new Error(r.status);
  return ((await r.json()).results || []).map(c => ({ name: c.name, admin: c.admin1 || '', country: c.country || '', lat: c.latitude, lon: c.longitude }));
}

const openUrl = (u, newTab) => { if (newTab) window.open(u, '_blank', 'noopener'); else location.assign(u); };

function commands() {
  const c = [];
  // `only`: a command that stays out of the way until the query mentions it (themes, per-workspace moves)
  const add = (label, hint, run, only) => c.push({ label, hint, kind: 'cmd', color: 'var(--hot)', score: 0, run, only });
  state.ws.forEach((w, i) => add(S.cmdWs(w.name), String(i + 1), () => switchWs(i)));
  Object.keys(MODULES).forEach(t => add(S.cmdAdd(MODULES[t].title), S.moduleWord, () => addTile(t)));
  add(S.nt.title, 'N', openBell);
  if (W.collect(state).habits.length) add(S.rv.short, '', () => openReview());
  add(S.cmdEdit, 'E', toggleEdit);
  add(S.cmdPack, '', autopack);
  add(S.cmdTimerToggle, 'Space', timerToggle);
  add(S.cmdTimerReset, '', timerReset);
  add(S.cmdNewWs, '', newWs); add(S.wl.menu, '', openStarters);
  add(S.cmdRenameWs, 'F2', () => renameWs());
  add(S.cmdDeleteWs, '', delWs);
  if (focusId) {
    add(S.cmdDeleteTile, 'X', () => removeTile(focusId));
    add(S.cmdDuplicateTile, '', () => duplicateTile(focusId));
    add(S.cmdResetSize, '', () => resetTileSize(focusId));
    const fr = tiles.get(focusId); if (fr && fr.api.extra) for (const x of fr.api.extra()) add(x.label, x.hint, x.run);
    if (fr && fr.api.configure) add(S.cmdConfigureTile, '', () => fr.api.configure());
    add(S.moveTileCmd, '', () => openPalette(S.moveTileTo('')));
    state.ws.forEach((w, i) => { if (i !== state.active) add(S.moveTileTo(w.name || String(i + 1)), i < 9 ? `Shift+${i + 1}` : '', () => moveTileToWs(focusId, i), /move/i); });
  }
  if (undoStack.length) add(S.cmdUndo, 'Z', undo);
  for (const id of Object.keys(S.themes)) add(S.cmdTheme(S.themes[id]), '', () => setTheme(id), /theme/i);
  add(S.cmdSettings, ',', openSettings);
  add(S.cmdHelp, '?', openHelp);
  add(S.cmdExport, '', exportData);
  add(S.cmdImport, '', importData);
  if (isExt && !hasPerms) add(S.cmdPerms, S.hintExt, grantPerms);
  return c;
}

// Every Links tile owns its groups (since 0.7.0), so the command bar searches those directly — this is what is
// actually on the board, not the legacy shared `state.groups` pool a tile may no longer even reference.
function linkItems() {
  const out = [];
  for (const ws of state.ws) for (const it of ws.items) {
    if (it.type !== 'links') continue;
    // A tile on a workspace not yet opened this session may not have rendered (and so not migrated) yet: fall back
    // to resolving its old reference directly, so the search is never missing links just because of that.
    const groups = ownsLinkGroups(it.cfg.groups) ? (W.linksCfg(it.cfg).groups || []) : resolveOldLinkGroups(it.cfg);
    for (const g of groups) for (const l of g.links) {
      out.push({ label: l.name, sub: host(l.url), hint: g.name, kind: 'link', color: dotColor(l), score: 2, run: e => openUrl(l.url, e && (e.ctrlKey || e.metaKey)) });
    }
  }
  return out;
}

function buildRows(q, ext) {
  q = q.trim();
  if (!q) return commands().filter(c => !c.only).slice(0, 9);
  let m;
  if ((m = q.match(/^\+\s*(.+)$/))) { const p = readTask(m[1]); return [{ label: S.addTask(p.text), hint: taskHint(p) || S.hintTasks, color: 'var(--green)', run: () => addTask(m[1]) }]; }
  if ((m = q.match(/^!(\S+)\s+(.+)$/)) && state.settings.engines[m[1]]) {
    const [u, n] = state.settings.engines[m[1]];
    return [{ label: S.searchIn(n, m[2]), hint: '!' + m[1], color: 'var(--blue)', run: e => openUrl(u + encodeURIComponent(m[2]), e && (e.ctrlKey || e.metaKey)) }];
  }
  const alt = deLayout(q), qs = [...new Set([q, alt])];
  const scored = [];
  for (const it of [...commands(), ...linkItems(), ...ext]) {
    if (it.only && !it.only.test(q)) continue;
    let best = null;
    for (const qq of qs) { const f = fuzzy(qq, it.label); if (f && (!best || f.score > best.score)) best = f; }
    if (!best && it.sub) for (const qq of qs) { const f = fuzzy(qq, it.sub); if (f && (!best || f.score * .5 > best.score)) best = { score: f.score * .5, idx: null }; }
    if (best) scored.push({ ...it, idx: best.idx, rank: best.score + (it.score || 0) });
  }
  scored.sort((a, b) => b.rank - a.rank);
  const rows = scored.slice(0, 8);
  const [u, n] = state.settings.engines[state.settings.engine];
  if (/^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(q)) {
    const url = /^https?:\/\//i.test(q) ? q : 'https://' + q;
    rows.push({ label: S.openUrl(q), hint: S.hintAddr, color: 'var(--green)', run: e => openUrl(url, e && (e.ctrlKey || e.metaKey)) });
  }
  rows.push({ label: S.searchIn(n, q), hint: 'Enter', color: 'var(--blue)', run: e => openUrl(u + encodeURIComponent(q), e && (e.ctrlKey || e.metaKey)) });
  return rows;
}

async function loadExt() {
  if (!isExt || !api.permissions) return [];
  try { hasPerms = await api.permissions.contains({ permissions: ['tabs', 'bookmarks', 'history'] }); } catch { hasPerms = false; }
  if (!hasPerms) return [];
  const out = [];
  try {
    for (const t of await api.tabs.query({})) if (t.url && t.title && !t.url.startsWith('chrome') && !t.active)
      out.push({ label: t.title, sub: host(t.url), hint: S.kindTab, kind: 'tab', color: 'var(--yellow)', score: 1.5, run: () => { api.tabs.update(t.id, { active: true }); api.windows.update(t.windowId, { focused: true }); } });
  } catch { /* ignore */ }
  try {
    const walk = n => { if (n.url) out.push({ label: n.title || n.url, sub: host(n.url), hint: S.kindBookmark, kind: 'bm', color: 'var(--purple)', score: 1, run: e => openUrl(n.url, e && (e.ctrlKey || e.metaKey)) }); (n.children || []).forEach(walk); };
    (await api.bookmarks.getTree()).forEach(walk);
  } catch { /* ignore */ }
  try {
    for (const x of await api.history.search({ text: '', maxResults: 400, startTime: Date.now() - 30 * 864e5 }))
      if (x.title) out.push({ label: x.title, sub: host(x.url), hint: S.kindHistory, kind: 'hist', color: 'var(--dim)', score: 0, run: e => openUrl(x.url, e && (e.ctrlKey || e.metaKey)) });
  } catch { /* ignore */ }
  return out;
}

async function grantPerms() {
  try { hasPerms = await api.permissions.request({ permissions: ['tabs', 'bookmarks', 'history'] }); toast(hasPerms ? S.permsGranted : S.permsDenied); }
  catch { toast(S.permsFail); }
}

function closeLayer() {
  if (!layer) return;
  const { el, opener, onClose } = layer;
  el.remove(); layer = null;
  if (onClose) onClose();
  if (opener && opener.isConnected && opener.focus) opener.focus();   // give focus back after a menu
}

async function openPalette(initial) {
  closeLayer();
  const input = h('input', { class: 'pi', placeholder: S.palettePlaceholder, autocomplete: 'off', spellcheck: 'false', 'aria-label': S.paletteLabel });
  const list = h('div', { class: 'pl', role: 'listbox' });
  const el = h('div', { class: 'layer', onmousedown: e => { if (e.target === el) closeLayer(); } }, h('div', { class: 'pbox' }, input, list, h('div', { class: 'pf' }, S.palFoot.map(([k, d]) => h('span', {}, h('kbd', { text: k }), d)))));
  document.body.append(el);
  layer = { el };
  let ext = [], rows = [], sel = 0;
  const draw = () => {
    list.replaceChildren(...rows.map((r, i) => {
      const row = h('div', { class: 'pr' + (i === sel ? ' sel' : ''), role: 'option', onmouseenter: () => { if (sel !== i) { sel = i; draw(); } }, onclick: e => { closeLayer(); r.run(e); } },
        h('span', { class: 'pc' }), h('span', { class: 'plb' }, hl(r.label, r.idx)), h('span', { class: 'phn', text: r.hint || '' }));
      if (r.color) row.firstChild.style.setProperty('--c', r.color);
      return row;
    }));
    const s = list.children[sel]; if (s && s.scrollIntoView) s.scrollIntoView({ block: 'nearest' });
  };
  const update = () => { rows = buildRows(input.value, ext); sel = 0; draw(); };
  input.addEventListener('input', update);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    const down = e.key === 'ArrowDown' || e.key === 'Tab' && !e.shiftKey || e.ctrlKey && (e.code === 'KeyJ' || e.code === 'KeyN');
    const up = e.key === 'ArrowUp' || e.key === 'Tab' && e.shiftKey || e.ctrlKey && (e.code === 'KeyK' || e.code === 'KeyP');
    if (down) { e.preventDefault(); sel = Math.min(rows.length - 1, sel + 1); draw(); }
    else if (up) { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = rows[sel]; if (r) { closeLayer(); r.run(e); } }
    else if (e.key === 'Escape' || (e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); closeLayer(); }
  });
  input.value = initial || '';
  input.focus();
  update();
  const mine = layer;
  ext = await loadExt();
  if (layer === mine && ext.length) { const keep = sel; update(); sel = Math.min(keep, rows.length - 1); draw(); }
}

/* ═════════════ modals: settings, help ═════════════ */
function openModal(title, content, footer) {
  closeLayer(); hideTip();
  const el = h('div', { class: 'layer', onmousedown: e => { if (e.target === el) closeLayer(); } },
    h('div', { class: 'mbox', role: 'dialog', 'aria-label': title },
      h('div', { class: 'mh' }, h('span', { text: title }), h('button', { class: 'mx', onclick: closeLayer, 'aria-label': S.close }, '×')),
      h('div', { class: 'mc' }, content), footer ? h('div', { class: 'mf' }, footer) : null));
  document.body.append(el);
  layer = { el };
  const first = el.querySelector('input, textarea, button.btn'); if (first) first.focus();
}

function openHelp() {
  const K = ks => ks.flatMap((k, i) => [i ? S.or : null, h('kbd', { text: k })]);
  openModal(S.helpTitle, [
    h('div', { class: 'keys' }, S.helpRows.flatMap(([k, d]) => [h('div', {}, K(k)), h('div', { text: d })])),
    h('div', { class: 'empty', text: S.helpFoot })]);
}

function exportData() {
  flush();
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' })), download: 'hud-home.json' });
  document.body.append(a); a.click(); a.remove();
  toast(S.exported);
}
function importData() {
  const i = h('input', { type: 'file', accept: 'application/json,.json' });
  i.onchange = async () => {
    try {
      const j = JSON.parse(await i.files[0].text());
      if (!j || j.v !== 1 || !Array.isArray(j.ws) || !Array.isArray(j.groups)) throw new Error('format');
      backupNow();
      state = VEGA.state.normalize(j); flush(true); applyBg(); renderAll(); toast(S.imported);
    } catch { toast(S.importBad); }
  };
  i.click();
}

function openSettings() {
  const s = state.settings, f = {};
  const field_ = (k, label, type, val) => { const i = h('input', { class: 'fi', type, value: val, step: type === 'number' ? 'any' : null }); f[k] = i; return h('label', { class: 'fr' }, h('span', { text: label }), i); };
  const eng = h('select', { class: 'fi' }, Object.entries(s.engines).map(([k, v]) => h('option', { value: k, selected: k === s.engine }, `${v[1]} (!${k})`)));
  // Appearance: changes preview live and are reverted unless Save is pressed.
  const orig = { theme: s.theme, accent: s.accent, linkTheme: s.linkTheme, bgFit: s.bgFit };
  let committed = false;
  const lang = langSelect(), newLang = () => lang.value !== (VEGA.langs[s.lang] ? s.lang : '');
  const cssHex = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const acc = h('input', { type: 'color', class: 'fi-color', 'aria-label': S.setAccent });
  const accNote = h('span', { class: 'note' });
  const syncAccent = () => {
    const v = s.accent || cssHex('--accent');
    if (/^#[0-9a-f]{6}$/i.test(v)) acc.value = v;
    accNote.textContent = !s.accent ? S.accentAuto : VEGA.contrast(s.accent, cssHex('--surface')) < 4.5 ? S.accentLow : '';
  };
  const cards = Object.keys(S.themes).map(id => h('button', { class: 'sw', type: 'button', role: 'radio', 'data-theme': id, 'aria-checked': String(id === s.theme), title: S.themes[id], onclick: () => pick(id) },
    h('span', { class: 'sw-p' }, h('i', { class: 'a' }), h('i', { class: 'b' }), h('i', { class: 'c' }), h('b', { text: 'Aa' })),
    h('span', { class: 'sw-n', text: S.themes[id] })));
  const pick = id => {
    s.theme = id; VEGA.applyTheme(id, s.accent);
    cards.forEach(c => c.setAttribute('aria-checked', String(c.dataset.theme === id)));
    syncAccent();
  };
  const group = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': S.setTheme }, cards);
  group.addEventListener('keydown', e => {                       // arrow keys move between cards
    const i = cards.indexOf(document.activeElement); if (i < 0) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault(); const n = cards[(i + d + cards.length) % cards.length]; n.focus(); pick(n.dataset.theme);
  });
  acc.addEventListener('input', () => { s.accent = acc.value; VEGA.applyTheme(s.theme, s.accent); syncAccent(); });
  const accReset = h('button', { class: 'btn', type: 'button', onclick: () => { s.accent = ''; VEGA.applyTheme(s.theme, ''); syncAccent(); } }, S.accentReset);
  const dots = h('input', { type: 'checkbox', checked: s.linkTheme, onchange: () => { s.linkTheme = dots.checked; refresh('links'); } });
  syncAccent();

  // City search: fills the label and coordinates below.
  const cityQ = h('input', { class: 'fi', placeholder: S.cityPlaceholder, 'aria-label': S.setCityFind, autocomplete: 'off' });
  const cityRes = h('div', { class: 'city-res', role: 'listbox' });
  const searchCity = async () => {
    const q = cityQ.value.trim(); if (q.length < 2) return;
    const ok = await ensureOrigin(GEO + '*');                  // first statement: still inside the user gesture
    if (!ok) { cityRes.replaceChildren(h('div', { class: 'note', text: S.cityDenied })); return; }
    cityRes.replaceChildren(h('div', { class: 'note', text: S.bgProbing }));
    try {
      const list = await findCities(q);
      cityRes.replaceChildren(...(list.length ? list.map(c => h('button', { class: 'mi', type: 'button', role: 'option', onclick: () => {
        f.place.value = c.name; f.lat.value = c.lat; f.lon.value = c.lon; cityRes.replaceChildren(h('div', { class: 'note', text: S.cityPicked(c.name) }));
      } }, h('span', { text: [c.name, c.admin, c.country].filter(Boolean).join(', ') }), h('span', { class: 'phn', text: `${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}` })))
        : [h('div', { class: 'note', text: S.cityNone })]));
    } catch { cityRes.replaceChildren(h('div', { class: 'note', text: S.cityFail })); }
  };
  const cityGo = h('button', { class: 'btn', type: 'button', onclick: searchCity }, S.citySearch);
  cityQ.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchCity(); } });

  // Background: URL or local file, fit mode, sharpening. The note says whether the source is big enough for this screen.
  let pendingFile = null, removeLocal = false, probeT = 0;
  const bgField = field_('bg', S.setBgUrl, 'url', s.bg);
  const fit = h('select', { class: 'fi', 'aria-label': S.setBgFit }, Object.entries(S.bgFits).map(([k, v]) => h('option', { value: k, selected: k === s.bgFit }, v)));
  const sharpen = h('input', { type: 'checkbox', checked: s.bgSharpen });
  const bgInfo = h('div', { class: 'note' });
  const fileName = h('span', { class: 'note', text: S.bgFileNone });
  const picker = h('input', { type: 'file', accept: 'image/*,video/*', hidden: true });
  const refreshInfo = async () => {
    let src = null, video = false, own = false, bytes = 0;
    if (pendingFile) { src = URL.createObjectURL(pendingFile); own = true; bytes = pendingFile.size; video = pendingFile.type.startsWith('video/'); }
    else if (s.bgLocal && !removeLocal && VEGA.bgstore) { try { const rec = await VEGA.bgstore.get('bg'); if (rec) { src = URL.createObjectURL(rec.blob); own = true; bytes = rec.blob.size; video = rec.blob.type.startsWith('video/'); } } catch { /* ignore */ } }
    else if (f.bg.value.trim()) { src = f.bg.value.trim(); video = VIDEO_EXT.test(src); }
    if (!src) { bgInfo.textContent = ''; return; }
    bgInfo.textContent = S.bgProbing;
    const size = await probeMedia(src, video);
    if (own) URL.revokeObjectURL(src);
    if (!size || !size[0]) { bgInfo.textContent = S.bgUnknown; return; }
    const sw = Math.round(innerWidth * devicePixelRatio), sh = Math.round(innerHeight * devicePixelRatio);
    const scale = s.bgFit === 'actual' ? 1 : Math.max(sw / size[0], sh / size[1]);
    const facts = video && size[2] && isFinite(size[2]) ? ' ' + S.bgVideoFacts(size[2], bytes) + (Math.max(size[0], size[1]) >= 3000 ? ' ' + S.bgHeavy : '') : '';
    bgInfo.textContent = S.bgInfo(size[0], size[1], sw, sh, scale) + (video ? ' ' + S.bgVideoNote : '') + facts;
  };
  const queueInfo = () => { clearTimeout(probeT); probeT = setTimeout(refreshInfo, 400); };
  bgField.addEventListener('input', queueInfo);
  const showName = rec => { fileName.textContent = pendingFile ? pendingFile.name : (s.bgLocal && !removeLocal && rec ? rec.name : S.bgFileNone); };
  if (s.bgLocal && VEGA.bgstore) VEGA.bgstore.get('bg').then(rec => showName(rec)).catch(() => {});
  picker.addEventListener('change', () => {
    const file = picker.files[0]; if (!file) return;
    if (file.size > 300 * 1024 * 1024) return toast(S.bgTooBig);
    pendingFile = file; removeLocal = false; showName(); refreshInfo();
  });
  const removeBtn = h('button', { class: 'btn', type: 'button', onclick: () => { pendingFile = null; removeLocal = true; fileName.textContent = S.bgFileNone; refreshInfo(); } }, S.bgRemoveFile);
  fit.addEventListener('change', () => { s.bgFit = fit.value; queueInfo(); });
  refreshInfo();

  // New tab: Firefox focuses the address bar; re-opening the page once puts focus on the page instead.
  const focusBox = h('input', { type: 'checkbox', checked: s.focusPage });
  const forgetBox = h('input', { type: 'checkbox', checked: s.focusForget });
  forgetBox.addEventListener('change', () => {
    if (!api || !api.permissions) return;
    if (forgetBox.checked) api.permissions.request({ permissions: ['sessions'] }).then(ok => { if (!ok) forgetBox.checked = false; }).catch(() => { forgetBox.checked = false; });
    else api.permissions.remove({ permissions: ['sessions'] }).catch(() => {});
  });

  const nc = W.notifyCfg(s.notify), nf = Object.fromEntries([...W.NOTIFY_KINDS, 'badge'].map(k => [k, mkChk(nc[k])]));
  // system notifications: the browser is asked at the moment the box is ticked, and may have taken the permission back since
  const sysPerm = { permissions: ['notifications'] }; nf.system = mkChk(nc.system);
  if (isExt && nc.system) api.permissions.contains(sysPerm).then(ok => { if (!ok) nf.system.checked = false; }).catch(() => {});
  nf.system.addEventListener('change', () => { if (nf.system.checked && isExt) api.permissions.request(sysPerm).catch(() => false).then(ok => { if (!ok) { nf.system.checked = false; toast(S.permsDenied); } }); });
  const nfHour = mkSel(S.setNotifyHour, Array.from({ length: 24 }, (_, i) => [i, pad(i) + ':00']), nc.hour);

  const apply = () => {
    s.notify = { ...s.notify, ...Object.fromEntries(Object.entries(nf).map(([k, c]) => [k, c.checked])), hour: +nfHour.value };
    s.place = f.place.value.trim() || s.place;
    s.lat = parseFloat(f.lat.value) || s.lat; s.lon = parseFloat(f.lon.value) || s.lon;
    s.focusMin = clamp(parseInt(f.focusMin.value, 10) || 25, 1, 180); s.breakMin = clamp(parseInt(f.breakMin.value, 10) || 5, 1, 60);
    s.bg = f.bg.value.trim(); s.engine = eng.value;
    s.bgFit = fit.value; s.bgSharpen = sharpen.checked;
    s.focusPage = focusBox.checked; s.focusForget = focusBox.checked && forgetBox.checked;
    if (!state.timer.running) state.timer.remaining = timerLen(state.timer.mode);
    const done = () => { committed = true; if (newLang()) { s.lang = lang.value; flush(); syncBell(); location.reload(); return; } flush(); applyBg(); closeLayer(); renderAll(); syncBell(); toast(S.saved); };
    if (pendingFile) {
      VEGA.bgstore.put('bg', pendingFile, { name: pendingFile.name, type: pendingFile.type, size: pendingFile.size })
        .then(() => { s.bgLocal = true; if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); done(); })
        .catch(() => toast(S.bgStoreFail));
    } else if (removeLocal && s.bgLocal) {
      VEGA.bgstore.del('bg').catch(() => {}).then(() => { s.bgLocal = false; done(); });
    } else done();
  };
  openModal(S.settingsTitle, [
    fld(S.setLang, lang), h('h3', { text: S.setAppearance }), group,
    h('div', { class: 'fr' }, h('span', { text: S.setAccent }), h('div', { class: 'row ctl' }, acc, accReset, accNote)),
    h('label', { class: 'fr' }, h('span', { text: S.setLinkTheme }), h('span', { class: 'row' }, dots)),
    h('h3', { text: S.setWeather }),
    h('div', { class: 'fr' }, h('span', { text: S.setCityFind }), h('div', { class: 'row ctl' }, cityQ, cityGo)), cityRes,
    field_('place', S.setPlace, 'text', s.place), field_('lat', S.setLat, 'number', s.lat), field_('lon', S.setLon, 'number', s.lon),
    h('h3', { text: S.setTimerSearch }), field_('focusMin', S.setFocusMin, 'number', s.focusMin), field_('breakMin', S.setBreakMin, 'number', s.breakMin),
    h('label', { class: 'fr' }, h('span', { text: S.setEngine }), eng),
    h('h3', { text: S.setBg }), bgField,
    h('div', { class: 'fr' }, h('span', { text: S.setBgFile }), h('div', { class: 'row ctl' }, h('button', { class: 'btn', type: 'button', onclick: () => picker.click() }, S.bgPick), picker, removeBtn, fileName)),
    h('label', { class: 'fr' }, h('span', { text: S.setBgFit }), fit),
    h('label', { class: 'fr' }, h('span', { text: S.setBgSharpen }), h('span', { class: 'row' }, sharpen)),
    bgInfo,
    h('h3', { id: 'set-notify', text: S.setNotify }), W.NOTIFY_KINDS.map(k => chkRow(S.notifyKinds[k], nf[k])), fld(S.setNotifyHour, nfHour), h('div', { class: 'note', text: S.notifyHourNote }), isExt ? [chkRow(S.setBadge, nf.badge), chkRow(S.setSystem, nf.system), h('div', { class: 'note', text: S.setSystemNote })] : null,
    isExt ? h('h3', { text: S.setNewTab }) : null,
    isExt ? h('label', { class: 'fr' }, h('span', { text: S.setFocusPage }), h('span', { class: 'row' }, focusBox)) : null,
    isExt ? h('label', { class: 'fr' }, h('span', { text: S.setFocusForget }), h('span', { class: 'row' }, forgetBox)) : null,
    isExt ? h('div', { class: 'note' }, S.focusNote) : null,
    h('h3', { text: S.setData }),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: exportData }, S.export), h('button', { class: 'btn', onclick: importData }, S.import),
      h('button', { class: 'btn', onclick: () => { if (confirm(S.resetConfirm)) { committed = true; backupNow(); state = VEGA.state.normalize(null); state.fresh = true; state.settings.lang = s.lang; nameDemo(); ghSetToken(''); flush(true); applyBg(); closeLayer(); renderAll(); openStarters(); } } }, S.resetAll)),
  ], [h('button', { class: 'btn', onclick: closeLayer }, S.cancel), h('button', { class: 'btn main', onclick: apply }, S.save)]);
  layer.onClose = () => {
    if (committed) return;
    s.theme = orig.theme; s.accent = orig.accent; s.linkTheme = orig.linkTheme; s.bgFit = orig.bgFit;
    VEGA.applyTheme(s.theme, s.accent); refresh('links');
  };
}

/* ═════════════ wallpaper: <img>/<video> behind the page; remote URL or a local file from IndexedDB ═════════════ */
const VIDEO_EXT = /\.(mp4|webm|ogv|m4v|mov)(\?|#|$)/i;
const reducedMotion = () => !!(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
let bgReq = 0, bgObjUrl = null, bgVideo = null;

function mountBg(src, kind) {
  const bgm = $('#bgm'), s = state.settings;
  bgVideo = null;
  bgm.replaceChildren();
  bgm.dataset.fit = s.bgFit;
  bgm.classList.toggle('sharp', s.bgSharpen && kind === 'image');
  document.body.classList.toggle('has-bg', !!src);
  document.body.classList.toggle('bg-video', !!src && kind === 'video');
  if (!src) return;
  // 'actual' = one image pixel per screen pixel: size the element from its natural size and the device pixel ratio
  const actual = el => { if (s.bgFit === 'actual') { const [w, h] = [el.naturalWidth || el.videoWidth, el.naturalHeight || el.videoHeight]; if (w) { el.style.width = w / devicePixelRatio + 'px'; el.style.height = h / devicePixelRatio + 'px'; el.style.objectFit = 'fill'; } } };
  if (kind === 'video') {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = !reducedMotion(); v.preload = 'auto'; v.disablePictureInPicture = true;
    v.addEventListener('loadedmetadata', () => actual(v));
    v.addEventListener('loadeddata', () => { if (reducedMotion()) { v.currentTime = 0; v.pause(); } });
    v.addEventListener('error', () => toast(S.bgLoadFail));
    v.src = src; bgVideo = v; bgm.append(v);
  } else {
    const i = document.createElement('img');
    i.alt = ''; i.decoding = 'async';
    i.addEventListener('load', () => actual(i));
    i.addEventListener('error', () => { if (!i.dataset.retried && !bgObjUrl) { i.dataset.retried = '1'; mountBg(src, 'video'); } else toast(S.bgLoadFail); });
    i.src = src; bgm.append(i);
  }
}
document.addEventListener('visibilitychange', () => { if (bgVideo && !reducedMotion()) { if (document.hidden) bgVideo.pause(); else bgVideo.play().catch(() => {}); } });

async function applyBg() {
  const s = state.settings, req = ++bgReq;
  let blob = null;
  if (s.bgLocal && VEGA.bgstore) { try { const rec = await VEGA.bgstore.get('bg'); blob = rec && rec.blob; } catch { /* no IndexedDB: fall back to the URL */ } }
  if (req !== bgReq) return;                                   // a newer applyBg() superseded this one
  if (bgObjUrl) { URL.revokeObjectURL(bgObjUrl); bgObjUrl = null; }
  if (blob) { bgObjUrl = URL.createObjectURL(blob); mountBg(bgObjUrl, blob.type.startsWith('video/') ? 'video' : 'image'); }
  else mountBg(s.bg, s.bg ? (VIDEO_EXT.test(s.bg) ? 'video' : 'image') : '');
}

// Natural size of a URL/blob, to tell the user whether it will look sharp on this screen.
function probeMedia(src, isVideo) {
  return new Promise(resolve => {
    const el = isVideo ? document.createElement('video') : new Image();
    el.onload = () => resolve([el.naturalWidth, el.naturalHeight]);
    el.onloadedmetadata = () => resolve([el.videoWidth, el.videoHeight, el.duration]);
    el.onerror = () => resolve(null);
    if (isVideo) el.preload = 'metadata';
    el.src = src;
  });
}

function setTheme(id) {
  state.settings.theme = id;
  VEGA.applyTheme(id, state.settings.accent);
  save();
}

/* ═════════════ keyboard (by physical key, so any layout works) ═════════════ */
const isTyping = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
const DIRS = { KeyH: 'l', KeyJ: 'd', KeyK: 'u', KeyL: 'r', ArrowLeft: 'l', ArrowDown: 'd', ArrowUp: 'u', ArrowRight: 'r' };
const STEP = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] };

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (layer) return closeLayer();
    if (innerAlive()) return leaveTile();
    if (isTyping(e.target)) return e.target.blur();
    if (mode !== 'normal') return setMode('normal');
    if (editing) return toggleEdit();
    return;
  }
  if (layer) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); return openPalette(); }
  if (isTyping(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
  if (innerAlive()) return;                          // inside a tile: the module handles arrows and letters

  if (e.code === 'Slash' && !e.shiftKey || e.key === '/') { e.preventDefault(); return openPalette(); }
  if (e.code === 'Slash' && e.shiftKey || e.key === '?') { e.preventDefault(); return openHelp(); }
  if (e.code === 'Comma') { e.preventDefault(); return openSettings(); }
  if (e.code === 'F2') { e.preventDefault(); return renameWs(); }
  if (/^Digit[1-9]$/.test(e.code)) {
    const n = +e.code.slice(5) - 1;
    if (!e.shiftKey) return switchWs(n);
    e.preventDefault();
    return focusId ? moveTileToWs(focusId, n) : undefined;
  }

  const dir = DIRS[e.code];
  if (dir) {
    e.preventDefault();
    const [dx, dy] = STEP[dir];
    if (mode === 'resize') {
      const it = ws().items.find(i => i.id === focusId);
      if (it) patchFocused({ w: it.w + dx, h: it.h + dy });
      return;
    }
    if (e.shiftKey) { const it = ws().items.find(i => i.id === focusId); if (it) patchFocused({ x: it.x + dx, y: it.y + dy }); return; }
    return moveFocus(dir);
  }
  if (e.shiftKey) return;
  switch (e.code) {
    case 'KeyR': e.preventDefault(); return setMode(mode === 'resize' ? 'normal' : 'resize');
    case 'KeyE': e.preventDefault(); return toggleEdit();
    case 'KeyN': e.preventDefault(); return openBell();
    case 'KeyA': e.preventDefault(); return openPalette(S.addModule + ' ');
    case 'KeyX': e.preventDefault(); return focusId && removeTile(focusId);
    case 'KeyM': { e.preventDefault(); const rec = tiles.get(focusId); return rec && openTileMenu(focusId, rec.el.querySelector('.tmn')); }
    case 'KeyZ': e.preventDefault(); return undo();
    case 'Enter': case 'NumpadEnter':
      if (mode === 'resize') { e.preventDefault(); setMode('normal'); return; }
      if (e.target.closest && e.target.closest('button, a')) return;   // let focused controls activate natively
      if (focusId) { e.preventDefault(); enterTile(focusId); }
      return;
    case 'Space': { if (e.target.closest && e.target.closest('button, a')) return; const r = tiles.get(focusId); if (r && r.it.type === 'timer') { e.preventDefault(); timerToggle(); } return; }
  }
});

/* ═════════════ the toolbar popup and Preferences reuse an open VEGA tab instead of opening another ═════════════ */
if (isExt && api.runtime.onMessage) {
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'vega:here') { if (inFront()) sendResponse({ here: true }); return undefined; }
    if (!msg || !['vega:open-settings', 'vega:focus', 'vega:go'].includes(msg.type)) return undefined;
    if (msg.visibleOnly && document.visibilityState !== 'visible') return undefined;   // let the visible tab answer
    if (msg.type === 'vega:open-settings') openSettings();
    if (msg.type === 'vega:go') { syncIn(); goTo(String(msg.to)); }
    Promise.resolve(api.tabs && api.tabs.getCurrent ? api.tabs.getCurrent() : null)
      .then(t => sendResponse(t ? { tabId: t.id, windowId: t.windowId } : {}))
      .catch(() => sendResponse({}));
    return true;                                                                       // answer asynchronously
  });
}

/* ═════════════ new tab focus (Firefox puts it in the address bar) ═════════════ */
// Re-open the page once as a regular tab: the browser then leaves focus on the page.
// The re-opened tab (marked #from=<id>) closes the original and, if allowed, forgets it in 'recently closed'.
async function focusPageFix() {
  if (!isExt || !api.tabs || !api.tabs.getCurrent) return;
  const s = state.settings, base = location.href.split('#')[0];
  const m = location.hash.match(/^#from=(\d+)\.(\d+)$/);
  try {
    if (m) {
      history.replaceState(null, '', location.pathname + location.search);
      if (Date.now() - +m[2] > 10000) return;                   // a stale marker (bookmark, restored session) must never close a tab
      await api.tabs.remove(+m[1]);
      if (s.focusForget && api.sessions && api.sessions.getRecentlyClosed) {
        for (const e of await api.sessions.getRecentlyClosed({ maxResults: 5 })) {
          if (e.tab && e.tab.url && e.tab.url.split('#')[0] === base) await api.sessions.forgetClosedTab(e.tab.windowId, e.tab.sessionId);
        }
      }
      return;
    }
    if (!s.focusPage) return;
    const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav && nav.type !== 'navigate') return;                 // a reload or back/forward: leave it alone
    const tab = await api.tabs.getCurrent();
    if (tab) await api.tabs.create({ url: base + '#from=' + tab.id + '.' + Date.now(), index: tab.index + 1, active: true });
  } catch { /* the page keeps working without the trick */ }
}

/* ═════════════ boot ═════════════ */
if (state.fresh) nameDemo();
{ const hint = $('#hint'), nav = $('#wsbar'); if (nav) nav.setAttribute('aria-label', S.wsLabel); if (hint) hint.replaceChildren(h('kbd', { text: '/' }), ` ${S.hintSearch} `, h('kbd', { text: '?' }), ` ${S.hintKeys}`); }
document.title = S.pageTitle;
addEventListener('resize', () => layoutAll());
applyBg();
VEGA.applyTheme(state.settings.theme, state.settings.accent);
focusPageFix();
renderAll();
tickAll();
if (/[?&#]settings\b/.test(location.search + location.hash)) { history.replaceState(null, '', location.pathname); openSettings(); }
{ const m = /[?&]go=([^&#]+)/.exec(location.search); if (m) { history.replaceState(null, '', location.pathname); try { goTo(decodeURIComponent(m[1])); } catch { /* a broken address */ } } }
if (state.fresh && !layer) openStarters();
setTimeout(syncBell, 0);                                             // after the first paint
setInterval(() => { syncIn(); tickAll(); }, 1000);
addEventListener('storage', e => { if (e.key === KEY) syncIn(); });
addEventListener('pageshow', e => { if (e.persisted) syncIn(); });   // back from the back/forward cache: storage events were missed
if (isExt && api.permissions) api.permissions.contains({ permissions: ['tabs', 'bookmarks', 'history'] }).then(v => { hasPerms = v; }).catch(() => {});
})();
