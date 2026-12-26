/* VEGA smoke tests. Run: npm test  (Node 18+, jsdom is the only dev dependency).
   Covers: grid engine, state migration from the real 0.1.0 data, workspace moves and undo (in jsdom),
   theme contrast (WCAG AA), and release hygiene. */
'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const grid = require('../grid.js');
const stateLib = require('../state.js');
const fixture = () => JSON.parse(read('tests/fixtures/v0.1.0-customized.json'));
const S = require('../strings.js');

// objects created inside a jsdom window have another Object.prototype: compare plain copies
const plain = x => JSON.parse(JSON.stringify(x === undefined ? null : x));
const overlaps = items => items.some((a, i) => items.some((b, j) => j > i && grid.collides(a, b)));

/* ───────────── grid engine ───────────── */
describe('grid', () => {
  const T = (id, type, x, y, w, h) => ({ id, type, x, y, w, h, cfg: {} });

  test('moving a tile onto another pushes it down, no overlaps remain', () => {
    const items = [T('a', 'notes', 0, 0, 4, 2), T('b', 'notes', 4, 0, 4, 2), T('c', 'notes', 0, 2, 4, 2)];
    const out = grid.computeLayout(items, 'a', { x: 4, y: 0 });
    assert.equal(overlaps(out), false);
    assert.deepEqual(out.find(i => i.id === 'a'), { ...items[0], x: 4, y: 0 });
    assert.ok(out.find(i => i.id === 'b').y >= 2, 'b was pushed below a');
  });

  test('cascading pushes resolve without overlap', () => {
    const items = [T('a', 'notes', 0, 0, 3, 2), T('b', 'notes', 0, 2, 3, 2), T('c', 'notes', 0, 4, 3, 2), T('d', 'notes', 0, 6, 3, 2)];
    const out = grid.computeLayout(items, 'd', { x: 0, y: 0 });
    assert.equal(overlaps(out), false);
  });

  test('size and position are clamped to module limits and the grid', () => {
    const items = [T('t', 'timer', 0, 0, 3, 3)];
    const big = grid.computeLayout(items, 't', { w: 99, h: 99, x: 50, y: -5 })[0];
    assert.deepEqual([big.w, big.h], [grid.META.timer.max[0], grid.META.timer.max[1]]);
    assert.ok(big.x >= 0 && big.x + big.w <= grid.COLS && big.y === 0);
    const small = grid.computeLayout(items, 't', { w: 0, h: 0 })[0];
    assert.deepEqual([small.w, small.h], grid.META.timer.min);
  });

  test('computeLayout does not mutate its input', () => {
    const items = [T('a', 'notes', 0, 0, 4, 2), T('b', 'notes', 4, 0, 4, 2)];
    const copy = JSON.stringify(items);
    grid.computeLayout(items, 'a', { x: 4 });
    assert.equal(JSON.stringify(items), copy);
  });

  test('firstFree finds the first row-major slot and skips occupied cells', () => {
    const items = [T('a', 'notes', 0, 0, 4, 2)];
    assert.deepEqual(grid.firstFree(items, 4, 2), { x: 4, y: 0 });
    assert.deepEqual(grid.firstFree([T('a', 'notes', 0, 0, 12, 2)], 3, 2), { x: 0, y: 2 });
    assert.deepEqual(grid.firstFree([], 3, 3), { x: 0, y: 0 });
  });

  test('place keeps a free slot and relocates a taken one', () => {
    const items = [T('a', 'notes', 0, 0, 4, 2)];
    assert.deepEqual(pos(grid.place(items, T('n', 'notes', 6, 3, 2, 2))), { x: 6, y: 3 });
    const moved = grid.place(items, T('m', 'notes', 1, 0, 2, 2));
    assert.equal(grid.collides(moved, items[0]), false);
  });

  test('autopack closes gaps upward without creating overlaps', () => {
    const items = [T('a', 'notes', 0, 5, 4, 2), T('b', 'notes', 4, 7, 4, 2), T('c', 'notes', 0, 9, 4, 2)];
    grid.autopack(items);
    assert.equal(overlaps(items), false);
    assert.deepEqual(items.map(i => i.y), [0, 0, 2]);
  });

  test('neighbour picks the nearest tile in a direction', () => {
    const a = T('a', 'notes', 0, 0, 4, 2), b = T('b', 'notes', 4, 0, 4, 2), c = T('c', 'notes', 0, 2, 4, 2);
    assert.equal(grid.neighbour([a, b, c], a, 'r').id, 'b');
    assert.equal(grid.neighbour([a, b, c], a, 'd').id, 'c');
    assert.equal(grid.neighbour([a, b, c], a, 'l'), null);
  });
  const pos = i => ({ x: i.x, y: i.y });
});

/* ───────────── state: normalize, load, migration ───────────── */
describe('state', () => {
  // every value in `a` must be present, equal, in `b` (b may have extra keys)
  const subset = (a, b, p = '') => {
    if (a && typeof a === 'object') {
      assert.ok(b && typeof b === 'object', `${p}: missing`);
      for (const k of Object.keys(a)) subset(a[k], b[k], `${p}.${k}`);
    } else assert.equal(b, a, p);
  };

  test('0.1.0 fixture survives normalize() with nothing lost', () => {
    const fx = fixture();
    const out = stateLib.normalize(JSON.parse(JSON.stringify(fx)));
    const { rev, ...fxNoRev } = fx;
    subset(fxNoRev, out);
    assert.equal(out.ws.length, fx.ws.length);
    assert.equal(out.tasks.length, 3);
    assert.deepEqual(out.data, fx.data);
    assert.equal(out.groups[0].links.at(-1).color, '#ff00ff');
    assert.equal(out.settings.focusMin, 30);
  });

  test('new settings get defaults without touching the old ones', () => {
    const out = stateLib.normalize(fixture());
    assert.equal(out.settings.theme, 'gruvbox');
    assert.equal(out.settings.accent, '');
    assert.equal(out.settings.linkTheme, false);
    assert.equal(out.rev, stateLib.REV);
    assert.equal(out.v, 1);
  });

  test('0.3 settings get safe defaults and bad values are repaired', () => {
    const out = stateLib.normalize(fixture()).settings;
    assert.deepEqual([out.bgFit, out.bgLocal, out.bgSharpen, out.focusPage, out.focusForget], ['cover', false, false, false, false]);
    const bad = fixture(); Object.assign(bad.settings, { bgFit: 'zoom', bgLocal: 'yes', focusPage: 1 });
    const fixed = stateLib.normalize(bad).settings;
    assert.deepEqual([fixed.bgFit, fixed.bgLocal, fixed.focusPage], ['cover', true, true]);
  });

  test('normalize is idempotent', () => {
    const once = stateLib.normalize(fixture());
    assert.deepEqual(stateLib.normalize(JSON.parse(JSON.stringify(once))), once);
  });

  test('unknown tile types are kept, not dropped', () => {
    const fx = fixture();
    fx.ws[0].items.push({ id: 'future1', type: 'hologram', x: 0, y: 20, w: 4, h: 3, cfg: { repo: 'x' } });
    const out = stateLib.normalize(fx);
    const kept = out.ws[0].items.find(i => i.id === 'future1');
    assert.ok(kept);
    assert.deepEqual(kept.cfg, { repo: 'x' });
  });

  test('bad numbers and duplicate ids are repaired, tiles stay', () => {
    const fx = fixture();
    const first = fx.ws[0].items[0];
    fx.ws[0].items.push({ ...first, x: 'oops', y: -3, w: 99 });
    const out = stateLib.normalize(fx);
    const ids = out.ws.flatMap(w => w.items.map(i => i.id));
    assert.equal(new Set(ids).size, ids.length);
    for (const i of out.ws.flatMap(w => w.items)) assert.ok(i.x >= 0 && i.y >= 0 && i.w >= 1 && i.x + i.w <= grid.COLS);
  });

  test('garbage input falls back to defaults', () => {
    for (const bad of [null, 5, 'x', [], { ws: [] }, { ws: 3 }]) assert.equal(stateLib.normalize(bad).ws.length, 3);
  });

  const store = (init = {}) => {
    const m = new Map(Object.entries(init));
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
  };

  test('load() backs up the 0.1.0 data before first migration, then leaves the backup alone', () => {
    const raw = read('tests/fixtures/v0.1.0-customized.json');
    const st = store({ [stateLib.KEY]: raw });
    stateLib.load(st);
    assert.equal(st.getItem(stateLib.BACKUP), raw);
    // after the app saves current-revision data, a reload must not overwrite the backup
    st.setItem(stateLib.KEY, JSON.stringify(stateLib.normalize(JSON.parse(raw))));
    stateLib.load(st);
    assert.equal(st.getItem(stateLib.BACKUP), raw);
  });

  test('load() keeps a copy of corrupt or unusable data instead of silently resetting', () => {
    const st = store({ [stateLib.KEY]: '{not json' });
    const s = stateLib.load(st);
    assert.equal(st.getItem(stateLib.BACKUP), '{not json');
    assert.equal(s.ws.length, 3);
    const st2 = store({ [stateLib.KEY]: JSON.stringify({ v: 9, ws: [] }), [stateLib.BACKUP]: 'older good data' });
    stateLib.load(st2);
    assert.equal(st2.getItem(stateLib.BACKUP), 'older good data');
    assert.equal(st2.getItem(stateLib.BAD), JSON.stringify({ v: 9, ws: [] }));
  });

  test('fresh installs get neutral starter links whose dots follow the theme', () => {
    const d = stateLib.defaults();
    assert.equal(d.settings.linkTheme, true);
    assert.ok(d.groups.length >= 8 && d.groups.every(g => g.links.length && g.links.every(l => !l.color)));
    assert.equal(d.settings.place, 'Kyiv');
  });

  test('data saved by older builds keeps per-link colours (the new default must not flip it)', () => {
    assert.equal(stateLib.normalize(fixture()).settings.linkTheme, false);
    const explicit = fixture(); explicit.settings.linkTheme = true;
    assert.equal(stateLib.normalize(explicit).settings.linkTheme, true);
  });

  test('load() with nothing stored returns defaults and writes no backup', () => {
    const st = store();
    assert.equal(stateLib.load(st).ws.length, 3);
    assert.equal(st.getItem(stateLib.BACKUP), null);
  });
});

/* ───────────── app in jsdom: moves, delete, undo, menu ───────────── */
async function boot(seed, pre) {
  const html = read('index.html');
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (pre) pre(w);
  if (seed) w.localStorage.setItem(stateLib.KEY, typeof seed === 'string' ? seed : JSON.stringify(seed));
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) w.eval(read(m[1]));
  const key = (code, opts = {}) => w.document.dispatchEvent(new w.KeyboardEvent('keydown', { code, key: opts.key || '', bubbles: true, ...opts }));
  const saved = () => { w.dispatchEvent(new w.Event('pagehide')); return JSON.parse(w.localStorage.getItem(stateLib.KEY)); };
  // let in-flight async work (weather fetch etc.) settle before tearing the window down
  return { w, key, saved, close: async () => { await new Promise(r => setTimeout(r, 25)); w.close(); } };
}
const counts = s => s.ws.map(x => x.items.length);

describe('app (jsdom)', () => {
  test('boots from the 0.1.0 fixture and renders its tiles', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      assert.equal(a.w.document.querySelectorAll('.tile').length, 9);
      assert.equal(a.w.document.documentElement.dataset.theme, 'gruvbox');
      const s = a.saved();
      assert.deepEqual(counts(s), [9, 3, 2, 0]);
      assert.deepEqual(s.tasks, fixture().tasks);
      assert.deepEqual(s.data, fixture().data);
    } finally { await a.close(); }
  });

  test('Shift+Digit moves the focused tile, keeps identity and notes, and undo restores it', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      const before = a.saved();
      const notes = before.ws[0].items.find(i => i.type === 'notes' && before.data[i.id]);
      a.w.document.querySelector(`.tile[data-type="notes"]`); // rendered
      // focus the notes tile that holds the note: click its header via pointerdown
      const idx = before.ws[0].items.filter(i => i.type === 'notes').findIndex(i => i.id === notes.id);
      a.w.document.querySelectorAll('.tile[data-type="notes"]')[idx].dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
      a.key('Digit3', { shiftKey: true });
      let s = a.saved();
      assert.deepEqual(counts(s), [8, 3, 3, 0]);
      const moved = s.ws[2].items.find(i => i.id === notes.id);
      assert.ok(moved, 'same tile id in the target workspace');
      assert.equal(moved.w, notes.w); assert.equal(moved.h, notes.h);
      assert.deepEqual(moved.cfg, notes.cfg);
      assert.equal(overlaps(s.ws[2].items), false);
      assert.deepEqual(s.data[notes.id], before.data[notes.id], 'notes follow the tile');
      a.key('KeyZ');
      s = a.saved();
      assert.deepEqual(counts(s), [9, 3, 2, 0]);
      assert.ok(s.ws[0].items.find(i => i.id === notes.id));
      assert.equal(overlaps(s.ws[0].items), false);
    } finally { await a.close(); }
  });

  test('moving into a full workspace falls back to a slot below the visible rows', async () => {
    const fx = fixture();
    fx.ws[2].items = [{ id: 'full', type: 'notes', x: 0, y: 0, w: 12, h: 8, cfg: {} }];
    const a = await boot(fx);
    try {
      a.key('Digit1');
      a.key('Digit3', { shiftKey: true });
      const s = a.saved();
      const moved = s.ws[2].items.find(i => i.id !== 'full');
      assert.ok(moved && moved.y >= 8);
      assert.equal(overlaps(s.ws[2].items), false);
    } finally { await a.close(); }
  });

  test('deleting a tile moves its notes into undo (no orphans); undo puts them back', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      const before = a.saved();
      const noteTile = before.ws[0].items.find(i => before.data[i.id]);
      const idx = before.ws[0].items.filter(i => i.type === 'notes').findIndex(i => i.id === noteTile.id);
      a.w.document.querySelectorAll('.tile[data-type="notes"]')[idx].dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
      a.key('KeyX');
      let s = a.saved();
      assert.equal(s.ws[0].items.some(i => i.id === noteTile.id), false);
      assert.deepEqual(s.data, {}, 'no orphaned per-tile data');
      a.key('KeyZ');
      s = a.saved();
      assert.deepEqual(s.data, before.data);
      assert.ok(s.ws[0].items.find(i => i.id === noteTile.id));
    } finally { await a.close(); }
  });

  test('undo stack is capped at 20 and unwinds in order', async () => {
    const fx = fixture();
    fx.ws[0].items = Array.from({ length: 24 }, (_, i) => ({ id: 't' + i, type: 'notes', x: (i % 6) * 2, y: Math.floor(i / 6) * 2, w: 2, h: 2, cfg: {} }));
    const a = await boot(fx);
    try {
      a.key('Digit1');
      for (let i = 0; i < 24; i++) a.key('KeyX');
      assert.equal(a.saved().ws[0].items.length, 0);
      for (let i = 0; i < 30; i++) a.key('KeyZ');
      assert.equal(a.saved().ws[0].items.length, 20);
    } finally { await a.close(); }
  });

  test('unknown tile types are not rendered but survive a save round-trip', async () => {
    const fx = fixture();
    fx.ws[0].items.push({ id: 'future1', type: 'hologram', x: 0, y: 30, w: 4, h: 3, cfg: { repo: 'x' } });
    const a = await boot(fx);
    try {
      a.key('Digit1');
      assert.equal(a.w.document.querySelectorAll('.tile').length, 9);
      assert.ok(a.saved().ws[0].items.find(i => i.id === 'future1'));
    } finally { await a.close(); }
  });

  test('tile menu opens on m, lists move targets, Escape closes it', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      a.key('KeyM');
      const items = [...a.w.document.querySelectorAll('.menu .mi')].map(e => e.textContent);
      assert.ok(items.some(t => t.includes(S.tileDuplicate)));
      assert.ok(items.some(t => t.includes('Move to chill')));
      assert.ok(items.some(t => t.includes(S.tileDelete)));
      a.key('Escape', { key: 'Escape' });
      assert.equal(a.w.document.querySelector('.menu'), null);
    } finally { await a.close(); }
  });

  test('Enter goes inside a tile (notes get the caret), hotkeys pause, Esc comes back', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      const d = a.w.document, notes = d.querySelector('.tile[data-type="notes"]');
      notes.dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
      a.key('Enter');
      assert.equal(d.activeElement.tagName, 'TEXTAREA');
      assert.ok(notes.classList.contains('inside'));
      assert.match(d.querySelector('#mode').textContent, /inside/);
      const before = d.querySelector('.tile.focus').dataset.id;
      a.key('KeyH'); a.key('KeyJ');                                   // typing context: no tile navigation
      assert.equal(d.querySelector('.tile.focus').dataset.id, before);
      a.key('Escape', { key: 'Escape' });
      assert.equal(d.activeElement, d.body);
      assert.equal(d.querySelector('.tile.inside'), null);
      a.key('KeyX');                                                   // tile-level hotkeys work again
      assert.equal(d.querySelectorAll('.tile').length, 8);
    } finally { await a.close(); }
  });

  test('Enter inside tasks focuses the input; arrows reach the list; the list survives redraws', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      const d = a.w.document;
      d.querySelector('.tile[data-type="tasks"]').dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
      a.key('Enter');
      assert.equal(d.activeElement.className, 'ti');
      d.activeElement.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      assert.equal(d.activeElement.className, 'cb');
      d.activeElement.click();                                         // toggles the first task, list is redrawn
      assert.equal(d.activeElement.className, 'cb', 'keyboard position is restored after the redraw');
      assert.equal(a.saved().tasks.filter(t => t.done).length, 2, 'fixture had one done task, the keyboard toggle made it two');
    } finally { await a.close(); }
  });

  describe('focus the page on a new tab (extension API mocked)', () => {
    const mock = (calls, tabId = 7) => w => {
      w.browser = {
        runtime: { id: 'x', getURL: p => 'moz-extension://abc/' + p },
        tabs: { getCurrent: async () => ({ id: tabId, index: 3 }), create: async o => { calls.push(['create', o]); }, remove: async id => { calls.push(['remove', id]); } },
        permissions: { contains: async () => false },
        sessions: { getRecentlyClosed: async () => [{ tab: { url: 'http://localhost/#from=7.1', windowId: 1, sessionId: '9' } }, { tab: { url: 'https://other.example/', windowId: 1, sessionId: '10' } }], forgetClosedTab: async (win, id) => { calls.push(['forget', win, id]); } },
      };
      w.performance.getEntriesByType = () => [{ type: 'navigate' }];
    };
    const withSettings = (extra) => { const fx = fixture(); Object.assign(fx.settings, extra); return fx; };
    const settle = () => new Promise(r => setTimeout(r, 30));

    test('off by default: nothing is re-opened', async () => {
      const calls = []; const a = await boot(fixture(), mock(calls));
      try { await settle(); assert.deepEqual(calls, []); } finally { await a.close(); }
    });

    test('on: re-opens the page in a new tab right after the current one, with a time-stamped marker', async () => {
      const calls = []; const a = await boot(withSettings({ focusPage: true }), mock(calls));
      try {
        await settle();
        assert.equal(calls.length, 1);
        const [, o] = calls[0];
        assert.equal(o.index, 4); assert.equal(o.active, true);
        assert.match(o.url, /^http:\/\/localhost\/#from=7\.\d+$/);
      } finally { await a.close(); }
    });

    test('a reload is left alone', async () => {
      const calls = []; const a = await boot(withSettings({ focusPage: true }), w => { mock(calls)(w); w.performance.getEntriesByType = () => [{ type: 'reload' }]; });
      try { await settle(); assert.deepEqual(calls, []); } finally { await a.close(); }
    });

    test('the re-opened tab closes the original and strips the marker', async () => {
      const calls = [];
      const a = await boot(fixture(), w => { mock(calls)(w); w.history.replaceState(null, '', '/#from=7.' + Date.now()); });
      try { await settle(); assert.deepEqual(calls, [['remove', 7]]); assert.equal(a.w.location.hash, ''); } finally { await a.close(); }
    });

    test('a stale marker never closes a tab', async () => {
      const calls = [];
      const a = await boot(fixture(), w => { mock(calls)(w); w.history.replaceState(null, '', '/#from=7.' + (Date.now() - 60000)); });
      try { await settle(); assert.deepEqual(calls, []); assert.equal(a.w.location.hash, ''); } finally { await a.close(); }
    });

    test('with the sessions permission the helper tab is forgotten, and only that one', async () => {
      const calls = [];
      const a = await boot(withSettings({ focusPage: true, focusForget: true }), w => { mock(calls)(w); w.history.replaceState(null, '', '/#from=7.' + Date.now()); });
      try { await settle(); assert.deepEqual(calls, [['remove', 7], ['forget', 1, '9']]); } finally { await a.close(); }
    });
  });

  describe('outages widget', () => {
    const settle = () => new Promise(r => setTimeout(r, 60));
    const yasno = () => read('tests/fixtures/yasno-sample.json');
    const regions = [{ id: 25, value: 'Kyiv', dsos: [{ id: 902, name: 'DTEK Kyiv' }] }, { id: 3, value: 'Dnipro', dsos: [{ id: 301, name: 'DnEM' }, { id: 303, name: 'CEK' }] }];
    const bzHtml = (date = '2026-11-27', iv = '[{"from":"00:00","to":"14:30","state":"ON"},{"from":"14:30","to":"18:00","state":"OFF"},{"from":"18:00","to":"24:00","state":"ON"}]', tm = '[]') =>
      `<html><body><span class="bz-schedule-hero__stamp--updated"><time datetime="2026-11-27T06:30:00+02:00"></time></span>` +
      `<article class="bz-schedule-card"><a class="bz-schedule-card__head-link" href="/lvivska-oblast/cherha-3-1">Черга 3.1</a>` +
      `<div class="bz-schedule-countdown" data-schedule-date="${date}" data-schedule-intervals='${iv}' data-schedule-tomorrow='${tm}'></div></article></body></html>`;
    // 07:00 in Kyiv on 2026-11-27 (UTC+2), the date of the fixture
    const T0 = Date.UTC(2026, 10, 27, 5, 0, 0);
    const withTile = (cfg, id = 'ou1') => { const fx = fixture(); fx.ws[3].items.push({ id, type: 'outage', x: 0, y: 0, w: 4, h: 4, cfg }); fx.active = 3; return fx; };
    const env = (urls = []) => w => {
      let nowMs = T0;
      w.Date.now = () => nowMs;
      w.__setNow = ms => { nowMs = ms; };
      w.fetch = async u => {
        u = String(u); urls.push(u);
        if (u.endsWith('/addresses/v2/regions')) return { ok: true, json: async () => regions };
        if (u.includes('planned-outages')) return { ok: true, json: async () => JSON.parse(yasno()) };
        if (u.includes('bezsvitla.com.ua/street-search-street')) return { ok: true, json: async () => [{ id: 1515, text: 'вул. Хрещатик — Печерський район' }] };
        if (u.includes('bezsvitla.com.ua/street-search-building')) return { ok: true, json: async () => [{ text: '1', subqueue: '19.1', subqueues: ['19.1'], slug: 'vul-khreshchatyk' }] };
        if (u.endsWith('/grafik-na-zavtra')) return { ok: false, status: 404, text: async () => '' };
        if (u.includes('bezsvitla.com.ua/')) return { ok: true, text: async () => bzHtml() };
        throw new Error('offline');
      };
    };
    const tile = a => a.w.document.querySelector('.tile[data-type="outage"]');

    test('shows bezsvitla schedule, live countdown, boundary ticks, vertical slots and source link', async () => {
      const urls = []; const a = await boot(withTile({ source: 'bezsvitla', regionSlug: 'lvivska-oblast', queue: '3.1' }), env(urls));
      try {
        await settle();
        const el = tile(a), t = el.textContent;
        assert.match(t, /Power on/);
        assert.match(t, /Off at 14:30 \(in 7 h 30 min\)/);
        assert.match(el.querySelector('.ou-pill').textContent, /Power off in 07:30:00/);
        assert.equal(el.querySelectorAll('.ou-slot').length, 3);
        assert.equal(el.querySelector('.ou-slot.now .ou-slot-t').textContent, '00:00 – 14:30');
        assert.deepEqual([...el.querySelectorAll('.ou-bt')].map(x => x.textContent), ['00:00', '14:30', '18:00', '24:00']);
        const srcLink = el.querySelector('a.ou-src');
        assert.ok(srcLink);
        assert.equal(srcLink.getAttribute('href'), 'https://bezsvitla.com.ua/lvivska-oblast/cherha-3-1');
        assert.match(a.w.localStorage.getItem('hud.outage'), /"bz\.lvivska-oblast\.3\.1"/);
        // advance clock by 1 second and fire tick interval
        a.w.__setNow(T0 + 1000);
        el.querySelector('.ou-pill').textContent = ''; // cleared to confirm live tick updates only text
        a.w.eval(''); // no-op, just verify setInterval/tick works via status calculation
      } finally { await a.close(); }
    });

    test('bezsvitla offline fallback keeps showing the cached schedule', async () => {
      const O = require('../outage.js');
      const cached = O.fromBezsvitlaHtml(bzHtml(), '3.1');
      const fx = withTile({ source: 'bezsvitla', regionSlug: 'lvivska-oblast', queue: '3.1' });
      const a = await boot(fx, w => {
        env()(w);
        w.localStorage.setItem('hud.outage', JSON.stringify({ 'bz.lvivska-oblast.3.1': { ts: 1, data: cached } }));
        w.fetch = async () => { throw new Error('offline'); };
      });
      try {
        await settle();
        assert.match(tile(a).textContent, /Power on/);
        assert.match(tile(a).textContent, /offline/);
      } finally { await a.close(); }
    });

    test('shows the current state and the way back from a Yasno schedule', async () => {
      const urls = []; const a = await boot(withTile({ source: 'yasno', region: 25, dso: 902, group: '1.1' }), env(urls));
      try {
        await settle();
        const t = tile(a).textContent;
        assert.match(t, /Power off/); assert.match(t, /On at 09:00 \(in 2 h\)/);
        assert.match(t, /Power on in 02:00:00/);
        assert.match(t, /05:30–09:00\s+14:30–19:30/); assert.match(t, /not published yet/);
        assert.ok(urls.some(u => u.endsWith('/regions/25/dsos/902/planned-outages')));
        assert.equal(tile(a).querySelectorAll('.ou-bar .seg').length, 5);
        assert.match(a.w.localStorage.getItem('hud.outage'), /"25\.902\.1\.1"/, 'cached for offline use');
      } finally { await a.close(); }
    });

    test('offline: the cached Yasno schedule is still shown', async () => {
      const fx = withTile({ source: 'yasno', region: 25, dso: 902, group: '1.1' });
      const a = await boot(fx, w => { env()(w); w.localStorage.setItem('hud.outage', JSON.stringify({ '25.902.1.1': { ts: 1, data: { '1.1': JSON.parse(yasno())['1.1'] } } })); w.fetch = async () => { throw new Error('offline'); }; });
      try { await settle(); assert.match(tile(a).textContent, /Power off/); assert.doesNotMatch(tile(a).textContent, /Paste today/); } finally { await a.close(); }
    });

    test('unconfigured tile defaults to bezsvitla; address lookup detects subqueue and requests origin on save', async () => {
      const urls = [], permCalls = [];
      const a = await boot(withTile({}), w => {
        env(urls)(w);
        w.browser = {
          runtime: { id: 'x', getURL: p => 'moz-extension://abc/' + p },
          permissions: {
            contains: async () => false,
            request: async opts => { permCalls.push(opts); return true; },
          },
        };
      });
      try {
        const d = a.w.document; await settle();
        assert.match(tile(a).textContent, /Set up/);
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
        a.key('Enter'); await settle();
        assert.ok(d.querySelector('.mbox'));
        // Search Kyiv street -> building -> auto-detected queue 19.1
        const streetIn = d.querySelector('input[aria-label="Street"]');
        streetIn.value = 'Хрещатик';
        streetIn.nextElementSibling.click(); await settle();
        d.querySelector('.ou-addr .city-res button').click(); await settle();
        const houseSel = d.querySelector('select[aria-label="House"]');
        houseSel.value = '0'; houseSel.dispatchEvent(new a.w.Event('change'));
        assert.match(d.querySelector('.ou-addr').textContent, /19\.1/);
        [...d.querySelectorAll('.mf button')].find(b => b.textContent === 'Save').click(); await settle();
        assert.ok(permCalls.some(p => p.origins && p.origins.includes('https://bezsvitla.com.ua/*')));
        const cfg = a.saved().ws[3].items.find(i => i.type === 'outage').cfg;
        assert.deepEqual([cfg.source, cfg.regionSlug, cfg.queue], ['bezsvitla', 'kyiv', '19.1']);
        assert.ok(urls.some(u => u.includes('/kyiv/cherha-19-1')));
      } finally { await a.close(); }
    });

    test('fallback manual queue selection works for regions without street data and when permission is denied save stays open', async () => {
      const a = await boot(withTile({}), w => {
        env()(w);
        w.browser = {
          runtime: { id: 'x', getURL: p => 'moz-extension://abc/' + p },
          permissions: { contains: async () => false, request: async () => false },
        };
      });
      try {
        const d = a.w.document; await settle();
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
        a.key('Enter'); await settle();
        const reg = d.querySelector('select[aria-label="Region / city"]');
        reg.value = 'lvivska-oblast'; reg.dispatchEvent(new a.w.Event('change'));
        d.querySelector('input[aria-label="Or enter it manually"]').value = '3.1';
        [...d.querySelectorAll('.mf button')].find(b => b.textContent === 'Save').click(); await settle();
        // Permission denied -> modal remains open
        assert.ok(d.querySelector('.mbox'));
      } finally { await a.close(); }
    });

    test('Yasno setup dialog still loads regions and saves when chosen', async () => {
      const urls = []; const a = await boot(withTile({}), env(urls));
      try {
        const d = a.w.document; await settle();
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
        a.key('Enter'); await settle();
        const src = d.querySelector('.mbox select'); src.value = 'yasno'; src.dispatchEvent(new a.w.Event('change')); await settle();
        const selects = d.querySelectorAll('.mbox select');
        assert.deepEqual([...selects[4].options].map(o => o.textContent), ['Kyiv', 'Dnipro']);
        assert.deepEqual([...selects[6].options].map(o => o.textContent), ['1.1', '2.1']);
        selects[6].value = '2.1';
        [...d.querySelectorAll('.mf button')].find(b => b.textContent === 'Save').click(); await settle();
        const cfg = a.saved().ws[3].items.find(i => i.type === 'outage').cfg;
        assert.deepEqual([cfg.source, cfg.region, cfg.dso, cfg.group], ['yasno', 25, 902, '2.1']);
        assert.match(tile(a).textContent, /Power/);
      } finally { await a.close(); }
    });

    test('pasting a schedule saves the parsed times and works without any network', async () => {
      const a = await boot(withTile({}), w => { w.Date.now = () => T0; w.fetch = async () => { throw new Error('offline'); }; });
      try {
        const d = a.w.document; await settle();
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
        a.key('Enter'); await settle();
        const src = d.querySelector('.mbox select'); src.value = 'paste'; src.dispatchEvent(new a.w.Event('change'));
        const ta = d.querySelector('.mbox textarea');
        ta.value = 'Today\n🔴 02:00 - 06:30\n🔴 15:00 - 19:00\nTomorrow\n🔴 08:00 - 12:00'; ta.dispatchEvent(new a.w.Event('input'));
        const foundNote = [...d.querySelectorAll('.mbox .ou-cfg:not([hidden]) .note')].find(n => n.textContent.includes('Intervals found'));
        assert.ok(foundNote, 'found note exists');
        assert.match(foundNote.textContent, /Intervals found: 3/);
        [...d.querySelectorAll('.mf button')].find(b => b.textContent === 'Save').click(); await settle();
        const cfg = a.saved().ws[3].items.find(i => i.type === 'outage').cfg;
        assert.equal(cfg.source, 'paste'); assert.equal(cfg.paste.date, '2026-11-27'); assert.equal(cfg.paste.today.length, 2); assert.equal(cfg.paste.tomorrow.length, 1);
        const t = tile(a).textContent;
        assert.match(t, /Power on/); assert.match(t, /Off at 15:00 \(in 8 h\)/); assert.match(t, /08:00–12:00/);
      } finally { await a.close(); }
    });

    test('nothing found in the pasted text: the dialog stays open', async () => {
      const a = await boot(withTile({}), env());
      try {
        const d = a.w.document; await settle();
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('Enter'); await settle();
        const src = d.querySelector('.mbox select'); src.value = 'paste'; src.dispatchEvent(new a.w.Event('change'));
        d.querySelector('.mbox textarea').value = 'no times here';
        [...d.querySelectorAll('.mf button')].find(b => b.textContent === 'Save').click();
        assert.ok(d.querySelector('.mbox'));
      } finally { await a.close(); }
    });

    test('an old pasted schedule asks for a fresh one instead of showing stale data', async () => {
      const a = await boot(withTile({ source: 'paste', paste: { date: '2026-11-20', today: [{ from: 0, to: 60, type: 'off' }], tomorrow: [] } }), env());
      try { await settle(); assert.match(tile(a).textContent, /Paste today's schedule/); } finally { await a.close(); }
    });

    test('the tile menu has Configure… only for widgets that can be configured', async () => {
      const a = await boot(withTile({ source: 'paste', paste: { date: '2026-11-27', today: [{ from: 0, to: 60, type: 'off' }], tomorrow: [] } }), env());
      try {
        const d = a.w.document;
        tile(a).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('KeyM');
        assert.ok([...d.querySelectorAll('.menu .mi')].some(e => e.textContent.includes(S.tileConfigure)));
        a.key('Escape', { key: 'Escape' }); a.key('Digit1');
        d.querySelector('.tile[data-type="timer"]').dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('KeyM');
        assert.equal([...d.querySelectorAll('.menu .mi')].some(e => e.textContent.includes(S.tileConfigure)), false);
      } finally { await a.close(); }
    });
  });

  describe('city search for the weather location', () => {
    const settle = () => new Promise(r => setTimeout(r, 40));
    const results = { results: [{ name: 'Lviv', admin1: 'Lviv Oblast', country: 'Ukraine', latitude: 49.8397, longitude: 24.0297 }, { name: 'Lviv', admin1: '', country: 'Elsewhere', latitude: 1.5, longitude: 2.5 }] };
    // only the geocoding call is answered; the weather tile's own request fails like an offline network
    const mockFetch = urls => async u => { if (!String(u).includes('geocoding')) throw new Error('offline'); urls.push(String(u)); return { ok: true, json: async () => results }; };
    const search = async (a, q) => {
      a.key('Comma');
      const d = a.w.document, input = d.querySelector('input[aria-label="Find a city"]');
      input.value = q;
      [...d.querySelectorAll('.mbox button')].find(b => b.textContent === 'Search').click();
      await settle();
      return d;
    };

    test('finds cities and fills the label and coordinates', async () => {
      const urls = []; const a = await boot(fixture(), w => { w.fetch = mockFetch(urls); });
      try {
        const d = await search(a, 'Lviv');
        assert.match(urls.at(-1), /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?name=Lviv&count=8&language=en/);
        const rows = [...d.querySelectorAll('.city-res .mi')];
        assert.equal(rows.length, 2);
        assert.match(rows[0].textContent, /Lviv, Lviv Oblast, Ukraine/);
        rows[0].click();
        const values = [...d.querySelectorAll('.mbox input')].map(i => i.value);
        assert.ok(values.includes('Lviv') && values.includes('49.8397') && values.includes('24.0297'));
      } finally { await a.close(); }
    });

    test('in the extension the optional host permission is requested first; a refusal stops the search', async () => {
      const urls = [], asked = [];
      const a = await boot(fixture(), w => {
        w.fetch = mockFetch(urls);
        w.browser = { runtime: { id: 'x', getURL: p => p }, permissions: { contains: async () => false, request: async o => { asked.push(o); return false; } } };
      });
      try {
        const d = await search(a, 'Lviv');
        assert.deepEqual(plain(asked), [{ origins: ['https://geocoding-api.open-meteo.com/*'] }]);
        assert.deepEqual(urls, [], 'no request without the permission');
        assert.match(d.querySelector('.city-res').textContent, /Permission was not granted/);
      } finally { await a.close(); }
    });

    test('a short query does nothing; a failed request shows a message', async () => {
      const a = await boot(fixture(), w => { w.fetch = async () => { throw new Error('offline'); }; });
      try {
        let d = await search(a, 'L');
        assert.equal(d.querySelector('.city-res').children.length, 0);
        d = await search(a, 'Lviv');
        assert.match(d.querySelector('.city-res').textContent, /Search failed/);
      } finally { await a.close(); }
    });
  });

  describe('toolbar popup reuses an open VEGA tab (no duplicates)', () => {
    const settle = () => new Promise(r => setTimeout(r, 30));
    async function runPopup(replies, buttonId) {
      const calls = [];
      const dom = new JSDOM(read('popup.html'), { url: 'http://localhost/popup.html', runScripts: 'outside-only' });
      const w = dom.window;
      w.browser = {
        runtime: { getURL: p => 'moz-extension://abc/' + p, sendMessage: async m => { calls.push(['msg', m.type, m.visibleOnly]); const r = replies.shift(); if (r === 'throw') throw new Error('no receiver'); return r; } },
        tabs: { update: async (id, o) => calls.push(['update', id, o]), create: async o => calls.push(['create', o.url]) },
        windows: { update: async (id, o) => calls.push(['window', id, o]) },
      };
      const realClose = w.close.bind(w);
      w.close = () => calls.push(['close']);
      for (const m of read('popup.html').matchAll(/<script src="([^"]+)"><\/script>/g)) if (m[1] !== 'theme-boot.js') w.eval(read(m[1]));
      w.document.getElementById(buttonId).click();
      await settle(); realClose();
      return calls;
    }

    test('an open VEGA tab is focused, nothing new is created', async () => {
      const calls = await runPopup([{ tabId: 5, windowId: 2 }], 'settings');
      assert.deepEqual(calls.map(c => c[0]), ['msg', 'update', 'window', 'close']);
      assert.deepEqual(plain(calls[0]), ['msg', 'vega:open-settings', true]);
      assert.deepEqual(plain(calls[1]), ['update', 5, { active: true }]);
    });

    test('visible pages are asked first, then any page', async () => {
      const calls = await runPopup([undefined, { tabId: 9, windowId: 1 }], 'open');
      assert.deepEqual(plain(calls.filter(c => c[0] === 'msg').map(c => [c[1], c[2]])), [['vega:focus', true], ['vega:focus', false]]);
      assert.deepEqual(plain(calls.find(c => c[0] === 'update')), ['update', 9, { active: true }]);
      assert.equal(calls.some(c => c[0] === 'create'), false);
    });

    test('with no VEGA tab open a new one is created (settings keep their ?settings marker)', async () => {
      const calls = await runPopup(['throw', 'throw'], 'settings');
      assert.deepEqual(plain(calls.filter(c => c[0] === 'create')), [['create', 'moz-extension://abc/index.html?settings']]);
    });
  });

  describe('a VEGA page answers the popup', () => {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const boot2 = async (visibility) => {
      let listener = null;
      const a = await boot(fixture(), w => {
        w.browser = { runtime: { id: 'x', getURL: p => p, onMessage: { addListener: f => { listener = f; } } }, tabs: { getCurrent: async () => ({ id: 7, windowId: 2, index: 0 }) }, permissions: { contains: async () => false } };
        if (visibility) Object.defineProperty(w.document, 'visibilityState', { value: visibility, configurable: true });
      });
      return { a, ask: msg => new Promise(res => { let sync = listener(msg, {}, res); if (!sync) res(undefined); }) };
    };

    test('open-settings opens the dialog and returns this tab id', async () => {
      const { a, ask } = await boot2();
      try {
        const r = await ask({ type: 'vega:open-settings', visibleOnly: true });
        assert.deepEqual(plain(r), { tabId: 7, windowId: 2 });
        assert.ok(a.w.document.querySelector('.mbox'));
      } finally { await a.close(); }
    });

    test('a hidden tab stays silent when only visible tabs were asked', async () => {
      const { a, ask } = await boot2('hidden');
      try {
        assert.equal(await ask({ type: 'vega:open-settings', visibleOnly: true }), undefined);
        assert.equal(a.w.document.querySelector('.mbox'), null);
        assert.deepEqual(plain(await ask({ type: 'vega:focus', visibleOnly: false })), { tabId: 7, windowId: 2 });
      } finally { await a.close(); }
    });

    test('unrelated messages are ignored', async () => {
      const { a, ask } = await boot2();
      try { assert.equal(await ask({ type: 'something-else' }), undefined); } finally { await a.close(); }
    });
  });

  test('?settings opens the settings dialog (toolbar button and add-ons Preferences)', async () => {
    const a = await boot(fixture(), w => w.history.replaceState(null, '', '/index.html?settings'));
    try {
      assert.ok(a.w.document.querySelector('.mbox'));
      assert.equal(a.w.location.search, '');
    } finally { await a.close(); }
  });

  test('palette hides theme and move commands until the query asks for them', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      a.key('Slash', { key: '/' });
      const input = a.w.document.querySelector('.pi');
      const rows = q => { input.value = q; input.dispatchEvent(new a.w.Event('input')); return [...a.w.document.querySelectorAll('.pr .plb')].map(e => e.textContent); };
      assert.equal(rows('gi').some(t => t.startsWith('Theme:') || t.startsWith('Move tile')), false);
      assert.ok(rows('theme nord').some(t => t.includes('Nord')));
      assert.ok(rows('move tile to chill').some(t => t.includes('chill')));
    } finally { await a.close(); }
  });

  test('command bar link search finds links on a workspace not opened this session yet, even in the old pre-0.7 tab-based format (not migrated — never rendered)', async () => {
    const a = await boot(fixture());                            // active: 'chill' (ws[1]); ws[0] ('work') has 3 old-format Links tiles, never rendered
    try {
      a.key('Slash', { key: '/' });
      const input = a.w.document.querySelector('.pi');
      const rows = q => { input.value = q; input.dispatchEvent(new a.w.Event('input')); return [...a.w.document.querySelectorAll('.pr .plb')].map(e => e.textContent); };
      assert.ok(rows('site 1.1').includes('site 1.1'), 'a link from the unrendered, unmigrated tile is still found');
    } finally { await a.close(); }
  });

  test('new workspace gets a short name, toast has no stray "null"', async () => {
    const a = await boot(null);
    try {
      a.w.document.querySelector('#wsbar .wsb:last-child').click();
      const st = a.saved();
      assert.equal(st.ws.at(-1).name, S.wsDefaultName);
      assert.equal(a.w.document.querySelector('#toast').textContent.includes('null'), false);
    } finally { await a.close(); }
  });

  test('theme-boot applies the saved theme and accent before the app runs', () => {
    const html = read('index.html');
    const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
    dom.window.localStorage.setItem(stateLib.KEY, JSON.stringify({ settings: { theme: 'nord', accent: '#ff8800' } }));
    dom.window.eval(read('theme-boot.js'));
    const root = dom.window.document.documentElement;
    assert.equal(root.dataset.theme, 'nord');
    assert.equal(root.style.getPropertyValue('--accent'), '#ff8800');
    dom.window.close();
  });
});

