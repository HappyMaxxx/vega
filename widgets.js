/* VEGA widget helpers: pure logic for the clock styles, world clocks, countdown, currency rates, links layout
   and the ambient sound engine. No DOM. Classic script + Node-compatible, so the tests can run it. */
(function (g) {
'use strict';

const GEO = (typeof require === 'function' && typeof module !== 'undefined') ? require('./geo.js') : g.VEGA.geo;
const pad = n => String(n).padStart(2, '0');
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const pick = (v, list, d) => list.includes(v) ? v : d;
const int = (v, d, lo, hi) => { const n = Math.round(+v); return Number.isFinite(n) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';

/* ───────────── clock ───────────── */
const CLOCK_STYLES = ['standard', 'large', 'minimal', 'stacked', 'analog', 'binary', 'words'];
const ALIGN_H = ['left', 'center', 'right'], ALIGN_V = ['top', 'middle', 'bottom'];
const DATE_FORMATS = ['long', 'short', 'numeric', 'none'], WEIGHTS = ['light', 'regular', 'bold'];

// Defaults reproduce the look of the clock before it had settings.
function clockCfg(c) {
  c = isObj(c) ? c : {};
  return {
    name: str(c.name, 40),
    style: pick(c.style, CLOCK_STYLES, 'standard'),
    align: pick(c.align, ALIGN_H, 'left'),
    valign: pick(c.valign, ALIGN_V, 'middle'),
    weight: pick(c.weight, WEIGHTS, 'regular'),
    date: pick(c.date, DATE_FORMATS, 'long'),
    hour12: !!c.hour12,
    seconds: c.seconds !== false,
    progress: c.progress !== false,
  };
}

function clockParts(d, hour12) {
  const h = d.getHours();
  return {
    hh: hour12 ? String(((h + 11) % 12) + 1) : pad(h),
    mm: pad(d.getMinutes()), ss: pad(d.getSeconds()),
    ampm: hour12 ? (h < 12 ? 'AM' : 'PM') : '',
  };
}

const HOUR_WORDS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
const MIN_WORDS = { 5: 'five past', 10: 'ten past', 15: 'quarter past', 20: 'twenty past', 25: 'twenty-five past', 30: 'half past', 35: 'twenty-five to', 40: 'twenty to', 45: 'quarter to', 50: 'ten to', 55: 'five to' };
// "quarter past nine": rounds to the nearest five minutes.
// `say(hour, minutes)` puts the rounded time into words of another language.
function timeWords(h, m, say) {
  let r = Math.round(m / 5) * 5, hh = h;
  if (r === 60) { r = 0; hh = (h + 1) % 24; }
  if (say) return say(hh, r);
  if (r === 0 && hh === 0) return 'midnight';
  if (r === 0 && hh === 12) return 'noon';
  const word = x => HOUR_WORDS[x % 12];
  if (r === 0) return `${word(hh)} o’clock`;
  return r > 30 ? `${MIN_WORDS[r]} ${word(hh + 1)}` : `${MIN_WORDS[r]} ${word(hh)}`;
}

// Binary-coded decimal: one column of four bits per digit, most significant bit first.
const bcd = digits => digits.map(c => { const n = +c; return [8, 4, 2, 1].map(b => (n & b) ? 1 : 0); });

const analogAngles = d => {
  const s = d.getSeconds(), m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
  return { hour: h * 30, minute: m * 6, second: s * 6 };
};

function dateText(d, fmt, locale) {
  if (fmt === 'none') return '';
  const o = fmt === 'short' ? { weekday: 'short', day: 'numeric', month: 'short' }
    : fmt === 'numeric' ? { day: '2-digit', month: '2-digit', year: 'numeric' }
      : { weekday: 'long', day: 'numeric', month: 'long' };
  return new Intl.DateTimeFormat(locale, o).format(d);
}

/* ───────────── world clocks ───────────── */
const COMMON_ZONES = ['UTC', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Warsaw', 'Europe/Kyiv', 'Europe/Istanbul', 'Asia/Dubai', 'Asia/Kolkata',
  'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'America/Sao_Paulo', 'America/New_York', 'America/Chicago', 'America/Denver',
  'America/Los_Angeles', 'America/Toronto'];

const validZone = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return typeof tz === 'string' && tz.length > 0; } catch { return false; } };
const zoneLabel = tz => String(tz).split('/').pop().replace(/_/g, ' ');

const DEFAULT_ZONES = [{ tz: 'America/New_York', label: '' }, { tz: 'Europe/London', label: '' }, { tz: 'Asia/Tokyo', label: '' }];

function worldCfg(c) {
  c = isObj(c) ? c : {};
  const src = Array.isArray(c.zones) ? c.zones : DEFAULT_ZONES;
  const zones = [];
  for (const z of src) {
    if (!isObj(z) || !validZone(z.tz) || zones.length >= 8) continue;
    zones.push({ tz: z.tz, label: str(z.label, 24) });
  }
  return { name: str(c.name, 40), zones, hour12: !!c.hour12, seconds: !!c.seconds, offsets: c.offsets !== false, local: c.local !== false };
}

const wallParts = (tz, date) => {
  const o = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date))
    if (p.type !== 'literal') o[p.type] = +p.value;
  return o;
};
const wallMs = p => Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);

// Time in `tz` at `date`, how far it is from this computer's time, and whether it is another calendar day.
function zoneNow(tz, date) {
  const w = wallParts(tz, date), utcSec = Math.floor(date.getTime() / 1000) * 1000;
  const off = Math.round((wallMs(w) - utcSec) / 60000), localOff = -date.getTimezoneOffset();
  const L = { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: 0, minute: 0, second: 0 };
  const dayDiff = Math.round((Date.UTC(w.year, w.month - 1, w.day) - wallMs(L)) / 864e5);
  return { hour: w.hour % 24, minute: w.minute, second: w.second, offsetMin: off, diffMin: off - localOff, dayDiff };
}

const UNITS = { h: 'h', m: 'm', same: 'same time' };
function diffText(min, u = UNITS) {
  if (!min) return u.same;
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return (min < 0 ? '−' : '+') + (h ? h + u.h : '') + (h && m ? ' ' : '') + (m ? m + u.m : '');
}

/* ───────────── countdown ───────────── */
function parseLocal(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return null;
  const t = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  const hh = t ? +t[1] : 0, mi = t ? +t[2] : 0;
  const d = new Date(+m[1], +m[2] - 1, +m[3], hh, mi, 0, 0);
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3] || hh > 23 || mi > 59) return null;
  return d;
}

function countdownCfg(c) {
  c = isObj(c) ? c : {};
  const used = new Set();
  const events = (Array.isArray(c.events) ? c.events : []).filter(isObj).slice(0, 12).map(e => {
    let id = typeof e.id === 'string' && e.id ? e.id : Math.random().toString(36).slice(2, 8);
    if (used.has(id)) id = Math.random().toString(36).slice(2, 8);
    used.add(id);
    return { id, name: str(e.name, 40), date: str(e.date, 10), time: /^\d{1,2}:\d{2}$/.test(e.time || '') ? e.time : '', yearly: !!e.yearly };
  }).filter(e => parseLocal(e.date, e.time));
  return { name: str(c.name, 40), events, detail: pick(c.detail, ['days', 'full'], 'days'), hidePast: !!c.hidePast, order: pick(c.order, ['soonest', 'manual'], 'soonest') };
}

const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const calDays = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);

// Where an event stands right now. Yearly events roll to their next occurrence; all-day events count calendar days.
function countdown(ev, now) {
  let t = parseLocal(ev.date, ev.time);
  if (!t) return null;
  const timed = !!ev.time;
  if (ev.yearly) {
    const base = parseLocal(ev.date, ev.time), keep = d => timed ? d.getTime() >= now.getTime() : calDays(now, d) >= 0;
    t = new Date(now.getFullYear(), base.getMonth(), base.getDate(), base.getHours(), base.getMinutes(), 0, 0);
    if (!keep(t)) t = new Date(now.getFullYear() + 1, base.getMonth(), base.getDate(), base.getHours(), base.getMinutes(), 0, 0);
  }
  const ms = t.getTime() - now.getTime(), days = calDays(now, t);
  const today = !timed && days === 0;
  const past = timed ? ms < 0 : days < 0;
  const a = Math.abs(ms), tot = Math.floor(a / 1000);
  return { target: t, ms, past, today, days, absDays: Math.abs(days), d: Math.floor(tot / 86400), h: Math.floor(tot % 86400 / 3600), m: Math.floor(tot % 3600 / 60), s: tot % 60, timed };
}

function sortEvents(events, now, order) {
  const list = events.map(e => ({ e, c: countdown(e, now) })).filter(x => x.c);
  if (order === 'manual') return list;
  const key = x => (x.c.past ? 1e15 : 0) + Math.abs(x.c.ms);
  return list.sort((a, b) => key(a) - key(b));
}

/* ───────────── currency rates (National Bank of Ukraine open data) ───────────── */
const NBU = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json';
const nbuDate = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const CODE = /^[A-Z]{3}$/;

// -> { date: 'YYYY-MM-DD', rates: { USD: 41.2, ... } } in hryvnia per one unit; UAH itself is always 1.
function parseNbu(json) {
  if (!Array.isArray(json)) return null;
  const rates = { UAH: 1 };
  let date = '';
  for (const r of json) {
    if (!isObj(r) || !CODE.test(r.cc) || !(+r.rate > 0)) continue;
    rates[r.cc] = +r.rate;
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(r.exchangedate || '');
    if (m && !date) date = `${m[3]}-${m[2]}-${m[1]}`;
  }
  return Object.keys(rates).length > 1 ? { date, rates } : null;
}

// Monobank: a public list of buy/sell prices against the hryvnia, keyed by ISO numeric currency codes.
const MONO = 'https://api.monobank.ua/bank/currency';
const ISO_NUM = { 840: 'USD', 978: 'EUR', 826: 'GBP', 985: 'PLN', 756: 'CHF', 392: 'JPY', 203: 'CZK', 36: 'AUD', 124: 'CAD', 156: 'CNY', 949: 'TRY', 348: 'HUF', 752: 'SEK', 578: 'NOK', 208: 'DKK', 981: 'GEL', 498: 'MDL', 944: 'AZN', 51: 'AMD', 398: 'KZT', 784: 'AED', 376: 'ILS', 356: 'INR', 702: 'SGD', 410: 'KRW', 986: 'BRL', 946: 'RON', 975: 'BGN' };
// -> { USD: { buy, sell } | { cross } } for pairs against UAH (980). "buy" is the price the bank pays you, "sell" the price you pay.
function parseMono(json) {
  if (!Array.isArray(json)) return null;
  const rows = {};
  for (const r of json) {
    if (!isObj(r) || r.currencyCodeB !== 980 || !ISO_NUM[r.currencyCodeA]) continue;
    const code = ISO_NUM[r.currencyCodeA];
    if (+r.rateBuy > 0 && +r.rateSell > 0) rows[code] = { buy: +r.rateBuy, sell: +r.rateSell };
    else if (+r.rateCross > 0) rows[code] = { cross: +r.rateCross };
  }
  return Object.keys(rows).length ? rows : null;
}

// Binance public market data (no key): the best bid is what you get when you sell, the best ask is what you pay.
const BINANCE = 'https://data-api.binance.vision/api/v3/ticker/24hr?symbol=';
const COIN = /^[A-Z0-9]{2,10}$/, QUOTES = ['USDT', 'EUR', 'UAH'];
function parseTicker(j) {
  if (!isObj(j) || !(+j.lastPrice > 0)) return null;
  return { last: +j.lastPrice, bid: +j.bidPrice > 0 ? +j.bidPrice : null, ask: +j.askPrice > 0 ? +j.askPrice : null, change: Number.isFinite(+j.priceChangePercent) ? +j.priceChangePercent : null };
}

const convert = (rates, amount, from, to) => rates && rates[from] && rates[to] ? amount * rates[from] / rates[to] : null;

