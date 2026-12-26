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
function timeWords(h, m) {
  let r = Math.round(m / 5) * 5, hh = h;
  if (r === 60) { r = 0; hh = (h + 1) % 24; }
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

function diffText(min) {
  if (!min) return 'same time';
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return (min < 0 ? '−' : '+') + (h ? h + 'h' : '') + (h && m ? ' ' : '') + (m ? m + 'm' : '');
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

const minutesText = min => { min = Math.max(0, Math.round(min)); const h = Math.floor(min / 60), m = min % 60; return h ? `${h}h ${m}m` : `${m}m`; };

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
function habitsData(data) {
  data = isObj(data) ? data : {};
  const habits = (Array.isArray(data.habits) ? data.habits : []).filter(x => isObj(x) && typeof x.id === 'string' && x.id && str(x.name, 60)).slice(0, HABITS_MAX)
    .map((x, i) => ({ id: x.id, name: str(x.name, 60), color: pick(x.color, HUES, HUES[i % HUES.length]), target: int(x.target, 1, 1, 20) }));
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
// Days in a row that reached the target. A day that is not over yet does not break the streak.
function habitStats(log, id, target, today) {
  const ok = d => habitCount(log, id, d) >= target;
  const days = Object.keys(isObj(log[id]) ? log[id] : {}).filter(d => parseLocal(d, '') && ok(d)).sort();
  let streak = 0, best = 0, run = 0, prev = '';
  for (let d = ok(today) ? today : addDays(today, -1); ok(d); d = addDays(d, -1)) streak++;
  for (const d of days) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return { streak, best, total: days.length };
}
// Every unbroken run of days, longest first.
function habitRuns(log, x) {
  const runs = [];
  for (const d of Object.keys(isObj(log[x.id]) ? log[x.id] : {}).filter(k => parseLocal(k, '') && habitCount(log, x.id, k) >= x.target).sort()) {
    const r = runs[runs.length - 1];
    if (r && addDays(r.to, 1) === d) { r.to = d; r.n++; } else runs.push({ from: d, to: d, n: 1 });
  }
  return runs.sort((a, b) => b.n - a.n || (a.to < b.to ? 1 : -1));
}

/* Statistics. A habit counts from the first day it was ever marked, and today counts only once it is done, so neither
   the time before a habit existed nor a day that is still going on looks like a failure. */
const habitStart = (log, id) => Object.keys(isObj(log[id]) ? log[id] : {}).filter(d => parseLocal(d, '') && habitCount(log, id, d) > 0).sort()[0] || '';
const weekdayOf = key => { const [y, m, d] = key.split('-').map(Number); return (new Date(y, m - 1, d, 12).getDay() + 6) % 7; };   // 0 = Monday
const tally = () => ({ done: 0, days: 0 });
const addTo = (t, v) => { if (v !== null) { t.days++; t.done += v; } };
const rateOf = t => t.days ? t.done / t.days : null;
// (day) => 1 done, 0 missed, null not counted
function habitJudge(log, x, today) {
  const start = habitStart(log, x.id);
  return d => { const ok = habitCount(log, x.id, d) >= x.target; return !start || d < start || d > today || (d === today && !ok) ? null : ok ? 1 : 0; };
}
const HABIT_RANGES = [8, 26, 52];                                        // weeks
function habitReport(habits, log, today, weeks) {
  const judges = habits.map(x => habitJudge(log, x, today)), cols = habitWeeks(today, weeks), from = cols[0][0], before = addDays(from, -7 * weeks);
  const rep = { from, now: tally(), prev: tally(), perfect: tally(), weekdays: Array.from({ length: 7 }, tally), weeks: cols.map(c => ({ from: c[0], ...tally() })), habits: habits.map(x => ({ x, now: tally(), prev: tally() })) };
  for (let d = before; d < from; d = addDays(d, 1)) judges.forEach((j, i) => { const v = j(d); addTo(rep.prev, v); addTo(rep.habits[i].prev, v); });
  cols.forEach((c, w) => c.forEach((d, wd) => {
    if (!d) return;
    const vs = judges.map(j => j(d));
    vs.forEach((v, i) => { addTo(rep.now, v); addTo(rep.weeks[w], v); addTo(rep.weekdays[wd], v); addTo(rep.habits[i].now, v); });
    const seen = vs.filter(v => v !== null);
    // today can already be perfect, but never "not perfect yet"
    if (seen.length && (d !== today || seen.length === habits.length)) addTo(rep.perfect, seen.every(Boolean) ? 1 : 0);
  }));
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
  const span = (j, a, b) => { const t = tally(); for (let i = a; i <= b; i++) addTo(t, j(addDays(today, -i))); return t; };
  const all = tally(), judges = habits.map(x => habitJudge(log, x, today));
  habits.forEach((x, i) => {
    const j = judges[i], start = habitStart(log, x.id);
    if (!start) { add('begin', 40, 0, { x }); return; }
    const st = habitStats(log, x.id, x.target, today), today1 = habitCount(log, x.id, today) >= x.target, t56 = span(j, 0, 55), rate = rateOf(t56) || 0;
    all.done += t56.done; all.days += t56.days;
    if (!today1 && st.streak >= 3) add('risk', 90, st.streak, { x, n: st.streak });
    if (!today1 && j(addDays(today, -1)) === 0 && j(addDays(today, -2)) === 0 && t56.days >= 7 && rate >= .3) add('twice', 80, rate, { x });
    if (st.streak >= 7 && st.streak === st.best) add('record', 60, st.streak, { x, n: st.streak });
    else if (st.streak >= 5 && st.best - st.streak <= 3) add('near', 70, st.streak, { x, n: st.best - st.streak + 1, best: st.best });
    const counts = []; for (let d = 1; d < 56; d++) { const n = habitCount(log, x.id, addDays(today, -d)); if (n) counts.push(n); }
    const usual = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)];
    if (x.target > 1 && counts.length >= 10 && rate < .5 && usual < x.target) add('partial', 75, 1 - rate, { x, usual, target: x.target });
    else if (t56.days >= 21 && rate < .4) add('low', 72, 1 - rate, { x, rate });
    else if (t56.days >= 42 && rate >= .9) add('steady', 45, rate, { x, rate });
    const a = span(j, 0, 13), b = span(j, 14, 41), z = a.days >= 10 && b.days >= 14 ? rateGap(a, b) : 0;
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
  return out.length ? out : [{ kind: 'quiet', early: all.days < 14 * habits.length }];
}
// Columns of seven days, Monday first, ending with the current week; days still to come are null.
function habitWeeks(today, weeks) {
  const [y, m, d] = today.split('-').map(Number), wd = (new Date(y, m - 1, d, 12).getDay() + 6) % 7;
  const first = addDays(today, -wd - 7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (__, i) => { const k = addDays(first, w * 7 + i); return k > today ? null : k; }));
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
};
(g.VEGA = g.VEGA || {}).w = out;
if (typeof module !== 'undefined' && module.exports) module.exports = out;
})(typeof globalThis !== 'undefined' ? globalThis : this);