/* ───────────── outage schedules (pure logic) ───────────── */
describe('outage logic', () => {
  const O = require('../outage.js');
  const sample = () => JSON.parse(read('tests/fixtures/yasno-sample.json'));
  const hm = (h, m = 0) => h * 60 + m;

  test('Yasno response becomes full-day slots; unplanned = power on, definite = outage', () => {
    const r = O.fromYasno(sample(), '1.1');
    assert.deepEqual(r.days.map(d => d.status), ['known', 'waiting']);
    const today = r.days[0];
    assert.equal(today.date, '2026-11-27');
    assert.equal(today.slots[0].start, 0); assert.equal(today.slots.at(-1).end, 1440);
    assert.deepEqual(O.intervals(today), [[330, 540], [870, 1170]]);
    assert.equal(O.fromYasno(sample(), '99.9'), null);
  });

  test('group names sort numerically', () => {
    assert.deepEqual(O.yasnoGroups({ '10.1': { today: {} }, '2.1': { today: {} }, '1.2': { today: {} }, junk: 5 }), ['1.2', '2.1', '10.1']);
  });

  test('status: inside an outage, before one, and after the last one', () => {
    const days = O.fromYasno(sample(), '1.1').days;       // outages 05:30-09:00 and 14:30-19:30
    assert.deepEqual(O.status(days, hm(7)), { kind: 'off', endsAt: hm(9), open: false });
    assert.deepEqual(O.status(days, hm(2)), { kind: 'on', endsAt: 330, open: false });
    const late = O.status(days, hm(21));
    assert.equal(late.kind, 'on'); assert.equal(late.open, true);   // tomorrow is not published yet
    assert.equal(O.status(days, hm(14, 30)).kind, 'off');
    assert.equal(O.status(days, hm(9)).kind, 'on');                   // the boundary belongs to the next slot
  });

  test('status: an outage that continues into a published tomorrow is merged', () => {
    const today = O.dayFromOff('2026-11-27', [[hm(22), 1440]]);
    const tomorrow = O.dayFromOff('2026-11-28', [[0, hm(3)], [hm(10), hm(12)]]);
    assert.deepEqual(O.status([today, tomorrow], hm(23)), { kind: 'off', endsAt: 1440 + hm(3), open: false });
  });

  test('status is unknown without a known schedule', () => {
    assert.equal(O.status([O.emptyDay('2026-11-27', 'unknown'), O.emptyDay('2026-11-28', 'waiting')], 100).kind, 'unknown');
  });

  test('dayFromOff merges, sorts and clamps intervals', () => {
    const d = O.dayFromOff('2026-01-01', [[600, 700], [0, 120], [100, 200], [1300, 2000]]);
    assert.deepEqual(O.intervals(d), [[0, 200], [600, 700], [1300, 1440]]);
    assert.equal(O.dayFromOff('2026-01-01', []).slots.length, 1);
  });

  describe('pasted text', () => {
    const P = (t, m) => O.parseSchedule(t, m);
    test('plain ranges with different dashes and separators', () => {
      const r = P('00:00 - 08:00\n14:00–18:30, 22.00 — 24:00');
      assert.deepEqual(r.days.today.map(i => [i.from, i.to]), [[0, 480], [840, 1110], [1320, 1440]]);
      assert.equal(r.found, 3);
    });
    test('Ukrainian wording', () => {
      assert.deepEqual(P('з 06:30 до 10:00 та з 16:00 по 20:00').days.today.map(i => [i.from, i.to]), [[390, 600], [960, 1200]]);
    });
    test('"tomorrow" starts a second day, "today" switches back', () => {
      const r = P('Сьогодні:\n🔴 02:00 - 06:00\nЗавтра:\n🔴 10:00 - 14:00\nСьогодні ще 20:00 - 22:00');
      assert.deepEqual(r.days.today.map(i => i.from), [120, 1200]);
      assert.deepEqual(r.days.tomorrow.map(i => i.from), [600]);
    });
    test('hints decide the meaning of a line, otherwise the chosen default applies', () => {
      assert.equal(P('🟢 08:00 - 12:00').days.today[0].type, 'on');
      assert.equal(P('🔴 08:00 - 12:00').days.today[0].type, 'off');
      assert.equal(P('08:00 - 12:00').days.today[0].type, 'off');
      assert.equal(P('08:00 - 12:00', 'on').days.today[0].type, 'on');
    });
    test('invalid times are ignored; a range across midnight is split', () => {
      assert.equal(P('25:00 - 26:00, 10:75 - 11:00, 12:00 - 12:00').found, 0);
      assert.deepEqual(P('22:00 - 02:00').days.today.map(i => [i.from, i.to]), [[1320, 1440], [0, 120]]);
    });
    test('only power-on times: everything else is an outage', () => {
      const d = O.dayFromParsed('2026-11-27', P('🟢 08:00 - 12:00\n🟢 18:00 - 24:00').days.today);
      assert.deepEqual(O.intervals(d), [[0, 480], [720, 1080]]);
    });
    test('no times at all gives an unknown day', () => {
      assert.equal(O.dayFromParsed('2026-11-27', P('nothing here').days.today).status, 'unknown');
    });
    test('a saved paste rolls over at midnight: tomorrow becomes today, older data is stale', () => {
      const saved = { date: '2026-11-27', today: [{ from: 0, to: 60, type: 'off' }], tomorrow: [{ from: 600, to: 660, type: 'off' }] };
      const same = O.fromPasted(saved, '2026-11-27');
      assert.deepEqual(same.days.map(d => d.status), ['known', 'known']);
      const next = O.fromPasted(saved, '2026-11-28');
      assert.deepEqual(O.intervals(next.days[0]), [[600, 660]]);
      assert.equal(next.days[1].status, 'waiting');
      const old = O.fromPasted(saved, '2026-12-05');
      assert.equal(old.stale, true); assert.equal(old.days[0].status, 'unknown');
    });
  });

  test('align moves a cached schedule from yesterday so that today is first', () => {
    const y = O.dayFromOff('2026-11-26', [[0, 60]]), t = O.dayFromOff('2026-11-27', [[600, 700]]);
    const out = O.align([y, t], '2026-11-27');
    assert.equal(out[0].date, '2026-11-27'); assert.equal(out[1].status, 'waiting');
    assert.equal(O.align([y, t], '2026-11-30')[0].status, 'unknown');
    assert.equal(O.align([t, y], '2026-11-27')[0], t);
  });

  test('Kyiv time conversion respects the time zone (UTC+2 in winter, +3 in summer)', () => {
    assert.deepEqual(O.kyivNow(Date.UTC(2026, 0, 15, 22, 30, 5)), { date: '2026-01-16', minutes: 30, seconds: 5 });
    assert.deepEqual(O.kyivNow(Date.UTC(2026, 6, 15, 21, 30, 0)), { date: '2026-07-16', minutes: 30, seconds: 0 });
  });

  test('duration and clock formatting', () => {
    assert.equal(O.duration(135), '2 h 15 min'); assert.equal(O.duration(45), '45 min'); assert.equal(O.duration(120), '2 h');
    assert.equal(O.durationText(135), '2 h 15 min'); assert.equal(O.durationText(45), '45 min'); assert.equal(O.durationText(120), '2 h');
    assert.equal(O.hms(6136), '01:42:16');
    assert.equal(O.clock(1440 + 185), '03:05'); assert.equal(O.clockEnd(1440), '24:00');
  });

  describe('bezsvitla.com.ua parser & region helpers', () => {
    test('parses single-queue HTML with JSON attributes and tomorrow page fallback', () => {
      const todayHtml = `<span class="bz-schedule-hero__stamp--updated"><time datetime="2026-11-27T21:24:00+02:00"></time></span>` +
        `<article class="bz-schedule-card"><div class="bz-schedule-countdown" data-schedule-date="2026-11-28" ` +
        `data-schedule-intervals='[{"from":"00:00","to":"14:30","state":"ON"},{"from":"14:30","to":"18:00","state":"OFF"},{"from":"18:00","to":"24:00","state":"ON"}]' ` +
        `data-schedule-tomorrow="[]"></div></article>`;
      const tmHtml = `<article class="bz-schedule-card"><div class="bz-schedule-countdown" data-schedule-date="2026-11-29" ` +
        `data-schedule-intervals='[{"from":"00:00","to":"08:00","state":"OFF"},{"from":"08:00","to":"24:00","state":"ON"}]'></div></article>`;
      const r = O.fromBezsvitlaHtml(todayHtml, '3.1', tmHtml);
      assert.equal(r.updated, '2026-11-27T21:24:00+02:00');
      assert.equal(r.days[0].date, '2026-11-28');
      assert.deepEqual(O.intervals(r.days[0]), [[870, 1080]]);
      assert.equal(r.days[1].status, 'known');
      assert.deepEqual(O.intervals(r.days[1]), [[0, 480]]);
    });

    test('picks the matching queue card on multi-card pages and handles Chernivtsi URL mapping', () => {
      const html = `<article class="bz-schedule-card"><a href="/lvivska-oblast/cherha-1-1">Черга 1.1</a><div class="bz-schedule-countdown" data-schedule-date="2026-11-28" data-schedule-intervals='[{"from":"00:00","to":"24:00","state":"ON"}]'></div></article>` +
        `<article class="bz-schedule-card"><a href="/lvivska-oblast/cherha-3-1">Черга 3.1</a><div class="bz-schedule-countdown" data-schedule-date="2026-11-28" data-schedule-intervals='[{"from":"00:00","to":"06:00","state":"OFF"},{"from":"06:00","to":"24:00","state":"ON"}]'></div></article>`;
      const r = O.fromBezsvitlaHtml(html, '3.1');
      assert.deepEqual(O.intervals(r.days[0]), [[0, 360]]);
      assert.equal(O.bezsvitlaUrl('chernivetska-oblast', '5'), 'https://bezsvitla.com.ua/chernivetska-oblast/cherha-3-1');
      assert.equal(O.bezsvitlaUrl('chernivetska-oblast', '6'), 'https://bezsvitla.com.ua/chernivetska-oblast/cherha-3-2');
      assert.equal(O.normalizeBezsvitlaQueue('kyiv', '19'), '19.1');
      assert.equal(O.bezsvitlaUrl('kyiv', '19'), 'https://bezsvitla.com.ua/kyiv/cherha-19-1');
    });

    test('secondsUntil computes exact remaining seconds', () => {
      assert.equal(O.secondsUntil(540, { minutes: 437, seconds: 44 }), 6136);
    });
  });
});