function ratesCfg(c) {
  c = isObj(c) ? c : {};
  const codes = [];
  for (const x of Array.isArray(c.codes) ? c.codes : ['USD', 'EUR']) {
    const up = String(x).trim().toUpperCase();
    if (CODE.test(up) && !codes.includes(up) && codes.length < 8) codes.push(up);
  }
  const base = CODE.test(String(c.base || '').toUpperCase()) ? String(c.base).toUpperCase() : 'UAH';
  const amount = Number.isFinite(+c.amount) && +c.amount > 0 && +c.amount <= 1e9 ? +c.amount : 1;
  const coins = [];
  for (const x of Array.isArray(c.coins) ? c.coins : ['BTC', 'ETH']) {
    const up = String(x).trim().toUpperCase();
    if (COIN.test(up) && !coins.includes(up) && coins.length < 8) coins.push(up);
  }
  return { name: str(c.name, 40), source: pick(c.source, ['nbu', 'mono', 'crypto'], 'nbu'), base, codes, coins, quote: pick(c.quote, QUOTES, 'USDT'), amount, decimals: int(c.decimals, 2, 0, 6), change: c.change !== false };
}

/* ───────────── links layout ───────────── */
const LINK_LAYOUTS = ['columns', 'list', 'chips'], LINK_ICONS = ['dot', 'letter', 'none'], LINK_SIZES = ['small', 'normal', 'large'];
const LINK_COLORS = ['', 'accent', 'green', 'aqua', 'blue', 'purple', 'yellow', 'hot', 'red'];
const LINKS_GROUPS_MAX = 20, LINKS_PER_GROUP_MAX = 40;        // generous: this is the tile's own list now, not a shared pool
const newGroupId = () => 'g' + Math.random().toString(36).slice(2, 9);

// Each Links tile owns its groups (since 0.7.0 — see docs/WIDGETS.md). A group with no name and no links is
// dropped, same as an empty place/event elsewhere; a link needs a name and an http(s) address to survive.
function linkGroups(raw) {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.filter(isObj).slice(0, LINKS_GROUPS_MAX).map(g => {
    const name = str(g.name, 40);
    const links = (Array.isArray(g.links) ? g.links : []).filter(isObj)
      .map(l => ({ name: str(l.name, 60), url: typeof l.url === 'string' ? l.url.trim() : '', color: pick(l.color, LINK_COLORS, '') }))
      .filter(l => l.name && /^https?:\/\/\S+$/i.test(l.url))
      .slice(0, LINKS_PER_GROUP_MAX)
      .map(l => ({ name: l.name, url: l.url, ...(l.color ? { color: l.color } : {}) }));
    return { id: typeof g.id === 'string' && g.id ? g.id : newGroupId(), name, links };
  }).filter(g => g.name || g.links.length);
  return out.length ? out : undefined;
}

function linksCfg(c) {
  c = isObj(c) ? c : {};
  return {
    ...c,
    name: str(c.name, 40),
    groups: linkGroups(c.groups),
    layout: pick(c.layout, LINK_LAYOUTS, 'columns'),
    cols: int(c.cols, 0, 0, 4),
    align: pick(c.align, ALIGN_H, 'left'),
    icons: pick(c.icons, LINK_ICONS, 'dot'),
    size: pick(c.size, LINK_SIZES, 'normal'),
    color: pick(c.color, LINK_COLORS, ''),
    headers: c.headers !== false,
    newTab: !!c.newTab,
  };
}

/* ───────────── ambient sounds: real recordings streamed on demand, plus synthesised noise ───────────── */
// Public-domain / CC0 recordings hosted on archive.org (credits in docs/WIDGETS.md). Nothing is requested until you press Play
// with that sound above zero. Browsers load <audio> from any https host, so no extension permission is involved.
const IA = 'https://archive.org/download/';
const STREAMS = {
  rain:    { url: IA + 'naturesounds-soundtheraphy/Light%20Gentle%20Rain.ogg' },
  thunder: { url: IA + 'thunderstorm_ms_relax_water/thunderstorm.ogg' },
  wind:    { url: IA + 'soundica-fs-447408-tedellis-binaural-wind-sounds-birds-woods-mp3/447408.mp3' },
  ocean:   { url: IA + 'ocean-sea-sounds/Gentle%20Ocean.ogg' },
  stream:  { url: IA + 'naturesounds-soundtheraphy/Relaxing%20Nature%20Sounds%20-%20Trickling%20Stream%20Sounds%20%26%20Birds.ogg' },
  forest:  { url: IA + 'naturesounds-soundtheraphy/Relaxing%20Nature%20Sounds%20-%20Birdsong%20Sound.ogg' },
  fire:    { url: IA + 'FireFavorite/Fire%20Favorite.ogg' },
};
const SYNTH = ['white', 'pink', 'brown'];
const SOUNDS = [...Object.keys(STREAMS), ...SYNTH];
const SLEEP_OPTIONS = [0, 15, 30, 45, 60, 90];
const CUSTOM_MAX = 6;

function ambientCfg(c) {
  c = isObj(c) ? c : {};
  const custom = [], used = new Set();
  for (const x of Array.isArray(c.custom) ? c.custom : []) {
    if (!isObj(x) || custom.length >= CUSTOM_MAX) continue;
    const url = str(x.url, 500), name = str(x.name, 24);
    if (!/^https:\/\/[^\s/]+\S*$/i.test(url) || !name) continue;
    let id = /^c[a-z0-9]{3,8}$/.test(x.id || '') ? x.id : 'c' + Math.random().toString(36).slice(2, 7);
    if (used.has(id)) id = 'c' + Math.random().toString(36).slice(2, 7);
    used.add(id); custom.push({ id, name, url });
  }
  const known = [...SOUNDS, ...custom.map(x => x.id)];
  const sounds = [], src = Array.isArray(c.sounds) ? c.sounds : ['rain', 'thunder', 'wind', 'ocean', 'fire', 'brown'];
  for (const s of src) if (known.includes(s) && !sounds.includes(s)) sounds.push(s);
  const lv = isObj(c.levels) ? c.levels : { rain: 0.6 };
  const levels = {};
  for (const s of known) { const v = +lv[s]; levels[s] = Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 100) / 100)) : 0; }
  const m = +c.master;
  return { name: str(c.name, 40), sounds, custom, levels, master: Number.isFinite(m) && c.master !== '' && c.master !== null ? Math.min(1, Math.max(0, m)) : 0.8, sleepMin: SLEEP_OPTIONS.includes(+c.sleepMin) ? +c.sleepMin : 0, withTimer: !!c.withTimer };
}

function noiseData(kind, n) {
  const a = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') a[i] = w;
    else if (kind === 'pink') {                      // Paul Kellet's refined filter
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      a[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    } else { last = (last + 0.02 * w) / 1.02; a[i] = last * 3.5; }   // brown
  }
  return a;
}

// One engine per tile. Nothing is created or requested until play(): browsers only allow audio after a click or key press.
// `Ctor` is the AudioContext class (for the noises), `makeAudio()` returns an <audio>-like element (for the streams).
function createAmbient(Ctor, makeAudio) {
  let ctx = null, master = null, playing = false, level = 0.8;
  const levels = {}, customUrls = {}, noise = {}, streams = {}, failed = new Set();
  const NOISE_GAIN = { white: 0.35, pink: 0.6, brown: 0.9 };
  const clamp01 = v => Math.min(1, Math.max(0, v));
  const urlOf = id => customUrls[id] || (STREAMS[id] && STREAMS[id].url) || '';
  const isNoise = id => SYNTH.includes(id);

  function buildNoise() {
    if (ctx || !Ctor) return;
    ctx = new Ctor();
    master = ctx.createGain(); master.gain.value = level; master.connect(ctx.destination);
    for (const id of SYNTH) {
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 6) || 1, ctx.sampleRate || 44100);
      buf.getChannelData(0).set(noiseData(id, buf.length));
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const out = ctx.createGain(); out.gain.value = (levels[id] || 0) * NOISE_GAIN[id];
      src.connect(out); out.connect(master); src.start();
      noise[id] = { src, out };
    }
  }
  function syncStream(id) {
    const lv = levels[id] || 0, url = urlOf(id);
    let s = streams[id];
    if (!url) return;
    if (!playing || lv <= 0) { if (s) s.el.pause(); return; }
    if (!s || s.url !== url) {
      if (s) { s.el.pause(); }
      const el = makeAudio();
      el.loop = true; el.preload = 'none';
      el.addEventListener('error', () => { failed.add(id); if (api.onChange) api.onChange(id); });
      el.addEventListener('playing', () => { if (failed.delete(id) && api.onChange) api.onChange(id); });
      el.src = url;
      s = streams[id] = { el, url };
    }
    s.el.volume = clamp01(lv * level);
    if (s.el.paused) { failed.delete(id); const p = s.el.play(); if (p && p.catch) p.catch(() => { failed.add(id); if (api.onChange) api.onChange(id); }); }
  }
  const syncAll = () => { for (const id of Object.keys(levels)) if (!isNoise(id)) syncStream(id); };

  const api = {
    onChange: null,
    get playing() { return playing; },
    failed: id => failed.has(id),
    setSources(list) { for (const k of Object.keys(customUrls)) delete customUrls[k]; for (const x of list) customUrls[x.id] = x.url; },
    setLevels(map) { for (const id of Object.keys(map)) api.setLevel(id, map[id]); },
    setLevel(id, v) {
      levels[id] = +v || 0;
      if (isNoise(id)) { if (noise[id]) noise[id].out.gain.value = levels[id] * NOISE_GAIN[id]; } else if (playing) syncStream(id);
    },
    setMaster(v) { level = +v || 0; if (master) master.gain.value = level; for (const [id, s] of Object.entries(streams)) s.el.volume = clamp01((levels[id] || 0) * level); },
    async play() {
      playing = true;
      buildNoise();
      syncAll();
      if (ctx && ctx.resume) await ctx.resume();
    },
    async pause() { playing = false; for (const s of Object.values(streams)) s.el.pause(); if (ctx && ctx.suspend) await ctx.suspend(); },
    destroy() {
      playing = false;
      for (const s of Object.values(streams)) { s.el.pause(); s.el.removeAttribute('src'); if (s.el.load) s.el.load(); }
      for (const k of Object.keys(streams)) delete streams[k];
      for (const n of Object.values(noise)) { try { n.src.stop(); } catch { /* not started */ } }
      for (const k of Object.keys(noise)) delete noise[k];
      if (ctx && ctx.close) { try { ctx.close(); } catch { /* already closed */ } }
      ctx = null; master = null;
    },
  };
  return api;
}

/* ───────────── air-raid alerts (Ukraine): alerts.in.ua status per oblast, a schematic map, and an estimate
   derived only from how the alert area has been spreading (no live target feed is publicly available; see
   docs/WIDGETS.md). Everything here is pure: the fetch, the SVG and the polling live in app.js. ───────────── */