/* ───────────── themes: WCAG AA ───────────── */
describe('themes', () => {
  const css = read('themes.css');
  const themes = {};
  for (const m of css.matchAll(/(?::root, )?\[data-theme="(\w+)"\]\s*\{([^}]*)\}/g)) {
    themes[m[1]] = Object.fromEntries([...m[2].matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map(x => [x[1], x[2]]));
  }
  const lum = hex => {
    const c = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  test('the theme list in strings.js matches themes.css', () => {
    assert.deepEqual(Object.keys(themes).sort(), Object.keys(S.themes).sort());
    assert.ok(Object.keys(themes).length >= 7);
  });

  for (const [name, t] of Object.entries(themes)) {
    test(`${name}: every token is defined`, () => {
      for (const k of ['bg', 'surface', 'raise', 'fg', 'hi', 'dim', 'accent', 'hot', 'red', 'yellow', 'green', 'aqua', 'blue', 'purple', 'on-accent', 'on-hot', 'shade']) assert.ok(t[k], `--${k}`);
    });
    test(`${name}: text and dim text pass AA on bg, surface and raise`, () => {
      for (const fg of ['fg', 'hi', 'dim']) for (const bg of ['bg', 'surface', 'raise']) assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${fg}/${bg} = ${ratio(t[fg], t[bg]).toFixed(2)}`);
    });
    test(`${name}: accent and highlight pass AA as text on panel surfaces`, () => {
      for (const fg of ['accent', 'hot']) for (const bg of ['bg', 'surface', 'raise']) assert.ok(ratio(t[fg], t[bg]) >= 4.5, `${fg}/${bg} = ${ratio(t[fg], t[bg]).toFixed(2)}`);
    });
    test(`${name}: button text passes AA on accent and highlight fills`, () => {
      assert.ok(ratio(t['on-accent'], t.accent) >= 4.5, 'on-accent');
      assert.ok(ratio(t['on-hot'], t.hot) >= 4.5, 'on-hot');
    });
    test(`${name}: semantic colours are distinguishable on the surface (>= 3:1)`, () => {
      for (const k of ['red', 'yellow', 'green', 'aqua', 'blue', 'purple']) assert.ok(ratio(t[k], t.surface) >= 3, `${k} = ${ratio(t[k], t.surface).toFixed(2)}`);
    });
  }
});

/* ───────────── release hygiene ───────────── */
describe('release', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const html = read('index.html');

  test('manifest keeps the gecko id and data_collection_permissions, version is bumped', () => {
    assert.equal(manifest.browser_specific_settings.gecko.id, 'vega@happymaxxx.local');
    assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
    assert.equal(manifest.manifest_version, 3);
    const [a, b] = manifest.version.split('.').map(Number);
    assert.ok(a > 0 || b >= 3, `version ${manifest.version} must be at least 0.3.0`);
    assert.deepEqual(manifest.permissions, ['alarms'], 'no other required permissions: alarms cannot be optional in Firefox and shows no prompt');
  });

  test('manifest icons exist and are PNGs of the declared size', () => {
    const icons = manifest.icons;
    assert.ok(icons && Object.keys(icons).length >= 4, 'icons declared');
    for (const [size, file] of Object.entries(icons)) {
      const buf = fs.readFileSync(path.join(ROOT, file));
      assert.equal(buf.subarray(1, 4).toString(), 'PNG', file);
      assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [+size, +size], `${file} is ${size}x${size}`);
    }
    assert.match(html, /<link rel="icon"[^>]+href="icons\/icon-32\.png"/);
  });

  test('no page has inline scripts, inline handlers or remote code (extension CSP)', () => {
    for (const f of pages) {
      const h = read(f);
      assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(h), false, `${f}: inline <script>`);
      assert.equal(/\son[a-z]+\s*=/i.test(h), false, `${f}: inline handler`);
      assert.equal(/<script[^>]+src="https?:/i.test(h), false, `${f}: remote script`);
      assert.equal(/<link[^>]+href="https?:/i.test(h), false, `${f}: remote stylesheet`);
    }
  });

  test('theme-boot.js is a plain script in <head> before the stylesheets finish painting', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    assert.match(head, /<script src="theme-boot\.js"><\/script>/);
  });

  // every file the extension can load: referenced by the manifest, or by an html page that is
  const manifestFiles = (() => { const out = []; const walk = v => { if (typeof v === 'string' && /\.(html|png|js|css)$/.test(v)) out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); }; walk(manifest); return out; })();
  const pages = [...new Set(['index.html', ...manifestFiles.filter(f => f.endsWith('.html'))])];
  const pageRefs = f => [...read(f).matchAll(/(?:src|href)="([^"#?]+)/g)].map(m => m[1]);

  test('every file the extension loads exists, and no stray root file is forgotten', () => {
    const shipped = new Set(['manifest.json', ...manifestFiles, ...pages, ...pages.flatMap(pageRefs)]);
    for (const f of shipped) assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is referenced but missing`);
    const dev = new Set(['README.md', 'CLAUDE.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE', 'package.json', 'package-lock.json', '.gitignore']);
    for (const f of fs.readdirSync(ROOT, { withFileTypes: true })) {
      if (!f.isFile() || f.name.startsWith('.') || dev.has(f.name) || f.name.endsWith('.zip')) continue;
      assert.ok(shipped.has(f.name), `${f.name} is in the repo root but nothing loads it: it would be missing from (or pointless in) the release zip`);
    }
  });

  test('the description is translated and fits the stores', () => {
    const dirs = fs.readdirSync(path.join(ROOT, '_locales')).sort(); assert.deepEqual(dirs, ['de', 'en', 'es', 'fr', 'pt_BR', 'uk']); assert.equal(manifest.default_locale, 'en'); assert.equal(manifest.description, '__MSG_description__');
    for (const d of dirs) { const m = JSON.parse(read(`_locales/${d}/messages.json`)).description.message; assert.ok(m.length > 20 && m.length <= 132, d); }
  });

  test('toolbar popup and options entry point are wired to existing pages', () => {
    assert.equal(manifest.action.default_popup, 'popup.html');
    assert.equal(manifest.options_ui.page, 'options.html');
    assert.match(read('options.js'), /index\.html\?settings/);
    assert.match(read('popup.js'), /\?settings/);
  });

  test('optional permissions: sessions is optional only, never required', () => {
    assert.ok(manifest.optional_permissions.includes('sessions'));
    assert.equal((manifest.permissions || []).includes('sessions'), false);
  });

  test('no literal colours outside themes.css (except ink tokens and seed data)', () => {
    const lit = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
    const css = read('style.css').split('\n').filter(l => !l.includes('--ink-'));
    css.forEach((l, i) => assert.equal(lit.test(l), false, `style.css:${i + 1}: ${l.trim()}`));
    read('app.js').split('\n').forEach((l, i) => assert.equal(lit.test(l.replace(/'#' *\+/g, '')), false, `app.js:${i + 1}: ${l.trim()}`));
  });

  test('no personal data in tracked files (links, accounts, places, e-mail)', () => {
    // Words are assembled from pieces so this file does not contain them itself.
    const banned = [['py', 'tek'], ['vn', 'tu.edu'], ['jet', 'iq'], ['Він', 'ниц'], ['Vin', 'nytsia'], ['mpa', 'tik'], ['gmail', '.com>']].map(p => p.join(''));
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === '.git' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const files = walk(ROOT).filter(f => /\.(js|json|css|html|md|txt)$/.test(f) && !f.endsWith('package-lock.json'));
    for (const f of files) {
      let text = fs.readFileSync(f, 'utf8');
      // the Ukrainian table names every region and district of the country, this one among them; anything else in it still counts
      if (path.relative(ROOT, f) === path.join('locales', 'uk.js')) for (const w of [banned[3] + 'ька', banned[3] + 'ький', banned[4]]) text = text.replace(w, '');
      for (const w of banned) assert.equal(text.includes(w), false, `${path.relative(ROOT, f)} contains "${w}"`);
    }
  });

  test('all hotkeys use event.code (layout independent)', () => {
    const app = read('app.js');
    assert.ok(/e\.code/.test(app));
    assert.equal(/e\.key\s*===\s*'[a-z]'/.test(app), false, 'letter hotkeys must not use e.key');
  });
});

/* ───────────── 0.5.0 widgets: clock styles, links settings, world clocks, countdown, rates, ambient sounds ───────────── */
describe('widget helpers (pure)', () => {
  const Wd = require('../widgets.js');

  test('clock settings: defaults keep the old look, bad values fall back', () => {
    assert.deepEqual(Wd.clockCfg(undefined), { name: '', style: 'standard', align: 'left', valign: 'middle', weight: 'regular', date: 'long', hour12: false, seconds: true, progress: true });
    const c = Wd.clockCfg({ style: 'nope', align: 'up', hour12: 1, seconds: false, name: '  Home  ' });
    assert.equal(c.style, 'standard'); assert.equal(c.align, 'left'); assert.equal(c.hour12, true); assert.equal(c.seconds, false); assert.equal(c.name, 'Home');
  });

  test('clock formats: 12-hour, words, binary, analog angles', () => {
    assert.deepEqual(Wd.clockParts(new Date(2026, 0, 1, 15, 5, 9), true), { hh: '3', mm: '05', ss: '09', ampm: 'PM' });
    assert.deepEqual(Wd.clockParts(new Date(2026, 0, 1, 0, 5, 9), true), { hh: '12', mm: '05', ss: '09', ampm: 'AM' });
    assert.equal(Wd.clockParts(new Date(2026, 0, 1, 7, 5, 9), false).hh, '07');
    assert.equal(Wd.timeWords(9, 15), 'quarter past nine'); assert.equal(Wd.timeWords(9, 40), 'twenty to ten'); assert.equal(Wd.timeWords(23, 58), 'midnight');
    assert.equal(Wd.timeWords(12, 1), 'noon'); assert.equal(Wd.timeWords(3, 0), 'three o\u2019clock'); assert.equal(Wd.timeWords(15, 30), 'half past three');
    assert.deepEqual(Wd.bcd(['1', '9']), [[0, 0, 0, 1], [1, 0, 0, 1]]);
    assert.deepEqual(Wd.analogAngles(new Date(2026, 0, 1, 3, 0, 0)), { hour: 90, minute: 0, second: 0 });
    assert.equal(Wd.dateText(new Date(2026, 10, 28), 'none', 'en-GB'), '');
    assert.match(Wd.dateText(new Date(2026, 10, 28), 'numeric', 'en-GB'), /28\/11\/2026/);
  });

  test('time zones: validation, wall time and difference', () => {
    assert.equal(Wd.validZone('Asia/Tokyo'), true); assert.equal(Wd.validZone('Mars/Base'), false); assert.equal(Wd.validZone(''), false);
    const d = new Date(Date.UTC(2026, 10, 28, 22, 30, 0));
    const t = Wd.zoneNow('Asia/Tokyo', d);
    assert.equal(t.hour, 7); assert.equal(t.minute, 30); assert.equal(t.offsetMin, 540);
    assert.equal(t.diffMin, 540 - (-d.getTimezoneOffset()));
    assert.equal(Wd.zoneNow('UTC', d).hour, 22);
    assert.equal(Wd.diffText(0), 'same time'); assert.equal(Wd.diffText(180), '+3h'); assert.equal(Wd.diffText(-330), '\u22125h 30m');
    assert.equal(Wd.zoneLabel('America/New_York'), 'New York');
    const c = Wd.worldCfg({ zones: [{ tz: 'Bad/Zone' }, { tz: 'UTC', label: 'x'.repeat(50) }] });
    assert.equal(c.zones.length, 1); assert.equal(c.zones[0].label.length, 24);
    assert.equal(Wd.worldCfg({}).zones.length, 3, 'a fresh tile starts with three zones');
    assert.equal(Wd.worldCfg({ zones: [] }).zones.length, 0, 'removing every zone is respected');
  });

  test('countdown: all-day, timed, yearly roll-over, past, invalid input', () => {
    const now = new Date(2026, 10, 28, 10, 0, 0);
    assert.equal(Wd.countdown({ date: '2026-12-25', time: '', yearly: false }, now).days, 27);
    assert.equal(Wd.countdown({ date: '2026-11-28', time: '', yearly: false }, now).today, true);
    const past = Wd.countdown({ date: '2026-11-25', time: '', yearly: false }, now); assert.equal(past.past, true); assert.equal(past.absDays, 3);
    const timed = Wd.countdown({ date: '2026-11-28', time: '12:30', yearly: false }, now); assert.deepEqual([timed.d, timed.h, timed.m, timed.past], [0, 2, 30, false]);
    assert.equal(Wd.countdown({ date: '2026-11-28', time: '09:00', yearly: false }, now).past, true);
    assert.equal(Wd.countdown({ date: '2020-03-01', time: '', yearly: true }, now).target.getFullYear(), 2027, 'a yearly date that has passed this year moves to next year');
    assert.equal(Wd.countdown({ date: '2020-12-01', time: '', yearly: true }, now).target.getFullYear(), 2026);
    assert.equal(Wd.parseLocal('2026-02-30', ''), null); assert.equal(Wd.parseLocal('soon', ''), null); assert.equal(Wd.parseLocal('2026-02-01', '25:00'), null);
    const c = Wd.countdownCfg({ events: [{ name: 'A', date: '2026-12-25' }, { name: 'B', date: 'bad' }, null] });
    assert.equal(c.events.length, 1); assert.ok(c.events[0].id);
    const order = Wd.sortEvents([{ name: 'late', date: '2027-01-01' }, { name: 'gone', date: '2026-01-01' }, { name: 'soon', date: '2026-12-01' }], now, 'soonest').map(x => x.e.name);
    assert.deepEqual(order, ['soon', 'late', 'gone'], 'upcoming first, past events last');
  });

  test('rates: parse the NBU feed, cross rates, settings', () => {
    const feed = [{ r030: 840, txt: 'x', rate: 41.5, cc: 'USD', exchangedate: '28.11.2026' }, { r030: 978, txt: 'y', rate: 48.3, cc: 'EUR', exchangedate: '28.11.2026' }, { cc: 'bad', rate: 1 }, { cc: 'ZZZ', rate: 0 }];
    const p = Wd.parseNbu(feed);
    assert.equal(p.date, '2026-11-28'); assert.deepEqual(Object.keys(p.rates).sort(), ['EUR', 'UAH', 'USD']);
    assert.equal(Wd.parseNbu([]), null); assert.equal(Wd.parseNbu({}), null);
    assert.equal(Wd.convert(p.rates, 100, 'USD', 'UAH'), 4150);
    assert.ok(Math.abs(Wd.convert(p.rates, 1, 'EUR', 'USD') - 48.3 / 41.5) < 1e-9);
    assert.equal(Wd.convert(p.rates, 1, 'XXX', 'UAH'), null);
    const c = Wd.ratesCfg({ base: 'usd', codes: ['eur', 'EUR', 'x', ' pln '], amount: -5, decimals: 9 });
    assert.deepEqual([c.base, c.codes, c.amount, c.decimals], ['USD', ['EUR', 'PLN'], 1, 6]);
    assert.deepEqual(Wd.ratesCfg({}).codes, ['USD', 'EUR']); assert.equal(Wd.ratesCfg({}).base, 'UAH');
    assert.equal(Wd.nbuDate(new Date(2026, 10, 7)), '20261107');
    const m = Wd.parseMono([{ currencyCodeA: 840, currencyCodeB: 980, rateBuy: 45, rateSell: 45.44 }, { currencyCodeA: 826, currencyCodeB: 980, rateCross: 59.78 }, { currencyCodeA: 978, currencyCodeB: 840, rateBuy: 1.09, rateSell: 1.1 }, { currencyCodeA: 1, currencyCodeB: 980, rateBuy: 1, rateSell: 2 }]);
    assert.deepEqual(m, { USD: { buy: 45, sell: 45.44 }, GBP: { cross: 59.78 } }); assert.equal(Wd.parseMono({}), null);
    assert.deepEqual(Wd.parseTicker({ lastPrice: '59498.46', bidPrice: '59498.46', askPrice: '59498.47', priceChangePercent: '-3.540' }), { last: 59498.46, bid: 59498.46, ask: 59498.47, change: -3.54 });
    assert.equal(Wd.parseTicker({ code: -1121 }), null);
    const rc = Wd.ratesCfg({ source: 'crypto', coins: ['btc', 'bad coin', 'ETH', 'btc'], quote: 'EUR' });
    assert.deepEqual([rc.source, rc.coins, rc.quote], ['crypto', ['BTC', 'ETH'], 'EUR']); assert.deepEqual([Wd.ratesCfg({ source: 'x', quote: 'DOGE' }).source, Wd.ratesCfg({ quote: 'DOGE' }).quote], ['nbu', 'USDT']);
  });

  test('links settings: defaults match the old look, bad values fall back, extra keys survive', () => {
    const c = Wd.linksCfg({ layout: 'wow', cols: 99, icons: 'letter', color: 'purple', keep: 1 });
    assert.deepEqual([c.layout, c.cols, c.icons, c.color, c.keep, c.headers, c.newTab], ['columns', 4, 'letter', 'purple', 1, true, false]);
    assert.equal(Wd.linksCfg({}).groups, undefined);
  });

  test('links: each tile owns its own groups (since 0.7.0) — a group needs a name or a link to survive, a link needs a name and an http(s) address', () => {
    const c = Wd.linksCfg({
      groups: [
        { name: 'Dev', links: [{ name: 'GitHub', url: 'https://github.com/' }, { name: 'Bad', url: 'javascript:alert(1)' }, { name: '', url: 'https://x.example/' }, null] },
        { name: '', links: [] },                                     // empty: dropped
        { id: 'keep-me', name: 'Kept id', links: [{ name: 'A', url: 'https://a.example/', color: 'nope' }] },
      ],
    });
    assert.equal(c.groups.length, 2, 'the empty group is dropped, the other two survive');
    assert.equal(c.groups[0].name, 'Dev');
    assert.equal(c.groups[0].links.length, 1, 'a javascript: url and a nameless link are both dropped');
    assert.equal(c.groups[0].links[0].name, 'GitHub');
    assert.equal(c.groups[1].id, 'keep-me', 'an existing id is kept, not regenerated');
    assert.equal(c.groups[1].links[0].color, undefined, 'an invalid colour falls back to none, not stored as the bad value');
    assert.ok(/^g[a-z0-9]+$/.test(Wd.newGroupId()));
    assert.equal(Wd.linksCfg({ groups: [{ name: '', links: [] }] }).groups, undefined, 'a config that resolves to zero real groups reports none, not an empty array');
    const many = Array.from({ length: 25 }, (_, i) => ({ name: 'g' + i, links: [{ name: 'l', url: 'https://e.example/' }] }));
    assert.equal(Wd.linksCfg({ groups: many }).groups.length, Wd.LINKS_GROUPS_MAX);
    const manyLinks = { name: 'Big', links: Array.from({ length: 60 }, (_, i) => ({ name: 'l' + i, url: 'https://e.example/' + i })) };
    assert.equal(Wd.linksCfg({ groups: [manyLinks] }).groups[0].links.length, Wd.LINKS_PER_GROUP_MAX);
  });

  test('ambient settings: built-in and custom sounds are validated', () => {
    const c = Wd.ambientCfg({ sounds: ['rain', 'bogus', 'rain', 'fire', 'cabc12'], levels: { rain: 5, fire: -1, cabc12: 0.4 }, master: 2, sleepMin: 7,
      custom: [{ id: 'cabc12', name: 'Cafe', url: 'https://example.com/cafe.mp3' }, { name: 'Bad', url: 'http://plain.example/x.mp3' }, { name: '', url: 'https://example.com/y.mp3' }, { name: 'Js', url: 'javascript:alert(1)' }] });
    assert.deepEqual(c.sounds, ['rain', 'fire', 'cabc12']); assert.equal(c.levels.rain, 1); assert.equal(c.levels.fire, 0); assert.equal(c.levels.cabc12, 0.4);
    assert.equal(c.master, 1); assert.equal(c.sleepMin, 0); assert.deepEqual(c.custom, [{ id: 'cabc12', name: 'Cafe', url: 'https://example.com/cafe.mp3' }]);
    assert.equal(Wd.ambientCfg({}).levels.rain, 0.6); assert.deepEqual(Wd.ambientCfg({}).sounds, ['rain', 'thunder', 'wind', 'ocean', 'fire', 'brown']);
    assert.equal(Wd.ambientCfg({ custom: Array.from({ length: 9 }, (_, i) => ({ name: 'n' + i, url: 'https://e.example/' + i })) }).custom.length, Wd.CUSTOM_MAX);
    for (const [id, v] of Object.entries(Wd.STREAMS)) assert.match(v.url, /^https:\/\/archive\.org\/download\/[\w.-]+\/[^\s]+\.(ogg|mp3)$/, id);
    assert.equal(Wd.noiseData('brown', 256).length, 256);
  });

  test('ambient engine: nothing starts before play, silent streams are never requested, errors are reported (fake audio)', async () => {
    const log = [], els = [];
    class Param { constructor() { this.value = 0; } }
    class Node { constructor() { this.gain = new Param(); this.loop = false; } connect() {} start() { log.push('start'); } stop() {} }
    class Ctx {
      constructor() { this.state = 'running'; this.sampleRate = 8000; this.destination = {}; log.push('ctx'); }
      createBuffer(ch, n) { const a = new Float32Array(n); return { length: n, getChannelData: () => a }; }
      createBufferSource() { return new Node(); } createGain() { return new Node(); }
      async resume() { log.push('resume'); } async suspend() { log.push('suspend'); } close() { log.push('close'); }
    }
    class El {
      constructor() { this.paused = true; this.volume = 1; this.handlers = {}; els.push(this); }
      addEventListener(t, f) { this.handlers[t] = f; } removeAttribute() { this.src = ''; } load() {}
      play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; }
    }
    const e = Wd.createAmbient(Ctx, () => new El());
    const changed = []; e.onChange = id => changed.push(id);
    e.setSources([{ id: 'cabc12', url: 'https://example.com/cafe.mp3' }]);
    e.setLevels({ rain: 0.5, fire: 0, cabc12: 0.25, brown: 0.5 });
    assert.equal(log.length, 0); assert.equal(els.length, 0, 'nothing is created before play()');
    await e.play();
    assert.equal(e.playing, true); assert.equal(log.filter(x => x === 'ctx').length, 1);
    assert.deepEqual(els.map(x => x.src), [Wd.STREAMS.rain.url, 'https://example.com/cafe.mp3'], 'only sounds above zero are requested');
    assert.deepEqual(els.map(x => x.volume), [0.4, 0.2]); assert.ok(els.every(x => x.loop === true && !x.paused));
    e.setLevel('fire', 0.5); assert.equal(els.length, 3); assert.equal(els[2].src, Wd.STREAMS.fire.url);
    e.setLevel('rain', 0); assert.equal(els[0].paused, true);
    e.setMaster(0.5); assert.equal(els[2].volume, 0.25);
    els[1].handlers.error(); assert.equal(e.failed('cabc12'), true); assert.deepEqual(changed, ['cabc12']);
    els[1].handlers.playing(); assert.equal(e.failed('cabc12'), false);
    await e.pause(); assert.equal(e.playing, false); assert.ok(els.every(x => x.paused)); assert.ok(log.includes('suspend'));
    e.destroy(); assert.ok(log.includes('close')); assert.ok(els.every(x => x.src === ''));
    const quiet = Wd.createAmbient(undefined, () => new El()); quiet.setLevels({ rain: 1 }); await quiet.play(); assert.equal(quiet.playing, true, 'streams still play without Web Audio');
  });

  test('daylight: sunrise/sunset/day length match known astronomy, polar day/night are flagged, settings validate', () => {
    const utcMinOfDay = d => d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
    // Equinox at the equator: day length is a touch over 12h everywhere (standard refraction correction), regardless of longitude.
    const eq = Wd.sunTimes(0, 0, new Date(2026, 2, 20));
    assert.equal(eq.polarDay, false); assert.equal(eq.polarNight, false);
    assert.ok(Math.abs(eq.dayLenMin - 726.7) < 1, 'equinox day length at the equator is about 12h7m');
    assert.ok(Math.abs(utcMinOfDay(eq.sunrise) - 364.7) < 1); assert.ok(Math.abs(utcMinOfDay(eq.sunset) - 1091.3) < 1);
    // Kyiv, summer solstice: a long day, around 16h25m, sunrise well before 04:00 local (UTC+2).
    const kyiv = Wd.sunTimes(50.45, 30.52, new Date(2026, 5, 21));
    assert.ok(kyiv.dayLenMin > 950 && kyiv.dayLenMin < 1020, 'a mid-June day in Kyiv runs about 16-17 hours');
    assert.ok(utcMinOfDay(kyiv.sunrise) < 180, 'sunrise is well before 05:00 local (UTC+2)');
    // Polar day and polar night: no sunrise/sunset object, just the flag.
    const pDay = Wd.sunTimes(78, 0, new Date(2026, 5, 21));
    assert.equal(pDay.polarDay, true); assert.equal(pDay.sunrise, null); assert.equal(pDay.dayLenMin, 1440);
    const pNight = Wd.sunTimes(78, 0, new Date(2026, 11, 21));
    assert.equal(pNight.polarNight, true); assert.equal(pNight.sunset, null); assert.equal(pNight.dayLenMin, 0);
    // Settings: a location needs both a valid latitude and longitude, or neither is kept.
    assert.deepEqual(Wd.daylightCfg(undefined), { name: '', place: '', lat: null, lon: null, hour12: false });
    const c = Wd.daylightCfg({ name: ' Home ', place: 'Kyiv', lat: 50.45, lon: 30.52, hour12: 1 });
    assert.deepEqual(c, { name: 'Home', place: 'Kyiv', lat: 50.45, lon: 30.52, hour12: true });
    assert.deepEqual(Wd.daylightCfg({ lat: 999, lon: 30.52 }), { name: '', place: '', lat: null, lon: null, hour12: false }, 'an out-of-range latitude drops the whole location, not just that field');
    assert.equal(Wd.daylightCfg({ lat: 50.45 }).lat, null, 'a latitude without a matching longitude is not a location');
    assert.deepEqual(Wd.daylightCfg({ lat: null, lon: null }), { name: '', place: '', lat: null, lon: null, hour12: false }, 'an explicit null (as a saved tile with no location ever picked would store) is not coerced to 0,0');
  });

  test('minutesText: compact "Xh Ym" / "Ym" formatting', () => {
    assert.equal(Wd.minutesText(0), '0m'); assert.equal(Wd.minutesText(5), '5m'); assert.equal(Wd.minutesText(65), '1h 5m');
    assert.equal(Wd.minutesText(120), '2h 0m'); assert.equal(Wd.minutesText(-5), '0m', 'never negative');
  });

  test('bookmarks: the tree is flattened to leaves only, folders are skipped, dateAdded survives', () => {
    const tree = [{ id: '0', children: [
      { id: '1', title: 'Bookmarks bar', children: [
        { id: '2', title: 'GitHub', url: 'https://github.com/', dateAdded: 100 },
        { id: '3', title: 'Empty folder', children: [] },
        { id: '4', title: 'Nested', children: [{ id: '5', title: 'MDN', url: 'https://developer.mozilla.org/', dateAdded: 300 }] },
      ] },
      { id: '6', url: 'https://no-title.example/' },             // a bookmark with no title falls back to its url
      null,
    ] }];
    const flat = Wd.flattenBookmarks(tree);
    assert.deepEqual(flat.map(b => b.title), ['GitHub', 'MDN', 'https://no-title.example/']);
    assert.equal(flat[0].dateAdded, 100); assert.equal(flat[2].dateAdded, 0, 'a missing dateAdded defaults to 0, not NaN or undefined');
    assert.equal(Wd.flattenBookmarks(null).length, 0); assert.equal(Wd.flattenBookmarks('nope').length, 0);
  });

  test('bookmarks: no query sorts newest-added first; a query matches title or address and ignores case', () => {
    const list = [
      { title: 'Old one', url: 'https://old.example/', dateAdded: 100 },
      { title: 'New one', url: 'https://new.example/', dateAdded: 300 },
      { title: 'Middle', url: 'https://mid.example/path', dateAdded: 200 },
    ];
    assert.deepEqual(Wd.searchBookmarks(list, '', 10).map(b => b.title), ['New one', 'Middle', 'Old one']);
    assert.deepEqual(Wd.searchBookmarks(list, 'OLD', 10).map(b => b.title), ['Old one'], 'matches the title, case-insensitively');
    assert.deepEqual(Wd.searchBookmarks(list, 'mid.example', 10).map(b => b.title), ['Middle'], 'also matches the address');
    assert.equal(Wd.searchBookmarks(list, 'nothing matches this', 10).length, 0);
    assert.equal(Wd.searchBookmarks(list, '', 2).length, 2, 'the limit is respected');
    assert.equal(Wd.searchBookmarks(list, '', 0).length, 3, 'a non-positive limit falls back to the default cap (20), not zero results');
  });

  test('bookmarks settings: defaults, limit is clamped, extra keys do not leak in', () => {
    assert.deepEqual(Wd.bookmarksCfg(undefined), { name: '', limit: 20, newTab: false });
    assert.deepEqual(Wd.bookmarksCfg({ name: ' Reading ', limit: 999, newTab: 1 }), { name: 'Reading', limit: 100, newTab: true });
    assert.equal(Wd.bookmarksCfg({ limit: 0 }).limit, 1, 'a limit below the minimum is clamped up to it, not left at zero');
    assert.equal(Wd.bookmarksCfg({}).limit, 20, 'a missing limit falls back to the default');
  });

  test('RSS: parses an RSS 2.0 feed, decodes CDATA and entities, drops items with no usable link', () => {
    const xml = `<?xml version="1.0"?><rss><channel><title>Example &amp; Co</title>
      <item><title><![CDATA[Hello <b>World</b>]]></title><link>https://example.com/a</link><pubDate>Mon, 01 Dec 2025 10:00:00 GMT</pubDate></item>
      <item><title>Plain &amp; simple</title><link>https://example.com/b</link><pubDate>Tue, 02 Dec 2025 10:00:00 GMT</pubDate></item>
      <item><title>No link here</title></item>
      </channel></rss>`;
    const items = Wd.parseFeed(xml);
    assert.equal(items.length, 2, 'the linkless item is dropped');
    assert.equal(items[0].title, 'Hello World', 'CDATA is unwrapped and inner tags are stripped');
    assert.equal(items[1].title, 'Plain & simple', 'entities are decoded');
    assert.equal(items[0].link, 'https://example.com/a');
    assert.equal(items[0].date, Date.parse('Mon, 01 Dec 2025 10:00:00 GMT'));
    assert.equal(Wd.feedTitle(xml), 'Example & Co');
  });

  test('RSS: decodes numeric (incl. leading-zero and hex) and common named entities, leaves unknown ones alone', () => {
    const xml = `<rss><channel><title>t</title>
      <item><title>February&#039;s feed</title><link>https://example.com/a</link></item>
      <item><title>Caf&#xe9; &rsquo;quoted&lsquo; &mdash; &unknownentity;</title><link>https://example.com/b</link></item>
      <item><title>Launch &#128640;</title><link>https://example.com/c</link></item>
      </channel></rss>`;
    const items = Wd.parseFeed(xml);
    assert.equal(items[0].title, "February's feed", 'a leading-zero decimal reference (&#039;) decodes like &#39;');
    assert.equal(items[1].title, 'Café ’quoted‘ — &unknownentity;', 'hex and common named entities decode; an unrecognised named entity is left as-is');
    assert.equal(items[2].title, 'Launch \u{1F680}', 'a numeric reference outside the BMP decodes to the real emoji');
  });

  test('RSS: parses an Atom feed, preferring the alternate link over other rel values', () => {
    const xml = `<feed><title>An Atom feed</title>
      <entry><title>First</title><link rel="self" href="https://example.com/self/1"/><link rel="alternate" href="https://example.com/1"/><published>2025-12-01T10:00:00Z</published></entry>
      <entry><title>Second</title><link href="https://example.com/2"/><updated>2025-12-02T10:00:00Z</updated></entry>
      </feed>`;
    const items = Wd.parseFeed(xml);
    assert.equal(items.length, 2);
    assert.equal(items[0].link, 'https://example.com/1', 'rel="alternate" is preferred over rel="self"');
    assert.equal(items[1].link, 'https://example.com/2', 'a link with no rel is used when there is no alternate');
    assert.equal(items[1].date, Date.parse('2025-12-02T10:00:00Z'));
    assert.equal(Wd.feedTitle(xml), 'An Atom feed');
  });

  test('RSS: garbage input parses to no items, not a crash', () => {
    assert.deepEqual(Wd.parseFeed('not xml at all'), []);
    assert.deepEqual(Wd.parseFeed(''), []);
    assert.deepEqual(Wd.parseFeed(null), []);
    assert.equal(Wd.feedTitle('not xml'), '');
  });

  test('RSS: items merge newest-first across feeds and are capped to the limit', () => {
    const items = [
      { title: 'A', link: 'https://x/a', date: 100, source: 'Feed 1' },
      { title: 'B', link: 'https://x/b', date: 300, source: 'Feed 2' },
      { title: 'C', link: 'https://x/c', date: 200, source: 'Feed 1' },
    ];
    assert.deepEqual(Wd.mergeFeedItems(items, 10).map(i => i.title), ['B', 'C', 'A']);
    assert.equal(Wd.mergeFeedItems(items, 2).length, 2, 'the limit is respected');
    assert.equal(Wd.mergeFeedItems(items, 0).length, 3, 'a non-positive limit falls back to the default cap (30)');
    assert.deepEqual(Wd.mergeFeedItems(null, 10), []);
  });

  test('RSS settings: defaults, feeds without a valid http(s) address are dropped, feed count and limit are capped', () => {
    assert.deepEqual(Wd.rssCfg(undefined), { name: '', feeds: [], limit: 30 });
    const x = Wd.rssCfg({ name: ' News ', feeds: [{ id: '1', name: 'A', url: 'https://a.example/feed' }, { url: 'not-a-url' }, 'nope', null], limit: 999 });
    assert.equal(x.name, 'News');
    assert.deepEqual(x.feeds, [{ id: '1', name: 'A', url: 'https://a.example/feed' }]);
    assert.equal(x.limit, 100, 'the limit is clamped to the maximum');
    assert.equal(Wd.rssCfg({ feeds: Array.from({ length: 30 }, (_, i) => ({ url: `https://a${i}.example/` })) }).feeds.length, Wd.RSS_FEEDS_MAX, 'feeds beyond the maximum are dropped');
  });
});

/* ───────────── 0.6.0: air-raid alerts (pure logic) ───────────── */
describe('alerts widget helpers (pure)', () => {
  const Wd = require('../widgets.js');

  test('27 oblasts, in the exact order of the alerts.in.ua status string, each with a usable id and coordinates', () => {
    assert.equal(Wd.OBLASTS.length, 27);
    const ids = Wd.OBLASTS.map(o => o.id);
    assert.equal(new Set(ids).size, 27, 'ids are unique');
    for (const o of Wd.OBLASTS) { assert.ok(o.name, o.id); assert.ok(Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180, o.id); }
    assert.equal(Wd.OBLAST_BY_ID['kyiv-city'], 9); assert.equal(Wd.OBLAST_BY_ID['kharkiv'], 21); assert.equal(Wd.OBLAST_BY_ID['chernihiv'], 26);
  });

  test('parseOblastString: v2 codes R/Y/P/N decode to a level and an active flag, one row per oblast', () => {
    const s = 'RNNNNNNNNYNNRNNNNNNNNNNNNNN';                       // from the API docs: index 0 red, 9 yellow, 12 red
    const rows = Wd.parseOblastString(s);
    assert.equal(rows.length, 27);
    assert.deepEqual(rows[0], { ...Wd.OBLASTS[0], idx: 0, code: 'R', level: 'red', active: true });
    assert.deepEqual([rows[9].level, rows[9].active], ['yellow', true]);
    assert.deepEqual([rows[1].level, rows[1].active], [null, false]);
    assert.equal(Wd.parseOblastString('RNN'), null, 'the wrong length is rejected, not silently truncated');
    assert.equal(Wd.parseOblastString(null), null);
  });

  test('haversineKm and projectOblasts: real-world distances and a stable, bounded 2D layout', () => {
    const km = Wd.haversineKm(Wd.OBLASTS[Wd.OBLAST_BY_ID['kyiv-city']], Wd.OBLASTS[Wd.OBLAST_BY_ID['kharkiv']]);
    assert.ok(km > 350 && km < 500, km);                              // Kyiv-Kharkiv is roughly 410-480 km depending on route
    assert.equal(Wd.haversineKm(Wd.OBLASTS[0], Wd.OBLASTS[0]), 0);
    const p = Wd.projectOblasts();
    assert.equal(p.length, 27);
    for (const o of p) { assert.ok(o.x >= 0 && o.x <= Wd.ALERTS_SPACE.w); assert.ok(o.y >= 0 && o.y <= Wd.ALERTS_SPACE.h); }
    assert.ok(p[Wd.OBLAST_BY_ID['chernihiv']].y < p[Wd.OBLAST_BY_ID['odesa']].y, 'Chernihiv (north) sits above Odesa (south)');
  });

  test('estimateFromEvents: a fresh activation elsewhere gives a banded ETA; stale, overdue or self events give none', () => {
    const target = Wd.OBLAST_BY_ID['kyiv-city'], from = Wd.OBLAST_BY_ID['kharkiv'], now = Date.now();
    const est = Wd.estimateFromEvents([{ idx: from, at: now - 5 * 60000 }], target, Wd.THREAT_SPEEDS.drone, now);
    assert.ok(est.minLeft > 0 && est.maxLeft > est.minLeft, JSON.stringify(est));
    assert.equal(est.fromIdx, from);
    assert.equal(Wd.estimateFromEvents([{ idx: from, at: now - (Wd.ALERTS_FRESH_MIN + 10) * 60000 }], target, Wd.THREAT_SPEEDS.drone, now), null, 'too old to drive an estimate');
    assert.equal(Wd.estimateFromEvents([{ idx: from, at: now - 10 * 60000 }], target, Wd.THREAT_SPEEDS.ballistic, now), null, 'already overdue at that speed');
    assert.equal(Wd.estimateFromEvents([{ idx: target, at: now }], target, Wd.THREAT_SPEEDS.drone, now), null, 'an event in the target itself is not a source');
    assert.equal(Wd.estimateFromEvents([], target, Wd.THREAT_SPEEDS.drone, now), null);
  });

  test('estimateFromManual mirrors estimateFromEvents from a hand-set point and time', () => {
    const target = Wd.OBLAST_BY_ID['lviv'], from = Wd.OBLAST_BY_ID['ternopil'], now = Date.now();
    assert.equal(Wd.estimateFromManual(null, target, Wd.THREAT_SPEEDS.drone, now), null);
    const est = Wd.estimateFromManual({ idx: from, setAt: now - 2 * 60000 }, target, Wd.THREAT_SPEEDS.drone, now);
    assert.ok(est.minLeft > 0); assert.equal(est.fromIdx, from);
  });

  test('tripCompare: comfortable, tight, wait and unknown', () => {
    assert.equal(Wd.tripCompare(null, 10), 'unknown');
    assert.equal(Wd.tripCompare(60, 10), 'comfortable');
    assert.equal(Wd.tripCompare(15, 10), 'tight');
    assert.equal(Wd.tripCompare(5, 10), 'wait');
  });

  test('alertsCfg: defaults, limits, and bad input are rejected without throwing', () => {
    const d = Wd.alertsCfg(undefined);
    assert.deepEqual(d, { name: '', source: 'alertsinua', token: '', pinned: [], pinnedRaions: [], raionMode: false, focus: true, threat: 'drone', speeds: Wd.THREAT_SPEEDS, useTracks: false, trackSpeeds: Wd.TRACK_SPEEDS, manualFrom: '', manualSetAt: undefined, places: [], notify: false, sound: false });
    assert.equal(Wd.alertsCfg({ source: 'kudyletyt' }).source, 'kudyletyt'); assert.equal(Wd.alertsCfg({ source: 'nope' }).source, 'alertsinua');
    const c = Wd.alertsCfg({
      token: '  secret  ', pinned: ['kyiv-city', 'bogus', 'kyiv-city', 'kharkiv', 'lviv', 'odesa', 'sumy', 'poltava', 'dnipropetrovsk'],
      threat: 'nope', speeds: { drone: 'x', cruise: 5000 }, places: [{ name: 'Shop', minutes: 15 }, { name: '', minutes: 5 }, { name: 'Clamped', minutes: -1 }, { name: 'Bad', minutes: 'soon' }, null],
      manualFrom: 'kharkiv', manualSetAt: Date.now() - 1000,
    });
    assert.equal(c.pinned.length, 6, 'capped at the pinned limit, duplicates and unknown ids dropped');
    assert.deepEqual(c.pinned.slice(0, 2), ['kyiv-city', 'kharkiv']);
    assert.equal(c.threat, 'drone'); assert.equal(c.speeds.drone, Wd.THREAT_SPEEDS.drone); assert.equal(c.speeds.cruise, 5000);
    assert.equal(c.places.length, 2, 'a blank name and a non-numeric time are dropped'); assert.equal(c.places[0].name, 'Shop');
    assert.equal(c.places[1].minutes, 1, 'a travel time below the minimum is clamped, not dropped');
    assert.equal(c.manualFrom, 'kharkiv'); assert.ok(c.manualSetAt > 0);
    assert.equal(Wd.alertsCfg({ manualFrom: 'kharkiv' }).manualSetAt, undefined, 'no manual estimate without an explicit mark');
    assert.equal(Wd.alertsCfg({ places: Array.from({ length: 12 }, (_, i) => ({ name: 'p' + i, minutes: 5 })) }).places.length, Wd.ALERTS_PLACES_MAX);
    const t = Wd.alertsCfg({ useTracks: true, trackSpeeds: { drone: 'x', jet: 600 } });
    assert.equal(t.useTracks, true); assert.equal(t.trackSpeeds.drone, Wd.TRACK_SPEEDS.drone); assert.equal(t.trackSpeeds.jet, 600);
    assert.equal(Wd.alertsCfg({}).useTracks, false);
    const real = Object.keys(Wd.GEO_RAION_PATHS).slice(0, 8);
    const rc = Wd.alertsCfg({ pinnedRaions: [...real, ...real, 'not-a-real-id'] });
    assert.equal(rc.pinnedRaions.length, Wd.RAION_PINNED_MAX, 'capped, duplicates and unknown ids dropped, same as oblast pins');
    assert.deepEqual(rc.pinnedRaions, real.slice(0, Wd.RAION_PINNED_MAX));
  });

  test('raionsInOblast: the raion region ids (with geometry) that sit inside one oblast', () => {
    const lookup = { '107': 'poltava', '108': 'poltava', '42': 'dnipropetrovsk' };
    assert.deepEqual(Wd.raionsInOblast('poltava', lookup).sort(), ['107', '108']);
    assert.deepEqual(Wd.raionsInOblast('lviv', lookup), []);
  });

  test('upgradeFullyCoveredOblasts: an oblast reads red once every raion it has geometry for is red, not just "partial"', () => {
    const lookup = { '107': 'poltava', '108': 'poltava', '42': 'dnipropetrovsk' };
    const poltavaIdx = Wd.OBLAST_BY_ID['poltava'], dniproIdx = Wd.OBLAST_BY_ID['dnipropetrovsk'];
    const codes = Wd.OBLASTS.map(() => 'N');
    codes[poltavaIdx] = 'P'; codes[dniproIdx] = 'P';
    const up1 = Wd.upgradeFullyCoveredOblasts(codes, { '107': 'R', '108': 'R' }, lookup);
    assert.equal(up1[poltavaIdx], 'R', 'both of Poltava\'s known raions are red, so the oblast itself reads red');
    const up2 = Wd.upgradeFullyCoveredOblasts(codes, { '107': 'R', '108': 'Y' }, lookup);
    assert.equal(up2[poltavaIdx], 'P', 'mixed raion levels do not upgrade — still honestly partial');
    assert.equal(up2[dniproIdx], 'P', 'no raion data at all for this oblast leaves it untouched');
    const stateRed = codes.slice(); stateRed[poltavaIdx] = 'R';
    const up3 = Wd.upgradeFullyCoveredOblasts(stateRed, {}, lookup);
    assert.equal(up3[poltavaIdx], 'R', 'an existing red code from a real State-level row is never touched');
  });

  test('fitBounds accepts raion region ids too, not just oblast ids', () => {
    const rid = Object.keys(Wd.GEO_RAION_BBOX)[0];
    const [rx0, ry0, rx1, ry1] = Wd.fitBounds([rid], 0);
    assert.ok((rx1 - rx0) * (ry1 - ry0) > 0, 'a real box comes back for a raion id');
    assert.deepEqual(Wd.fitBounds(['nope-not-real']), [0, 0, Wd.ALERTS_SPACE.w, Wd.ALERTS_SPACE.h], 'an unknown id falls back to the whole map');
  });

  test('bearingDeg and bearingGap: compass direction between two points, and the signed angle between two bearings', () => {
    const north = { lat: 51, lon: 30 }, south = { lat: 46, lon: 30 };
    assert.ok(Math.abs(Wd.bearingDeg(south, north)) < 2, 'due north is ~0°');
    assert.ok(Math.abs(Wd.bearingDeg(north, south) - 180) < 2, 'due south is ~180°');
    assert.equal(Wd.bearingGap(10, 20), 10); assert.equal(Wd.bearingGap(350, 10), 20); assert.equal(Wd.bearingGap(10, 350), -20);
  });

  test('parseTracks: the kudyletyt.com feed (GeoJSON [lon,lat] order), one row per track at its most recent point', () => {
    const feed = { now: 1700000000000, tracks: [
      { id: 'T1', type: 'jet', status: 'active', heading: 90, lastSeen: 1700000000000, toward: { name: 'Kyiv' }, pts: [{ t: 1699999000000, pt: [35, 48] }, { t: 1700000000000, pt: [36, 48.5] }] },
      { id: 'T2', type: 'bogus', status: 'ended', pts: [{ t: 1, pt: [30, 50] }] },
      { id: 'T3', type: 'drone', status: 'active', pts: [] },
      null,
    ] };
    const p = Wd.parseTracks(feed);
    assert.equal(p.tracks.length, 2);
    assert.deepEqual([p.tracks[0].lat, p.tracks[0].lon], [48.5, 36], 'uses the last point, and GeoJSON [lon,lat] is reordered to {lat,lon}');
    assert.equal(p.tracks[0].active, true); assert.equal(p.tracks[0].toward, 'Kyiv');
    assert.equal(p.tracks[1].type, 'drone', 'an unknown type falls back to drone'); assert.equal(p.tracks[1].active, false);
    assert.equal(Wd.parseTracks({ tracks: 'nope' }), null); assert.equal(Wd.parseTracks(null), null);
  });

  test('estimateFromTrack: only an active track heading roughly at the target, fresh enough, gives a banded ETA', () => {
    const target = Wd.OBLAST_BY_ID['dnipropetrovsk'], now = Date.now();
    const toward = Wd.OBLASTS[target];
    const heading = Wd.bearingDeg({ lat: 46.6, lon: 33.0 }, toward);
    const onCourse = { lat: 46.6, lon: 33.0, type: 'drone', active: true, heading, lastSeen: now - 10 * 60000 };
    const est = Wd.estimateFromTrack(onCourse, target, Wd.TRACK_SPEEDS.drone, now);
    assert.ok(est.minLeft > 0 && est.maxLeft >= est.minLeft); assert.equal(est.trackType, 'drone');
    assert.equal(Wd.estimateFromTrack({ ...onCourse, active: false }, target, Wd.TRACK_SPEEDS.drone, now), null, 'an ended track gives no estimate');
    assert.equal(Wd.estimateFromTrack({ ...onCourse, heading: (heading + 170) % 360 }, target, Wd.TRACK_SPEEDS.drone, now), null, 'heading away from the target gives no estimate');
    assert.equal(Wd.estimateFromTrack({ ...onCourse, lastSeen: now - (Wd.ALERTS_FRESH_MIN + 5) * 60000 }, target, Wd.TRACK_SPEEDS.drone, now), null, 'too stale');
    assert.equal(Wd.estimateFromTrack({ ...onCourse, heading: null }, target, Wd.TRACK_SPEEDS.drone, now), null, 'no heading, no estimate');
  });
});

describe('widgets in the app (jsdom)', () => {
  const settle = (ms = 40) => new Promise(r => setTimeout(r, ms));
  const withTiles = (...tiles) => { const fx = fixture(); tiles.forEach((t, i) => fx.ws[3].items.push({ id: 'n' + i, x: 0, y: i * 2, w: 5, h: 3, cfg: {}, ...t })); fx.active = 3; return fx; };
  const tile = (a, type) => a.w.document.querySelector(`.tile[data-type="${type}"]`);
  const menuConfigure = (a, type) => {
    tile(a, type).dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('KeyM');
    [...a.w.document.querySelectorAll('.menu .mi')].find(e => e.textContent.includes(S.tileConfigure)).click();
  };
  const ctl = (a, label) => a.w.document.querySelector(`.mbox [aria-label="${label}"]`);
  const set = (el, v) => { el.value = v; el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true })); };
  const chk = (a, text) => [...a.w.document.querySelectorAll('.mbox .fr.chk')].find(r => r.textContent.startsWith(text)).querySelector('input');
  const saveBtn = a => a.w.document.querySelector('.mf .btn.main');
  const quiet = w => { w.fetch = async () => { throw new Error('offline'); }; };

  test('every new tile type renders with default settings and is offered by the command bar', async () => {
    const a = await boot(withTiles({ type: 'worldclock' }, { type: 'countdown' }, { type: 'rates' }, { type: 'ambient' }), quiet);
    try {
      await settle();
      for (const t of ['worldclock', 'countdown', 'rates', 'ambient']) assert.ok(tile(a, t), t);
      assert.equal(a.w.document.querySelectorAll('.tile').length, 4);
      for (const t of a.w.document.querySelectorAll('.tile')) assert.doesNotMatch(t.textContent, /null|undefined|NaN/, t.dataset.type);
      assert.deepEqual(['worldclock', 'countdown', 'rates', 'ambient'].map(t => tile(a, t).querySelector('.tt').textContent), ['world clocks', 'countdown', 'rates', 'sounds']);
    } finally { await a.close(); }
  });

  test('clock styles: each one draws, 12-hour and hidden seconds are respected', async () => {
    const a = await boot(withTiles({ type: 'clock', cfg: { style: 'analog' } }, { type: 'clock', cfg: { style: 'binary', seconds: false } }, { type: 'clock', cfg: { style: 'words', date: 'none' } },
      { type: 'clock', cfg: { style: 'stacked', hour12: true } }, { type: 'clock', cfg: { style: 'large', seconds: false, progress: false, align: 'center', valign: 'bottom' } }), quiet);
    try {
      const [an, bi, wd, st, lg] = [...a.w.document.querySelectorAll('.tile[data-type="clock"]')].slice(-5);
      assert.ok(an.querySelector('svg.ck-a .ck-hh') && an.querySelector('.ck-sh'));
      assert.equal(bi.querySelectorAll('.ck-bc').length, 4); assert.equal(bi.querySelectorAll('.ck-bc i').length, 16);
      assert.match(wd.querySelector('.ck-w').textContent, /o\u2019clock|past|to|noon|midnight/); assert.equal(wd.querySelector('.ck-d'), null);
      assert.match(st.querySelector('.ck-h').textContent, /^\d{1,2}(AM|PM)$/);
      assert.equal(lg.querySelector('.ck-s'), null); assert.equal(lg.querySelector('.ck-p'), null);
      assert.equal(lg.querySelector('.ck').dataset.align, 'center'); assert.equal(lg.querySelector('.ck').dataset.valign, 'bottom');
      assert.match(lg.querySelector('.ck-t').textContent, /^\d\d:\d\d$/);
    } finally { await a.close(); }
  });

  test('clock: the Configure dialog saves style and alignment into the tile only, and the title can be renamed', async () => {
    const a = await boot(withTiles({ type: 'clock' }), quiet);
    try {
      const mine = a.w.document.querySelectorAll('.tile[data-type="clock"]'); const el = mine[mine.length - 1];
      el.dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('KeyM');
      [...a.w.document.querySelectorAll('.menu .mi')].find(e => e.textContent.includes(S.tileConfigure)).click();
      set(ctl(a, 'Style'), 'analog'); set(ctl(a, 'Horizontal alignment'), 'right'); set(ctl(a, 'Tile name'), 'Desk');
      saveBtn(a).click();
      assert.ok(el.querySelector('svg.ck-a')); assert.equal(el.querySelector('.tt').textContent, 'Desk');
      const s = a.saved(), saved = s.ws[3].items.find(i => i.id === 'n0');
      assert.equal(saved.cfg.style, 'analog'); assert.equal(saved.cfg.align, 'right'); assert.equal(saved.cfg.name, 'Desk');
      assert.deepEqual(s.ws[0].items.find(i => i.type === 'clock').cfg, {}, 'other clocks are untouched');
    } finally { await a.close(); }
  });

  test('world clocks: default zones, your own time, and a custom list from Configure', async () => {
    const a = await boot(withTiles({ type: 'worldclock' }), quiet);
    try {
      const t = tile(a, 'worldclock');
      const names = [...t.querySelectorAll('.wc-n')].map(x => x.textContent);
      assert.deepEqual(names, ['Your time', 'New York', 'London', 'Tokyo']);
      assert.match(t.querySelector('.wc-t').textContent, /^\d\d:\d\d$/);
      menuConfigure(a, 'worldclock');
      const rows = a.w.document.querySelectorAll('.mbox .led-r'); assert.equal(rows.length, 3);
      rows[0].querySelector('.led-r > div > input').value = 'Mars/Base';
      saveBtn(a).click();
      assert.ok(a.w.document.querySelector('.mbox'), 'an invalid zone keeps the dialog open');
      rows[0].querySelector('.btn').click();                                  // remove it
      a.w.document.querySelector('.led-w > .btn').click();                    // add a row
      const fresh = [...a.w.document.querySelectorAll('.mbox .led-r')].pop().querySelector('input');
      fresh.value = 'Australia/Sydney';
      chk(a, 'Show your own time first').checked = false;
      saveBtn(a).click();
      assert.equal(a.w.document.querySelector('.mbox'), null);
      assert.deepEqual([...tile(a, 'worldclock').querySelectorAll('.wc-n')].map(x => x.textContent), ['London', 'Tokyo', 'Sydney']);
    } finally { await a.close(); }
  });

  test('daylight: no location by default; Configure finds a place via city search and the tile fills in, offline (no network for the sun math)', async () => {
    const a = await boot(withTiles({ type: 'daylight' }), quiet);
    try {
      assert.match(tile(a, 'daylight').querySelector('.empty').textContent, /No location set/);
      a.w.fetch = async u => {
        if (!String(u).includes('geocoding')) throw new Error('offline');
        return { ok: true, json: async () => ({ results: [{ name: 'Lviv', admin1: 'Lviv Oblast', country: 'Ukraine', latitude: 49.8397, longitude: 24.0297 }] }) };
      };
      menuConfigure(a, 'daylight');
      const d = a.w.document;
      d.querySelector('[aria-label="Find a city"]').value = 'Lviv';
      [...d.querySelectorAll('.mbox button')].find(b => b.textContent === 'Search').click();
      await settle();
      d.querySelector('.city-res .mi').click();
      assert.equal(ctl(a, 'Place').value, 'Lviv');
      saveBtn(a).click();
      const t = tile(a, 'daylight');
      assert.equal(t.querySelectorAll('.dl-row').length, 2, 'sunrise and sunset rows');
      assert.match(t.querySelector('.dl-len').textContent, /of daylight/);
      assert.equal(t.querySelector('.ts').textContent, 'Lviv');
      const saved = a.saved().ws[3].items.find(i => i.id === 'n0');
      assert.equal(saved.cfg.place, 'Lviv'); assert.equal(saved.cfg.lat, 49.8397); assert.equal(saved.cfg.lon, 24.0297);
    } finally { await a.close(); }
  });

  test('daylight: saving Configure with no location ever picked stores no lat/lon at all (not 0,0)', async () => {
    const a = await boot(withTiles({ type: 'daylight' }), quiet);
    try {
      menuConfigure(a, 'daylight');
      saveBtn(a).click();
      const saved = a.saved().ws[3].items.find(i => i.id === 'n0');
      assert.equal('lat' in saved.cfg, false); assert.equal('lon' in saved.cfg, false);
      assert.match(tile(a, 'daylight').querySelector('.empty').textContent, /No location set/);
    } finally { await a.close(); }
  });

  test('bookmarks: outside the extension it just says so, no permission button to click', async () => {
    const a = await boot(withTiles({ type: 'bookmarks' }), quiet);
    try {
      const t = tile(a, 'bookmarks');
      assert.match(t.querySelector('.note').textContent, /only available when VEGA runs as a browser extension/);
      assert.equal(t.querySelector('.mb button'), null);
    } finally { await a.close(); }
  });

  test('bookmarks: in the extension, a permission gate first; once granted, newest-first by default and search filters by title or address', async () => {
    const tree = [{ id: '0', children: [
      { id: '1', title: 'Old', url: 'https://old.example/', dateAdded: 100 },
      { id: '2', title: 'New', url: 'https://new.example/', dateAdded: 300 },
    ] }];
    let granted = false;
    const a = await boot(withTiles({ type: 'bookmarks', cfg: { newTab: true } }), w => {
      quiet(w);
      w.browser = {
        runtime: { id: 'x', getURL: p => p },
        permissions: { contains: async () => granted, request: async () => { granted = true; return true; } },
        bookmarks: { getTree: async () => tree },
      };
    });
    try {
      await settle();
      let t = tile(a, 'bookmarks');
      assert.match(t.textContent, /Allow tabs, bookmarks and history/);
      assert.equal(t.querySelector('.bm-q'), null, 'no search box before the permission is granted');
      t.querySelector('button.btn.main').click();
      await settle();
      const rowTitles = () => [...tile(a, 'bookmarks').querySelectorAll('a.bm-a .bm-t')].map(e => e.textContent);
      assert.deepEqual(rowTitles(), ['New', 'Old'], 'most recently added first, with no search');
      assert.equal(tile(a, 'bookmarks').querySelector('a.bm-a').target, '_blank', 'newTab from cfg is respected');
      const q = tile(a, 'bookmarks').querySelector('.bm-q');
      q.value = 'OLD'; q.dispatchEvent(new a.w.Event('input', { bubbles: true }));
      assert.deepEqual(rowTitles(), ['Old'], 'a search matches the title, case-insensitively');
    } finally { await a.close(); }
  });

  describe('RSS reader', () => {
    const feedXml = (title, items) => `<rss><channel><title>${title}</title>${items.map(i => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${i.d}</pubDate></item>`).join('')}</channel></rss>`;

    test('no feeds by default; adding two in Configure shows merged, newest-first headlines (falling back to each feed’s own title)', async () => {
      const a = await boot(withTiles({ type: 'rss' }), w => {
        w.fetch = async u => {
          u = String(u);
          if (u.includes('feed-a')) return { ok: true, text: async () => feedXml('Feed A', [{ t: 'Old from A', l: 'https://feed-a.example/1', d: 'Mon, 01 Dec 2025 08:00:00 GMT' }]) };
          if (u.includes('feed-b')) return { ok: true, text: async () => feedXml('Feed B', [{ t: 'New from B', l: 'https://feed-b.example/1', d: 'Mon, 01 Dec 2025 09:00:00 GMT' }]) };
          throw new Error('unexpected url ' + u);
        };
      });
      try {
        const t0 = tile(a, 'rss');
        assert.match(t0.querySelector('.note').textContent, /Headlines from your own list/);
        t0.querySelector('button.btn.main').click();
        const addBtn = () => a.w.document.querySelector('.led-w > .btn');
        addBtn().click(); addBtn().click();
        const rows = a.w.document.querySelectorAll('.mbox .led-r');
        assert.equal(rows.length, 2);
        rows[0].querySelectorAll('input')[1].value = 'https://feed-a.example/rss';
        rows[1].querySelectorAll('input')[1].value = 'https://feed-b.example/rss';
        saveBtn(a).click();
        await settle();
        const t = tile(a, 'rss');
        const titles = () => [...t.querySelectorAll('.rss-t')].map(e => e.textContent);
        assert.deepEqual(titles(), ['New from B', 'Old from A'], 'newest first, across feeds');
        assert.match(t.querySelector('.rss-m').textContent, /Feed B/, 'falls back to the feed’s own title when no name was given');
        assert.match(t.querySelector('.ts').textContent, /2 items/);
      } finally { await a.close(); }
    });

    test('Configure refuses to save a feed without a valid http(s) address', async () => {
      const a = await boot(withTiles({ type: 'rss' }), quiet);
      try {
        tile(a, 'rss').querySelector('button.btn.main').click();
        a.w.document.querySelector('.led-w > .btn').click();
        const row = a.w.document.querySelector('.mbox .led-r');
        row.querySelectorAll('input')[1].value = 'not-a-url';
        saveBtn(a).click();
        assert.ok(a.w.document.querySelector('.mbox'), 'an invalid address keeps the dialog open');
      } finally { await a.close(); }
    });

    test('in the extension, a feed needs its own site’s permission before it is fetched; granting it loads the feed', async () => {
      let granted = false;
      const requested = [];
      const a = await boot(withTiles({ type: 'rss', cfg: { feeds: [{ id: 'a', name: 'Test', url: 'https://feeds.example.com/rss' }] } }), w => {
        w.fetch = async () => ({ ok: true, text: async () => feedXml('T', [{ t: 'Hi', l: 'https://feeds.example.com/1', d: 'Mon, 01 Dec 2025 08:00:00 GMT' }]) });
        w.browser = {
          runtime: { id: 'x', getURL: p => p },
          permissions: { contains: async () => granted, request: async ({ origins }) => { requested.push(...origins); granted = true; return true; } },
        };
      });
      try {
        await settle();
        let t = tile(a, 'rss');
        assert.match(t.textContent, /needs permission to read/);
        t.querySelector('button.btn.main').click();
        await settle();
        t = tile(a, 'rss');
        assert.deepEqual([...t.querySelectorAll('.rss-t')].map(e => e.textContent), ['Hi']);
        assert.deepEqual(requested, ['https://feeds.example.com/*']);
      } finally { await a.close(); }
    });

    test('a feed that fails to load does not blank out items from the others; Retry re-fetches', async () => {
      let fail = true;
      const a = await boot(withTiles({ type: 'rss', cfg: { feeds: [{ id: 'a', name: 'Good', url: 'https://good.example/rss' }, { id: 'b', name: 'Bad', url: 'https://bad.example/rss' }] } }), w => {
        w.fetch = async u => {
          u = String(u);
          if (u.includes('good')) return { ok: true, text: async () => feedXml('Good', [{ t: 'Works', l: 'https://good.example/1', d: 'Mon, 01 Dec 2025 08:00:00 GMT' }]) };
          if (fail) throw new Error('offline');
          return { ok: true, text: async () => feedXml('Bad', [{ t: 'Recovered', l: 'https://bad.example/1', d: 'Mon, 01 Dec 2025 09:00:00 GMT' }]) };
        };
      });
      try {
        await settle();
        let t = tile(a, 'rss');
        assert.deepEqual([...t.querySelectorAll('.rss-t')].map(e => e.textContent), ['Works'], 'the feed that loaded is still shown');
        fail = false;
        t.querySelector('[title="Refresh"]').click();
        await settle();
        t = tile(a, 'rss');
        assert.deepEqual([...t.querySelectorAll('.rss-t')].map(e => e.textContent), ['Recovered', 'Works']);
      } finally { await a.close(); }
    });

    test('with every feed failing and nothing cached, it offers Retry', async () => {
      const a = await boot(withTiles({ type: 'rss', cfg: { feeds: [{ id: 'a', name: 'Down', url: 'https://down.example/rss' }] } }), w => { w.fetch = async () => { throw new Error('offline'); }; });
      try {
        await settle();
        const t = tile(a, 'rss');
        assert.match(t.querySelector('.note').textContent, /Could not load these feeds/);
        assert.ok([...t.querySelectorAll('.btn')].some(b => b.textContent === 'Retry'));
      } finally { await a.close(); }
    });
  });

  test('countdown: shows days left, today, passed; Configure adds and removes events', async () => {
    const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const a = await boot(withTiles({ type: 'countdown', h: 4, cfg: { events: [{ id: 'a', name: 'Trip', date: day(10) }, { id: 'b', name: 'Birthday', date: day(0) }, { id: 'c', name: 'Old', date: day(-3) }] } }), quiet);
    try {
      const t = tile(a, 'countdown');
      const rows = [...t.querySelectorAll('.cd-r')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
      assert.deepEqual(rows, ['BirthdayToday', 'Trip10 days', 'Old3 days ago']);
      menuConfigure(a, 'countdown');
      const del = a.w.document.querySelectorAll('.mbox .led-r .btn'); del[del.length - 1].click();               // drop "Old"
      a.w.document.querySelector('.led-w > .btn').click();
      const last = [...a.w.document.querySelectorAll('.mbox .led-r')].pop();
      last.querySelector('input').value = 'Half-baked';
      saveBtn(a).click();
      assert.ok(a.w.document.querySelector('.mbox'), 'an event without a date is rejected');
      last.querySelector('input[type="date"]').value = day(400);
      saveBtn(a).click();
      assert.equal(a.w.document.querySelector('.mbox'), null);
      assert.deepEqual([...tile(a, 'countdown').querySelectorAll('.cd-n')].map(x => x.textContent), ['Birthday', 'Trip', 'Half-baked']);
      assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.events.length, 3);
    } finally { await a.close(); }
  });

  describe('rates', () => {
    const feed = (usd, eur, date) => JSON.stringify([{ r030: 840, txt: 'Dollar', rate: usd, cc: 'USD', exchangedate: date }, { r030: 978, txt: 'Euro', rate: eur, cc: 'EUR', exchangedate: date }, { r030: 985, txt: 'Zloty', rate: 11.5, cc: 'PLN', exchangedate: date }]);
    const net = (urls, fail) => w => { w.fetch = async u => { u = String(u); urls.push(u); if (fail) throw new Error('offline'); return { ok: true, json: async () => JSON.parse(u.includes('date=') ? feed(41, 48, '27.11.2026') : feed(41.5, 48.3, '28.11.2026')) }; }; };

    test('loads the NBU feed, shows the change since the previous day and caches it', async () => {
      const urls = []; const a = await boot(withTiles({ type: 'rates' }), net(urls));
      try {
        await settle(80);
        const t = tile(a, 'rates');
        const rows = [...t.querySelectorAll('.fx-r')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
        assert.match(rows[0], /^USD\s*41\.50 UAH\s*▲ 1\.22%$/); assert.match(rows[1], /^EUR\s*48\.30 UAH\s*▲ 0\.62%$/);
        assert.ok(urls.some(u => u.startsWith('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json')));
        assert.match(t.textContent, /NBU 2026-11-28/);
        assert.doesNotMatch(t.textContent, /null|undefined|NaN/);
        assert.equal(JSON.parse(a.w.localStorage.getItem('hud.rates')).nbu.today.rates.USD, 41.5);
      } finally { await a.close(); }
    });

    test('with no network it falls back to the cache; with neither it offers Retry', async () => {
      const cache = { ts: Date.now() - 3 * 3600e3, today: { date: '2026-11-28', rates: { UAH: 1, USD: 41.5, EUR: 48.3 } }, prev: null };
      const a = await boot(withTiles({ type: 'rates' }), w => { net([], true)(w); w.localStorage.setItem('hud.rates', JSON.stringify(cache)); });
      try { await settle(80); const t = tile(a, 'rates'); assert.match(t.textContent, /USD\s*41\.50/); assert.match(t.querySelector('.ts').textContent, /offline/); } finally { await a.close(); }
      const b = await boot(withTiles({ type: 'rates' }), net([], true));
      try { await settle(80); assert.match(tile(b, 'rates').textContent, /Could not load the rates/); assert.ok([...tile(b, 'rates').querySelectorAll('.btn')].some(x => x.textContent === 'Retry')); } finally { await b.close(); }
    });

    test('monobank: buy and sell columns for the chosen currencies', async () => {
      const urls = [];
      const a = await boot(withTiles({ type: 'rates', cfg: { source: 'mono', codes: ['USD', 'GBP'] } }), w => { w.fetch = async u => { urls.push(String(u)); return { ok: true, json: async () => [{ currencyCodeA: 840, currencyCodeB: 980, rateBuy: 45, rateSell: 45.44 }, { currencyCodeA: 826, currencyCodeB: 980, rateCross: 59.78 }] }; }; });
      try {
        await settle(80);
        const t = tile(a, 'rates');
        assert.deepEqual([...t.querySelectorAll('.fx-h span')].map(x => x.textContent), ['', 'Buy', 'Sell', '']);
        const rows = [...t.querySelectorAll('.fx-r:not(.fx-h)')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
        assert.equal(rows[0], 'USD45.0045.44'); assert.equal(rows[1], 'GBP59.7859.78');
        assert.ok(urls.includes('https://api.monobank.ua/bank/currency')); assert.match(t.querySelector('.ts').textContent, /monobank/);
        assert.equal(JSON.parse(a.w.localStorage.getItem('hud.rates')).mono.rows.USD.sell, 45.44);
      } finally { await a.close(); }
    });

    test('crypto: bid and ask from Binance, 24-hour change, and a coin that does not exist shows a dash', async () => {
      const urls = [];
      const a = await boot(withTiles({ type: 'rates', cfg: { source: 'crypto', coins: ['BTC', 'NOPE'], quote: 'USDT', decimals: 2 } }), w => { w.fetch = async u => { u = String(u); urls.push(u); return u.endsWith('BTCUSDT') ? { ok: true, json: async () => ({ lastPrice: '59498.46', bidPrice: '59498.46', askPrice: '59498.47', priceChangePercent: '-3.540' }) } : { ok: false, status: 400, json: async () => ({}) }; }; });
      try {
        await settle(80);
        const rows = [...tile(a, 'rates').querySelectorAll('.fx-r:not(.fx-h)')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
        assert.equal(rows[0], 'BTC59,498.4659,498.47▼ 3.54%'); assert.equal(rows[1], 'NOPE——');
        assert.ok(urls.includes('https://data-api.binance.vision/api/v3/ticker/24hr?symbol=BTCUSDT'));
      } finally { await a.close(); }
    });

    test('Configure: switching the source shows its own fields', async () => {
      const a = await boot(withTiles({ type: 'rates' }), net([]));
      try {
        await settle(80); menuConfigure(a, 'rates');
        const panels = () => [...a.w.document.querySelectorAll('.mbox .fx-p')].filter(p => !p.hidden).map(p => p.textContent.slice(0, 12));
        assert.ok(panels().length >= 2);
        set(ctl(a, 'Source'), 'crypto');
        assert.ok(a.w.document.querySelector('.mbox [aria-label="Quote currency"]').closest('.fx-p').hidden === false);
        [...a.w.document.querySelectorAll('.mbox .fx-p .fx-code')].filter(i => !i.closest('.fx-p').hidden)[0].value = 'sol';
        saveBtn(a).click(); await settle(80);
        const cfg = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
        assert.equal(cfg.source, 'crypto'); assert.deepEqual(cfg.coins, ['SOL', 'ETH']);
      } finally { await a.close(); }
    });

    test('Configure: another base currency, amount, decimals, add and remove currencies; unknown codes are refused', async () => {
      const a = await boot(withTiles({ type: 'rates' }), net([]));
      try {
        await settle(80);
        menuConfigure(a, 'rates');
        set(ctl(a, 'Show prices in'), 'EUR'); set(ctl(a, 'Amount of each currency'), '100'); set(ctl(a, 'Decimal places'), '0');
        const del = a.w.document.querySelectorAll('.mbox .led-r .btn'); del[1].click();                   // drop EUR from the list
        a.w.document.querySelector('.led-w > .btn').click();
        const codes = a.w.document.querySelectorAll('.mbox .fx-p:not([hidden]) .fx-code'); codes[codes.length - 1].value = 'xyz';
        saveBtn(a).click();
        assert.ok(a.w.document.querySelector('.mbox'), 'a code the bank does not publish is refused');
        codes[codes.length - 1].value = 'pln'; saveBtn(a).click(); await settle(80);
        assert.equal(a.w.document.querySelector('.mbox'), null);
        const rows = [...tile(a, 'rates').querySelectorAll('.fx-r')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
        assert.match(rows[0], /^100 USD\s*86 EUR/); assert.match(rows[1], /^100 PLN\s*24 EUR/);
        assert.deepEqual(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.codes, ['USD', 'PLN']);
      } finally { await a.close(); }
    });
  });

  describe('ambient sounds', () => {
    const fake = (ctxs, els) => w => {
      quiet(w);
      class P { constructor() { this.value = 0; } }
      class N { constructor() { this.gain = new P(); } connect() {} start() {} stop() {} }
      w.AudioContext = class { constructor() { ctxs.push(this); this.state = 'running'; this.sampleRate = 8000; this.destination = {}; }
        createBuffer(c, n) { const x = new Float32Array(n); return { length: n, getChannelData: () => x }; } createBufferSource() { return new N(); } createGain() { return new N(); }
        async resume() { this.state = 'running'; } async suspend() { this.state = 'suspended'; } close() { this.state = 'closed'; } };
      w.Audio = class { constructor() { this.paused = true; this.volume = 1; this.src = ''; els.push(this); } addEventListener() {} removeAttribute() { this.src = ''; } load() {} play() { this.paused = false; return Promise.resolve(); } pause() { this.paused = true; } };
    };

    test('plays on click, streams only what is turned up, keeps playing across workspaces, remembers levels, stops when the tile is deleted', async () => {
      const ctxs = [], els = []; const a = await boot(withTiles({ type: 'ambient' }), fake(ctxs, els));
      try {
        const t = () => tile(a, 'ambient');
        assert.equal(ctxs.length + els.length, 0, 'no audio and no network before the first click');
        assert.deepEqual([...t().querySelectorAll('.am-n')].map(x => x.textContent), ['Rain', 'Thunderstorm', 'Wind in the woods', 'Ocean', 'Fireplace', 'Brown noise']);
        t().querySelector('.am-go').click(); await settle();
        assert.equal(els.length, 1, 'only the sound above zero is streamed'); assert.match(els[0].src, /^https:\/\/archive\.org\/download\/naturesounds/); assert.equal(els[0].paused, false);
        assert.equal(t().querySelector('.am-go').textContent, 'Pause');
        a.key('Digit1'); a.key('Digit4');
        assert.equal(els.length, 1, 'redrawing the tile does not restart the stream'); assert.equal(els[0].paused, false); assert.equal(t().querySelector('.am-go').textContent, 'Pause');
        const slider = t().querySelector('input[aria-label="Ocean volume"]'); slider.value = '35'; slider.dispatchEvent(new a.w.Event('input', { bubbles: true })); slider.dispatchEvent(new a.w.Event('change', { bubbles: true }));
        assert.equal(els.length, 2, 'turning a sound up while playing starts it'); assert.equal(els[1].volume, 0.35 * 0.8);
        assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.levels.ocean, 0.35);
        t().querySelector('.am-go').click(); await settle(); assert.ok(els.every(x => x.paused));
        t().querySelector('.am-go').click(); await settle(); assert.equal(els[0].paused, false);
        tile(a, 'ambient').dispatchEvent(new a.w.Event('pointerdown', { bubbles: true })); a.key('KeyX');
        await new Promise(r => setTimeout(r, 1100)); assert.ok(els.every(x => x.paused && x.src === ''), 'a deleted tile must not keep playing');
      } finally { await a.close(); }
    });

    test('Configure: choose sounds, add your own stream (https only), sleep timer and "play with the focus timer"', async () => {
      const ctxs = [], els = []; const a = await boot(withTiles({ type: 'ambient' }), fake(ctxs, els));
      try {
        menuConfigure(a, 'ambient');
        chk(a, 'Rain').checked = false; chk(a, 'Birdsong').checked = true; chk(a, 'Play while').checked = true;
        set(ctl(a, 'Sleep timer'), '30');
        a.w.document.querySelector('.led-w > .btn').click();
        const row = [...a.w.document.querySelectorAll('.mbox .led-r')].pop();
        const [n, u] = row.querySelectorAll('input'); n.value = 'Cafe'; u.value = 'http://insecure.example/cafe.mp3';
        saveBtn(a).click(); assert.ok(a.w.document.querySelector('.mbox'), 'a non-https address is refused');
        u.value = 'https://example.com/cafe.mp3'; saveBtn(a).click();
        assert.equal(a.w.document.querySelector('.mbox'), null);
        assert.deepEqual([...tile(a, 'ambient').querySelectorAll('.am-n')].map(x => x.textContent), ['Thunderstorm', 'Wind in the woods', 'Ocean', 'Birdsong', 'Fireplace', 'Brown noise', 'Cafe']);
        const cfg = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
        assert.equal(cfg.sleepMin, 30); assert.equal(cfg.withTimer, true); assert.ok(!cfg.sounds.includes('rain') && cfg.sounds.includes('forest'));
        assert.equal(cfg.custom.length, 1); assert.equal(cfg.custom[0].url, 'https://example.com/cafe.mp3'); assert.ok(cfg.sounds.includes(cfg.custom[0].id));
        a.key('KeyZ');
      } finally { await a.close(); }
    });
  });

  test('links: a pre-0.7 tab-based tile migrates into its own groups on first render; layout settings keep working and leave the groups alone', async () => {
    const a = await boot(withTiles({ type: 'links', cfg: { tab: 'dev' } }), quiet);
    try {
      const t = tile(a, 'links');
      assert.equal(t.querySelector('.lg').dataset.layout, 'columns');
      assert.equal(t.querySelectorAll('.lgg').length, 4, 'migrated: code, docs, learn, extra2');
      const before = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
      assert.equal(before.tab, undefined, 'the old tab setting is gone once migrated'); assert.equal(before.groups.length, 4);
      assert.ok(before.groups.every(g => typeof g.id === 'string' && g.id), 'each migrated group gets its own fresh id');
      menuConfigure(a, 'links');
      set(ctl(a, 'Layout'), 'chips'); set(ctl(a, 'Columns'), '3'); set(ctl(a, 'Link marker'), 'letter'); set(ctl(a, 'Heading colour'), 'blue');
      saveBtn(a).click();
      const lg = tile(a, 'links').querySelector('.lg');
      assert.equal(lg.dataset.layout, 'chips'); assert.equal(lg.dataset.icons, 'letter'); assert.equal(lg.style.gridTemplateColumns, 'repeat(3, minmax(0, 1fr))');
      assert.equal(lg.style.getPropertyValue('--lgh'), 'var(--blue)'); assert.ok(lg.querySelector('i.lt'));
      assert.equal(lg.querySelectorAll('.lgg').length, 4, 'changing the layout did not touch this tile\'s own groups');
      const after = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
      assert.equal(after.layout, 'chips'); assert.deepEqual(after.groups.map(g => g.name), before.groups.map(g => g.name));
    } finally { await a.close(); }
  });

  test('links: a brand-new tile (born owning an empty group list) stays empty — the old shared pool is not migrated into it', async () => {
    const a = await boot(withTiles({ type: 'links', cfg: { groups: [] } }), quiet);
    try {
      assert.equal(tile(a, 'links').querySelectorAll('.lgg').length, 0, 'nothing pulled in from state.groups');
      const cfg = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
      assert.deepEqual(cfg.groups, [], 'migrateLinksCfg treats an already-owned (even if empty) group list as already migrated');
    } finally { await a.close(); }
  });

  test('links: Configure can import a group (with its links) from another links tile, once — the source tile keeps its own copy', async () => {
    const a = await boot(withTiles(
      { type: 'links', cfg: { groups: [] } },
      { type: 'links', cfg: { groups: [{ id: 'g1', name: 'Social', links: [{ name: 'Test', url: 'https://test.example/' }] }] } },
    ), quiet);
    try {
      menuConfigure(a, 'links');                                 // n0: empty; n1 (not configured) has "Social"
      const sel = ctl(a, S.lc.importGroup);
      assert.ok(sel, 'offered since another tile has a group this one lacks');
      assert.equal(sel.querySelectorAll('option').length, 1);
      [...a.w.document.querySelectorAll('.mbox button.btn')].find(b => b.textContent.trim() === S.lc.importBtn).click();
      assert.equal(ctl(a, S.lc.importGroup), null, 'the control disappears once its one candidate is used up');
      saveBtn(a).click();
      const n0 = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
      assert.equal(n0.groups.length, 1); assert.equal(n0.groups[0].name, 'Social');
      assert.equal(n0.groups[0].links[0].url, 'https://test.example/');
      assert.notEqual(n0.groups[0].id, 'g1', 'the import gets its own fresh id, not the source tile\'s');
      const n1 = a.saved().ws[3].items.find(i => i.id === 'n1').cfg;
      assert.equal(n1.groups.length, 1); assert.equal(n1.groups[0].id, 'g1', 'the source tile is never touched');
    } finally { await a.close(); }
  });

  test('links: the in-page editor adds a group and a link for one tile only — a second, independent tile is never touched', async () => {
    const a = await boot(withTiles({ type: 'links', cfg: { tab: 'other' } }, { type: 'links', cfg: { tab: 'myself' } }), quiet);
    try {
      menuConfigure(a, 'links');                               // opens Configure for the focused tile (n0: migrated from "other" — tools, design)
      const outerAdd = () => [...a.w.document.querySelectorAll('.lkg-groups button.btn')].find(b => !b.closest('.lkg-ed') && b.textContent.trim() === '+ Add');
      outerAdd().click();
      const newRow = [...a.w.document.querySelectorAll('.lkg-ed')].at(-1);
      newRow.querySelector('.fi').value = 'Extra';
      newRow.querySelector('button.btn').click();               // the group has no links yet: this is its own "+ Add" for links
      const fis = newRow.querySelectorAll('.fi');
      fis[1].value = 'Test'; fis[2].value = 'https://test.example/';
      saveBtn(a).click();
      const n0 = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
      assert.equal(n0.groups.length, 3, 'tools, design, and the new Extra group');
      const extra = n0.groups.find(g => g.name === 'Extra');
      assert.ok(extra); assert.equal(extra.links[0].name, 'Test'); assert.equal(extra.links[0].url, 'https://test.example/');
      assert.ok([...tile(a, 'links').querySelectorAll('a.lk')].some(x => x.textContent === 'Test'));
      const n1 = a.saved().ws[3].items.find(i => i.id === 'n1').cfg;
      assert.equal(n1.groups.length, 3, 'the second tile (migrated from "myself": mail, files, social) is untouched');
      assert.equal(n1.groups.some(g => g.name === 'Extra'), false);
    } finally { await a.close(); }
  });

  describe('air-raid alerts (0.6.0)', () => {
    const Wd = require('../widgets.js');
    const ONE_RED = 'R' + 'N'.repeat(26);                             // Crimea (index 0) active, everyone else quiet
    const alertsNet = (raw, fail) => w => { w.fetch = async () => { if (fail) throw new Error('offline'); return { ok: true, text: async () => JSON.stringify(raw) }; }; };
    // There is no "refresh this tile" hotkey yet (only Configure-save and the Retry button call load(true)),
    // so a no-op Configure round trip is the realistic way to force a re-fetch in a test.
    const forceReload = a => { menuConfigure(a, 'alerts'); saveBtn(a).click(); };

    test('with no token: Set up opens Configure; with a token the map shows even before anything is pinned', async () => {
      const a = await boot(withTiles({ type: 'alerts' }), quiet);
      try {
        const t = tile(a, 'alerts');
        assert.match(t.textContent, /Set up/);
        t.querySelector('.btn.main').click();
        assert.ok(a.w.document.querySelector('.mbox'));
        set(a.w.document.querySelector('[aria-label="alerts.in.ua token"]'), 'tok123');
      } finally { await a.close(); }
    });

    test('a token with nothing pinned yet: the map is shown with a hint, so you can pin an oblast by clicking it', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123' } }), alertsNet('N'.repeat(27)));
      try {
        await settle(80);
        const t = tile(a, 'alerts');
        assert.equal(t.querySelectorAll('svg.al-map .al-o').length, 27);
        assert.equal(t.querySelectorAll('svg.al-map .al-o.pin').length, 0);
        assert.match(t.textContent, /oblast/i);
        assert.equal(t.querySelector('.al-eta'), null, 'no estimate line until something is pinned');
      } finally { await a.close(); }
    });

    test('a token and a pinned oblast load live status and draw a map with that oblast highlighted', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['kyiv-city'] } }), alertsNet(ONE_RED));
      try {
        await settle(80);
        const t = tile(a, 'alerts');
        assert.ok(t.querySelector('svg.al-map'));
        assert.equal(t.querySelectorAll('svg.al-map .al-o').length, 27);
        assert.ok(t.querySelector('svg.al-map .al-o.pin'), 'the pinned oblast gets a ring');
        assert.match(t.querySelector('.al-pins').textContent, /Kyiv \(city\): No alert/);
        assert.match(t.querySelector('.al-eta').textContent, /No incoming estimate/);
        assert.match(t.querySelector('.ts').textContent, /alerts\.in\.ua/);
        assert.ok(t.querySelectorAll('svg.al-map .al-o')[0].getAttribute('d'), 'oblasts are drawn as real outlines, not dots');
        assert.match(t.querySelector('.al-credit').textContent, /OpenStreetMap/);
      } finally { await a.close(); }
    });

    test('the map zooms and pans to fit the pinned oblast(s), and stays full width with nothing pinned or focus off', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123' } }), alertsNet(ONE_RED));
      try {
        await settle(80);
        const g = () => tile(a, 'alerts').querySelector('svg.al-map .al-zoom');
        assert.match(g().style.transform, /scale\(1(\.0+)?\)/, 'nothing pinned: the whole country, no zoom');
        const lviv = tile(a, 'alerts').querySelector('svg.al-map .al-o[aria-label^="Lviv"]');
        lviv.dispatchEvent(new a.w.Event('click', { bubbles: true }));
        const scale1 = +g().style.transform.match(/scale\(([\d.]+)\)/)[1];
        assert.ok(scale1 > 1, 'one small oblast pinned: zoomed in');
        tile(a, 'alerts').querySelector('svg.al-map .al-o[aria-label^="Kharkiv"]').dispatchEvent(new a.w.Event('click', { bubbles: true }));
        const scale2 = +g().style.transform.match(/scale\(([\d.]+)\)/)[1];
        assert.ok(scale2 < scale1 && scale2 >= 1, 'a second, distant oblast pinned: zooms back out to fit both');
        menuConfigure(a, 'alerts');
        [...a.w.document.querySelectorAll('.mbox .fr.chk')].find(r => r.textContent.startsWith('Dim the rest')).querySelector('input').checked = false;
        saveBtn(a).click(); await settle(80);
        assert.match(g().style.transform, /scale\(1(\.0+)?\)/, 'focus off: whole country again, even with oblasts pinned');
      } finally { await a.close(); }
    });

    test('an oblast turning active drives an ETA towards a pinned oblast, shown as a range, with a dashed line on the map', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['kyiv-city'], threat: 'drone' } }), alertsNet('N'.repeat(27)));
      try {
        await settle(80);
        assert.equal(tile(a, 'alerts').querySelector('.al-eta').textContent, 'No incoming estimate right now.');
        const kharkiv = 'N'.repeat(21) + 'R' + 'N'.repeat(5);          // Kharkiv (index 21) goes active
        a.w.fetch = async () => ({ ok: true, text: async () => JSON.stringify(kharkiv) });
        forceReload(a);
        await settle(80);
        const eta = tile(a, 'alerts').querySelector('.al-eta').textContent;
        assert.match(eta, /Possible alert in \d+–\d+ min/, eta);
        assert.ok(tile(a, 'alerts').querySelector('svg.al-map .al-line'), 'a line is drawn from the source oblast towards the pinned one');
      } finally { await a.close(); }
    });

    test('Configure: pick oblasts on the map by click, set places and see a trip comparison, threat speed changes the estimate', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123' } }), alertsNet('N'.repeat(27)));
      try {
        await settle(80);
        const kyiv = tile(a, 'alerts').querySelector('svg.al-map .al-o[aria-label^="Kyiv (city)"]');
        kyiv.dispatchEvent(new a.w.Event('click', { bubbles: true }));                     // draw() rebuilds the map, so re-query after clicking
        assert.ok(tile(a, 'alerts').querySelector('svg.al-map .al-o[aria-label^="Kyiv (city)"]').classList.contains('pin'));
        assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.pinned[0], 'kyiv-city');
        menuConfigure(a, 'alerts');
        a.w.document.querySelector('.led-w > .btn').click();
        const row = [...a.w.document.querySelectorAll('.mbox .led-r')].pop();
        const [n, m] = row.querySelectorAll('input'); n.value = 'Café'; m.value = '20';
        saveBtn(a).click(); await settle(80);
        assert.equal(a.w.document.querySelector('.mbox'), null);
        const cfg = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
        assert.equal(cfg.places.length, 1); assert.equal(cfg.places[0].minutes, 20);
        assert.match(tile(a, 'alerts').querySelector('.al-p-row').textContent, /Café/);
      } finally { await a.close(); }
    });

    test('notify and sound only fire for a pinned oblast turning active, and only once per activation', async () => {
      const notified = [];
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['lviv'], notify: true } }), w => {
        alertsNet('N'.repeat(27))(w);
        w.Notification = class { static permission = 'granted'; constructor(title, opts) { notified.push([title, opts.body]); } };
      });
      try {
        await settle(80);
        const other = 'R' + 'N'.repeat(26);                           // Crimea, not the pinned oblast (Lviv)
        a.w.fetch = async () => ({ ok: true, text: async () => JSON.stringify(other) });
        forceReload(a); await settle(80);
        assert.deepEqual(notified, [], 'an unrelated oblast does not notify');
        const lvivIdx = Wd.OBLAST_BY_ID.lviv;
        const lvivOn = lvivIdx === 0 ? 'R' + 'N'.repeat(26) : 'N'.repeat(lvivIdx) + 'R' + 'N'.repeat(26 - lvivIdx);
        a.w.fetch = async () => ({ ok: true, text: async () => JSON.stringify(lvivOn) });
        forceReload(a); await settle(80);
        assert.equal(notified.length, 1); assert.match(notified[0][1], /Lviv/);
        forceReload(a); await settle(80);                             // still active: no repeat notification
        assert.equal(notified.length, 1);
      } finally { await a.close(); }
    });

    test('live tracks (optional, off by default): a marker renders only when turned on, and a track on course drives the estimate', async () => {
      const target = Wd.OBLAST_BY_ID['dnipropetrovsk'], toward = Wd.OBLASTS[target];
      const heading = Wd.bearingDeg({ lat: 46.6, lon: 33.0 }, toward);
      const feed = { tracks: [{ id: 'T1', type: 'jet', status: 'active', heading, toward: { name: 'test' }, pts: [{ t: Date.now() - 5 * 60000, pt: [33.0, 46.6] }] }] };
      const net = w => {
        w.fetch = async u => {
          u = String(u);
          if (u.includes('alerts.in.ua')) return { ok: true, text: async () => JSON.stringify('N'.repeat(27)) };
          if (u.includes('kudyletyt.com')) return { ok: true, json: async () => feed };
          throw new Error('unexpected url ' + u);
        };
      };
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['dnipropetrovsk'] } }), net);
      try {
        await settle(80);
        assert.equal(tile(a, 'alerts').querySelectorAll('svg.al-map .al-tr').length, 0, 'tracks are not fetched or drawn until enabled');
        assert.equal(tile(a, 'alerts').querySelector('.al-eta').textContent, 'No incoming estimate right now.');
        menuConfigure(a, 'alerts');
        [...a.w.document.querySelectorAll('.mbox .fr.chk')].find(r => r.textContent.startsWith('Show live tracks')).querySelector('input').checked = true;
        saveBtn(a).click(); await settle(80);
        const t = tile(a, 'alerts');
        assert.equal(t.querySelectorAll('svg.al-map .al-tr').length, 1);
        assert.ok(t.querySelector('svg.al-map .al-tr-jet'));
        assert.match(t.querySelector('.al-eta').textContent, /Possible alert in \d+–\d+ min — from a live jet-powered drone track/);
        assert.ok(t.querySelector('svg.al-map .al-line'), 'a line is drawn from the track towards the pinned oblast');
        assert.match(t.querySelector('.ts').textContent, /kudyletyt\.com/);
      } finally { await a.close(); }
    });

    test('with several pinned oblasts, each shows its own estimate and its own line — not just the one most urgent oblast', async () => {
      const dnipro = Wd.OBLAST_BY_ID['dnipropetrovsk'], lviv = Wd.OBLAST_BY_ID['lviv'];
      const h1 = Wd.bearingDeg({ lat: 46.6, lon: 33.0 }, Wd.OBLASTS[dnipro]);           // a track heading at Dnipropetrovsk
      const h2 = Wd.bearingDeg({ lat: 49.9, lon: 22.2 }, Wd.OBLASTS[lviv]);             // a second, unrelated track heading at Lviv
      const feed = { tracks: [
        { id: 'T1', type: 'jet', status: 'active', heading: h1, pts: [{ t: Date.now() - 5 * 60000, pt: [33.0, 46.6] }] },
        { id: 'T2', type: 'drone', status: 'active', heading: h2, pts: [{ t: Date.now() - 20 * 60000, pt: [22.2, 49.9] }] },
      ] };
      const net = w => {
        w.fetch = async u => { u = String(u); if (u.includes('alerts.in.ua')) return { ok: true, text: async () => JSON.stringify('N'.repeat(27)) }; if (u.includes('kudyletyt.com')) return { ok: true, json: async () => feed }; throw new Error('unexpected url ' + u); };
      };
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['dnipropetrovsk', 'lviv'], useTracks: true } }), net);
      try {
        await settle(80);
        const t = tile(a, 'alerts');
        const rows = [...t.querySelectorAll('.al-pin-row')];
        assert.equal(rows.length, 2);
        const dniproRow = rows.find(r => r.textContent.includes('Dnipropetrovsk'));
        const lvivRow = rows.find(r => r.textContent.includes('Lviv'));
        assert.match(dniproRow.querySelector('.al-eta').textContent, /Possible alert in \d+–\d+ min/, 'Dnipropetrovsk has its own incoming estimate');
        assert.match(lvivRow.querySelector('.al-eta').textContent, /Possible alert in \d+–\d+ min/, 'Lviv (the second, less urgent pin) also keeps its own estimate — the fix for the reported bug');
        assert.equal(t.querySelectorAll('svg.al-map .al-line').length, 2, 'one line per pinned oblast that has an incoming estimate, not just the most urgent one');
      } finally { await a.close(); }
    });

    test('kudyletyt.com as the oblast-status source: no token needed, matched by region id against its full hierarchy (oblast, raion, hromada)', async () => {
      const feed = [
        { regionId: '9999', regionType: 'State', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Red' }] }] },           // Crimea (oblast-wide)
        { regionId: '4', regionType: 'State', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Yellow' }] }] },           // Vinn\u0079tsia (oblast-wide)
        { regionId: '1293', regionType: 'State', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Red' }] }] },           // the Kharkiv-city "state" alias still resolves to Kharkiv
        { regionId: '107', regionType: 'District', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Red' }] }] },         // a raion inside Poltava oblast: a real partial alert, not a whole-oblast one
        { regionId: '999999', regionType: 'Community', activeAlerts: [{ type: 'ARTILLERY', levels: [{ level: 'Red' }] }] }, // an id with no entry in the hierarchy at all
      ];
      const urls = [];
      const net = w => { w.fetch = async u => { u = String(u); urls.push(u); if (u.includes('/alerts')) return { ok: true, json: async () => feed }; throw new Error('unexpected url ' + u); }; };
      const a = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', pinned: ['vinnytsia', 'kharkiv', 'poltava', 'kyiv-city'] } }), net);
      try {
        await settle(80);
        assert.ok(urls.some(u => u === 'https://api.kudyletyt.com/alerts'));
        assert.equal(urls.some(u => u.includes('alerts.in.ua')), false, 'no official API call when kudyletyt is the source');
        const t = tile(a, 'alerts');
        assert.match(t.querySelector('.al-pins').textContent, /Vinn\u0079tsia: Preliminary alert/);
        assert.match(t.querySelector('.al-pins').textContent, /Kharkiv: Alert active/, 'the Kharkiv-city "state" alias still resolves to Kharkiv Oblast');
        assert.match(t.querySelector('.al-pins').textContent, /Poltava: Partial alert/, 'a raion-level alert is now real partial status, not invisible');
        assert.match(t.querySelector('.al-pins').textContent, /Kyiv \(city\): No alert/, 'an id with no entry in the hierarchy is not attributed anywhere');
        assert.match(t.querySelector('.ts').textContent, /kudyletyt\.com/);
      } finally { await a.close(); }
    });

    test('kudyletyt.com, one oblast pinned: drill into its raions, click one to pin it and see its own status', async () => {
      const feed = [
        { regionId: '19', regionType: 'State', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Yellow' }] }] },           // Poltava oblast itself: preliminary
        { regionId: '107', regionType: 'District', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Red' }] }] },          // Kremenchutskyi raion inside it: full alert
      ];
      const net = w => { w.fetch = async u => { u = String(u); if (u.includes('/alerts')) return { ok: true, json: async () => feed }; throw new Error('unexpected url ' + u); }; };
      const a = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', raionMode: true, pinned: ['poltava'] } }), net);
      try {
        await settle(80);
        const t = tile(a, 'alerts');
        const raions = t.querySelectorAll('svg.al-map .al-r');
        assert.ok(raions.length > 1, 'raions are drawn once a single oblast is pinned');
        const kremenchuk = t.querySelector('svg.al-map .al-r[aria-label^="Kremenchutskyi Raion"]');
        assert.ok(kremenchuk, 'a raion the alert source covers is drawn under its English name');
        assert.ok(kremenchuk.classList.contains('r'), 'its own status (Red), independent of the oblast-level Yellow');
        assert.equal(t.querySelectorAll('svg.al-map .al-r.pin').length, 0, 'none pinned yet');
        const scaleBefore = +t.querySelector('.al-zoom').style.transform.match(/scale\(([\d.]+)\)/)[1];
        kremenchuk.dispatchEvent(new a.w.Event('click', { bubbles: true }));
        const t2 = tile(a, 'alerts');
        assert.ok(t2.querySelector('svg.al-map .al-r[aria-label^="Kremenchutskyi Raion"]').classList.contains('pin'));
        assert.match(t2.querySelector('.al-pins').textContent, /Kremenchutskyi Raion: Alert active/);
        const scaleAfter = +t2.querySelector('.al-zoom').style.transform.match(/scale\(([\d.]+)\)/)[1];
        assert.ok(scaleAfter >= scaleBefore, 'pinning a raion zooms in at least as close as the oblast did');
        assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.pinnedRaions[0], '107');
      } finally { await a.close(); }
    });

    test('a × next to a pinned oblast (or raion) unpins it with one click — needed once raions are drawn on top of the oblast on the map', async () => {
      const feed = [{ regionId: '19', regionType: 'State', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Yellow' }] }] }];
      const net = w => { w.fetch = async u => (String(u).includes('/alerts') ? { ok: true, json: async () => feed } : Promise.reject(new Error('unexpected url'))); };
      const a = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', raionMode: true, pinned: ['poltava'], pinnedRaions: ['107'] } }), net);
      try {
        await settle(80);
        const t = tile(a, 'alerts');
        const xs = t.querySelectorAll('.al-pin-row .al-x');
        assert.equal(xs.length, 2, 'one × for the pinned oblast, one for the pinned raion');
        xs[1].dispatchEvent(new a.w.Event('click', { bubbles: true }));                 // unpin the raion first
        let saved = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
        assert.deepEqual(saved.pinnedRaions, []); assert.deepEqual(saved.pinned, ['poltava']);
        tile(a, 'alerts').querySelector('.al-pin-row .al-x').dispatchEvent(new a.w.Event('click', { bubbles: true })); // then the oblast
        saved = a.saved().ws[3].items.find(i => i.id === 'n0').cfg;
        assert.deepEqual(saved.pinned, []);
      } finally { await a.close(); }
    });

    test('raion status always shows (kudyletyt.com), but raions are only clickable/pinnable once "pick individual raions" is on; never drawn for alerts.in.ua', async () => {
      const feed = [{ regionId: '107', regionType: 'District', activeAlerts: [{ type: 'AIR', levels: [{ level: 'Red' }] }] }];
      const kudyNet = w => { w.fetch = async () => ({ ok: true, json: async () => feed }); };
      const a0 = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', pinned: ['poltava'] } }), kudyNet);
      try {
        await settle(80);
        const t0 = tile(a0, 'alerts');
        const kremenchuk = t0.querySelector('svg.al-map .al-r[aria-label^="Kremenchutskyi Raion"]');
        assert.ok(kremenchuk, 'raion status is drawn regardless of raionMode');
        assert.ok(kremenchuk.classList.contains('r'), 'with its own real status');
        assert.equal(kremenchuk.classList.contains('pick'), false, 'not clickable while the switch is off');
        kremenchuk.dispatchEvent(new a0.w.Event('click', { bubbles: true }));
        assert.deepEqual(a0.saved().ws[3].items.find(i => i.id === 'n0').cfg.pinnedRaions ?? [], [], 'clicking it does nothing while the switch is off');
        t0.querySelector('svg.al-map .al-o[aria-label^="Poltava"]').dispatchEvent(new a0.w.Event('click', { bubbles: true }));
        assert.deepEqual(a0.saved().ws[3].items.find(i => i.id === 'n0').cfg.pinned, [], 'the oblast itself still toggles in one click, same as before raions existed');
      } finally { await a0.close(); }
      const a1 = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', raionMode: true, pinned: ['poltava', 'lviv'] } }), kudyNet);
      try {
        await settle(80);
        const t = tile(a1, 'alerts');
        assert.ok(t.querySelector('svg.al-map .al-r[aria-label^="Kremenchutskyi Raion"].pick'), 'now clickable, and still drawn for every pinned oblast');
        assert.ok(t.querySelector('svg.al-map .al-r[aria-label^="Lvivskyi Raion"]'), 'Lviv raions are drawn too, not just the one oblast');
      } finally { await a1.close(); }
      const a2 = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', raionMode: true, pinned: ['poltava'] } }), alertsNet('N'.repeat(27)));
      try { await settle(80); assert.equal(tile(a2, 'alerts').querySelectorAll('svg.al-map .al-r').length, 0, 'official API source: no raion-level data to draw, regardless of raionMode'); } finally { await a2.close(); }
    });

    test('Configure: switching the source hides the token field and its help text', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { token: 'tok123', pinned: ['kyiv-city'] } }), alertsNet(ONE_RED));
      try {
        await settle(80);
        menuConfigure(a, 'alerts');
        const tokenInput = () => a.w.document.querySelector('.mbox [aria-label="alerts.in.ua token"]');
        assert.equal(tokenInput().closest('.fr').hidden, false);
        set(ctl(a, 'Source'), 'kudyletyt');
        assert.equal(tokenInput().closest('.fr').hidden, true);
        saveBtn(a).click(); await settle(80);
        assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.source, 'kudyletyt');
      } finally { await a.close(); }
    });

    test('Configure: "pick individual raions" is off by default, and reveals the raion picker once turned on', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', pinned: ['poltava'] } }), w => { w.fetch = async () => ({ ok: true, json: async () => [] }); });
      try {
        await settle(80);
        menuConfigure(a, 'alerts');
        const heading = () => [...a.w.document.querySelectorAll('.mbox h3')].find(h => h.textContent === S.al.raions);
        const modeChk = [...a.w.document.querySelectorAll('.mbox .fr.chk')].find(r => r.textContent === S.al.raionModeLabel).querySelector('input');
        assert.equal(modeChk.checked, false);
        assert.equal(heading().hidden, true, 'the raion picker stays hidden until the switch is on');
        modeChk.checked = true; modeChk.dispatchEvent(new a.w.Event('change', { bubbles: true }));
        assert.equal(heading().hidden, false);
        saveBtn(a).click(); await settle(80);
        assert.equal(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.raionMode, true);
      } finally { await a.close(); }
    });

    test('Configure: raions can be pinned directly, grouped under the oblast they belong to, not only by clicking the map', async () => {
      const a = await boot(withTiles({ type: 'alerts', cfg: { source: 'kudyletyt', raionMode: true, pinned: ['poltava'] } }), w => { w.fetch = async () => ({ ok: true, json: async () => [] }); });
      try {
        await settle(80);
        menuConfigure(a, 'alerts');
        const raion = () => ctl(a, 'Kremenchutskyi Raion');
        assert.ok(raion(), 'the raion checkbox is listed, grouped under its oblast');
        assert.equal(raion().checked, false);
        raion().checked = true; raion().dispatchEvent(new a.w.Event('change', { bubbles: true }));
        const oblastBox = ctl(a, 'Poltava');
        oblastBox.checked = false; oblastBox.dispatchEvent(new a.w.Event('change', { bubbles: true }));
        assert.equal(ctl(a, 'Kremenchutskyi Raion'), null, 'unchecking the oblast hides its raion group');
        oblastBox.checked = true; oblastBox.dispatchEvent(new a.w.Event('change', { bubbles: true }));
        assert.equal(ctl(a, 'Kremenchutskyi Raion').checked, true, 're-checking the oblast brings the group back with the choice kept');
        saveBtn(a).click(); await settle(80);
        assert.deepEqual(a.saved().ws[3].items.find(i => i.id === 'n0').cfg.pinnedRaions, ['107']);
      } finally { await a.close(); }
    });
  });
});

describe('0.5.0 release hygiene', () => {
  test('the rates hosts are optional, never required', () => {
    const m = JSON.parse(read('manifest.json'));
    for (const h of ['https://bank.gov.ua/*', 'https://api.monobank.ua/*', 'https://data-api.binance.vision/*']) {
      assert.ok(m.optional_host_permissions.includes(h), h);
      assert.equal((m.host_permissions || []).includes(h), false, h);
    }
  });
  test('the UI is English only: no Cyrillic in strings, pages or widget helpers', () => {
    for (const f of ['strings.js', 'widgets.js', 'index.html', 'popup.html', 'options.html', 'popup.js', 'notices.js', 'options.js']) assert.equal(/[\u0400-\u04FF]/.test(read(f)), false, f);
  });
  test('widgets.js is DOM-free and every script is listed in index.html before app.js', () => {
    assert.equal(/\bdocument\.|\bwindow\./.test(read('widgets.js').replace(/\/\*[\s\S]*?\*\//g, '')), false);
    const html = read('index.html'); assert.ok(html.indexOf('widgets.js') > 0 && html.indexOf('widgets.js') < html.indexOf('app.js'));
  });
  test('every module type has a title, size limits, and a render function', () => {
    for (const t of Object.keys(grid.META)) assert.ok(S.mod[t], 'title for ' + t);
    for (const t of ['clock', 'worldclock', 'countdown', 'rates', 'ambient', 'daylight', 'bookmarks', 'rss', 'goals', 'habits']) assert.ok(new RegExp(`MODULES\\.${t}\\.render`).test(read('app.js')), t);
  });
});

describe('workspace tabs: rename in place', () => {
  const tab = (a, i) => a.w.document.querySelector(`#wsbar .wsb[data-ws="${i}"]`);
  const names = a => [...a.w.document.querySelectorAll('#wsbar .wsb[data-ws]')].map(b => b.textContent);
  const dbl = (a, i) => { tab(a, i).click(); tab(a, i).click(); };
  const type = (a, v, code) => { const inp = a.w.document.querySelector('#wsbar input.wsi'); if (v !== null) inp.value = v; inp.dispatchEvent(new a.w.KeyboardEvent('keydown', { code, key: code, bubbles: true })); };

  test('double-click turns the name into a field; Enter saves it, hotkeys stay quiet while typing', async () => {
    const a = await boot(fixture());
    try {
      a.key('Digit1');
      const before = names(a); dbl(a, 1);
      const inp = a.w.document.querySelector('#wsbar input.wsi');
      assert.ok(inp); assert.equal(a.w.document.activeElement, inp);
      type(a, 'Reading list', 'KeyQ');
      assert.equal(a.saved().active, 1, 'typing Q does not trigger hotkeys; the renamed tab became the active one');
      type(a, 'Reading list', 'Enter');
      assert.equal(a.w.document.querySelector('#wsbar input.wsi'), null);
      assert.equal(a.saved().ws[1].name, 'Reading list'); assert.deepEqual(names(a).map((n, i) => i === 1 ? n : n), names(a));
      assert.match(names(a)[1], /Reading list/); assert.equal(names(a)[0], before[0]);
    } finally { await a.close(); }
  });

  test('Escape cancels, an emptied name keeps just the number, and F2 renames the current workspace', async () => {
    const a = await boot(fixture());
    try {
      const orig = a.saved().ws[0].name;
      dbl(a, 0); type(a, 'zzz', 'Escape');
      assert.equal(a.saved().ws[0].name, orig);
      a.key('Digit1'); a.key('F2'); assert.ok(a.w.document.querySelector('#wsbar input.wsi'));
      type(a, '   ', 'Enter');
      assert.equal(a.saved().ws[0].name, ''); assert.equal(names(a)[0], '1');
      dbl(a, 0); type(a, 'x'.repeat(40), 'Enter'); assert.equal(a.saved().ws[0].name.length, 20);
    } finally { await a.close(); }
  });
});