// Order fixed by the alerts.in.ua API (the 27-character status string): index == position in that string.
// Coordinates are each oblast's approximate centre, used only for distance and direction, not as a legal boundary.
const OBLASTS = [
  { id: 'crimea', name: 'Crimea', lat: 45.3, lon: 34.4 },
  { id: 'volyn', name: 'Volyn', lat: 50.75, lon: 25.3 },
  { id: 'vinnytsia', name: 'Vinn\u0079tsia', lat: 49.2, lon: 28.5 },
  { id: 'dnipropetrovsk', name: 'Dnipropetrovsk', lat: 48.45, lon: 35.0 },
  { id: 'donetsk', name: 'Donetsk', lat: 48.0, lon: 37.8 },
  { id: 'zhytomyr', name: 'Zhytomyr', lat: 50.6, lon: 28.7 },
  { id: 'zakarpattia', name: 'Zakarpattia', lat: 48.4, lon: 23.2 },
  { id: 'zaporizhzhia', name: 'Zaporizhzhia', lat: 47.3, lon: 35.8 },
  { id: 'ivano-frankivsk', name: 'Ivano-Frankivsk', lat: 48.7, lon: 24.7 },
  { id: 'kyiv-city', name: 'Kyiv (city)', lat: 50.45, lon: 30.52 },
  { id: 'kyiv-oblast', name: 'Kyiv Oblast', lat: 50.6, lon: 30.3 },
  { id: 'kirovohrad', name: 'Kirovohrad', lat: 48.5, lon: 32.3 },
  { id: 'luhansk', name: 'Luhansk', lat: 48.9, lon: 39.3 },
  { id: 'lviv', name: 'Lviv', lat: 49.9, lon: 24.2 },
  { id: 'mykolaiv', name: 'Mykolaiv', lat: 47.1, lon: 31.6 },
  { id: 'odesa', name: 'Odesa', lat: 46.6, lon: 30.2 },
  { id: 'poltava', name: 'Poltava', lat: 49.6, lon: 34.5 },
  { id: 'rivne', name: 'Rivne', lat: 50.8, lon: 26.4 },
  { id: 'sevastopol', name: 'Sevastopol', lat: 44.6, lon: 33.5 },
  { id: 'sumy', name: 'Sumy', lat: 50.9, lon: 34.8 },
  { id: 'ternopil', name: 'Ternopil', lat: 49.5, lon: 25.6 },
  { id: 'kharkiv', name: 'Kharkiv', lat: 49.9, lon: 36.3 },
  { id: 'kherson', name: 'Kherson', lat: 46.6, lon: 33.0 },
  { id: 'khmelnytskyi', name: 'Khmelnytskyi', lat: 49.4, lon: 26.9 },
  { id: 'cherkasy', name: 'Cherkasy', lat: 49.3, lon: 31.9 },
  { id: 'chernivtsi', name: 'Chernivtsi', lat: 48.3, lon: 25.9 },
  { id: 'chernihiv', name: 'Chernihiv', lat: 51.5, lon: 31.3 },
];
const OBLAST_BY_ID = Object.fromEntries(OBLASTS.map((o, i) => [o.id, i]));
const CODE_LEVEL = { R: 'red', Y: 'yellow', P: 'partial', N: null };          // v2 active_air_raid_alerts_by_oblast.json
const ALERTS_ENDPOINT = 'https://api.alerts.in.ua/v2/iot/active_air_raid_alerts_by_oblast.json';
// Two interchangeable status sources, per tile: the official API (a personal token, oblast *and* partial status),
// or kudyletyt.com's own mirror of it (no token; matched by region id against its own oblast/raion hierarchy, so
// whole-oblast and partial status both work, and — unlike the official API — individual raions too).
const ALERTS_SOURCES = ['alertsinua', 'kudyletyt'];
const KUDYLETYT_ALERTS_ENDPOINT = 'https://api.kudyletyt.com/alerts';
const ALERTS_PINNED_MAX = 6, ALERTS_PLACES_MAX = 8, ALERTS_FRESH_MIN = 90;    // an event older than this no longer drives an estimate
const RAION_PINNED_MAX = 6;    // raions pinned inside a drilled-into oblast, separate from the oblast cap above
const THREAT_TYPES = ['drone', 'cruise', 'ballistic'];
// Typical published speeds (km/h), editable per tile. Rough and public: not a substitute for an official source.
const THREAT_SPEEDS = { drone: 170, cruise: 880, ballistic: 4800 };

// The 27-char string from the API -> one row per oblast, in the fixed order above.
function parseOblastString(str) {
  if (typeof str !== 'string' || str.length !== OBLASTS.length) return null;
  return OBLASTS.map((o, i) => {
    const code = str[i], level = CODE_LEVEL[code];
    return { ...o, idx: i, code, level, active: code !== 'N' && code !== undefined };
  });
}

function haversineKm(a, b) {
  const R = 6371, rad = d => d * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
const minutesRemaining = (distanceKm, speedKmh, elapsedMin) => distanceKm / speedKmh * 60 - elapsedMin;
const nearestPinnedKm = (idx, pinnedIdx) => pinnedIdx.length ? Math.min(...pinnedIdx.map(p => haversineKm(OBLASTS[idx], OBLASTS[p]))) : null;

// A rough, honestly-banded estimate (±30%) for how soon a spreading alert might reach `targetIdx`, from the most
// recent still-fresh activation of another oblast. Returns null when there is nothing fresh enough to go on, or
// when the model already expects the alert to have arrived (an overdue guess is worse than no guess).
function estimateFromEvents(events, targetIdx, speedKmh, now) {
  const fresh = events.filter(e => e.idx !== targetIdx && (now - e.at) / 60000 <= ALERTS_FRESH_MIN).sort((a, b) => b.at - a.at);
  if (!fresh.length) return null;
  const e = fresh[0], elapsed = (now - e.at) / 60000, remaining = minutesRemaining(haversineKm(OBLASTS[e.idx], OBLASTS[targetIdx]), speedKmh, elapsed);
  if (remaining <= 0) return null;
  return { minLeft: Math.max(1, Math.round(remaining * 0.7)), maxLeft: Math.round(remaining * 1.3), fromIdx: e.idx };
}
// Same shape, from a threat point and time you set by hand (e.g. from a channel you follow) instead of the alert feed.
function estimateFromManual(manual, targetIdx, speedKmh, now) {
  if (!manual || !(manual.idx >= 0)) return null;
  const elapsed = (now - manual.setAt) / 60000, remaining = minutesRemaining(haversineKm(OBLASTS[manual.idx], OBLASTS[targetIdx]), speedKmh, elapsed);
  if (remaining <= 0) return null;
  return { minLeft: Math.max(1, Math.round(remaining * 0.7)), maxLeft: Math.round(remaining * 1.3), fromIdx: manual.idx };
}
// 'comfortable' (plenty of margin), 'tight' (cutting it close), 'wait' (would not make it), 'unknown' (no estimate yet).
const tripCompare = (remainingMin, tripMin, margin = 10) => remainingMin == null ? 'unknown' : tripMin + margin <= remainingMin ? 'comfortable' : tripMin <= remainingMin ? 'tight' : 'wait';

// Equirectangular projection (longitude scaled by latitude, so the shape is not stretched) into a fixed, testable
// coordinate space. The map in app.js just reads x/y; nothing here touches the DOM.
// The map's coordinate space and projection come from geo.js (baked from the real oblast outlines), so a point
// projected here lines up exactly with the boundary paths it draws alongside.
const ALERTS_SPACE = GEO.SPACE;
function projectPoint(lat, lon) {
  const t = GEO.XFORM;
  return { x: t.ox + (lon * t.cos - t.x0) * t.s, y: t.oy + (-lat - t.y0) * t.s };
}
function projectOblasts() {
  return OBLASTS.map((o, i) => ({ ...o, idx: i, ...projectPoint(o.lat, o.lon) }));
}
// The on-screen bounding box ([minX,minY,maxX,maxY]) that contains every one of the given oblasts' (or raions') real
// outlines (not just their centre points), padded a little. Falls back to the whole map when the list is empty.
// ids can mix oblast ids ('poltava') and raion region ids ('107') — whichever table has it wins.
function fitBounds(ids, padding = 18) {
  if (!ids.length) return [0, 0, ALERTS_SPACE.w, ALERTS_SPACE.h];
  const boxes = ids.map(id => GEO.BBOX[id] || GEO.RAION_BBOX[id]).filter(Boolean);
  if (!boxes.length) return [0, 0, ALERTS_SPACE.w, ALERTS_SPACE.h];
  const x0 = Math.min(...boxes.map(b => b[0])) - padding, y0 = Math.min(...boxes.map(b => b[1])) - padding;
  const x1 = Math.max(...boxes.map(b => b[2])) + padding, y1 = Math.max(...boxes.map(b => b[3])) + padding;
  return [x0, y0, x1, y1];
}
// The raion region ids (that have geometry) belonging to one oblast, given the id -> oblast lookup the alert source
// builds from kudyletyt.com's region hierarchy. Used to draw and pin raions once a single oblast is zoomed into.
function raionsInOblast(oblastId, regionOblast) {
  return Object.keys(GEO.RAION_PATHS).filter(rid => regionOblast[rid] === oblastId);
}
// A source that only ever reports status at State (oblast) or District (raion) level, never both together, leaves
// an oblast reading as merely 'partial' even once every single raion inside it is independently red — the true
// picture only showed up once you pinned it and the raion overlay got drawn. This raises such an oblast's own
// code to 'red' so the plain, unpinned map already tells the truth. Never touches an existing 'red' (a real
// State-level row always wins), and a mixed or partly-unknown oblast still reads as 'partial', honestly.
function upgradeFullyCoveredOblasts(codes, raions, regionOblast) {
  return codes.map((code, i) => {
    if (code === 'R') return code;
    const rids = raionsInOblast(OBLASTS[i].id, regionOblast);
    return rids.length && rids.every(rid => raions[rid] === 'R') ? 'R' : code;
  });
}
// Compass bearing (0-360, 0 = north) from a to b, and the signed angular gap between two bearings (-180..180).
function bearingDeg(a, b) {
  const rad = d => d * Math.PI / 180, lat1 = rad(a.lat), lat2 = rad(b.lat), dLon = rad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(lat2), x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const bearingGap = (a, b) => { const d = ((b - a + 540) % 360) - 180; return d; };

// ───── live tracks (optional, off by default): an independent, unofficial OSINT project, not alerts.in.ua ─────
// kudyletyt.com (Telegram channel t.me/kudy_letyt), built from public Telegram monitoring channels. Its API
// has no authentication and answers with Access-Control-Allow-Origin: *, but publishes no formal terms of use —
// treat it as a best-effort community source, shown only when you turn it on, and attributed in the widget. See
// docs/WIDGETS.md for the full note.
const TRACKS_ENDPOINT = 'https://api.kudyletyt.com/tracks';
const TRACK_TYPES = ['drone', 'jet', 'molnia'];
// Rough, published, editable speeds (km/h) per track type. "jet" = jet-engine ("reactive") Shahed-type drones,
// faster than propeller ones; "molnia" = a small fast attack drone. All approximate.
const TRACK_SPEEDS = { drone: 170, jet: 550, molnia: 250 };
const TRACK_CONE_DEG = 45;                           // how far off a track's heading may be from "straight at you" and still count

// The feed's points are [lon, lat] (GeoJSON order). One row per track, using its most recent observed position.
function parseTracks(json) {
  if (!isObj(json) || !Array.isArray(json.tracks)) return null;
  const rows = [];
  for (const t of json.tracks) {
    if (!isObj(t) || !Array.isArray(t.pts) || !t.pts.length) continue;
    const last = t.pts[t.pts.length - 1];
    if (!isObj(last) || !Array.isArray(last.pt) || last.pt.length !== 2) continue;
    const [lon, lat] = last.pt;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    rows.push({
      id: str(t.id, 20) || 'track', type: TRACK_TYPES.includes(t.type) ? t.type : 'drone',
      active: t.status === 'active', heading: Number.isFinite(+t.heading) ? ((+t.heading % 360) + 360) % 360 : null,
      lat, lon, lastSeen: Number.isFinite(+t.lastSeen) ? +t.lastSeen : (Number.isFinite(+last.t) ? +last.t : 0),
      toward: isObj(t.toward) && typeof t.toward.name === 'string' ? t.toward.name : '',
    });
  }
  return { ts: Date.now(), tracks: rows };
}

// Does `track`, extrapolated from its last seen position at `speedKmh` along its own heading, look like it could
// reach oblast `targetIdx`? Only counts a track whose heading points within TRACK_CONE_DEG of the straight line to
// the target — one actually crossing Ukraine on an unrelated path should not drive an estimate for you.
function estimateFromTrack(track, targetIdx, speedKmh, now) {
  if (!track.active || track.heading == null) return null;
  const target = OBLASTS[targetIdx], toward = bearingDeg(track, target);
  if (Math.abs(bearingGap(track.heading, toward)) > TRACK_CONE_DEG) return null;
  const elapsed = (now - track.lastSeen) / 60000;
  if (elapsed < 0 || elapsed > ALERTS_FRESH_MIN) return null;
  const remaining = minutesRemaining(haversineKm(track, target), speedKmh, elapsed);
  if (remaining <= 0) return null;
  return { minLeft: Math.max(1, Math.round(remaining * .7)), maxLeft: Math.round(remaining * 1.3), trackId: track.id, trackType: track.type };
}

function alertsCfg(c) {
  c = isObj(c) ? c : {};
  const pinned = [...new Set((Array.isArray(c.pinned) ? c.pinned : []).filter(id => id in OBLAST_BY_ID))].slice(0, ALERTS_PINNED_MAX);
  const speeds = isObj(c.speeds) ? c.speeds : {};
  const sp = {}; for (const t of THREAT_TYPES) { const v = +speeds[t]; sp[t] = Number.isFinite(v) && v > 0 && v <= 30000 ? v : THREAT_SPEEDS[t]; }
  const tspeeds = isObj(c.trackSpeeds) ? c.trackSpeeds : {};
  const tsp = {}; for (const t of TRACK_TYPES) { const v = +tspeeds[t]; tsp[t] = Number.isFinite(v) && v > 0 && v <= 30000 ? v : TRACK_SPEEDS[t]; }
  const used = new Set(), places = [];
  for (const p of Array.isArray(c.places) ? c.places : []) {
    if (!isObj(p) || places.length >= ALERTS_PLACES_MAX) continue;
    const name = str(p.name, 30), minutes = int(p.minutes, NaN, 1, 600);
    if (!name || !Number.isFinite(minutes)) continue;
    let id = /^p[a-z0-9]{3,8}$/.test(p.id || '') ? p.id : 'p' + Math.random().toString(36).slice(2, 7);
    if (used.has(id)) id = 'p' + Math.random().toString(36).slice(2, 7);
    used.add(id); places.push({ id, name, minutes });
  }
  const manualFrom = typeof c.manualFrom === 'string' && c.manualFrom in OBLAST_BY_ID ? c.manualFrom : '';
  const manualSetAt = manualFrom !== '' && Number.isFinite(+c.manualSetAt) && +c.manualSetAt > 0 ? +c.manualSetAt : undefined;
  const pinnedRaions = [...new Set((Array.isArray(c.pinnedRaions) ? c.pinnedRaions : []).filter(id => id in GEO.RAION_PATHS))].slice(0, RAION_PINNED_MAX);
  return {
    name: str(c.name, 40), source: pick(c.source, ALERTS_SOURCES, 'alertsinua'), token: str(c.token, 200),
    pinned, pinnedRaions, raionMode: !!c.raionMode,
    focus: c.focus !== false, threat: pick(c.threat, THREAT_TYPES, 'drone'), speeds: sp,
    useTracks: !!c.useTracks, trackSpeeds: tsp,
    manualFrom, manualSetAt, places, notify: !!c.notify, sound: !!c.sound,
  };
}

/* ───────────── daylight: sunrise, sunset, day length — computed offline, no network ───────────── */
// NOAA's standard solar-position approximation. 90.833° already bakes in atmospheric refraction and
// the sun's apparent radius, i.e. the usual definition of "sunrise"/"sunset", not civil twilight.
function sunTimes(lat, lon, date) {
  date = date instanceof Date ? date : new Date();
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const dayMs = Date.UTC(y, m, d);
  const doy = Math.round((dayMs - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const gamma = (2 * Math.PI / 365) * (doy - 1 + 0.5);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
  const decl = 0.006918 - 0.399912 * Math.cos(gamma) + 0.070257 * Math.sin(gamma) - 0.006758 * Math.cos(2 * gamma) + 0.000907 * Math.sin(2 * gamma) - 0.002697 * Math.cos(3 * gamma) + 0.00148 * Math.sin(3 * gamma);
  const latRad = lat * Math.PI / 180;
  const cosH = (Math.cos(90.833 * Math.PI / 180) / (Math.cos(latRad) * Math.cos(decl))) - Math.tan(latRad) * Math.tan(decl);
  if (cosH <= -1) return { sunrise: null, sunset: null, dayLenMin: 1440, polarDay: true, polarNight: false };
  if (cosH >= 1) return { sunrise: null, sunset: null, dayLenMin: 0, polarDay: false, polarNight: true };
  const ha = Math.acos(cosH) * 180 / Math.PI;
  const solarNoon = 720 - 4 * lon - eqtime;
  return {
    sunrise: new Date(dayMs + (solarNoon - 4 * ha) * 60000),
    sunset: new Date(dayMs + (solarNoon + 4 * ha) * 60000),
    dayLenMin: 8 * ha, polarDay: false, polarNight: false,
  };
}

const minutesText = (min, u = UNITS) => { min = Math.max(0, Math.round(min)); const h = Math.floor(min / 60), m = min % 60; return h ? `${h}${u.h} ${m}${u.m}` : `${m}${u.m}`; };

function daylightCfg(c) {
  c = isObj(c) ? c : {};
  const latN = c.lat == null ? NaN : +c.lat, lonN = c.lon == null ? NaN : +c.lon;
  const hasLoc = Number.isFinite(latN) && Math.abs(latN) <= 90 && Number.isFinite(lonN) && Math.abs(lonN) <= 180;
  return { name: str(c.name, 40), place: str(c.place, 60), lat: hasLoc ? latN : null, lon: hasLoc ? lonN : null, hour12: !!c.hour12 };
}

/* ───────────── bookmarks: a flat, searchable view of the browser's bookmark tree ───────────── */
function flattenBookmarks(nodes) {
  const out = [];
  const walk = n => {
    if (!n) return;
    if (n.url) out.push({ title: n.title || n.url, url: n.url, dateAdded: Number.isFinite(n.dateAdded) ? n.dateAdded : 0 });
    if (Array.isArray(n.children)) n.children.forEach(walk);
  };
  (Array.isArray(nodes) ? nodes : []).forEach(walk);
  return out;
}

// No query: the most recently added bookmarks first. A query: substring match on title or address, in tree order.
function searchBookmarks(list, query, limit) {
  const q = str(query, 100).toLowerCase();
  const cap = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 100) : 20;
  let rows = Array.isArray(list) ? list : [];
  rows = q ? rows.filter(b => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)) : [...rows].sort((a, b) => b.dateAdded - a.dateAdded);
  return rows.slice(0, cap);
}

function bookmarksCfg(c) {
  c = isObj(c) ? c : {};
  return { name: str(c.name, 40), limit: int(c.limit, 20, 1, 100), newTab: !!c.newTab };
}

/* ───────────── RSS / Atom: a minimal regex-based parser (no DOM, so it stays test- and Node-friendly) ───────────── */
const RSS_FEEDS_MAX = 15;
// A handful of named entities feeds commonly use beyond the bare XML five (curly quotes, dashes, nbsp, …) — not the
// full HTML5 table, just the ones that actually turn up in real titles/descriptions.
const FEED_NAMED_ENTITIES = {
  apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  lsaquo: '‹', rsaquo: '›', laquo: '«', raquo: '»',
  trade: '™', copy: '©', reg: '®', deg: '°', bull: '•',
  euro: '€', pound: '£', cent: '¢',
};
const feedCodePoint = n => Number.isInteger(n) && n >= 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : '';
function decodeFeedText(s) {
  return str(s, 2000)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    // Numeric references (decimal, incl. a leading-zero &#039; form some feeds use, and hex &#x...;) cover emoji too.
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => feedCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => feedCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, name) => FEED_NAMED_ENTITIES[name.toLowerCase()] || m)
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ').trim();
}
function feedTag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeFeedText(m[1]) : '';
}
// Atom entries can carry several <link>s (self, alternate, ...); prefer rel="alternate", else the first with an href.
function atomLink(block) {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map(m => ({
    href: (m[1].match(/href="([^"]*)"/i) || m[1].match(/href='([^']*)'/i) || [])[1] || '',
    rel: (m[1].match(/rel="([^"]*)"/i) || [])[1] || '',
  }));
  const pick = links.find(l => l.href && l.rel === 'alternate') || links.find(l => l.href && !l.rel) || links.find(l => l.href);
  return pick ? pick.href : '';
}
// RSS 2.0 <item> or Atom <entry>; items without a usable link are dropped.
function parseFeed(xml) {
  xml = typeof xml === 'string' ? xml : '';
  const atom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blocks = xml.match(atom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) || [];
  return blocks.map(b => {
    const title = feedTag(b, 'title');
    const link = atom ? atomLink(b) : (feedTag(b, 'link') || feedTag(b, 'guid'));
    const dateStr = feedTag(b, 'pubDate') || feedTag(b, 'published') || feedTag(b, 'updated') || feedTag(b, 'dc:date');
    const ts = dateStr ? Date.parse(dateStr) : NaN;
    return { title: title || link, link, date: Number.isFinite(ts) ? ts : 0 };
  }).filter(it => /^https?:\/\//i.test(it.link));
}
// The feed's own <title> (RSS <channel><title> or Atom <feed><title>), used as a fallback label when a feed has no name.
function feedTitle(xml) {
  xml = typeof xml === 'string' ? xml : '';
  const m = xml.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i);
  return m ? decodeFeedText(m[1]) : '';
}
// Newest first, capped. Entries already carry their own `source` label (set by the caller, one per feed).
function mergeFeedItems(items, limit) {
  const cap = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 200) : 30;
  return (Array.isArray(items) ? items.slice() : []).sort((a, b) => b.date - a.date).slice(0, cap);
}
function rssCfg(c) {
  c = isObj(c) ? c : {};
  const feeds = Array.isArray(c.feeds)
    ? c.feeds.map(f => isObj(f) ? { id: str(f.id, 40), name: str(f.name, 60), url: str(f.url, 500) } : null).filter(f => f && /^https?:\/\//i.test(f.url)).slice(0, RSS_FEEDS_MAX)
    : [];
  return { name: str(c.name, 40), feeds, limit: int(c.limit, 30, 1, 100) };
}

/* ───────────── goal map: one goal, 8 areas, 64 actions on a 9×9 board ─────────────
   Cells are stored by key, never by position: 'g' is the goal, 'a0'..'a7' the areas, 'a0.0'..'a7.7' their actions
   (numbered in reading order around the centre). An area is drawn twice, next to the goal and in the middle of its
   own block, but it is one cell. A cell is { t: title, n: note, d: 'YYYY-MM-DD', s: 'doing' | 'done', c: colour }. */
const HUES = ['red', 'orange', 'yellow', 'pink', 'green', 'purple', 'blue', 'aqua'];
const GOAL_VIEWS = ['map', 'areas'], GOAL_STATES = ['', 'doing', 'done'];
const ring = i => i < 4 ? i : i - 1;                                   // 0..8 in a 3×3 block, centre skipped -> 0..7
const unring = i => i < 4 ? i : i + 1;
function goalKeyAt(row, col) {
  const b = Math.floor(row / 3) * 3 + Math.floor(col / 3), i = (row % 3) * 3 + col % 3;
  if (b === 4) return i === 4 ? 'g' : 'a' + ring(i);
  return i === 4 ? 'a' + ring(b) : 'a' + ring(b) + '.' + ring(i);
}
// Where a key lives on the board; an area is found next to the goal, not in its own block.
function goalPos(key) {
  if (key === 'g') return [4, 4];
  const [a, n] = key.slice(1).split('.').map(Number), b = unring(a);
  if (n === undefined) return [3 + Math.floor(b / 3), 3 + b % 3];
  const i = unring(n);
  return [Math.floor(b / 3) * 3 + Math.floor(i / 3), (b % 3) * 3 + i % 3];
}
const GOAL_ORDER = ['g', ...HUES.map((_, a) => 'a' + a), ...HUES.flatMap((_, a) => HUES.map((__, n) => `a${a}.${n}`))];   // the order you fill it in
const goalArea = key => key === 'g' ? -1 : +key[1];
const goalKind = key => key === 'g' ? 'goal' : key.includes('.') ? 'action' : 'area';
const goalCells = data => isObj(data) && isObj(data.cells) ? data.cells : {};
const goalCell = (cells, key) => {
  const c = isObj(cells[key]) ? cells[key] : {};
  return { t: typeof c.t === 'string' ? c.t : '', n: typeof c.n === 'string' ? c.n : '', d: parseLocal(c.d, '') ? c.d : '', s: pick(c.s, GOAL_STATES, ''), c: pick(c.c, HUES, '') };
};
const goalHue = (cells, area) => goalCell(cells, 'a' + area).c || HUES[area];
// A changed copy of the cells. Empty values are not stored, and neither is a cell with nothing left in it.
function goalSet(cells, key, patch) {
  const c = { ...(isObj(cells[key]) ? cells[key] : {}), ...patch }, out = { ...cells };
  for (const k of Object.keys(c)) if (c[k] === '' || c[k] == null) delete c[k];
  if (Object.keys(c).length) out[key] = c; else delete out[key];
  return out;
}
function goalProgress(cells) {
  const has = k => !!goalCell(cells, k).t.trim();
  const areas = HUES.map((_, a) => {
    const acts = HUES.map((__, n) => `a${a}.${n}`).filter(has);
    return { named: has('a' + a), total: acts.length, done: acts.filter(k => goalCell(cells, k).s === 'done').length, doing: acts.filter(k => goalCell(cells, k).s === 'doing').length };
  });
  const sum = f => areas.reduce((n, a) => n + a[f], 0);
  const p = { goal: has('g'), named: areas.filter(a => a.named).length, total: sum('total'), done: sum('done'), doing: sum('doing'), areas };
  // which part of the method comes next: 1 goal, 2 areas, 3 actions, 4 do them, 5 everything is done
  p.step = !p.goal ? 1 : p.named < 8 ? 2 : p.total && p.done === p.total ? 5 : p.total < 64 && !p.done && !p.doing ? 3 : 4;
  return p;
}
function dueDays(date, now) {
  const d = parseLocal(date, '');
  return d ? Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5) : null;
}
// The idea list whose name or keywords best fit what the user called an area.
const matchIdeas = (name, ideas) => {
  const words = String(name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ideas.find(i => words.some(w => i.words.some(k => w === k || (k.length > 3 && w.startsWith(k))))) || null;
};
const goalsCfg = c => { c = isObj(c) ? c : {}; return { name: str(c.name, 40), view: pick(c.view, GOAL_VIEWS, 'map') }; };

/* ───────────── habits: a check per day, drawn as a year of small squares ───────────── */
const HABITS_MAX = 20;
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n, 12)); };   // noon: safe across clock changes
// How often: every day unless it has `days` (0 = Monday, only those days) or `per` (that many days a week, any of them).
function habitWhen(x) {
  const days = Array.isArray(x.days) ? [...new Set(x.days.filter(d => Number.isInteger(d) && d >= 0 && d < 7))].sort() : [];
  if (days.length && days.length < 7) return { days };
  const per = int(x.per, 0, 0, 7);
  return per > 0 && per < 7 ? { per } : {};
}
function habitsData(data) {
  data = isObj(data) ? data : {};
  const habits = (Array.isArray(data.habits) ? data.habits : []).filter(x => isObj(x) && typeof x.id === 'string' && x.id && str(x.name, 60)).slice(0, HABITS_MAX)
    .map((x, i) => {
      const { per, days, goal, ...rest } = x;                          // fields from a newer version travel along
      return { ...rest, id: x.id, name: str(x.name, 60), color: pick(x.color, HUES, HUES[i % HUES.length]), target: int(x.target, 1, 1, 20), ...habitWhen(x),
        ...(isObj(goal) && typeof goal.tile === 'string' && GOAL_ORDER.includes(goal.key) ? { goal } : {}) };
    });
  return { habits, log: isObj(data.log) ? data.log : {} };
}
const habitCount = (log, id, day) => { const n = isObj(log[id]) ? +log[id][day] : 0; return n > 0 ? Math.floor(n) : 0; };
const habitLevel = (count, target) => count <= 0 ? 0 : Math.min(4, Math.max(1, Math.floor(count / target * 4)));
// One more for that day; past the target it starts again from nothing, so a wrong click is undone by clicking on.
function habitBump(log, id, day, target) {
  const n = habitCount(log, id, day), days = { ...(isObj(log[id]) ? log[id] : {}) };
  if (n >= target) delete days[day]; else days[day] = n + 1;
  return { ...log, [id]: days };
}
// Days as whole numbers: much cheaper than building a Date for every square of every year.
const dayNo = key => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const dayNames = new Map();
const noDay = n => { let k = dayNames.get(n); if (!k) dayNames.set(n, k = new Date(n * 864e5).toISOString().slice(0, 10)); return k; };
const realDays = new Map();
const isDay = key => { let v = realDays.get(key); if (v === undefined) realDays.set(key, v = !!parseLocal(key, '')); return v; };
const weekdayNo = n => ((n + 3) % 7 + 7) % 7;                            // 0 = Monday
const weekdayOf = key => weekdayNo(dayNo(key));
const mondayOf = key => noDay(dayNo(key) - weekdayOf(key));
const habitDue = (x, n) => !x.days || x.days.includes(weekdayNo(n));      // for habits with fixed days
const habitUnit = x => x.per ? 'week' : 'day';