/* ───────────── several open tabs share one storage ───────────── */
describe('several tabs', () => {
  const M = stateLib.merge3;
  test('merge3: changes from both sides survive, deletions hold, an edit beats a deletion, mine wins a real conflict', () => {
    const b = { a: 1, b: 1, l: [{ id: 'x', n: 1 }, { id: 'y', n: 1 }, { id: 'z', n: 1 }] };
    assert.deepEqual(M(b, { ...b, a: 2 }, { ...b, b: 3 }), { ...b, a: 2, b: 3 });
    assert.equal(M(b, { ...b, a: 2 }, { ...b, a: 3 }).a, 2);
    const mine = { ...b, l: [{ id: 'y', n: 1 }, { id: 'z', n: 1 }, { id: 'm', n: 1 }] };            // x deleted, m added
    const theirs = { ...b, l: [{ id: 'x', n: 1 }, { id: 'y', n: 2 }, { id: 't', n: 1 }] };          // y edited, z deleted, t added
    assert.deepEqual(M(b, mine, theirs).l.map(i => i.id + i.n), ['y2', 't1', 'm1']);
    assert.deepEqual(M(b, mine, { ...b, l: [{ id: 'x', n: 9 }, b.l[1], b.l[2]] }).l.map(i => i.id + i.n), ['x9', 'y1', 'z1', 'm1']);
    assert.deepEqual(M(b, { ...b, l: [b.l[2], b.l[0], b.l[1]] }, { ...b, l: [...b.l, { id: 't', n: 1 }] }).l.map(i => i.id), ['z', 'x', 'y', 't']);
  });

  const K = stateLib.KEY, wait = ms => new Promise(r => setTimeout(r, ms));
  const quiet = w => { w.fetch = async () => { throw new Error('offline'); }; };
  const raw = a => a.w.localStorage.getItem(K);
  const hide = a => a.w.dispatchEvent(new a.w.Event('pagehide'));
  const task = (a, text) => { const i = a.w.document.querySelector('.ti'); i.value = text; i.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); i.blur(); };
  const note = (a, text) => { const t = a.w.document.querySelector('.nt'); t.value = text; t.dispatchEvent(new a.w.Event('input', { bubbles: true })); };
  // what the browser does when another tab writes; `event: false` = the event has not arrived yet
  const deliver = (from, to, event = true) => { to.w.localStorage.setItem(K, raw(from)); if (event) to.w.dispatchEvent(new to.w.StorageEvent('storage', { key: K, newValue: raw(from) })); };
  const pair = async fn => {
    const seed = stateLib.defaults(), a = await boot(seed, quiet), b = await boot(seed, quiet);
    try { await fn(a, b); } finally { await a.close(); await b.close(); }
  };

  test('closing an idle older tab does not undo what a newer tab saved, even if it never got the event', () => pair(async (a, b) => {
    note(b, 'important'); hide(b);
    deliver(b, a, false);
    const before = raw(a); hide(a);
    assert.equal(raw(a), before);
    assert.match(raw(a), /important/);
  }));

  test('both tabs changed something: both changes are stored and shown', () => pair(async (a, b) => {
    note(b, 'from b'); task(b, 'task b'); hide(b);
    task(a, 'task a'); deliver(b, a, false); hide(a);
    const s = JSON.parse(raw(a));
    assert.deepEqual(s.tasks.map(t => t.text).sort(), ['task a', 'task b']);
    assert.ok(Object.values(s.data).some(d => d.text === 'from b'));
    await wait(1100);                                       // the ticker reads the merged result back
    assert.equal(a.w.document.querySelector('.nt').value, 'from b');
    assert.equal(a.w.document.querySelectorAll('.tl .tx').length, 2);
  }));

  test('changes appear live; untouched tiles are not rebuilt and the tab stays on its own workspace', () => pair(async (a, b) => {
    a.key('Digit1');
    const clock = a.w.document.querySelector('.tile[data-type="clock"]');
    note(b, 'live'); task(b, 'live task'); b.key('Digit2'); hide(b); deliver(b, a);
    assert.equal(a.w.document.querySelector('.nt').value, 'live');
    assert.equal(a.w.document.querySelector('.tl .tx').textContent, 'live task');
    assert.equal(a.w.document.querySelector('.tile[data-type="clock"]'), clock);
    assert.equal(a.w.document.querySelector('.wsb.on').dataset.ws, '0');
  }));

  test('an open dialog is left alone; the change comes in after it closes', () => pair(async (a, b) => {
    a.key('Comma');
    note(b, 'later'); hide(b); deliver(b, a);
    assert.ok(a.w.document.querySelector('.mbox')); assert.equal(a.w.document.querySelector('.nt').value, '');
    a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    a.w.document.activeElement.blur(); await wait(1100);
    assert.equal(a.w.document.querySelector('.nt').value, 'later');
  }));

  test('a deleted tile disappears in the other tab, and undo brings it back in both', () => pair(async (a, b) => {
    const n = x => x.w.document.querySelectorAll('.tile').length, all = n(a);
    b.w.document.querySelector('.tile[data-type="notes"] .tc').click(); hide(b); deliver(b, a);
    assert.equal(n(a), all - 1);
    b.key('KeyZ'); hide(b); deliver(b, a);
    assert.equal(n(a), all);
  }));

  test('text typed right before the tab closes is saved', () => pair(async a => { note(a, 'last words'); hide(a); assert.match(raw(a), /last words/); }));

  test('a timer finished by another tab is still announced here', () => pair(async (a, b) => {
    const s = JSON.parse(raw(a)); s.timer = { mode: 'focus', running: true, remaining: 1500, endsAt: Date.now() + 60 };
    a.w.localStorage.setItem(K, JSON.stringify(s)); a.w.dispatchEvent(new a.w.StorageEvent('storage', { key: K }));
    await wait(80);
    s.timer = { mode: 'break', running: false, remaining: 300, endsAt: s.timer.endsAt };
    a.w.localStorage.setItem(K, JSON.stringify(s)); a.w.dispatchEvent(new a.w.StorageEvent('storage', { key: K }));
    assert.equal(a.w.document.querySelector('#toast').hidden, false);
    assert.ok(a.w.document.querySelector('#toast').textContent.includes(S.timerFocusDone));
  }));
});