// What a habit is judged by, oldest first: each planned day, or each whole week for "n times a week". A unit that can
// still be saved is `open` and counts for nothing yet. `got` of `of` is its share in every rate.
function habitUnits(log, x, today) {
  const start = habitStart(log, x.id), units = [];
  if (!start) return units;
  const a = dayNo(start), b = dayNo(today), hit = n => habitCount(log, x.id, noDay(n)) >= x.target;
  if (!x.per) {
    for (let n = a; n <= b; n++) if (habitDue(x, n)) { const ok = hit(n), open = !ok && n === b; units.push({ from: noDay(n), to: noDay(n), ok, open, got: ok ? 1 : 0, of: open ? 0 : 1 }); }
    return units;
  }
  for (let m = a - weekdayNo(a); m <= b; m += 7) {
    const end = m + 6, plan = Math.min(x.per, end - Math.max(m, a) + 1);  // the week it began in asks for no more days than it had
    let done = 0; for (let n = Math.max(m, a); n <= Math.min(end, b); n++) if (hit(n)) done++;
    const left = b > end ? 0 : end - b + (hit(b) ? 0 : 1), ok = done >= plan, got = Math.min(done, plan);
    units.push({ from: noDay(m), to: noDay(end), ok, open: !ok && done + left >= plan, got, of: b > end ? plan : got + Math.max(0, plan - done - left) });
  }
  return units;
}
// Every unbroken run of days (or of weeks that met the plan), longest first. `live`: still going.
function habitRuns(log, x, today) {
  const units = habitUnits(log, x, today).filter(u => !u.open), runs = [];
  let r = null;
  for (const u of units) { if (!u.ok) r = null; else if (r) { r.to = u.to; r.n++; } else runs.push(r = { from: u.from, to: u.to, n: 1 }); }
  if (r) r.live = true;
  return runs.sort((p, q) => q.n - p.n || (p.to < q.to ? 1 : -1));
}
function habitStats(log, x, today) {
  const runs = habitRuns(log, x, today), live = runs.find(r => r.live), mine = isObj(log[x.id]) ? log[x.id] : {};
  return { streak: live ? live.n : 0, best: runs.length ? runs[0].n : 0, total: Object.keys(mine).filter(d => isDay(d) && habitCount(log, x.id, d) >= x.target).length };
}
// Where a habit stands today. `got` of `plan`: this week. `due`: worth doing today. `must`: skipping today breaks the plan.
function habitNow(log, x, today) {
  const n = dayNo(today), m = n - weekdayNo(n), start = habitStart(log, x.id), first = Math.max(m, start ? dayNo(start) : n);
  const count = habitCount(log, x.id, today), done = count >= x.target;
  let got = 0; for (let d = m; d <= n; d++) if ((x.per || habitDue(x, d)) && habitCount(log, x.id, noDay(d)) >= x.target) got++;
  if (!x.per) { const due = habitDue(x, n); return { count, done, got, plan: x.days ? x.days.length : 7, due: due && !done, must: due && !done, off: !due, need: 0, left: 0 }; }
  const plan = Math.min(x.per, m + 7 - first), left = m + 6 - n + (done ? 0 : 1), need = Math.max(0, plan - got);
  return { count, done, got, plan, due: !done && need > 0, must: !done && need > 0 && need === left, off: false, need, left };
}

/* Statistics. A habit counts from the first day it was ever marked, and today counts only once it is done, so neither
   the time before a habit existed nor a day that is still going on looks like a failure. */
const habitStart = (log, id) => { let first = ''; for (const d of Object.keys(isObj(log[id]) ? log[id] : {})) if ((!first || d < first) && isDay(d) && habitCount(log, id, d) > 0) first = d; return first; };
const tally = () => ({ done: 0, days: 0 });
const addTo = (t, v) => { if (v !== null) { t.days++; t.done += v; } };
const rateOf = t => t.days ? t.done / t.days : null;
const sumUnits = (units, from, to) => units.reduce((t, u) => u.from >= from && u.from <= to ? { done: t.done + u.got, days: t.days + u.of } : t, tally());
const plus = (a, b) => ({ done: a.done + b.done, days: a.days + b.days });
// (day) => 1 done, 0 missed, null not counted. Only for habits with fixed days: "3 times a week" has no missed days.
const habitJudge = (units, x) => { const m = new Map(x.per ? [] : units.map(u => [u.from, u.of ? u.got : null])); return d => m.has(d) ? m.get(d) : null; };
const HABIT_RANGES = [8, 26, 52];                                        // weeks
function habitReport(habits, log, today, weeks) {
  const cols = habitWeeks(today, weeks), from = cols[0][0], before = addDays(from, -7 * weeks), first = dayNo(from), days = new Map();
  const rep = { from, now: tally(), prev: tally(), perfect: tally(), weekdays: Array.from({ length: 7 }, tally), weeks: cols.map(c => ({ from: c[0], ...tally() })), habits: [],
    free: habits.length > 0 && habits.every(x => x.per) };                // free: nothing here is tied to a day, so `weekdays` tells which days were picked
  const put = (t, u) => { t.done += u.got; t.days += u.of; };
  for (const x of habits) {
    const units = habitUnits(log, x, today), now = sumUnits(units, from, today), prev = sumUnits(units, before, addDays(from, -1));
    rep.habits.push({ x, now, prev }); rep.now = plus(rep.now, now); rep.prev = plus(rep.prev, prev);
    for (const u of units) if (u.from >= from) {
      put(rep.weeks[Math.floor((dayNo(u.from) - first) / 7)], u);
      if (!x.per) { put(rep.weekdays[weekdayOf(u.from)], u); const d = days.get(u.from) || { ok: true, open: false }; d.ok = d.ok && u.ok; d.open = d.open || u.open; days.set(u.from, d); }
    }
    const start = habitStart(log, x.id);
    if (rep.free && start) for (let n = Math.max(first, dayNo(start)); n <= dayNo(today); n++) { const ok = habitCount(log, x.id, noDay(n)) >= x.target; if (ok || n < dayNo(today)) addTo(rep.weekdays[weekdayNo(n)], ok ? 1 : 0); }
  }
  for (const d of days.values()) if (!d.open) addTo(rep.perfect, d.ok ? 1 : 0);      // today can already be perfect, but never "not perfect yet"
  return rep;
}
// How many standard errors apart two rates are: patterns are only reported when chance is an unlikely explanation.
function rateGap(a, b) {
  if (!a.days || !b.days) return 0;
  const p = (a.done + b.done) / (a.days + b.days), se = Math.sqrt(p * (1 - p) * (1 / a.days + 1 / b.days));
  return se ? (a.done / a.days - b.done / b.days) / se : 0;
}
// Advice as plain facts, most urgent first; strings.js turns them into words. One of each kind, for its clearest case.
function habitAdvice(habits, log, today, max = 5) {
  const found = [], add = (kind, weight, size, facts) => found.push({ kind, weight, size, ...facts });
  const all = tally(), units = habits.map(x => habitUnits(log, x, today)), judges = habits.map((x, i) => habitJudge(units[i], x)), t0 = dayNo(today);
  let known = 0;                                                         // days of history, all habits together
  habits.forEach((x, i) => {
    const j = judges[i], start = habitStart(log, x.id), unit = habitUnit(x), wk = unit === 'week';
    if (!start) { add('begin', 40, 0, { x }); return; }
    const span = (a, b) => sumUnits(units[i], addDays(today, -b), addDays(today, -a));
    const st = habitStats(log, x, today), now = habitNow(log, x, today), t56 = span(0, 55), rate = rateOf(t56) || 0, age = t0 - dayNo(start) + (now.done ? 1 : 0);
    all.done += t56.done; all.days += t56.days; known += Math.min(56, age);
    if (now.must && st.streak >= (wk ? 2 : 3)) add('risk', 90, st.streak, { x, n: st.streak, unit });
    const closed = units[i].filter(u => !u.open).slice(-2);
    if (closed.length === 2 && !closed.some(u => u.ok) && age >= 7 && rate >= .3) add('twice', 80, rate, { x, unit });
    if (st.streak >= (wk ? 4 : 7) && st.streak === st.best) add('record', 60, st.streak, { x, n: st.streak, unit });
    else if (st.streak >= (wk ? 3 : 5) && st.best - st.streak <= (wk ? 1 : 3)) add('near', 70, st.streak, { x, n: st.best - st.streak + 1, best: st.best, unit });
    const counts = []; for (let d = 1; d < 56; d++) { const n = habitCount(log, x.id, addDays(today, -d)); if (n) counts.push(n); }
    const usual = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    // a daily habit that is really kept a few times every week has the wrong plan, not the wrong person
    const mon = dayNo(mondayOf(today)), four = [1, 2, 3, 4].map(w => { let n = 0; for (let d = 0; d < 7; d++) if (habitCount(log, x.id, noDay(mon - 7 * w + d)) >= x.target) n++; return n; });
    const often = Math.round(four.reduce((a, b) => a + b) / 4);
    if (x.target > 1 && counts.length >= 10 && rate < .5 && usual < x.target) add('partial', 75, 1 - rate, { x, usual, target: x.target });
    else if (!x.per && !x.days && age >= 35 && often >= 2 && often <= 4 && four.every(n => Math.abs(n - often) <= 1)) add('plan', 74, 1 - rate, { x, often });
    else if (age >= 21 && t56.days >= 8 && rate < .4) add('low', 72, 1 - rate, { x, rate });
    else if (age >= 42 && t56.days >= 12 && rate >= .9) add('steady', 45, rate, { x, rate });
    const a = span(0, 13), b = span(14, 41), z = a.days >= 10 && b.days >= 14 ? rateGap(a, b) : 0;
    if (z <= -2) add('drop', 78, -z, { x, now: rateOf(a), was: rateOf(b) });
    if (z >= 2) add('rise', 50, z, { x, now: rateOf(a), was: rateOf(b) });
    const wd = Array.from({ length: 7 }, tally); for (let d = 0; d < 182; d++) { const k = addDays(today, -d); addTo(wd[weekdayOf(k)], j(k)); }
    wd.forEach((t, w) => {
      const rest = wd.reduce((s, o, n) => n === w ? s : { done: s.done + o.done, days: s.days + o.days }, tally()), g = t.days >= 6 ? rateGap(t, rest) : 0;
      if (g <= -2.7) add('weekday', 65, -g, { x, day: w, rate: rateOf(t), rest: rateOf(rest) });      // stricter: seven days are compared at once
    });
  });
  for (const [i, a] of habits.entries()) for (const [k, b] of habits.entries()) {
    if (i === k) continue;
    const yes = tally(), no = tally();
    for (let d = 0; d < 182; d++) { const day = addDays(today, -d), va = judges[i](day), vb = judges[k](day); if (va !== null && vb !== null) addTo(va ? yes : no, vb); }
    const g = yes.days >= 10 && no.days >= 10 ? rateGap(yes, no) : 0;
    if (g >= 3.2) add('pair', 58, g, { x: a, y: b, withIt: rateOf(yes), without: rateOf(no) });
  }
  if (habits.length > 6 && all.days >= 60 && rateOf(all) < .5) add('many', 85, 1, { n: habits.length, rate: rateOf(all) });
  const seen = new Set(), out = found.sort((a, b) => b.weight - a.weight || b.size - a.size).filter(f => !seen.has(f.kind) && seen.add(f.kind)).slice(0, max);
  return out.length ? out : [{ kind: 'quiet', early: known < 14 * habits.length }];
}
// Columns of seven days, Monday first, ending with the current week; days still to come are null.
function habitWeeks(today, weeks) {
  const [y, m, d] = today.split('-').map(Number), wd = (new Date(y, m - 1, d, 12).getDay() + 6) % 7;
  const first = addDays(today, -wd - 7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (__, i) => { const k = addDays(first, w * 7 + i); return k > today ? null : k; }));
}

/* ───────────── ready-made boards: [type, x, y, w, h, cfg] on the 12 × 8 grid ─────────────
   `cfg.tab` of a links tile names the starter links it is filled with. Nothing here asks for a permission by itself. */
const STARTERS = {
  work: [['calendar', 0, 0, 5, 5], ['tasks', 5, 0, 3, 5], ['inbox', 8, 0, 4, 3], ['notes', 8, 3, 4, 2], ['board', 0, 5, 8, 3], ['links', 8, 5, 4, 3, { tab: 'myself' }]],
  code: [['github', 0, 0, 4, 5], ['tasks', 4, 0, 3, 5], ['clock', 7, 0, 5, 2], ['timer', 7, 2, 5, 3], ['links', 0, 5, 7, 3, { tab: 'dev' }], ['notes', 7, 5, 5, 3]],
  study: [['timer', 0, 0, 4, 3], ['tasks', 4, 0, 4, 5], ['calendar', 8, 0, 4, 5], ['habits', 0, 3, 4, 5], ['notes', 4, 5, 5, 3], ['ambient', 9, 5, 3, 3]],
  life: [['clock', 0, 0, 3, 2], ['weather', 3, 0, 3, 2], ['habits', 6, 0, 6, 4], ['goals', 0, 2, 6, 6], ['calendar', 6, 4, 6, 4]],
  calm: [['clock', 2, 1, 8, 3, { style: 'minimal', align: 'center' }], ['links', 3, 5, 6, 2, { tab: 'chill', layout: 'chips' }]],
};

/* ───────────── tasks: one shared list, seen as a checklist or as a board ─────────────
   { id, text, done } since the first version; everything else is optional: doing, pri 'high' | 'low', due 'YYYY-MM-DD',
   tags, note, at (the day it was finished). `done` alone decides whether a task is finished. */