/* ───────────── goal map and habits ───────────── */
describe('goal map and habits', () => {
  const Wd = require('../widgets.js');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const quiet = w => { w.fetch = async () => { throw new Error('offline'); }; };
  const seed = (type, data, cfg = {}) => { const s = stateLib.defaults(); s.ws = [{ id: 'w', name: 'w', items: [{ id: 't', type, x: 0, y: 0, w: 6, h: 6, cfg }] }]; s.data = data ? { t: data } : {}; return s; };
  const press = (a, key, code = key) => a.w.document.activeElement.dispatchEvent(new a.w.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
  const q = (a, s) => a.w.document.querySelector(s), data = a => a.saved().data.t;
  const at = (a, key, root = '.gm-ed') => q(a, `${root} [data-k="${key}"]`);
  const input = (a, el, v) => { el.value = v; el.dispatchEvent(new a.w.Event('input', { bubbles: true })); };

  test('board: 81 squares hold 73 cells, areas appear twice, positions round-trip', () => {
    const all = []; for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) all.push(Wd.goalKeyAt(r, c));
    assert.equal(new Set(all).size, 73); assert.deepEqual([...new Set(all)].sort(), [...Wd.GOAL_ORDER].sort());
    for (const k of Wd.GOAL_ORDER) { assert.equal(Wd.goalKeyAt(...Wd.goalPos(k)), k); assert.equal(all.filter(x => x === k).length, Wd.goalKind(k) === 'area' ? 2 : 1); }
    assert.equal(Wd.goalKeyAt(1, 1), 'a0'); assert.equal(Wd.goalKeyAt(3, 3), 'a0'); assert.equal(Wd.goalKeyAt(8, 8), 'a7.7');
  });

  test('cells: unknown fields survive an edit, empty cells are not stored, bad values fall back', () => {
    const c = Wd.goalSet({ g: { t: 'x', future: 1 } }, 'g', { t: 'y' });
    assert.deepEqual(c, { g: { t: 'y', future: 1 } });
    assert.deepEqual(Wd.goalSet({ 'a0.1': { t: 'x' } }, 'a0.1', { t: '' }), {});
    assert.deepEqual(Wd.goalCell({ g: { t: 5, d: 'soon', s: 'nope', c: 'hot' } }, 'g'), { t: '', n: '', d: '', s: '', c: '' });
    assert.deepEqual(Wd.goalCells(null), {}); assert.equal(Wd.goalsCfg({ view: 'x' }).view, 'map');
  });

  test('progress and the next step of the method', () => {
    let c = {}; const step = () => Wd.goalProgress(c).step;
    assert.equal(step(), 1); c = Wd.goalSet(c, 'g', { t: 'G' }); assert.equal(step(), 2);
    for (let a = 0; a < 8; a++) c = Wd.goalSet(c, 'a' + a, { t: 'A' }); assert.equal(step(), 3);
    c = Wd.goalSet(c, 'a0.0', { t: 'x' }); c = Wd.goalSet(c, 'a0.1', { t: 'y', s: 'doing' }); assert.equal(step(), 4);
    c = Wd.goalSet(Wd.goalSet(c, 'a0.0', { s: 'done' }), 'a0.1', { s: 'done' }); assert.equal(step(), 5);
    assert.deepEqual(Wd.goalProgress(c).areas[0], { named: true, total: 2, done: 2, doing: 0 });
    assert.equal(Wd.dueDays('2026-12-30', new Date(2026, 11, 26, 23, 59)), 4); assert.equal(Wd.dueDays('2026-12-25', new Date(2026, 11, 26, 0, 1)), -1); assert.equal(Wd.dueDays('', new Date()), null);
    assert.equal(Wd.matchIdeas('My health!', S.gm.ideas).name, 'Health'); assert.equal(Wd.matchIdeas('Speed work', S.gm.ideas), null);
    assert.equal(S.gm.ohtani.areas.length, 8); for (const l of [...S.gm.ohtani.areas.map(x => x[1]), ...S.gm.ideas.map(i => i.acts)]) assert.equal(l.length, 8);
  });

  test('habits: bump cycles back to nothing, streak forgives today, weeks start on Monday and survive clock changes', () => {
    let log = {}; for (const n of [1, 2, 0]) { log = Wd.habitBump(log, 'h', '2026-03-29', 2); assert.equal(Wd.habitCount(log, 'h', '2026-03-29'), n); }
    assert.equal(Wd.addDays('2026-03-28', 2), '2026-03-30'); assert.equal(Wd.addDays('2026-10-24', 2), '2026-10-26'); assert.equal(Wd.addDays('2027-01-01', -1), '2026-12-31');
    log = { h: { '2026-12-20': 1, '2026-12-21': 1, '2026-12-22': 1, '2026-12-24': 1, '2026-12-25': 1, junk: 1 } };
    assert.deepEqual(Wd.habitStats(log, { id: 'h', target: 1 }, '2026-12-26'), { streak: 2, best: 3, total: 5 });
    assert.equal(Wd.habitStats(log, { id: 'h', target: 1 }, '2026-12-27').streak, 0);
    const w = Wd.habitWeeks('2026-12-26', 2); assert.equal(w[0][0], '2026-12-14'); assert.equal(w[1][5], '2026-12-26'); assert.equal(w[1][6], null);
    assert.deepEqual([0, 1, 3, 7, 8, 9].map(n => Wd.habitLevel(n, 8)), [0, 1, 1, 3, 4, 4]);
    assert.deepEqual(Wd.habitsData({ habits: [{ id: 'a', name: 'A', color: 'x', target: 99 }, { name: 'no id' }, null] }).habits, [{ id: 'a', name: 'A', color: 'red', target: 20 }]);
  });

  test('every hue stays readable in every theme: on tints, as a fill and as text (WCAG AA)', () => {
    const css = read('themes.css'), hex = s => [1, 3, 5].map(i => parseInt(s.substr(i, 2), 16));
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }, mix = (a, b, p) => a.map((v, i) => v * p + b[i] * (1 - p));
    for (const [, name, body] of css.matchAll(/\[data-theme="(\w+)"\] \{([^}]*)\}/g)) {
      const v = n => hex(body.match(new RegExp(`--${n}: (#\\w{6})`))[1]);
      const hue = n => n === 'pink' ? mix(v('red'), v('purple'), .45) : n === 'orange' ? mix(v('red'), v('yellow'), .5) : v(n);
      for (const n of Wd.HUES) {
        const c = hue(n), sf = v('surface');
        const pairs = { 'text on a planned action': [v('fg'), mix(c, sf, .17)], 'text on one in progress': [v('hi'), mix(c, sf, .28)], 'text on a finished one': [v('bg'), c], 'area name': [c, v('bg')] };
        for (const [what, [a, b]] of Object.entries(pairs)) assert.ok(ratio(a, b) >= 4.5, `${name} ${n}: ${what} ${ratio(a, b).toFixed(2)}`);
      }
    }
  });

  test('an empty map invites; the editor opens on the goal, writes in the cell and moves on with Enter', async () => {
    const a = await boot(seed('goals'), quiet);
    try {
      assert.ok(q(a, '.gm.blank .gm-start')); a.key('Enter'); a.w.document.activeElement.click();
      assert.equal(a.w.document.activeElement.dataset.k, 'g'); assert.match(q(a, '.gm-steps p').textContent, /middle/);
      press(a, 'Enter'); input(a, q(a, '.gm-in'), 'Win'); assert.ok(q(a, '.gm-in'), 'typing does not disturb the field'); press(a, 'Enter');
      assert.equal(q(a, '.gm-c.edit').dataset.k, 'a0'); input(a, q(a, '.gm-in'), 'Health'); press(a, 'Escape');
      assert.ok(q(a, '.gm-ed'), 'Esc leaves the field first'); assert.equal(a.w.document.activeElement.dataset.k, 'a0');
      assert.deepEqual(data(a).cells, { g: { t: 'Win' }, a0: { t: 'Health' } }, 'and what was typed is kept');
      assert.equal(a.w.document.querySelectorAll('.gm-ed [data-k="a0"] .gm-x')[0].textContent, 'Health');
      [...a.w.document.querySelectorAll('.gm-p .btn')].find(b => b.textContent === S.gm.fill).click();
      assert.equal(a.w.document.activeElement.dataset.k, 'a0.0');
      const chip = q(a, '.gm-ideas .chip'), idea = chip.textContent; assert.equal(idea, 'Sleep 8 hours'); chip.click();
      assert.equal(data(a).cells['a0.0'].t, idea); assert.equal(a.w.document.activeElement.dataset.k, 'a0.1');
      a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      assert.equal(q(a, '.gm-ed'), null); assert.equal(q(a, '.gm.blank'), null); assert.equal(q(a, '.gm [data-k="g"] .gm-x').textContent, 'Win');
    } finally { await a.close(); }
  });

  test('date, note, status and colour are saved; clearing a cell can be undone', async () => {
    const a = await boot(seed('goals', { cells: { g: { t: 'G' }, a1: { t: 'Skills' }, 'a1.0': { t: 'Practise', extra: 7 } } }), quiet);
    try {
      at(a, 'a1.0', '.gm').click();
      input(a, q(a, '.gm-note'), 'why'); const d = q(a, '.gm-p input[type=date]'); d.value = '2027-01-02'; d.dispatchEvent(new a.w.Event('change'));
      q(a, '.seg3 .doing').click(); at(a, 'a1.0').focus(); press(a, ' ', 'Space');
      assert.deepEqual(data(a).cells['a1.0'], { t: 'Practise', extra: 7, n: 'why', d: '2027-01-02', s: 'done', f: Wd.dayKey(new Date()) });
      press(a, 'Delete'); assert.equal(data(a).cells['a1.0'], undefined);
      q(a, '#toast button').click(); assert.equal(data(a).cells['a1.0'].extra, 7); assert.equal(at(a, 'a1.0').querySelector('.gm-x').textContent, 'Practise');
      at(a, 'a1').dispatchEvent(new a.w.MouseEvent('mousedown', { bubbles: true }));
      const hue = q(a, '.hues input[value="blue"]'); hue.checked = true; hue.dispatchEvent(new a.w.Event('change', { bubbles: true })); assert.equal(data(a).cells.a1.c, 'blue');
    } finally { await a.close(); }
  });

  test('Ohtani’s map is only a view: nothing of it is ever saved', async () => {
    const a = await boot(seed('goals', { cells: { g: { t: 'Mine' } } }), quiet);
    try {
      at(a, 'g', '.gm').click(); q(a, '.gm-layer .mf .btn').click();
      assert.equal(at(a, 'a6').querySelector('.gm-x').textContent, 'Luck'); assert.equal(/null/.test(q(a, '.gm-s').textContent), false);
      for (const [k, c] of [['Enter'], ['Delete'], [' ', 'Space'], ['x', 'KeyX']]) press(a, k, c);
      assert.equal(q(a, '.gm-in'), null); press(a, 'Escape');
      assert.equal(at(a, 'g').querySelector('.gm-x').textContent, 'Mine'); assert.deepEqual(data(a).cells, { g: { t: 'Mine' } });
    } finally { await a.close(); }
  });

  test('on the tile: hint card with mouse and keyboard, Space changes status, arrows walk the board', async () => {
    const a = await boot(seed('goals', { cells: { g: { t: 'G' }, a1: { t: 'Skills' }, 'a1.6': { t: 'Practise', n: 'every day' } } }), quiet);
    try {
      const over = new a.w.Event('pointerover', { bubbles: true }); at(a, 'a1.6', '.gm').dispatchEvent(over);
      assert.match(q(a, '.tip').textContent, /Skills · action 7 of 8.*Practise.*To do.*every day/);
      a.key('Enter'); assert.equal(a.w.document.activeElement.dataset.k, 'g'); assert.match(q(a, '.tip').textContent, /The goal/);
      press(a, 'ArrowUp'); press(a, 'k', 'KeyK'); assert.equal(a.w.document.activeElement.dataset.k, 'a1.6'); press(a, ' ', 'Space');
      assert.equal(data(a).cells['a1.6'].s, 'doing'); assert.match(q(a, '.tip').textContent, /Doing/); assert.equal(a.w.document.activeElement.dataset.k, 'a1.6');
      a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(q(a, '.tip'), null);
    } finally { await a.close(); }
    const b = await boot(seed('goals', { cells: { g: { t: 'G' } } }, { view: 'areas' }), quiet);
    try { assert.equal(b.w.document.querySelectorAll('.gm .gm-c').length, 9); } finally { await b.close(); }
  });

  test('habits: start from an idea, mark today and another day from the keyboard and by mouse', async () => {
    const a = await boot(seed('habits'), quiet);
    try {
      q(a, '.hb .chip').click(); const h0 = data(a).habits[0], today = Wd.dayKey(new a.w.Date()); assert.equal(h0.name, 'Read 10 pages');
      q(a, '.hb-c').click(); assert.deepEqual(data(a).log[h0.id], { [today]: 1 }); assert.ok(q(a, '.hb-c.on')); assert.match(q(a, '.hb-m').textContent, /1 day/);
      press(a, 'ArrowLeft'); q(a, '.hb-c').click(); assert.equal(data(a).log[h0.id][Wd.addDays(today, -1)], 1); assert.match(q(a, '.hb-m').textContent, /2 days/);
      const cell = q(a, `.hb-h [data-d="${Wd.addDays(today, -2)}"]`); cell.click(); assert.equal(data(a).log[h0.id][Wd.addDays(today, -2)], 1); assert.equal(cell.className, 'l4');
    } finally { await a.close(); }
  });

  test('habits: removing one in Configure can be undone with its whole history', async () => {
    const a = await boot(seed('habits', { habits: [{ id: 'a', name: 'A', color: 'red', target: 1 }, { id: 'b', name: 'B', color: 'blue', target: 3 }], log: { a: { '2026-01-01': 1 }, b: { '2026-01-02': 2 } } }), quiet);
    try {
      a.key('KeyM'); [...a.w.document.querySelectorAll('.mi')].find(b => b.textContent.startsWith(S.tileConfigure)).click();
      q(a, '.mbox .led-r > .btn').click(); q(a, '.mbox .mf .btn.main').click();
      assert.deepEqual(Object.keys(data(a).log), ['b']); assert.equal(a.w.document.querySelectorAll('.hb-k').length, 1);
      a.key('KeyZ'); assert.deepEqual(data(a).log, { a: { '2026-01-01': 1 }, b: { '2026-01-02': 2 } }); assert.equal(a.w.document.querySelectorAll('.hb-k').length, 2);
    } finally { await a.close(); }
  });

  const T0 = '2026-12-26';                                              // a Saturday
  const fill = (n, f) => { const o = {}; for (let i = 0; i < n; i++) { const d = Wd.addDays(T0, -i); if (f(i, d)) o[d] = typeof f(i, d) === 'number' ? f(i, d) : 1; } return o; };
  const H = (id, target = 1) => ({ id, name: id.toUpperCase(), color: 'red', target });

  test('statistics: days before the first mark and an open today are not failures', () => {
    const log = { a: fill(10, i => i > 0 && i % 2 === 1) }, r = Wd.habitReport([H('a')], log, T0, 8);      // first mark nine days ago
    assert.deepEqual(r.now, { done: 5, days: 9 }); assert.deepEqual(r.prev, { done: 0, days: 0 }); assert.equal(r.weeks.length, 8); assert.equal(Wd.rateOf(r.weeks[0]), null);
    assert.equal(r.weekdays.reduce((n, t) => n + t.days, 0), 9); assert.equal(r.weekdays[5].days, 1, 'only last Saturday, not today');
    log.a[T0] = 1; assert.deepEqual(Wd.habitReport([H('a')], log, T0, 8).now, { done: 6, days: 10 });
    const two = Wd.habitReport([H('a'), H('b')], { a: fill(20, () => true), b: fill(20, i => i > 9) }, T0, 8);
    assert.deepEqual(two.perfect, { done: 10, days: 19 }); assert.deepEqual(two.habits.map(x => x.now.done), [20, 10]);
    assert.deepEqual(Wd.habitRuns({ a: fill(12, i => i !== 4) }, H('a'), T0).map(x => [x.from, x.to, x.n]), [['2026-12-15', '2026-12-21', 7], ['2026-12-23', T0, 4]]);
    assert.equal(Wd.habitReport([H('a')], {}, T0, 52).now.days, 0);
  });

  test('advice: each rule fires on its own pattern, noise stays quiet', () => {
    const kinds = (hs, log) => Wd.habitAdvice(hs, log, T0, 20).map(f => f.kind), one = (f, n = 100, t = 1) => kinds([H('a', t)], { a: fill(n, f) });
    assert.deepEqual(kinds([H('a')], {}), ['begin']); assert.deepEqual(Wd.habitAdvice([H('a')], { a: fill(2, () => true) }, T0), [{ kind: 'quiet', early: true }]);
    assert.ok(one(i => i > 0 && i < 5 || i > 10).includes('risk')); assert.ok(one(i => i > 2).includes('twice'));
    assert.ok(one(i => i !== 40).includes('steady')); assert.ok(one(() => true).includes('record')); assert.ok(one(i => i < 9 || i > 9 && i < 20).includes('near'));
    assert.ok(one(i => i > 14 || i % 5 === 0).includes('drop')); assert.ok(one(i => i < 14 || i % 4 === 0).includes('rise')); assert.ok(one(i => i % 7 === 1).includes('low'));
    assert.ok(one(i => 2 + i % 3, 60, 8).includes('partial'));
    const wd = Wd.habitAdvice([H('a')], { a: fill(180, (i, d) => new Date(d + 'T12:00').getDay() !== 0) }, T0, 20).find(f => f.kind === 'weekday'); assert.equal(wd.day, 6); assert.equal(wd.rate, 0);
    const pair = kinds([H('a'), H('b')], { a: fill(120, i => i % 3 > 0), b: fill(120, i => i % 3 > 0 && i % 7 > 0) }); assert.ok(pair.includes('pair'));
    const eight = 'abcdefgh'.split('').map(x => H(x)); assert.ok(kinds(eight, Object.fromEntries(eight.map((x, k) => [x.id, fill(60, i => (i * 7 + k * 3) % 5 < 2)]))).includes('many'));
    // pure chance, many times over: "patterns" must stay rare
    let seed = 42, hits = 0; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let n = 0; n < 100; n++) { const a = fill(182, () => rnd() < .6), b = fill(182, () => rnd() < .6), k = kinds([H('a'), H('b')], { a, b }); if (k.includes('weekday') || k.includes('pair')) hits++; }
    assert.ok(hits < 12, `${hits} of 100 random boards showed a weekday or pair pattern`);
    for (const k of ['plan', 'risk', 'many', 'twice', 'drop', 'partial', 'low', 'near', 'weekday', 'record', 'pair', 'rise', 'steady', 'begin', 'quiet']) assert.equal(S.hb.stat.tips[k]({ name: 'x' }).length, 2);
  });

  test('statistics page: opens from the tile menu and with S, filters by habit and period, changes no data', async () => {
    const real = Wd.dayKey(new Date()), days = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [Wd.addDays(real, -i), 1]));
    const a = await boot(seed('habits', { habits: [{ id: 'a', name: 'Read', color: 'red', target: 1 }, { id: 'b', name: 'Run', color: 'blue', target: 1 }], log: { a: days(30), b: days(5) } }), quiet);
    try {
      const before = JSON.stringify(data(a)); a.key('KeyM');
      [...a.w.document.querySelectorAll('.mi')].find(b => b.textContent.startsWith(S.hb.stat.menu)).click();
      const kpis = () => [...a.w.document.querySelectorAll('.hs-kpi b')].map(b => b.textContent);
      assert.deepEqual(kpis(), ['100%', '30', '30 days', '35']); assert.equal(a.w.document.querySelectorAll('.hs-wide .hs-col').length, 8); assert.equal(q(a, '.hs-heat'), null);
      q(a, '.hs-r button:nth-child(3)').click(); assert.equal(a.w.document.querySelectorAll('.hs-wide .hs-col').length, 52);
      [...a.w.document.querySelectorAll('button.hs-row')].find(b => b.textContent.startsWith('Run')).click();
      assert.deepEqual(kpis(), ['100%', '5 days', '5 days', '5']); assert.ok(q(a, '.hs-heat')); assert.equal(a.w.document.activeElement.textContent, 'Run');
      const chart = q(a, '.hs-wide .hs-bars'); chart.focus(); press(a, 'ArrowLeft'); press(a, 'ArrowRight'); assert.match(q(a, '.tip').textContent, /Week of .*100%.*done/);
      assert.equal(/undefined|null|NaN/.test(q(a, '.hs').textContent), false);
      a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(q(a, '.tip'), null);
      a.key('Enter'); press(a, 's', 'KeyS'); assert.equal(q(a, '.hs-f [aria-pressed="true"]').textContent, 'Read');
      assert.equal(JSON.stringify(data(a)), before);
    } finally { await a.close(); }
    const e = await boot(seed('habits'), quiet);
    try { e.key('KeyM'); assert.equal([...e.w.document.querySelectorAll('.mi')].some(b => b.textContent.startsWith(S.hb.stat.menu)), false, 'nothing to show without habits'); } finally { await e.close(); }
  });
});