const TASK_STATES = ['', 'doing', 'done'];
const taskTag = v => (/^#?([\p{L}\p{N}_-]{1,30})$/u.exec(String(v == null ? '' : v).trim()) || [])[1] || '';
function taskInfo(t) {
  return { text: typeof t.text === 'string' ? t.text : '', state: t.done ? 'done' : t.doing ? 'doing' : '', pri: pick(t.pri, ['high', 'low'], ''), due: parseLocal(t.due, '') ? t.due : '', note: typeof t.note === 'string' ? t.note : '',
    tags: (Array.isArray(t.tags) ? t.tags : []).map(taskTag).filter(Boolean).slice(0, 8) };
}
const isTask = t => isObj(t) && typeof t.id === 'string';
// The patch that moves a task to a state, for Object.assign.
const taskMove = (state, today) => ({ done: state === 'done', doing: state === 'doing' || undefined, at: state === 'done' ? today : undefined });
const SHORT_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// "@fri", "@tomorrow", "@+3", "@30.12", "@2027-01-15" -> a day, or '' when it is none of those.
function parseDay(word, today, more = {}) {
  const w = word.toLowerCase(), any = (k, l) => l.includes(w) || (more[k] || []).includes(w), plusDays = /^\+(\d{1,3})d?$/.exec(w);
  if (any('today', ['today', 'tod'])) return today;
  if (any('tomorrow', ['tomorrow', 'tom', 'tmr'])) return addDays(today, 1);
  if (any('week', ['week', 'nextweek'])) return addDays(today, 7);
  if (plusDays) return addDays(today, +plusDays[1]);
  const wd = SHORT_DAYS.findIndex((d, i) => (w.length >= 3 && WEEKDAY_STEMS[i][0].startsWith(w)) || ((more.days || [])[i] || []).includes(w));
  if (wd >= 0) return addDays(today, (wd - weekdayOf(today) + 6) % 7 + 1);   // the next one, never today
  if (/^\d{4}-\d\d-\d\d$/.test(w)) return parseLocal(w, '') ? w : '';
  const m = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/.exec(w); if (!m) return '';
  const key = y => { const k = `${y}-${pad(m[2])}-${pad(m[1])}`; return parseLocal(k, '') ? k : ''; }, y = +today.slice(0, 4);
  return m[3] ? key(m[3]) : key(y) >= today ? key(y) : key(y + 1);
}
// "Write the report !high #work @fri" -> { text, pri, tags, due }. Anything not understood stays in the text.
function parseTask(raw, today, more = {}) {
  const out = { text: '', pri: '', due: '', tags: [] }, rest = [];
  for (const w of String(raw).trim().split(/\s+/)) {
    const p = /^!(.+)$/.exec(w), v = p && p[1].toLowerCase(), day = /^@.+$/.test(w) ? parseDay(w.slice(1), today, more) : '', tag = /^#(?=.*\p{L})/u.test(w) ? taskTag(w) : '';
    if (p && (['high', 'h', '1', '!'].includes(v) || (more.high || []).includes(v))) out.pri = 'high';
    else if (p && (['low', 'l', '3'].includes(v) || (more.low || []).includes(v))) out.pri = 'low';
    else if (day) out.due = day; else if (tag) { if (!out.tags.includes(tag)) out.tags.push(tag); } else rest.push(w);
  }
  out.text = rest.join(' ');
  return out.text ? out : { text: String(raw).trim(), pri: '', due: '', tags: [] };
}
// A parsed task -> what is stored: empty fields are left out, so a plain task stays { id, text, done }.
const newTask = (p, id) => ({ id, text: p.text, done: false, ...(p.pri ? { pri: p.pri } : {}), ...(p.due ? { due: p.due } : {}), ...(p.tags.length ? { tags: p.tags } : {}) });
const TASK_SORTS = ['smart', 'added'];
const tasksCfg = c => { c = isObj(c) ? c : {}; return { name: str(c.name, 40), tag: taskTag(c.tag), sort: pick(c.sort, TASK_SORTS, 'smart') }; };
const tagged = (tasks, tag) => tasks.filter(t => isTask(t) && (!tag || taskInfo(t).tags.some(x => x.toLowerCase() === tag.toLowerCase())));
// Open before done. Smart: due and overdue, then important, then the rest by date, then the unimportant; ties keep their order.
function sortTasks(tasks, today, sort) {
  const rank = t => { const i = taskInfo(t); return i.due && i.due <= today ? 0 : i.pri === 'high' ? 1 : i.pri === 'low' ? 3 : 2; }, day = t => taskInfo(t).due || '9';
  const open = tasks.filter(t => !t.done), done = tasks.filter(t => t.done);
  if (sort !== 'added') open.sort((a, b) => rank(a) - rank(b) || (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0));
  return [...open, ...done];
}
// Move a task next to another one in the shared list (before `ref`, or to the end), so every column keeps its own order.
function placeTask(tasks, id, ref) {
  const t = tasks.find(x => x.id === id), rest = tasks.filter(x => x.id !== id), i = rest.findIndex(x => x.id === ref);
  if (!t) return tasks;
  rest.splice(i < 0 ? rest.length : i, 0, t);
  return rest;
}

/* ───────────── calendar: events from calendar feeds next to the board's own dates ───────────── */
const CAL_FEEDS_MAX = 10;
const calUrl = u => { u = str(u, 1000).replace(/^webcals?:\/\//i, 'https://'); return /^https?:\/\//i.test(u) ? u : ''; };
function calendarCfg(c) {
  c = isObj(c) ? c : {};
  const feeds = (Array.isArray(c.feeds) ? c.feeds : []).filter(isObj).map((f, i) => ({ id: str(f.id, 40) || 'c' + i, name: str(f.name, 60), url: calUrl(f.url), color: pick(f.color, HUES, HUES[(6 + i * 3) % 8]) })).filter(f => f.url).slice(0, CAL_FEEDS_MAX);
  return { name: str(c.name, 40), feeds, days: int(c.days, 7, 1, 31), mine: c.mine !== false, month: c.month !== false };
}
// Cached events (hud.cal: { [url]: { t, events } }) of the given feeds; the same event in two calendars is shown once.
function calEvents(feeds, cache) {
  const seen = new Set(), out = [];
  for (const f of feeds) for (const e of isObj(cache) && isObj(cache[f.url]) && Array.isArray(cache[f.url].events) ? cache[f.url].events : []) {
    if (!isObj(e) || !Number.isFinite(e.start) || seen.has(e.id)) continue;
    seen.add(e.id); out.push({ ...e, hue: f.color, feed: f.name });
  }
  return out.sort((a, b) => a.start - b.start || (b.all ? 1 : 0) - (a.all ? 1 : 0));
}
// The board's own dates: open tasks, unfinished goal cells, countdowns. As { kind, day, title, hue, ... }.
function boardDates(state, now) {
  const b = collect(state), out = [];
  for (const t of isObj(state) && Array.isArray(state.tasks) ? state.tasks.filter(isTask) : []) { const i = taskInfo(t); if (i.due && !t.done) out.push({ kind: 'task', id: 'task:' + t.id, ref: t.id, day: i.due, title: i.text, hue: i.pri === 'high' ? 'red' : 'accent' }); }
  for (const g of b.goals) for (const k of GOAL_ORDER) { const c = goalCell(g.cells, k); if (c.d && c.s !== 'done' && c.t.trim()) out.push({ kind: 'goal', id: `goal:${g.tile}:${k}`, tile: g.tile, key: k, day: c.d, title: c.t.trim(), hue: k === 'g' ? 'hot' : goalHue(g.cells, goalArea(k)) }); }
  for (const { tile, e } of b.events) { const c = countdown(e, now); if (c) out.push({ kind: 'event', id: `event:${tile}:${e.id}`, tile, day: dayKey(c.target), time: e.time || '', title: e.name, hue: 'accent' }); }
  return out;
}
// Everything on one day: whole-day things first, then by the clock. An event over several days is on each of them.
function dayAgenda(day, events, own) {
  const a = parseLocal(day, '').getTime(), b = parseLocal(addDays(day, 1), '').getTime();
  const ev = events.filter(e => e.start < b && (e.end > a || (e.end === e.start && e.start >= a)));
  return [...ev.filter(e => e.all), ...own.filter(o => o.day === day), ...ev.filter(e => !e.all)];
}
const monthGrid = (year, month) => { const first = dayNo(`${year}-${pad(month + 1)}-01`), from = first - weekdayNo(first); return Array.from({ length: 42 }, (_, i) => noDay(from + i)); };

/* ───────────── GitHub: pull requests and issues that wait for you ───────────── */
const GH_API = 'https://api.github.com/graphql', GH_PARTS = ['reviews', 'mine', 'issues'];
const ghSearch = (name, q, node) => `${name}:search(type:ISSUE,first:30,query:"${q} is:open archived:false sort:updated-desc"){issueCount nodes{${node}}}`;
// One read-only request for everything the tile shows.
const GH_QUERY = `query{viewer{login}${ghSearch('reviews', 'is:pr draft:false review-requested:@me', '...P')}${ghSearch('mine', 'is:pr author:@me', '...P')}${ghSearch('issues', 'is:issue assignee:@me', '...on Issue{id number title url updatedAt repository{nameWithOwner}author{login}}')}}
fragment P on PullRequest{id number title url updatedAt isDraft mergeable reviewDecision headRefOid repository{nameWithOwner}author{login}statusCheckRollup{state}}`;
const ghToken = v => { v = String(v == null ? '' : v).trim(); return /^[A-Za-z0-9_]{20,255}$/.test(v) ? v : ''; };
const GH_CI = { SUCCESS: 'ok', FAILURE: 'fail', ERROR: 'fail', PENDING: 'wait', EXPECTED: 'wait' }, GH_REVIEW = { APPROVED: 'ok', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'wait' };
// GitHub's answer -> { login, partial, reviews, mine, issues }, each { total, items }; null when there is nothing usable in it.
function ghParse(j) {
  const d = isObj(j) && isObj(j.data) ? j.data : null;
  if (!d || !GH_PARTS.some(k => isObj(d[k]))) return null;
  const item = n => ({ id: str(n.id, 100), n: int(n.number, 0, 0, 1e9), title: str(n.title, 300), url: n.url, repo: isObj(n.repository) ? str(n.repository.nameWithOwner, 200) : '', by: isObj(n.author) ? str(n.author.login, 60) : '', at: Date.parse(n.updatedAt) || 0,
    draft: n.isDraft === true, conflict: n.mergeable === 'CONFLICTING', review: GH_REVIEW[n.reviewDecision] || '', ci: GH_CI[isObj(n.statusCheckRollup) ? n.statusCheckRollup.state : ''] || '', sha: str(n.headRefOid, 40) });
  const part = p => { const items = (isObj(p) && Array.isArray(p.nodes) ? p.nodes : []).filter(n => isObj(n) && n.id && /^https:\/\/github\.com\//.test(n.url)).map(item); return { total: Math.max(items.length, isObj(p) ? int(p.issueCount, 0, 0, 1e9) : 0), items }; };
  return { login: isObj(d.viewer) ? str(d.viewer.login, 60) : '', partial: Array.isArray(j.errors) && j.errors.length > 0, ...Object.fromEntries(GH_PARTS.map(k => [k, part(d[k])])) };
}
// The one thing to know about a pull request, in the order you would act on it.
const GH_STATES = ['fail', 'changes', 'conflict', 'ready', 'review', 'running', 'passed', 'open', 'draft'];
const ghState = p => p.draft ? 'draft' : p.ci === 'fail' ? 'fail' : p.review === 'changes' ? 'changes' : p.conflict ? 'conflict' : p.ci === 'wait' ? 'running' : p.review === 'ok' ? 'ready' : p.review === 'wait' ? 'review' : p.ci === 'ok' ? 'passed' : 'open';
function githubCfg(c) {
  c = isObj(c) ? c : {};
  const only = (Array.isArray(c.only) ? c.only : String(c.only || '').split(/[\s,]+/)).map(x => str(x, 140).replace(/^https:\/\/github\.com\//i, '').replace(/\/+$/, '')).filter(x => /^[\w.-]+(\/[\w.-]+)?$/.test(x)).slice(0, 30);
  return { name: str(c.name, 40), only, ...Object.fromEntries(GH_PARTS.map(k => [k, c[k] !== false])) };
}
// What one tile shows: its parts, only its repositories; own pull requests by what needs doing first.
function ghView(data, cfg) {
  const mine = i => !cfg.only.length || cfg.only.some(o => i.repo.toLowerCase() === o.toLowerCase() || i.repo.toLowerCase().startsWith(o.toLowerCase() + '/'));
  return GH_PARTS.filter(k => cfg[k]).map(k => {
    const p = isObj(data) && isObj(data[k]) && Array.isArray(data[k].items) ? data[k] : { total: 0, items: [] }, items = p.items.filter(i => isObj(i) && typeof i.repo === 'string' && mine(i));
    if (k === 'mine') items.sort((a, b) => GH_STATES.indexOf(ghState(a)) - GH_STATES.indexOf(ghState(b)) || b.at - a.at);
    return { k, items, more: p.total > p.items.length };
  });
}

/* ───────────── everything on the board that has a day to it: goals, habits, countdowns ───────────── */
// All habits and goal maps of a saved state, whichever workspace they are on. A copied tile keeps its habit ids, so here
// a habit is known by tile and id together.
function collect(state) {
  const out = { habits: [], log: {}, goals: [], events: [] }, data = isObj(state) && isObj(state.data) ? state.data : {};
  for (const w of isObj(state) && Array.isArray(state.ws) ? state.ws : []) for (const it of isObj(w) && Array.isArray(w.items) ? w.items : []) {
    if (!isObj(it)) continue;
    if (it.type === 'habits') { const d = habitsData(data[it.id]); for (const x of d.habits) { const id = it.id + ':' + x.id; out.habits.push({ ...x, id, tile: it.id, own: x.id }); out.log[id] = isObj(d.log[x.id]) ? d.log[x.id] : {}; } }
    if (it.type === 'goals') out.goals.push({ tile: it.id, cells: goalCells(data[it.id]) });
    if (it.type === 'countdown') for (const e of countdownCfg(it.cfg).events || []) out.events.push({ tile: it.id, e });
  }
  return out;
}
// The habits that grew out of one goal map: { cell key: { x, now, st } }.
function goalHabits(state, tile, today) {
  const { habits, log } = collect(state), out = {};
  for (const x of habits) if (x.goal && x.goal.tile === tile && !out[x.goal.key]) out[x.goal.key] = { x, now: habitNow(log, x, today), st: habitStats(log, x, today) };
  return out;
}
// "Train 3 × a week" -> { per: 3 }, "Intervals every Tuesday" -> { days: [1] }. `more` is a list of patterns for other languages.
const WEEKDAY_STEMS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => [d]);
function guessWhen(text, more = []) {
  const t = String(text).toLowerCase(), words = t.split(/[^\p{L}\p{N}]+/u);
  const times = t.match(/(\d)\s*(?:[x×*]|times?|days?)?\s*(?:a|per|\/)\s*week/) || more.map(l => t.match(l.times)).find(Boolean);
  if (times) return habitWhen({ per: +times[1] });
  const days = WEEKDAY_STEMS.flatMap((l, i) => [...l, ...more.flatMap(x => x.days[i])].some(k => words.some(w => w.startsWith(k))) ? [i] : []);
  if (days.length) return habitWhen({ days });
  return /\bweekly\b|\b(a|per|every|each) week\b/.test(t) || more.some(l => l.weekly.test(t)) ? { per: 1 } : {};
}

// The week that is worth looking back at: this one on a Sunday, otherwise the last full one.
const reviewWeek = today => weekdayOf(today) === 6 ? mondayOf(today) : addDays(mondayOf(today), -7);
function weekReview(board, monday, today) {
  const end = addDays(monday, 6), { habits, log } = board;
  const rows = habits.map(x => {
    const units = habitUnits(log, x, today), mine = units.filter(u => u.from >= monday && u.from <= end), start = habitStart(log, x.id);
    const now = sumUnits(units, monday, end), prev = sumUnits(units, addDays(monday, -7), addDays(monday, -1)), rate = rateOf(now), was = prev.days >= 2 ? rateOf(prev) : null;
    const cells = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      return !start || d < start || d > today ? '' : habitCount(log, x.id, d) >= x.target ? 'done' : x.per ? 'free' : !habitDue(x, dayNo(d)) ? 'off' : d === today ? 'open' : 'miss';
    });
    return { x, now, prev, rate, was, cells, full: mine.length > 0 && mine.every(u => u.ok) };
  }).filter(r => r.now.days || r.cells.some(Boolean));
  const up = r => r.was !== null && r.now.days >= 2 && r.rate >= .5 && r.rate - r.was >= .25, down = r => r.was !== null && r.now.days >= 2 && r.was - r.rate >= .25;
  const wins = rows.filter(r => r.full || up(r)).sort((a, b) => b.rate - a.rate), slips = rows.filter(r => !wins.includes(r) && r.now.days >= 2 && (r.rate < .5 || down(r))).sort((a, b) => a.rate - b.rate);
  const cells = f => board.goals.flatMap(g => Object.keys(g.cells).filter(k => GOAL_ORDER.includes(k) && goalCell(g.cells, k).t.trim()).map(k => ({ tile: g.tile, key: k, cell: goalCell(g.cells, k), on: g.cells[k].f, hue: k === 'g' ? 'hot' : goalHue(g.cells, goalArea(k)) })).filter(f));
  return {
    monday, end, rows, wins, slips, now: rows.reduce((t, r) => plus(t, r.now), tally()), prev: rows.reduce((t, r) => plus(t, r.prev), tally()),
    finished: cells(c => c.cell.s === 'done' && typeof c.on === 'string' && c.on >= monday && c.on <= end),
    next: cells(c => c.cell.s !== 'done' && c.cell.d > end && c.cell.d <= addDays(end, 7)).sort((a, b) => a.cell.d < b.cell.d ? -1 : 1),
    // one thing to change, taken from the advice that asks for a change
    focus: habitAdvice(habits, log, today, 20).find(f => ['plan', 'partial', 'drop', 'many', 'low', 'weekday', 'twice'].includes(f.kind)) || null,
  };
}

/* ───────────── notifications: worked out from the board every time, never stored ─────────────
   Doing the thing makes its notification go away by itself, everywhere. Only what the user has seen or cleared is kept,
   by an id that names the thing and its day, so every tab and the toolbar popup agree without talking to each other. */
const NOTIFY_KINDS = ['calendar', 'tasks', 'github', 'habits', 'goals', 'events', 'week', 'wins'];
function notifyCfg(c) {
  c = isObj(c) ? c : {};
  return { ...Object.fromEntries([...NOTIFY_KINDS, 'badge'].map(k => [k, c[k] !== false])), hour: int(c.hour, 18, 0, 23), system: c.system === true };
}
const MILESTONES = { day: [7, 14, 30, 50, 100, 200, 365], week: [4, 8, 12, 26, 52] };
function notices(state, now, cache, gh) {
  const cfg = notifyCfg(isObj(state) && isObj(state.settings) ? state.settings.notify : null), board = collect(state), { habits, log } = board, today = dayKey(now), wd = weekdayOf(today);
  const evening = now.getHours() >= cfg.hour, out = [], open = [];
  const add = (kind, weight, key, hue, facts) => out.push({ id: kind + ':' + key, kind, weight, hue, ...facts });
  for (const x of cfg.habits || cfg.wins ? habits : []) {
    const n = habitNow(log, x, today), st = habitStats(log, x, today), unit = habitUnit(x);
    if (cfg.habits && !n.done) {
      if (x.per) { if (n.must && n.left <= 3) add('must', 90, `${x.id}:${today}`, x.color, { x, need: n.need, left: n.left, got: n.got, plan: n.plan, tile: x.tile, own: x.own }); }
      else if (evening && n.due) { if (st.streak >= 3) add('risk', 88 + Math.min(1, st.streak / 1000), `${x.id}:${today}`, x.color, { x, n: st.streak, unit, tile: x.tile, own: x.own }); else open.push(x); }
    }
    if (cfg.wins && st.streak) {
      const m = MILESTONES[unit].filter(k => k <= st.streak).pop();
      if (m && st.streak - m < (x.per ? 1 : 3)) add('win', 40, `${x.id}:${m}:${habitRuns(log, x, today).find(r => r.live).from}`, x.color, { x, n: m, unit, tile: x.tile, own: x.own });
    }
  }
  if (cfg.tasks) {
    const due = (isObj(state) && Array.isArray(state.tasks) ? state.tasks : []).filter(t => isTask(t) && !t.done).map(t => ({ t, i: taskInfo(t) })).filter(x => x.i.due && x.i.due <= today).sort((a, b) => a.i.due < b.i.due ? -1 : 1);
    // a handful one by one, a pile as one line
    if (due.length > 4) add('tasks', 75, today, 'accent', { n: due.length, late: due.filter(x => x.i.due < today).length, names: due.slice(0, 3).map(x => x.i.text) });
    else for (const { t, i } of due) add('task', i.due < today ? 74 : 76, `${t.id}:${i.due}:${i.due < today ? 'late' : 'today'}`, i.pri === 'high' ? 'red' : 'accent', { text: i.text, days: dueDays(i.due, now), ref: t.id });
  }
  const tiles = type => (isObj(state) && Array.isArray(state.ws) ? state.ws : []).flatMap(w => isObj(w) && Array.isArray(w.items) ? w.items : []).filter(i => isObj(i) && i.type === type);
  if (cfg.github && isObj(gh)) {
    const got = { reviews: new Map(), mine: new Map() };
    for (const it of tiles('github')) for (const { k, items } of ghView(gh, githubCfg(it.cfg))) if (got[k]) for (const p of items) if (!got[k].has(p.id)) got[k].set(p.id, { p, tile: it.id });
    const reviews = [...got.reviews.values()], act = [...got.mine.values()].filter(x => ['fail', 'changes', 'conflict', 'ready'].includes(ghState(x.p)));
    if (reviews.length > 3) add('ghmany', 72, today, 'blue', { n: reviews.length, names: reviews.slice(0, 3).map(x => x.p.title), tile: reviews[0].tile });
    else for (const { p, tile } of reviews) add('ghreview', 72, p.id, 'blue', { text: p.title, repo: p.repo, n: p.n, by: p.by, link: p.url, tile });
    // a new push, or another state, is news again
    for (const { p, tile } of act.slice(0, 4)) { const s = ghState(p); add('ghmine', s === 'ready' ? 62 : 73, `${p.id}:${s}:${p.sha.slice(0, 10)}`, s === 'ready' ? 'green' : s === 'fail' ? 'red' : 'orange', { text: p.title, repo: p.repo, n: p.n, state: s, link: p.url, tile }); }
  }
  if (cfg.calendar && cache) for (const it of tiles('calendar'))
    for (const e of calEvents(calendarCfg(it.cfg).feeds, cache)) {
      const mins = Math.ceil((e.start - now.getTime()) / 6e4);
      if (!e.all && mins <= 10 && mins > -5 && !out.some(n => n.id === 'meet:' + e.id)) add('meet', 95, e.id, e.hue, { text: e.title, mins, start: e.start, place: e.place, join: e.join, tile: it.id });
    }
  if (open.length) add('open', 60, today, open.length === 1 ? open[0].color : 'accent', { names: open.map(x => x.name), tile: open[0].tile, own: open[0].own, one: open.length === 1, target: open[0].target });
  if (cfg.goals) for (const g of board.goals) for (const k of GOAL_ORDER) {
    const c = goalCell(g.cells, k), n = c.d && c.t.trim() && c.s !== 'done' ? dueDays(c.d, now) : null;
    if (n === null || n > 3 || n < -14) continue;
    const kind = n < 0 ? 'late' : n === 0 ? 'today' : 'soon';
    add(kind, { late: 65, today: 80, soon: 50 }[kind] - n / 100, `${g.tile}:${k}:${c.d}`, k === 'g' ? 'hot' : goalHue(g.cells, goalArea(k)), { text: c.t.trim(), days: n, tile: g.tile, key: k });
  }
  if (cfg.events) for (const { tile, e } of board.events) {
    const c = countdown(e, now);
    if (c && !c.past && c.days <= 1) add('event', 70 - c.days, `${tile}:${e.name}:${dayKey(c.target)}:${c.days}`, 'accent', { text: e.name, days: c.days, time: e.time || '', tile });
  }
  if (cfg.week && (wd === 6 ? evening : wd <= 2)) {
    const r = weekReview(board, reviewWeek(today), today);
    if (r.now.days >= 3 || r.finished.length) add('week', 55, r.monday, 'hot', { monday: r.monday, rate: rateOf(r.now), done: r.now.done, of: r.now.days, finished: r.finished.length });
  }
  const box = isObj(state) && isObj(state.inbox) ? state.inbox : {}, seen = isObj(box.seen) ? box.seen : {}, gone = isObj(box.gone) ? box.gone : {};
  return out.filter(n => !gone[n.id]).map(n => ({ ...n, fresh: !seen[n.id] })).sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1));
}
/* System notifications (background.js). The background cannot see the page's storage, so it gets the parts notices() reads,
   and nothing else: no notes, links, places or tokens. */
const MIRROR_TYPES = ['habits', 'goals', 'countdown', 'calendar', 'github'], MORNING = 8;
function mirrorOf(state, cache, gh, lang) {
  const items = (isObj(state) && Array.isArray(state.ws) ? state.ws : []).flatMap(w => isObj(w) && Array.isArray(w.items) ? w.items : []).filter(i => isObj(i) && MIRROR_TYPES.includes(i.type)).map(({ id, type, cfg }) => ({ id, type, cfg }));
  const data = isObj(state.data) ? state.data : {}, has = t => items.some(i => i.type === t);
  return { settings: { notify: (isObj(state.settings) && state.settings.notify) || {} }, tasks: (Array.isArray(state.tasks) ? state.tasks : []).filter(t => isObj(t) && !t.done && t.due).map(({ note, ...t }) => t), ws: [{ items }],
    data: Object.fromEntries(items.filter(i => ['habits', 'goals'].includes(i.type) && data[i.id]).map(i => [i.id, i.type === 'goals' ? { cells: Object.fromEntries(Object.entries(goalCells(data[i.id])).map(([k, { n, ...c }]) => [k, c])) } : data[i.id]])), inbox: isObj(state.inbox) ? state.inbox : {}, cal: has('calendar') && cache ? cache : {}, gh: has('github') && gh ? gh : null, lang };
}
// What to announce now. `shown`: a VEGA page is in front of the user, whose bell already says it, so it only counts as told;
// a meeting is announced either way. Before the morning only meetings are.
function pushList(mirror, now, pushed, shown) {
  const list = notices(mirror, now, mirror.cal, mirror.gh), news = list.filter(n => n.fresh && !(pushed || {})[n.id]);
  const push = news.filter(n => n.kind === 'meet' || (!shown && now.getHours() >= MORNING));
  return { list, push, hush: shown ? news.filter(n => !push.includes(n)) : [] };
}
// The next moment something can become due: ten minutes before a meeting, the morning, the hour evening reminders start.
function nextNotice(mirror, now) {
  const cfg = notifyCfg(mirror.settings.notify), at = (d, h) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h).getTime(), times = [at(0, MORNING), at(0, cfg.hour), at(1, MORNING)];
  if (cfg.calendar) for (const it of mirror.ws[0].items) if (it.type === 'calendar') for (const e of calEvents(calendarCfg(it.cfg).feeds, mirror.cal)) if (!e.all) times.push(e.start - 10 * 6e4);
  return Math.min(...times.filter(t => t > now.getTime()));
}
// The changed `inbox` record: ids marked as 'seen' or 'gone', with entries too old to matter dropped.
function inboxMark(box, what, ids, today) {
  box = isObj(box) ? box : {};
  const old = addDays(today, -60), keep = o => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, d]) => d >= old));
  const out = { ...box, seen: keep(box.seen), gone: keep(box.gone) };
  for (const id of ids) out[what][id] = today;
  return out;
}

const out = {
  CLOCK_STYLES, ALIGN_H, ALIGN_V, DATE_FORMATS, WEIGHTS, clockCfg, clockParts, timeWords, bcd, analogAngles, dateText,
  COMMON_ZONES, validZone, zoneLabel, worldCfg, zoneNow, diffText, DEFAULT_ZONES,
  parseLocal, countdownCfg, countdown, sortEvents,
  NBU, nbuDate, parseNbu, convert, ratesCfg, MONO, ISO_NUM, parseMono, BINANCE, QUOTES, parseTicker,
  LINK_LAYOUTS, LINK_ICONS, LINK_SIZES, LINK_COLORS, LINKS_GROUPS_MAX, LINKS_PER_GROUP_MAX, newGroupId, linkGroups, linksCfg,
  SOUNDS, STREAMS, SYNTH, CUSTOM_MAX, SLEEP_OPTIONS, ambientCfg, createAmbient, noiseData,
  OBLASTS, OBLAST_BY_ID, CODE_LEVEL, ALERTS_ENDPOINT, ALERTS_SOURCES, KUDYLETYT_ALERTS_ENDPOINT, ALERTS_PINNED_MAX, ALERTS_PLACES_MAX, ALERTS_FRESH_MIN, RAION_PINNED_MAX, THREAT_TYPES, THREAT_SPEEDS,
  parseOblastString, haversineKm, minutesRemaining, nearestPinnedKm, estimateFromEvents, estimateFromManual, tripCompare,
  ALERTS_SPACE, GEO_PATHS: GEO.PATHS, GEO_RAION_PATHS: GEO.RAION_PATHS, GEO_RAION_BBOX: GEO.RAION_BBOX, RAION_NAMES: GEO.RAION_NAMES,
  projectOblasts, projectPoint, fitBounds, raionsInOblast, upgradeFullyCoveredOblasts, bearingDeg, bearingGap, alertsCfg,
  TRACKS_ENDPOINT, TRACK_TYPES, TRACK_SPEEDS, TRACK_CONE_DEG, parseTracks, estimateFromTrack,
  sunTimes, minutesText, daylightCfg,
  flattenBookmarks, searchBookmarks, bookmarksCfg,
  RSS_FEEDS_MAX, parseFeed, feedTitle, mergeFeedItems, rssCfg,
  HUES, GOAL_VIEWS, GOAL_STATES, GOAL_ORDER, goalKeyAt, goalPos, goalArea, goalKind, goalCells, goalCell, goalHue, goalSet, goalProgress, dueDays, matchIdeas, goalsCfg,
  HABITS_MAX, dayKey, addDays, habitsData, habitCount, habitLevel, habitBump, habitStats, habitWeeks, habitRuns, HABIT_RANGES, habitReport, habitAdvice, rateOf,
  STARTERS, TASK_STATES, TASK_SORTS, taskTag, taskInfo, taskMove, parseDay, parseTask, newTask, tasksCfg, tagged, sortTasks, placeTask, CAL_FEEDS_MAX, calUrl, calendarCfg, calEvents, boardDates, dayAgenda, monthGrid,
  GH_API, GH_QUERY, GH_PARTS, GH_STATES, ghToken, ghParse, ghState, githubCfg, ghView,
  habitWhen, habitUnit, habitUnits, habitNow, habitDue, dayNo, mondayOf, collect, goalHabits, guessWhen, reviewWeek, weekReview, NOTIFY_KINDS, notifyCfg, notices, inboxMark, mirrorOf, pushList, nextNotice,
};
(g.VEGA = g.VEGA || {}).w = out;
if (typeof module !== 'undefined' && module.exports) module.exports = out;
})(typeof globalThis !== 'undefined' ? globalThis : this);