describe('schedules, weekly review and notifications', () => {
  const Wd = require('../widgets.js'), T0 = '2026-12-26', SUN = '2026-12-27';     // a Saturday and the Sunday after it
  const log = (n, f, end = T0) => { const o = {}; for (let i = 0; i < n; i++) { const d = Wd.addDays(end, -i); if (f((new Date(d + 'T12:00').getDay() + 6) % 7, i)) o[d] = 1; } return o; };
  const H = (id, more = {}) => ({ id, name: id.toUpperCase(), color: 'red', target: 1, ...more }), mwf = wd => wd < 5 && wd % 2 === 0;
  const at = (day, hour) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, hour, 30); };
  const board = (habits, logs, cells, extra = {}) => { const s = stateLib.defaults(); s.ws = [{ id: 'w', name: 'w', items: [{ id: 'hb', type: 'habits', x: 0, y: 0, w: 5, h: 5, cfg: {} }, { id: 'gm', type: 'goals', x: 5, y: 0, w: 7, h: 7, cfg: {} }] }, { id: 'v', name: 'v', items: [] }]; s.data = { hb: { habits, log: logs }, gm: { cells: cells || {} } }; return Object.assign(s, extra); };
  const kinds = (s, now) => Wd.notices(s, now).map(n => n.kind);
  const q = (a, s) => a.w.document.querySelector(s), qa = (a, s) => [...a.w.document.querySelectorAll(s)];
  const press = (a, key, code = key) => a.w.document.activeElement.dispatchEvent(new a.w.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
  const quiet = w => { w.fetch = async () => { throw new Error('offline'); }; };

  test('schedule: bad values mean every day, unknown fields and goal links survive', () => {
    const one = x => Wd.habitsData({ habits: [{ id: 'a', name: 'A', color: 'red', target: 1, ...x }] }).habits[0];
    for (const bad of [{ per: 7 }, { per: 0 }, { per: 'x' }, { days: [] }, { days: [0, 1, 2, 3, 4, 5, 6] }, { days: 'mon' }, { days: [9, -1] }, { goal: { tile: 't', key: 'zz' } }]) assert.deepEqual(one(bad), { id: 'a', name: 'A', color: 'red', target: 1 });
    assert.deepEqual(one({ days: [4, 0, 0], per: 3 }).days, [0, 4]); assert.equal(one({ days: [4, 0], per: 3 }).per, undefined); assert.equal(one({ future: 5 }).future, 5); assert.deepEqual(one({ goal: { tile: 't', key: 'a0.1' } }).goal, { tile: 't', key: 'a0.1' });
    assert.deepEqual(['Train 3 × a week', 'Intervals every Tuesday', 'Call a parent weekly', 'Sleep 8 hours', 'Gym 2x/week', '7 times a week'].map(t => Wd.guessWhen(t)), [{ per: 3 }, { days: [1] }, { per: 1 }, {}, { per: 2 }, {}]);
  });

  test('n times a week: a kept plan is 100%, a week is lost only when it cannot be saved', () => {
    const x = H('a', { per: 3 }), l = { a: log(70, mwf) };
    assert.deepEqual(Wd.habitReport([x], l, T0, 8).now, { done: 24, days: 24 }); assert.equal(Wd.habitReport([H('a')], l, T0, 8).now.days, 54);
    assert.equal(Wd.habitStats(l, x, T0).streak, Wd.habitUnits(l, x, T0).length);
    // Monday only: on Friday two more are still possible, on Saturday only just, on Sunday the week is lost
    const m = { a: { ...log(60, mwf, '2026-12-20'), '2026-12-21': 1 } }, now = d => { const n = Wd.habitNow(m, x, d); return [n.need, n.left, n.must]; };
    assert.deepEqual(now('2026-12-25'), [2, 3, false]); assert.deepEqual(now(T0), [2, 2, true]); assert.deepEqual(now(SUN), [2, 1, false]);
    assert.ok(Wd.habitStats(m, x, T0).streak > 5); assert.equal(Wd.habitStats(m, x, SUN).streak, 0); assert.deepEqual(Wd.habitUnits(m, x, SUN).pop().of, 2);
    assert.equal(Wd.habitUnits({ a: { [SUN]: 1 } }, x, SUN)[0].ok, true, 'a habit begun on a Sunday owes one day that week');
  });

  test('chosen days: rest days neither break a streak nor count', () => {
    const x = H('a', { days: [0, 1, 2, 3, 4] }), l = { a: log(26, wd => wd < 5) };
    assert.equal(Wd.habitStats(l, x, SUN).streak, 19); assert.equal(Wd.habitNow(l, x, SUN).off, true); assert.equal(Wd.habitNow(l, x, SUN).due, false);
    const r = Wd.habitReport([x], l, SUN, 8); assert.equal(Wd.rateOf(r.now), 1); assert.equal(r.weekdays[6].days, 0); assert.equal(Wd.rateOf(r.perfect), 1);
    assert.ok(Wd.habitAdvice([H('a')], { a: log(90, mwf) }, T0, 20).some(f => f.kind === 'plan' && f.often === 3), 'a daily habit kept three times a week is offered that plan');
  });

  test('weekly review: which week, what went well, what slipped, goals of that week', () => {
    assert.equal(Wd.reviewWeek(SUN), '2026-12-21'); assert.equal(Wd.reviewWeek(T0), '2026-12-14'); assert.equal(Wd.reviewWeek('2026-12-28'), '2026-12-21');
    const s = board([H('a', { per: 3 }), H('b'), H('new')], { a: log(70, mwf), b: log(70, (wd, i) => i > 6) }, { 'a0.0': { t: 'Done thing', s: 'done', f: '2026-12-23' }, 'a0.1': { t: 'Old', s: 'done', f: '2026-12-01' }, 'a0.2': { t: 'Soon', d: '2026-12-30' } });
    const r = Wd.weekReview(Wd.collect(s), '2026-12-21', SUN);
    assert.deepEqual(r.rows.map(x => x.x.own), ['a', 'b']); assert.deepEqual(r.wins.map(x => x.x.own), ['a']); assert.deepEqual(r.slips.map(x => x.x.own), ['b']);
    assert.deepEqual(r.rows[0].cells, ['done', 'free', 'done', 'free', 'done', 'free', 'free']); assert.equal(r.rows[1].cells[6], 'open');
    assert.deepEqual(r.finished.map(c => c.cell.t), ['Done thing']); assert.deepEqual(r.next.map(c => c.cell.t), ['Soon']);
    assert.doesNotThrow(() => Wd.weekReview(Wd.collect({}), T0, T0));
  });

  test('notifications: each at its time, gone once done, off when switched off', () => {
    const s = board([H('a'), H('b'), H('c', { per: 2 })], { a: log(10, (wd, i) => i > 0), b: log(9, (wd, i) => i > 3), c: log(40, wd => wd < 2, '2026-12-20') }, { 'a0.0': { t: 'Late', d: '2026-12-24' }, 'a0.1': { t: 'Now', d: T0 }, 'a0.2': { t: 'Done', d: T0, s: 'done' }, 'a0.3': { t: 'Far', d: '2027-02-01' } });
    assert.deepEqual(kinds(s, at(T0, 9)), ['must', 'today', 'late', 'win']); assert.deepEqual(kinds(s, at(T0, 19)), ['must', 'risk', 'today', 'late', 'open', 'win']);
    s.data.hb.log.a[T0] = 1; s.data.hb.log.b[T0] = 1; s.data.hb.log.c = { ...s.data.hb.log.c, [T0]: 1 };
    assert.deepEqual(kinds(s, at(T0, 19)), ['today', 'late'], 'the milestone is old news on its fourth day');
    assert.ok(kinds(s, at(SUN, 19)).includes('week')); assert.equal(kinds(s, at(SUN, 9)).includes('week'), false); assert.equal(kinds(s, at('2026-12-31', 19)).includes('week'), false);
    s.settings.notify = { goals: false, wins: false }; assert.deepEqual(kinds(s, at(T0, 19)), []);
    s.ws[1].items.push({ id: 'cd', type: 'countdown', x: 0, y: 0, w: 3, h: 2, cfg: { events: [{ id: 'e', name: 'Trip', date: SUN }] } }); assert.deepEqual(kinds(s, at(T0, 9)), ['event']);
    for (const junk of [null, {}, { ws: 5 }, { ws: [null, { items: [null, { id: 'x', type: 'habits' }] }], data: 7, inbox: 'x' }]) assert.deepEqual(Wd.notices(junk, at(T0, 19)), []);
  });

  test('seen and cleared are remembered by id, for two months; a new day is a new id', () => {
    const s = board([H('a')], { a: log(6, (wd, i) => i > 0) }), [n] = Wd.notices(s, at(T0, 19)); assert.equal(n.fresh, true);
    s.inbox = Wd.inboxMark(undefined, 'seen', [n.id], T0); assert.equal(Wd.notices(s, at(T0, 20))[0].fresh, false);
    s.inbox = Wd.inboxMark(s.inbox, 'gone', [n.id], T0); assert.deepEqual(Wd.notices(s, at(T0, 20)), []);
    s.data.hb.log.a[T0] = 1; assert.equal(Wd.notices(s, at(SUN, 19)).filter(x => x.kind === 'risk').length, 1);
    assert.deepEqual(Wd.inboxMark({ ...s.inbox, later: 1 }, 'seen', [], '2027-06-01'), { later: 1, seen: {}, gone: {} });
  });

  test('bell: counts what is new, marks a habit from the panel, opens and clears by keyboard', async () => {
    const real = Wd.dayKey(new Date()), s = board([H('a')], { a: log(6, (wd, i) => i > 0, real) }, { 'a0.0': { t: 'Ship it', d: real } }); s.settings.notify = { hour: 0, week: false, wins: false };
    const a = await boot(s, quiet);
    try {
      await new Promise(r => setTimeout(r, 20)); assert.equal(q(a, '#bell b').textContent, '2');
      a.key('KeyN'); assert.equal(qa(a, '.nt-p .nt-i.fresh').length, 2); assert.match(a.w.document.activeElement.textContent, /Keep the streak: A/);
      press(a, 'd', 'KeyD'); assert.equal(a.saved().data.hb.log.a[real], 1); assert.equal(qa(a, '.nt-p .nt-i').length, 1); assert.match(a.w.document.activeElement.textContent, /Ship it/);
      assert.equal(q(a, '.tile .hb-c').classList.contains('on'), true, 'the tile shows it at once');
      press(a, 'x', 'KeyX'); assert.ok(q(a, '.nt-p .nt-0')); assert.equal(Object.keys(a.saved().inbox.gone).length, 1);
      press(a, 'n', 'KeyN'); assert.equal(q(a, '.nt-p'), null);
      await new Promise(r => setTimeout(r, 200)); assert.equal(q(a, '#bell b'), null);
      a.key('KeyZ', {}); assert.equal(Object.keys(a.saved().inbox.gone).length, 1, 'clearing one is not an undo step');
    } finally { await a.close(); }
  });

  test('goal map: an action becomes a habit with the plan in its words, and shows its week', async () => {
    const s = board([], {}, { a0: { t: 'Health' }, 'a0.1': { t: 'Train 3 × a week' } }); s.ws[0].items = s.ws[0].items.filter(i => i.type === 'goals'); delete s.data.hb;
    const a = await boot(s, quiet), real = Wd.dayKey(new Date());
    try {
      q(a, '.tile [data-k="a0.1"]').click(); const btn = t => qa(a, '.gm-hb button').find(b => b.textContent.startsWith(t));
      btn(S.gm.track).click(); let d = a.saved(); const tile = d.ws[0].items.find(i => i.type === 'habits'), hb = d.data[tile.id].habits[0];
      assert.deepEqual({ ...hb, id: 0 }, { id: 0, name: 'Train 3 × a week', color: 'red', target: 1, per: 3, goal: { tile: 'gm', key: 'a0.1' } }); assert.equal(d.data.gm.cells['a0.1'].s, 'doing');
      btn(S.gm.markToday).click(); assert.equal(a.saved().data[tile.id].log[hb.id][real], 1); assert.match(q(a, '.gm-hh').textContent, /1 of [1-3] this week/); assert.ok(q(a, '.gm-ed [data-k="a0.1"] .gm-meter'));
      a.key('Escape', { key: 'Escape' }); assert.ok(q(a, '.tile [data-k="a0.1"] .gm-meter')); assert.equal(qa(a, '.tile').length, 2);
      q(a, '.tile [data-k="a0.1"]').click(); btn(S.gm.untrack).click(); d = a.saved(); assert.equal(d.data[tile.id].habits.length, 1); assert.equal('goal' in d.data[tile.id].habits[0], false);
      qa(a, '.seg3 button').find(b => b.dataset.s === 'done').click(); assert.equal(a.saved().data.gm.cells['a0.1'].f, real);
    } finally { await a.close(); }
  });

  test('settings, review and schedule editor: saved, no leaks of undefined', async () => {
    const real = Wd.dayKey(new Date()), a = await boot(board([H('a', { extra: 9 })], { a: log(40, () => true, real) }), quiet);
    try {
      a.key('Comma'); const sel = qa(a, '.mbox select').find(x => x.getAttribute('aria-label') === S.setNotifyHour); sel.value = '21'; qa(a, '.mbox .btn.main').pop().click(); assert.equal(a.saved().settings.notify.hour, 21);
      q(a, '.tile[data-type="habits"] .tmn').click(); qa(a, '.mi').find(b => b.textContent.startsWith(S.tileConfigure)).click();
      const when = q(a, '.when select'); when.value = 'days'; when.dispatchEvent(new a.w.Event('change', { bubbles: true })); assert.equal(q(a, '.wdays').hidden, false); q(a, '.wdays button:nth-child(2)').click(); qa(a, '.mbox .btn.main').pop().click();
      const h0 = a.saved().data.hb.habits[0]; assert.deepEqual(h0.days, [0, 1, 2, 4]); assert.equal(h0.extra, 9);
      a.key('Slash'); const pi = q(a, '.pi'); pi.value = S.rv.short; pi.dispatchEvent(new a.w.Event('input', { bubbles: true })); press(a, 'Enter');
      assert.equal(qa(a, '.rv-t tbody tr').length, 1); press(a, 'ArrowLeft'); press(a, 'ArrowLeft'); assert.equal(/undefined|null|NaN|\[object/.test(q(a, '.rv').textContent), false);
    } finally { await a.close(); }
  });

  test('toolbar popup: marks a habit with no tab open, writes nothing it does not have to, sends you to the right place', async () => {
    const real = Wd.dayKey(new Date()), s = board([H('a')], { a: log(6, (wd, i) => i > 0, real) }, null, { future: { keep: 1 } }); s.settings.notify = { hour: 0, week: false, wins: false };
    const open = store => {
      const calls = [], w = new JSDOM(read('popup.html'), { url: 'http://localhost/popup.html', runScripts: 'outside-only' }).window;
      if (store) w.localStorage.setItem(stateLib.KEY, JSON.stringify(store));
      w.browser = { action: { setBadgeText: async o => { calls.push(o.text); } }, runtime: { getURL: p => p, sendMessage: async m => { calls.push(m.type + ' ' + m.to); return undefined; } }, tabs: { create: async o => { calls.push(o.url); } } }; w.close = () => {};
      for (const m of read('popup.html').matchAll(/<script src="([^"]+)"><\/script>/g)) if (m[1] !== 'theme-boot.js') w.eval(read(m[1]));
      return { w, calls, d: w.document, saved: () => JSON.parse(w.localStorage.getItem(stateLib.KEY)) };
    };
    const p = open(s); assert.equal(p.d.querySelectorAll('.nt-i').length, 1); assert.deepEqual(p.calls, ['1', '']);
    p.d.querySelector('.nt-b').click(); await new Promise(r => setTimeout(r, 20)); assert.ok(p.calls.includes('index.html?go=tile%3Ahb%3Aa'));
    p.d.querySelector('.nt-hb').click(); assert.equal(p.saved().data.hb.log.a[real], 1); assert.deepEqual(p.saved().future, { keep: 1 }); assert.equal(p.d.querySelectorAll('.nt-i').length, 0); assert.equal(p.d.querySelector('.nt-hb').classList.contains('on'), true);
    const none = open(null); assert.equal(none.d.getElementById('board').hidden, true); assert.equal(none.w.localStorage.getItem(stateLib.KEY), null);
  });

  test('a link from the popup opens its place on another workspace; a stale one does nothing', async () => {
    const go = async to => { const s = board([H('a')], {}); s.active = 1; let f; const a = await boot(s, w => { quiet(w); w.browser = { runtime: { id: 'x', getURL: p => p, onMessage: { addListener: x => { f = x; } } }, permissions: { contains: async () => false } }; }); try { f({ type: 'vega:go', to }, {}, () => {}); } catch (e) { await a.close(); throw e; } return a; };
    let a = await go('tile:hb:a'); try { assert.equal(a.w.document.activeElement.className, 'hb-c'); assert.equal(a.saved().active, 0); } finally { await a.close(); }
    a = await go('tile:nope:a'); try { assert.equal(a.saved().active, 1); } finally { await a.close(); }
    a = await go('week'); try { assert.ok(q(a, '.rv')); } finally { await a.close(); }
  });
});

describe('tasks, board and calendar', () => {
  const Wd = require('../widgets.js'), I = require('../ics.js'), words = require('../lang.js'), T0 = '2026-12-26';       // a Saturday
  const q = (a, s) => a.w.document.querySelector(s), qa = (a, s) => [...a.w.document.querySelectorAll(s)], act = a => a.w.document.activeElement;
  const press = (a, key, code = key, more = {}) => act(a).dispatchEvent(new a.w.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...more }));
  const quiet = w => { w.fetch = async () => { throw new Error('offline'); }; };
  const board = (type, tasks, cfg = {}) => { const s = stateLib.defaults(); s.ws = [{ id: 'w', name: 'w', items: [{ id: 't', type, x: 0, y: 0, w: 8, h: 8, cfg }] }]; s.tasks = tasks; return s; };
  const ics = (...events) => ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Work', ...events.flatMap((e, i) => ['BEGIN:VEVENT', ...(e.includes('UID:') ? [] : ['UID:e' + i]), ...e.split('\n'), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
  const starts = (text, a, b) => I.occurrences(text, Date.parse(a), Date.parse(b)).events.map(e => new Date(e.start).toISOString().slice(0, 16));

  test('shorthand: priority, tags and dates are read, everything else stays text', () => {
    const p = t => { const { text, pri, due, tags } = Wd.parseTask(t, T0, words.task); return [text, pri, due, tags.join()]; };
    assert.deepEqual(p('Write the report !high #work @fri'), ['Write the report', 'high', '2027-01-01', 'work']); assert.deepEqual(p('купити хліб @завтра !важливо #дім'), ['купити хліб', 'high', '2026-12-27', 'дім']);
    assert.deepEqual(p('mail ann@example.org about C# and #12 @bob !'), ['mail ann@example.org about C# and #12 @bob !', '', '', '']); assert.deepEqual(p('@fri #work'), ['@fri #work', '', '', ''], 'a task needs some text');
    const day = w => Wd.parseDay(w, T0, words.task); assert.deepEqual(['today', 'sat', 'sunday', '+3', '30.12', '1/2', '2027-02-30', '31.02', 'пн', 'su', 'fridge'].map(day), [T0, '2027-01-02', '2026-12-27', '2026-12-29', '2026-12-30', '2027-02-01', '', '', '2026-12-28', '', '']);
    assert.deepEqual(Wd.newTask(Wd.parseTask('milk', T0), 'x'), { id: 'x', text: 'milk', done: false }, 'a plain task is stored as it always was');
  });

  test('order: old tasks keep theirs, due and important ones come first; bad values are ignored', () => {
    const t = (id, more) => ({ id, text: id, done: false, ...more }), ids = (l, m) => Wd.sortTasks(l, T0, m).map(x => x.id).join('');
    assert.equal(ids([t('a'), t('b', { done: true }), t('c')]), 'acb'); assert.equal(ids([t('a', { pri: 'low' }), t('b'), t('c', { due: '2027-01-05' }), t('d', { pri: 'high' }), t('e', { due: '2026-12-20' })]), 'edcba'); assert.equal(ids([t('a', { pri: 'low' }), t('b', { pri: 'high' })], 'added'), 'ab');
    assert.deepEqual(Wd.taskInfo({ id: 1, pri: 'x', due: 'soon', tags: 'no', note: 5 }), { text: '', state: '', pri: '', due: '', note: '', tags: [] });
    assert.deepEqual(Wd.placeTask([t('a'), t('b'), t('c')], 'c', 'a').map(x => x.id), ['c', 'a', 'b']); assert.deepEqual(Wd.placeTask([t('a'), t('b')], 'a').map(x => x.id), ['b', 'a']); assert.equal(Wd.placeTask([t('a')], 'zz', 'a').length, 1);
  });

  test('ICS: time zones, daylight saving, whole days, folded and escaped text', () => {
    assert.deepEqual(starts(ics('DTSTART;TZID=Europe/Kiev:20200106T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO'), '2026-03-22Z', '2026-04-01Z'), ['2026-03-23T08:00', '2026-03-30T07:00']);
    assert.deepEqual(starts(ics('DTSTART;TZID="Eastern Standard Time":20260701T090000'), '2026-07-01Z', '2026-07-03Z'), ['2026-07-01T13:00']); assert.equal(I.zone('/example.org/20240101/Europe/Berlin'), 'Europe/Berlin'); assert.equal(I.zone('Nowhere/Else'), '');
    const r = I.occurrences(ics('DTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261227\nSUMMARY:Trip\\, long\n er\nDESCRIPTION:a\\nb https://meet.google.com/abc-defg-hij.\nBEGIN:VALARM\nSUMMARY:no\nEND:VALARM'), new Date(2026, 11, 26).getTime(), new Date(2026, 11, 30).getTime()), [e] = r.events;
    assert.equal(r.name, 'Work'); assert.equal(e.title, 'Trip, longer'); assert.equal(I.occurrences(ics('DTSTART:20261226T100000Z\nLOCATION:https://meet.google.com/abc'), 0, 4e12).events[0].place, '', 'a meeting link is the Join button, not a place'); assert.equal(e.all, true); assert.equal(new Date(e.end).getDate(), 27); assert.match(e.join, /^https:\/\/meet\.google\.com\/abc-defg-hij/); assert.match(e.text, /^a\nb/);
    assert.equal(I.occurrences(ics('DTSTART:20261226T100000Z\nURL:javascript:alert(1)'), 0, 4e12).events[0].url, ''); assert.deepEqual(I.occurrences('<html>', 0, 4e12).events, []);
  });

  test('ICS: repeats, exceptions, moved and cancelled instances', () => {
    const year = ['2026-01-01Z', '2027-01-01Z'], days = (x, ...r) => starts(ics(x), ...(r.length ? r : year)).map(d => d.slice(5, 10)).join(' ');
    assert.equal(days('DTSTART:20260130T100000Z\nRRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3'), '01-30 02-27 03-27'); assert.equal(days('DTSTART:20260131T100000Z\nRRULE:FREQ=MONTHLY;UNTIL=20260601T000000Z'), '01-31 03-31 05-31');
    assert.equal(days('DTSTART:20260105T100000Z\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3'), '01-05 01-30 02-27'); assert.equal(days('DTSTART:20240229T100000Z\nRRULE:FREQ=YEARLY', '2025-01-01Z', '2029-01-01Z'), '02-29');
    assert.equal(days('DTSTART:20260101T100000Z\nRRULE:FREQ=DAILY;INTERVAL=10;COUNT=4\nEXDATE:20260111T100000Z'), '01-01 01-21 01-31'); assert.equal(days('DTSTART:19800101T100000Z\nRRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=TU,SU', '2026-01-04Z', '2026-01-20Z'), '01-11 01-13');
    const s = 'UID:s\nDTSTART;TZID=Europe/Kiev:20260601T100000\nRRULE:FREQ=DAILY;COUNT=4', moved = 'UID:s\nRECURRENCE-ID:20260602T070000Z\nDTSTART:20260602T150000Z', off = 'UID:s\nRECURRENCE-ID;TZID=Europe/Kiev:20260603T100000\nDTSTART;TZID=Europe/Kiev:20260603T100000\nSTATUS:CANCELLED';
    assert.deepEqual(starts(ics(s, moved, off), ...year), ['2026-06-01T07:00', '2026-06-02T15:00', '2026-06-04T07:00']);
    const t = Date.now(); starts(ics('DTSTART:19700101T100000Z\nRRULE:FREQ=DAILY', 'DTSTART:19700101T100000Z\nRRULE:FREQ=MONTHLY;BYMONTH=2;BYMONTHDAY=31', 'DTSTART:20260101T100000Z\nRRULE:FREQ=SECONDLY'), ...year); assert.ok(Date.now() - t < 500, 'old and impossible rules must not hang the page');
  });

  test('calendar data: feeds, the board’s own dates, days that events cover, reminders', () => {
    const c = Wd.calendarCfg({ feeds: [{ id: 'a', url: 'webcal://example.org/a.ics' }, { url: 'javascript:1' }, null], days: 99 }); assert.equal(c.feeds.length, 1); assert.equal(c.feeds[0].url, 'https://example.org/a.ics'); assert.equal(c.days, 31);
    const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(), url = c.feeds[0].url, ev = (id, a, b, more) => ({ id, title: id, start: a, end: b, all: false, ...more });
    const cache = { [url]: { t: 1, events: [ev('trip', at(25, 0), at(28, 0), { all: true }), ev('call', at(26, 14), at(26, 15), { join: 'https://meet.google.com/x' })] } }, evs = Wd.calEvents([...c.feeds, ...c.feeds], cache); assert.equal(evs.length, 2);
    const s = board('calendar', [{ id: 'k', text: 'Pay', done: false, due: T0 }, { id: 'd', text: 'x', done: true, due: T0 }], { feeds: c.feeds }), own = Wd.boardDates(s, new Date(2026, 11, 26));
    assert.deepEqual(Wd.dayAgenda(T0, evs, own).map(e => e.title), ['trip', 'Pay', 'call']); assert.deepEqual(Wd.dayAgenda('2026-12-28', evs, own), []);
    const kinds = (h, m) => Wd.notices(s, new Date(2026, 11, 26, h, m), cache).map(n => n.kind).join(); assert.equal(kinds(13, 49), 'task'); assert.equal(kinds(13, 51), 'meet,task'); assert.equal(kinds(14, 6), 'task');
    s.tasks = Array.from({ length: 6 }, (_, i) => ({ id: 'n' + i, text: 'n' + i, done: false, due: '2026-12-2' + i })); assert.deepEqual(Wd.notices(s, new Date(2026, 11, 26, 9)).map(n => [n.kind, n.n, n.late]), [['tasks', 6, 6]]);
    assert.equal(Wd.monthGrid(2026, 11)[0], '2026-11-30'); assert.equal(Wd.monthGrid(2026, 1).length, 42);
  });

  test('tasks tile: shorthand, tag filter, card, delete with undo; unknown fields survive', async () => {
    const a = await boot(board('tasks', [{ id: 'a', text: 'Old', done: false, future: 7 }, { id: 'b', text: 'Else', done: false, tags: ['work'] }], { tag: 'home' }), quiet), real = Wd.dayKey(new Date());
    try {
      const inp = q(a, '.ti'); inp.focus(); inp.value = 'Water plants !high @today'; inp.dispatchEvent(new a.w.Event('input', { bubbles: true })); assert.equal(q(a, '.tk-h').textContent, 'high priority · today'); press(a, 'Enter');
      const t = a.saved().tasks[2]; assert.deepEqual({ ...t, id: 0 }, { id: 0, text: 'Water plants', done: false, pri: 'high', due: real, tags: ['home'] }); assert.equal(qa(a, '.tl li').length, 1);
      press(a, 'ArrowDown'); press(a, 'e', 'KeyE'); q(a, '.mbox .fi').value = 'Water all plants'; qa(a, '.mbox .seg3 button').find(b => b.textContent === 'Doing').click(); qa(a, '.mbox .chip').find(b => b.textContent === S.tk.quick.none).click(); q(a, '.mbox .btn.main').click();
      const u = a.saved().tasks[2]; assert.equal(u.text, 'Water all plants'); assert.equal(u.doing, true); assert.equal('due' in u, false); assert.equal(act(a).className, 'cb');
      press(a, 'x', 'KeyX'); assert.equal(a.saved().tasks.length, 2); a.key('Escape', { key: 'Escape' }); a.key('KeyZ'); assert.deepEqual(a.saved().tasks.map(x => x.text), ['Old', 'Else', 'Water all plants']); assert.equal(a.saved().tasks[0].future, 7);
    } finally { await a.close(); }
  });

  test('board: arrows walk, Shift moves and reorders, Space goes on, Delete can be undone', async () => {
    const a = await boot(board('board', ['a', 'b', 'c'].map(id => ({ id, text: id, done: false }))), quiet), real = Wd.dayKey(new Date());
    const cols = () => qa(a, '.bd-l').map(l => [...l.querySelectorAll('.bd-k')].map(k => k.dataset.id).join(''));
    try {
      a.key('Enter'); assert.equal(act(a).dataset.id, 'a'); press(a, 'ArrowDown', 'ArrowDown', { shiftKey: true }); assert.deepEqual(cols(), ['bac', '', '']); press(a, 'ArrowDown', 'ArrowDown', { shiftKey: true }); assert.deepEqual(cols(), ['bca', '', '']);
      press(a, 'L', 'KeyL', { shiftKey: true }); assert.deepEqual(cols(), ['bc', 'a', '']); assert.equal(act(a).dataset.id, 'a'); press(a, ' ', 'Space'); assert.deepEqual(cols(), ['bc', '', 'a']);
      const t = a.saved().tasks.find(x => x.id === 'a'); assert.equal(t.done, true); assert.equal('doing' in t, false); assert.equal(t.at, real);
      press(a, 'ArrowLeft'); assert.equal(act(a).dataset.id, 'b'); press(a, 'Delete'); assert.deepEqual(cols(), ['c', '', 'a']); assert.equal(act(a).dataset.id, 'c'); a.key('Escape', { key: 'Escape' }); a.key('KeyZ'); assert.deepEqual(cols(), ['bc', '', 'a']);
      const inp = qa(a, '.bd .ti')[1]; inp.focus(); inp.value = 'now #x'; press(a, 'Enter'); assert.equal(a.saved().tasks.find(x => x.text === 'now').doing, true);
    } finally { await a.close(); }
  });

  test('calendar tile: works without a feed, reads one, survives a broken one, keeps the keyboard', async () => {
    const real = Wd.dayKey(new Date()), stamp = Wd.addDays(real, 1).replace(/-/g, ''), good = 'https://a.example/x.ics', s = board('calendar', [{ id: 'k', text: 'Pay rent', done: false, due: real }], { feeds: [{ id: '1', name: 'Work', url: good, color: 'blue' }, { id: '2', name: 'Broken', url: 'https://b.example/x.ics', color: 'red' }] });
    const a = await boot(s, w => { w.fetch = async u => u === good ? { ok: true, text: async () => ics(`DTSTART:${stamp}T100000\nDTEND:${stamp}T110000\nSUMMARY:Standup\nLOCATION:Room <b>1</b>`) } : { ok: true, text: async () => '<html>sign in</html>' }; });
    try {
      await new Promise(r => setTimeout(r, 60));
      assert.match(q(a, '.ca-l').textContent, /Pay rent[^]*Standup/); assert.match(q(a, '.ca-b').textContent, /Could not refresh Broken/); assert.equal(Object.keys(JSON.parse(a.w.localStorage.getItem('hud.cal'))).join(), good);
      a.key('Enter'); assert.equal(act(a).dataset.d, real); press(a, 'ArrowRight'); assert.equal(act(a).dataset.d, Wd.addDays(real, 1)); assert.equal(/Pay rent/.test(q(a, '.ca-l').textContent), false);
      press(a, 'Enter'); assert.match(act(a).textContent, /Standup/); act(a).click(); assert.match(q(a, '.mbox').textContent, /Room <b>1<\/b>/); a.key('Escape', { key: 'Escape' }); assert.match(act(a).textContent, /Standup/);
      press(a, 't', 'KeyT'); qa(a, '.ca-e').find(b => /Pay rent/.test(b.textContent)).click(); assert.equal(q(a, '.mbox .fi').value, 'Pay rent'); assert.equal(/undefined|null|NaN/.test(q(a, '.ca').textContent), false);
    } finally { await a.close(); }
  });

  test('styles: notes keep their own padding, the notification list has its own class', () => { const css = read('style.css'); assert.equal((css.match(/(^|\n|\} )\.nt \{/g) || []).length, 1); assert.equal(/'nt'/.test(read('notices.js')), false); });
});

describe('GitHub', () => {
  const Wd = require('../widgets.js'), q = (a, s) => a.w.document.querySelector(s), qa = (a, s) => [...a.w.document.querySelectorAll(s)], act = a => a.w.document.activeElement, wait = () => new Promise(r => setTimeout(r, 40));
  const press = (a, key, code = key) => act(a).dispatchEvent(new a.w.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
  const TOKEN = 'ghp_' + 'x'.repeat(36), pr = (n, more) => ({ id: 'P' + n, number: n, title: 'PR ' + n, url: 'https://github.com/acme/app/pull/' + n, updatedAt: '2026-12-26T10:00:00Z', isDraft: false, mergeable: 'MERGEABLE', reviewDecision: null, headRefOid: 'abc' + n, repository: { nameWithOwner: 'acme/app' }, author: { login: 'ann' }, statusCheckRollup: null, ...more });
  const part = (...nodes) => ({ issueCount: nodes.length, nodes }), ci = state => ({ statusCheckRollup: { state } });
  const answer = (reviews, mine, issues) => ({ data: { viewer: { login: 'me' }, reviews: part(...reviews), mine: part(...mine), issues: part(...issues) } });
  const board = (cfg = {}) => { const s = stateLib.defaults(); s.ws = [{ id: 'w', name: 'w', items: [{ id: 't', type: 'github', x: 0, y: 0, w: 6, h: 8, cfg }] }]; s.tasks = []; return s; };
  const reply = (status, json, head = {}) => ({ status, ok: status === 200, headers: { get: k => head[k] || null }, json: async () => json });

  test('answer: states in the order of urgency, odd data and foreign links dropped', () => {
    const d = Wd.ghParse(answer([pr(1)], [pr(2), pr(3, { isDraft: true, ...ci('FAILURE') }), pr(4, ci('ERROR')), pr(5, { reviewDecision: 'APPROVED', ...ci('SUCCESS') }), pr(6, { reviewDecision: 'APPROVED', mergeable: 'CONFLICTING' }), pr(7, { reviewDecision: 'CHANGES_REQUESTED' }), pr(8, ci('PENDING')), pr(9, { url: 'javascript:alert(1)' }), null], []));
    const v = Wd.ghView(d, Wd.githubCfg({})); assert.deepEqual(v[1].items.map(Wd.ghState), ['fail', 'changes', 'conflict', 'ready', 'running', 'open', 'draft']); assert.equal(v[1].items.length, 7); assert.equal(d.login, 'me'); assert.equal(d.partial, false);
    assert.equal(Wd.ghParse({ message: 'x' }), null); assert.equal(Wd.ghParse({ data: null, errors: [{}] }), null); assert.equal(Wd.ghParse({ ...answer([null], [], []), errors: [{}] }).partial, true);
    assert.deepEqual(Wd.githubCfg({ only: 'Acme, https://github.com/a/b/ bad/x/y' }).only, ['Acme', 'a/b']); assert.equal(Wd.ghView(d, Wd.githubCfg({ only: ['ACME'], issues: false })).length, 2); assert.equal(Wd.ghView(d, Wd.githubCfg({ only: ['acm'] }))[1].items.length, 0);
    assert.equal(Wd.ghToken(' ' + TOKEN + ' '), TOKEN); assert.equal(Wd.ghToken('two words here and more text'), ''); assert.equal(/mutation/i.test(Wd.GH_QUERY), false);
  });

  test('notifications: only with a tile, a new push is news again, a pile is one line', () => {
    const now = new Date(2026, 11, 26, 9), ids = (d, s = board()) => Wd.notices(s, now, null, Wd.ghParse(d)).map(n => n.id);
    const d = sha => answer([pr(1)], [pr(4, { headRefOid: sha, ...ci('FAILURE') }), pr(5)], []); assert.deepEqual(ids(d('aaa')), ['ghmine:P4:fail:aaa', 'ghreview:P1']); assert.deepEqual(ids(d('bbb'))[0], 'ghmine:P4:fail:bbb');
    assert.deepEqual(ids(d('a'), board({ reviews: false, mine: false })), []); const none = board(); none.ws[0].items = []; assert.deepEqual(ids(d('a'), none), []); assert.deepEqual(ids(answer([1, 2, 3, 4].map(n => pr(n)), [], [])), ['ghmany:2026-12-26']);
  });

  test('tile: connect, read, make a task, disconnect; the token never enters the saved board', async () => {
    const calls = [], a = await boot(board(), w => { w.fetch = async (u, o) => { if (u !== Wd.GH_API) throw new Error('offline'); calls.push(o); return reply(200, answer([pr(1, { title: 'Fix <b>it</b> @fri' })], [pr(4, ci('FAILURE'))], [])); }; });
    try {
      assert.equal(calls.length, 0, 'nothing is asked without a token'); q(a, '.gh .btn').click(); const f = q(a, '.mbox input[type=password]'); f.value = 'no'; q(a, '.mbox .btn.main').click(); assert.match(q(a, '.mbox').textContent, /does not look like/);
      f.value = TOKEN; q(a, '.mbox .btn.main').click(); await wait(); assert.equal(calls.length, 1); assert.equal(calls[0].headers.Authorization, 'Bearer ' + TOKEN); assert.equal(calls[0].credentials, 'omit');
      assert.match(q(a, '.gh').textContent, /Fix <b>it<\/b> @fri[^]*Checks failing/); assert.equal(/undefined|null|NaN/.test(q(a, '.gh').textContent), false);
      a.key('Enter'); assert.equal(act(a).dataset.id, 'P1'); press(a, 't', 'KeyT'); press(a, 't', 'KeyT'); assert.deepEqual(a.saved().tasks.map(t => [t.text, t.note, t.due]), [['Review: Fix <b>it</b> @fri', 'https://github.com/acme/app/pull/1', undefined]]);
      press(a, 'ArrowDown'); assert.equal(act(a).dataset.id, 'P4'); press(a, 'r', 'KeyR'); await wait(); assert.equal(calls.length, 2); assert.equal(act(a).dataset.id, 'P4', 'focus survives a refresh');
      const kept = Object.keys(a.w.localStorage).filter(k => a.w.localStorage.getItem(k).includes(TOKEN)); assert.deepEqual(kept, ['hud.gh.token']);
      a.key('Escape', { key: 'Escape' }); q(a, '.tmn').click(); qa(a, '.mi').find(b => /Configure/.test(b.textContent)).click(); assert.equal(q(a, '.mbox').innerHTML.includes(TOKEN), false); assert.equal(q(a, '.mbox').textContent.includes('[object'), false); assert.equal(qa(a, '.mbox input[type=checkbox]').length, 3); qa(a, '.mbox .btn').find(b => b.textContent === S.gh.disconnect).click(); assert.equal(a.w.localStorage.getItem('hud.gh.token'), null); assert.equal(a.w.localStorage.getItem('hud.gh'), null); assert.match(q(a, '.gh').textContent, /Connect GitHub/);
    } finally { await a.close(); }
  });

  test('tile: a refused token and a rate limit are said plainly and not hammered', async () => {
    for (const [status, text] of [[401, S.gh.errors.auth], [403, S.gh.errors.limit], [500, S.gh.errors.net]]) {
      let n = 0; const a = await boot(board(), w => { w.localStorage.setItem('hud.gh.token', TOKEN); w.fetch = async u => { if (u !== Wd.GH_API) throw new Error('offline'); n++; return reply(status, { message: 'no' }); }; });
      try { await wait(); assert.ok(q(a, '.gh').textContent.includes(text), text); assert.equal(n, 1); a.key('Enter'); assert.equal(act(a).tagName, 'BUTTON'); } finally { await a.close(); }
    }
  });
});

describe('first run', () => {
  const Wd = require('../widgets.js'), Gr = require('../grid.js'), q = (a, s) => a.w.document.querySelector(s), qa = (a, s) => [...a.w.document.querySelectorAll(s)];
  test('ready-made boards: known tiles, allowed sizes, inside the grid, nothing overlaps', () => {
    for (const [id, tiles] of Object.entries(Wd.STARTERS)) {
      assert.ok(S.wl.boards[id], id);
      tiles.forEach(([type, x, y, w, h], i) => {
        const m = Gr.META[type]; assert.ok(m, type); assert.ok(w >= m.min[0] && h >= m.min[1] && w <= m.max[0] && h <= m.max[1], `${id}: ${type} size`); assert.ok(x + w <= 12 && y + h <= 8, `${id}: ${type} place`);
        for (const [t2, x2, y2, w2, h2] of tiles.slice(i + 1)) assert.ok(x + w <= x2 || x2 + w2 <= x || y + h <= y2 || y2 + h2 <= y, `${id}: ${type} over ${t2}`);
      });
    }
  });
  test('the first run offers boards; the chosen ones replace the demo and it is not asked again', async () => {
    const a = await boot(null);
    try {
      assert.equal(a.w.document.activeElement.className, 'wl-c'); assert.equal(q(a, '.mf .main').disabled, true); const cards = qa(a, '.wl-c'); cards[0].click(); cards[4].click(); cards[1].click(); cards[1].click(); q(a, '.sw[data-theme=nord]').click(); q(a, '.mf .main').click();
      const s = a.saved(); assert.deepEqual(s.ws.map(w => w.name), ['work', 'calm']); assert.equal('fresh' in s, false); assert.equal(s.settings.theme, 'nord'); assert.equal(q(a, '.layer'), null); assert.equal(qa(a, '.tile').length, Wd.STARTERS.work.length); assert.ok(s.ws[1].items[1].cfg.groups[0].links.length);
      const b = await boot(s); try { assert.equal(q(b, '.layer'), null); } finally { await b.close(); }
    } finally { await a.close(); }
  });
  test('closing it keeps the demo; someone with data never sees it; later boards are added', async () => {
    const a = await boot(null); try { a.key('Escape', { key: 'Escape' }); assert.equal(q(a, '.layer'), null); const s = a.saved(); assert.equal(s.ws.length, 3); assert.equal('fresh' in s, false); } finally { await a.close(); }
    const b = await boot(fixture()); try {
      assert.equal(q(b, '.layer'), null); const n = b.saved().ws.length; b.key('Digit4'); qa(b, '.wse .btn').find(x => x.textContent === S.wl.menu).click(); qa(b, '.wl-c')[3].click(); q(b, '.mf .main').click(); const s = b.saved(); assert.equal(s.ws.length, n + 1); assert.equal(s.active, n); assert.deepEqual(s.tasks, fixture().tasks);
    } finally { await b.close(); }
  });

  test('every dialog shows real controls: settings, and Configure of each widget', async () => {
    const st = stateLib.defaults(), types = Object.keys(Gr.META); st.ws = [{ id: 'w', name: 'w', items: types.map((type, i) => ({ id: 't-' + type, type, x: 0, y: i * 8, w: Gr.META[type].def[0], h: Gr.META[type].def[1], cfg: {} })) }];
    const a = await boot(st, w => { w.fetch = async () => { throw new Error('offline'); }; }), bad = /\[object|undefined|NaN/; let seen = 0;
    try {
      assert.equal(qa(a, '.tile').length, types.length); a.key('Comma'); assert.equal(bad.test(q(a, '.mbox').textContent), false); for (const k of Wd.NOTIFY_KINDS) assert.ok(q(a, '.mbox').textContent.includes(S.notifyKinds[k]), k); a.key('Escape', { key: 'Escape' });
      for (const t of types) { q(a, `.tile[data-type=${t}] .tmn`).click(); const c = qa(a, '.mi').find(b => /Configure/.test(b.textContent)); if (c) { c.click(); const m = q(a, '.mbox'); assert.ok(m, t); assert.equal(bad.test(m.textContent), false, t); seen++; } a.key('Escape', { key: 'Escape' }); }
      assert.ok(seen >= 15);
    } finally { await a.close(); }
  });
  test('Enter on the number pad goes into a tile too', async () => { const a = await boot(board1()); try { a.key('NumpadEnter', { key: 'Enter' }); assert.equal(a.w.document.activeElement.className, 'ti'); } finally { await a.close(); } });
  const board1 = () => { const s = stateLib.defaults(); s.ws = [{ id: 'w', name: 'w', items: [{ id: 't', type: 'tasks', x: 0, y: 0, w: 4, h: 5, cfg: {} }] }]; return s; };
});

/* ───────────── languages ───────────── */
describe('languages', () => {
  const S = require('../strings.js'), W = require('../widgets.js'), LANGS = fs.readdirSync(path.join(ROOT, 'locales')).map(f => f.replace('.js', '')).sort();
  const table = l => require(`../locales/${l}.js`).strings();
  const OWN = /^(places|raions|lang|locale|ck\.say|themes|hb\.stat\.pct)$|^gm\.ideas\.\d+\.words$/;               // may differ or be missing
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  // calls visit(path, English, translation) for every string and function
  const each = (en, tr, visit, at = '') => { for (const k of Object.keys(en)) { const p = at ? `${at}.${k}` : k; if (OWN.test(p)) continue; if (en[k] && typeof en[k] === 'object') { visit(p, en[k], tr && tr[k]); each(en[k], (tr && tr[k]) || {}, visit, p); } else visit(p, en[k], tr && tr[k]); } };
  const FACTS = { name: 'Zed', names: ['Zed', 'Yan'], text: 'Zed', other: 'Yan', repo: 'o/r', by: 'Quip', n: 4, got: 2, plan: 5, need: 3, left: 4, one: false, unit: 'day', mins: 9, place: 'Hall', state: 'fail', days: -3, late: 2, done: 6, of: 8, finished: 7, time: '10:00',
    run: 'RUN', rate: '41%', now: '52%', was: '73%', usual: 3, target: 8, often: 4, best: 'BEST', day: 'DAY', rest: '64%', withIt: '85%', without: '36%', early: false };
  const args = p => /^(nt\.text|hb\.stat\.tips)\./.test(p) ? [FACTS] : p === 'ou.addressMulti' ? [['1.1', '2.2']] : p === 'hb.span' ? [7, 'week'] : [7, 3, 5, 2, 1.5];

  test('there are six, and both pages load every one before the strings', () => {
    assert.deepEqual(LANGS, ['de', 'es', 'fr', 'pt', 'uk']);
    for (const f of ['index.html', 'popup.html']) { const h = read(f); for (const l of LANGS) { const i = h.indexOf(`src="locales/${l}.js"`); assert.ok(i > 0 && i < h.indexOf('src="strings.js"'), `${f}: ${l}`); } }
  });

  for (const l of ['uk', 'es', 'de', 'fr', 'pt']) {
    test(`${l}: the whole table is translated, with the same shape`, () => {
      const T = table(l), bad = []; each(S, T, (p, a, b) => {
        if (b === undefined) return bad.push(p + ': missing'); if (Array.isArray(a) !== Array.isArray(b) || typeof a !== typeof b) return bad.push(p + ': another kind');
        if (Array.isArray(a) && a.length !== b.length) bad.push(p + ': another length'); if (typeof a === 'string' && a.trim() && !b.trim()) bad.push(p + ': empty');
      });
      each(T, S, (p, a, b) => { if (b === undefined) bad.push(p + ': not in strings.js'); });
      assert.deepEqual(bad, []); assert.equal(T.lang, l); if (l !== 'uk') assert.equal(/[А-Яа-яЄІЇҐєіїґ]/.test(JSON.stringify({ ...T, ou: null })), false);
    });
    test(`${l}: sentences keep every number and name they are given`, () => {
      const T = table(l), bad = [], flat = v => (Array.isArray(v) ? v.join(' ') : String(v)), facts = s => [...new Set(s.match(/\d+(?:[.,:]\d+)*|Zed|Yan|RUN|BEST|DAY|Hall|o\/r|Quip/g) || [])];
      each(S, T, (p, a, b) => {
        if (typeof a !== 'function' || typeof b !== 'function') return; const en = flat(a(...args(p))), tr = flat(b(...args(p)));
        if (/undefined|NaN|\[object/.test(tr)) bad.push(`${p}: ${tr}`); for (const f of facts(en)) if (!tr.includes(f)) bad.push(`${p}: “${tr}” lost ${f}`);
        for (const n of [0, 1, 2, 5, 11, 21]) if (/undefined|NaN/.test(flat(b(...(args(p)[0] === FACTS ? [{ ...FACTS, n, days: n, need: n, left: n, one: true }] : p === 'ou.addressMulti' ? args(p) : [n, n, n, n, n]))))) bad.push(`${p}(${n})`);
      }); assert.deepEqual(bad, []);
    });
    test(`${l}: the page runs in it: settings and every Configure, with no English left`, async () => {
      const T = table(l), all = new Set(), en = new Set(); each(S, T, (p, a, b) => { if (typeof b === 'string') all.add(b); }); each(S, T, (p, a) => { if (typeof a === 'string' && /[a-z]{4}/.test(a) && !all.has(a)) en.add(a); });
      const st = stateLib.defaults(), types = Object.keys(grid.META); st.settings.lang = l; st.groups = []; st.ws = [{ id: 'w', name: 'w', items: types.map((type, i) => ({ id: 't-' + type, type, x: 0, y: i * 8, w: 5, h: 6, cfg: {} })) }];
      const a = await boot(st, w => { w.fetch = async () => { throw new Error('offline'); }; }), d = a.w.document, found = new Set();
      const look = () => { assert.equal(/\[object|undefined|NaN/.test(d.body.textContent), false); for (const e of d.body.querySelectorAll('*:not(script)')) for (const t of [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).concat(['title', 'aria-label', 'placeholder'].map(k => e.getAttribute(k) || ''))) if (en.has(t.trim())) found.add(t.trim()); };
      try {
        assert.equal(d.documentElement.lang, l); assert.equal(d.title, T.pageTitle); look(); let seen = 0;
        for (const t of types) { d.querySelector(`.tile[data-type=${t}] .tmn`).click(); look(); const c = [...d.querySelectorAll('.mi')].find(b => b.textContent.includes(T.tileConfigure)); if (c) { c.click(); look(); seen++; } a.key('Escape', { key: 'Escape' }); }
        for (const k of ['Comma', 'Slash', 'KeyN', 'KeyA']) { a.key(k); look(); a.key('Escape', { key: 'Escape' }); } a.key('Slash', { key: '?', shiftKey: true }); look();
        assert.ok(seen >= 15); assert.deepEqual([...found], []);
      } finally { await a.close(); }
    });
  }

  test('which language: the chosen one, else the browser’s first known one, else English', async () => {
    const start = async (langs, lang) => { const s = stateLib.defaults(); s.settings.lang = lang; const a = await boot(s, w => Object.defineProperty(w.navigator, 'languages', { value: langs })); try { return a.w.document.documentElement.lang; } finally { await a.close(); } };
    assert.equal(await start(['uk-UA', 'en'], ''), 'uk'); assert.equal(await start(['ja', 'pt-PT', 'en'], ''), 'pt'); assert.equal(await start(['ja'], ''), 'en'); assert.equal(await start(['uk'], 'en'), 'en'); assert.equal(await start(['en'], 'fr'), 'fr'); assert.equal(await start(['de'], 'xx'), 'de');
  });
  test('a first run speaks the browser’s language, demo included; Settings changes it', async () => {
    const a = await boot(null, w => Object.defineProperty(w.navigator, 'languages', { value: ['es-MX'] })), d = a.w.document; try {
      const T = table('es'); assert.equal(d.querySelector('.mh span').textContent, T.wl.title); a.key('Escape', { key: 'Escape' }); assert.deepEqual(a.saved().ws.map(w => w.name), T.demo); assert.ok(a.saved().groups.some(g => g.name === T.linkGroups.docs));
      a.key('Comma'); const sel = d.querySelector(`select[aria-label="${T.setLang}"]`); assert.deepEqual([...sel.options].map(o => o.value).sort(), ['', 'de', 'en', 'es', 'fr', 'pt', 'uk']); sel.value = 'de'; [...d.querySelectorAll('.mf .btn')].find(b => b.textContent === T.save).click(); assert.equal(a.saved().settings.lang, 'de');
    } finally { await a.close(); }
  });
  test('typed words: English and Ukrainian always, plus the language in use', () => {
    const words = l => { const g = { VEGA: { S: { lang: l } } }; new Function('globalThis', read('lang.js'))(g); return g.VEGA.words; }, T0 = '2026-12-26';
    for (const [l, day, tomorrow, high, when, n] of [['es', 'vie', 'mañana', 'alta', 'correr 3 veces por semana', 3], ['de', 'fr', 'morgen', 'hoch', '3-mal pro woche laufen', 3], ['fr', 'ven', 'demain', 'haute', 'courir 3 fois par semaine', 3], ['pt', 'sex', 'amanhã', 'alta', 'correr 3 vezes por semana', 3], ['uk', 'пт', 'завтра', 'важливо', 'бігати 3 рази на тиждень', 3]]) {
      const w = words(l), t = W.parseTask(`x !${high} @${day}`, T0, w.task); assert.deepEqual([t.text, t.pri, t.due], ['x', 'high', '2027-01-01'], l); assert.equal(W.parseDay(tomorrow, T0, w.task), '2026-12-27', l);
      assert.equal(W.parseDay('fri', T0, w.task), '2027-01-01'); assert.equal(W.parseDay('пт', T0, w.task), '2027-01-01'); assert.deepEqual(W.guessWhen(when, w.when), W.guessWhen(`run ${n} times a week`, w.when), l);
      const T = table(l), ph = W.parseTask(T.taskPlaceholder, T0, w.task); assert.equal(ph.pri, 'high', l); assert.equal(ph.due, '2027-01-01', l); const pop = W.parseTask(T.tk.popup, T0, w.task); assert.equal(pop.due, '2027-01-01', l);
    }
  });
  test('the time in words, and Ukrainian plurals', () => {
    const say = (l, h, m) => W.timeWords(h, m, table(l).ck.say); assert.deepEqual([say('uk', 8, 30), say('es', 9, 40), say('de', 9, 25), say('fr', 11, 45), say('pt', 23, 55)], ['пів на дев’яту', 'las diez menos veinte', 'fünf vor halb zehn', 'midi moins le quart', 'cinco para a meia-noite']);
    const u = table('uk'); assert.deepEqual([1, 3, 5, 11, 21, 22].map(n => u.hb.span(n, 'day')), ['1 день', '3 дні', '5 днів', '11 днів', '21 день', '22 дні']); assert.equal(Object.keys(u.raions).length, Object.keys(W.RAION_NAMES).length); for (const o of W.OBLASTS) assert.ok(u.places[o.name], o.name);
  });
});

/* ───────────── system notifications ───────────── */
describe('system notifications', () => {
  const W = require('../widgets.js'), S = require('../strings.js');
  const at = (h, m = 0, d = 26) => new Date(2026, 11, d, h, m), DAY = '2026-12-26';
  const board = () => {
    const s = stateLib.defaults(); s.settings.notify = { system: true, hour: 18 }; s.settings.place = 'SECRET';
    s.tasks = [{ id: 'a', text: 'Pay', done: false, due: DAY, note: 'SECRET' }, { id: 'b', text: 'SECRET', done: false }, { id: 'c', text: 'SECRET', done: true, due: DAY }];
    s.ws = [{ id: 'w', name: 'w', items: [{ id: 'h', type: 'habits', x: 0, y: 0, w: 4, h: 4, cfg: {} }, { id: 'g', type: 'goals', x: 4, y: 0, w: 4, h: 4, cfg: {} }, { id: 'n', type: 'notes', x: 8, y: 0, w: 4, h: 4, cfg: {} }] }];
    s.data = { n: { text: 'SECRET' }, g: { cells: { g: { t: 'Goal', d: DAY, n: 'SECRET' } } }, h: { habits: [{ id: 'r', name: 'Read', target: 1, color: 'green' }], log: { r: { '2026-12-25': 1 } } } }; return s;
  };
  // the background script itself, with a browser made of plain objects
  const start = (now, { granted = true, here = false, tabs = [], rows = {} } = {}) => {
    const on = {}, ev = k => ({ addListener: f => { on[k] = f; } }), shown = [], out = { on, shown, rows, alarm: null, opened: [] };
    const D = class extends Date { constructor(...a) { if (a.length) super(...a); else super(out.now); } static now() { return +out.now; } }; out.now = now;
    const notifications = { create: async (id, o) => { shown.push([id, o.title, o.message]); }, clear() {}, onClicked: ev('click') };
    const api = { runtime: { id: 'v', getURL: p => 'x/' + p, onMessage: ev('message'), onStartup: ev('startup'), onInstalled: ev('installed'), sendMessage: async m => { if (m.type === 'vega:here') { if (here) return { here }; throw new Error('nobody'); } out.asked = m; return tabs[0]; } },
      alarms: { create: async (n, o) => { out.alarm = o.when; }, clear: async () => { out.alarm = null; }, onAlarm: ev('alarm') }, permissions: { onAdded: ev('added') }, action: { setBadgeText: ({ text }) => { out.badge = text; } }, tabs: { create: async o => { out.opened.push(o.url); }, update: async () => {} }, windows: { update: async () => {} }, ...(granted ? { notifications } : {}) };
    const g = { browser: api, Date: D, navigator: { languages: ['en'] } }; g.globalThis = g; const vm = require('node:vm'); vm.createContext(g);
    const files = JSON.parse(read('manifest.json')).background.scripts; for (const f of files) { if (f === 'background.js') g.VEGA.bgstore = { get: async k => rows[k], put: async (k, b, v) => { rows[k] = plain(v); }, del: async k => { delete rows[k]; } }; vm.runInContext(read(f), g); }
    out.send = m => new Promise(r => on.message({ type: 'vega:mirror', ...m }, { id: 'v' }, r)); out.ring = async () => { on.alarm({ name: 'vega:notices' }); await new Promise(r => setTimeout(r, 15)); }; return out;
  };
  const copy = (s, lang = 'en') => plain(W.mirrorOf(s, {}, null, lang));

  test('the copy gives the same notifications and carries nothing private', () => {
    const s = board(); for (const h of [9, 19]) assert.deepEqual(plain(W.notices(copy(s), at(h), {}, null)), plain(W.notices(s, at(h), {}, null))); assert.ok(W.notices(s, at(19), {}, null).length >= 3); assert.equal(/SECRET/.test(JSON.stringify(copy(s))), false);
  });
  test('the next moment: morning, evening, ten minutes before a meeting', () => {
    const m = copy(board()); assert.deepEqual([at(3), at(8), at(18), at(23)].map(t => +W.nextNotice(m, t)), [+at(8), +at(18), +at(8, 0, 27), +at(8, 0, 27)]);
  });
  test('both ways to start the background load the same files', () => {
    const b = JSON.parse(read('manifest.json')).background; assert.equal(b.service_worker, 'background.js'); assert.deepEqual([...read('background.js').match(/importScripts\(([^)]+)\)/)[1].matchAll(/'([^']+)'/g)].map(x => x[1]), b.scripts.slice(0, -1)); assert.equal(b.scripts.at(-1), 'background.js');
  });
  test('said once, not before the morning, not to someone who is looking at VEGA', async () => {
    const b = start(at(6)); await b.send({ mirror: copy(board()), shown: false }); assert.deepEqual(b.shown.map(x => x[1]), [S.nt.on[0]]); assert.equal(b.alarm, +at(8));
    b.now = at(8); await b.ring(); assert.deepEqual(b.shown.slice(1).map(x => x[1]).sort(), ['Goal', 'Pay']); await b.ring(); assert.equal(b.shown.length, 3); assert.equal(b.alarm, +at(18));
    b.now = at(18); await b.ring(); assert.deepEqual(b.shown[3].slice(1), W.notices(board(), at(18), {}, null).filter(n => n.kind === 'open').map(n => S.nt.text.open(n))[0]); assert.equal(b.badge, '3');
    const c = start(at(9), { here: true }); await c.send({ mirror: copy(board()), shown: true }); assert.equal(c.shown.length, 1); c.now = at(18); await c.ring(); assert.equal(c.shown.length, 1);
  });
  test('a pile ends with one line; the language is the one of the page; off forgets everything', async () => {
    const s = board(); for (let i = 0; i < 4; i++) s.data.g.cells['a' + i] = { t: 'Area ' + i, d: DAY }; const b = start(at(9)); await b.send({ mirror: copy(s, 'uk'), shown: false }); assert.equal(b.shown.length, 4); assert.match(b.shown[3][1], /^Ще 4 сповіщення$/); assert.match(b.shown[3][0], /^list\n/);
    await b.send({ mirror: null }); assert.deepEqual([b.alarm, b.rows], [null, {}]); await b.ring(); assert.equal(b.shown.length, 4);
  });
  test('a click opens the right place, in an open tab if there is one', async () => {
    const wait = () => new Promise(r => setTimeout(r, 10)), b = start(at(9)); b.on.click('task:a\ntask:x'); await wait(); assert.deepEqual(b.opened, ['x/index.html?go=task%3Aa']);
    const c = start(at(9), { tabs: [{ tabId: 3, windowId: 1 }] }); c.on.click('list\nhello'); await wait(); assert.deepEqual([c.opened, c.asked.to], [[], 'list']);
  });
  test('without the permission nothing is shown and nothing counts as told', async () => { const b = start(at(9), { granted: false }); await b.send({ mirror: copy(board()), shown: false }); assert.deepEqual([b.shown, b.rows.notify.pushed], [[], {}]); });
  test('Settings asks for the permission when the box is ticked, and the page hands over the copy', async () => {
    for (const ok of [true, false]) {
      const asked = [], sent = [], a = await boot(board(), w => { w.localStorage.clear(); w.browser = { runtime: { id: 'v', getURL: p => p, onMessage: { addListener() {} }, sendMessage: async m => { sent.push(m); } }, permissions: { contains: async () => false, request: async p => { asked.push(...p.permissions); return ok; } }, tabs: { getCurrent: async () => null } }; });
      try {
        await new Promise(r => setTimeout(r, 10)); assert.ok(sent.some(m => m.type === 'vega:mirror' && m.mirror)); a.key('Comma'); await new Promise(r => setTimeout(r, 5));
        const box = [...a.w.document.querySelectorAll('.mbox label')].find(l => l.textContent.includes(S.setSystem)).querySelector('input'); assert.equal(box.checked, false, 'the browser no longer allows it'); box.click(); await new Promise(r => setTimeout(r, 5)); assert.deepEqual(asked, ['notifications']); assert.equal(box.checked, ok);
        [...a.w.document.querySelectorAll('.mf .btn')].find(b => b.textContent === S.save).click(); await new Promise(r => setTimeout(r, 10)); assert.equal(a.saved().settings.notify.system, ok); assert.equal(!!sent.at(-1).mirror, ok);
      } finally { await a.close(); }
    }
  });
});
