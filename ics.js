/* Calendar files (iCalendar, RFC 5545): pure logic, no DOM. Classic script + Node-compatible (tests).
   occurrences(text, from, to) turns a feed into a plain list of what happens between two moments: repeating events are
   expanded, moved and cancelled instances applied, and every time converted from its own time zone.
   Inside, a "wall" time is what a clock on the wall shows, kept as the milliseconds that reading would have in UTC. */
(function (g) {
'use strict';
const DAY = 864e5, WD = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const weekday = day => ((day + 3) % 7 + 7) % 7;                          // day number since 1970 -> 0 = Monday

/* ───────────── time zones ───────────── */
// Outlook and Exchange write Windows names; the common ones, by the city whose rules they follow.
const WINDOWS = {
  'UTC': 'UTC', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest', 'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw', 'FLE Standard Time': 'Europe/Kiev', 'GTB Standard Time': 'Europe/Bucharest', 'E. Europe Standard Time': 'Europe/Chisinau', 'Turkey Standard Time': 'Europe/Istanbul', 'Israel Standard Time': 'Asia/Jerusalem',
  'South Africa Standard Time': 'Africa/Johannesburg', 'Egypt Standard Time': 'Africa/Cairo', 'Arab Standard Time': 'Asia/Riyadh', 'Arabian Standard Time': 'Asia/Dubai', 'Georgian Standard Time': 'Asia/Tbilisi', 'India Standard Time': 'Asia/Kolkata',
  'SE Asia Standard Time': 'Asia/Bangkok', 'China Standard Time': 'Asia/Shanghai', 'Singapore Standard Time': 'Asia/Singapore', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Eastern Standard Time': 'Australia/Sydney', 'New Zealand Standard Time': 'Pacific/Auckland',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Pacific Standard Time': 'America/Los_Angeles', 'Atlantic Standard Time': 'America/Halifax',
  'Alaskan Standard Time': 'America/Anchorage', 'Hawaiian Standard Time': 'Pacific/Honolulu', 'E. South America Standard Time': 'America/Sao_Paulo', 'Argentina Standard Time': 'America/Buenos_Aires',
};
const formats = new Map();
function format(tz) {
  if (!formats.has(tz)) {
    let f = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch { /* not a zone this browser knows */ }
    formats.set(tz, f);
  }
  return formats.get(tz);
}
// A name from a file -> a zone the browser knows, or '' for "whatever clock the user has".
function zone(name) {
  if (!name) return '';
  const n = name.replace(/^"|"$/g, ''), path = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_]+)?)$/.exec(n);      // "/example.org/2024/Europe/Kiev"
  for (const z of [WINDOWS[n], n, path && path[1]]) if (z && format(z)) return z;
  return '';
}
function wallIn(ms, tz) {
  const p = {}; for (const x of format(tz).formatToParts(new Date(ms))) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
function instant(wall, tz) {
  if (tz === 'UTC') return wall;
  if (!tz) { const d = new Date(wall); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime(); }
  let t = wall - (wallIn(wall, tz) - wall);                              // the offset at a first guess, then at the moment it points to
  t = wall - (wallIn(t, tz) - t);
  return t;
}

/* ───────────── reading the file ───────────── */
const unescape = s => s.replace(/\\([\\;,nN])/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c);
function readLine(line) {
  let q = false, at = -1;
  for (let i = 0; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ':' && !q) { at = i; break; } }
  if (at < 0) return null;
  const [name, ...params] = line.slice(0, at).split(';');
  return { name: name.toUpperCase(), value: line.slice(at + 1), par: Object.fromEntries(params.map(p => { const i = p.indexOf('='); return [p.slice(0, i).toUpperCase(), p.slice(i + 1)]; })) };
}
// '20261230T100000Z' -> { wall, tz, date }; date: a whole day, no time
function readTime(value, par, tzid) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  return { wall: Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)), tz: m[7] ? 'UTC' : m[4] ? zone(par.TZID || tzid) : '', date: !m[4] };
}
function readDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  return m ? (m[1] === '-' ? 0 : ((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * 36e5 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3) : null;
}
function readRule(v) {
  const r = Object.fromEntries(v.split(';').map(p => p.split('=')).filter(p => p.length === 2).map(([k, x]) => [k.toUpperCase(), x.toUpperCase()]));
  const nums = k => r[k] ? r[k].split(',').map(Number).filter(Number.isInteger) : null;
  return { freq: r.FREQ, every: Math.max(1, parseInt(r.INTERVAL, 10) || 1), count: parseInt(r.COUNT, 10) || 0, until: r.UNTIL ? readTime(r.UNTIL, {}) : null, week: Math.max(0, WD.indexOf(r.WKST)),
    days: r.BYDAY ? r.BYDAY.split(',').map(x => { const m = /^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x); return m && { nth: +(m[1] || 0), wd: WD.indexOf(m[2]) }; }).filter(Boolean) : null,
    monthDays: nums('BYMONTHDAY'), months: nums('BYMONTH'), pos: nums('BYSETPOS') };
}
function parse(text) {
  const cal = { name: '', events: [] }, stack = [];
  let ev = null, tzid = '';
  for (const line of String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const l = readLine(line); if (!l) continue;
    const { name, value, par } = l;
    if (name === 'BEGIN') { stack.push(value.toUpperCase()); if (stack[stack.length - 1] === 'VEVENT') ev = { ex: [], extra: [] }; continue; }
    if (name === 'END') { if (stack.pop() === 'VEVENT' && ev) { if (ev.start) cal.events.push(ev); ev = null; } continue; }
    const here = stack[stack.length - 1];
    if (here === 'VCALENDAR') { if (name === 'X-WR-CALNAME') cal.name = unescape(value).trim(); else if (name === 'X-WR-TIMEZONE') tzid = value.trim(); }
    if (here !== 'VEVENT') continue;                                     // alarms and time zone tables are not needed
    const times = () => value.split(',').map(v => readTime(v.split('/')[0], par, tzid)).filter(Boolean);
    if (name === 'DTSTART') ev.start = readTime(value, par, tzid); else if (name === 'DTEND') ev.end = readTime(value, par, tzid); else if (name === 'DURATION') ev.dur = readDuration(value);
    else if (name === 'RRULE') ev.rule = readRule(value); else if (name === 'EXDATE') ev.ex.push(...times()); else if (name === 'RDATE') ev.extra.push(...times());
    else if (name === 'RECURRENCE-ID') ev.instead = readTime(value, par, tzid); else if (name === 'UID') ev.uid = value.trim(); else if (name === 'STATUS') ev.off = value.trim().toUpperCase() === 'CANCELLED';
    else if (name === 'SUMMARY') ev.title = unescape(value).trim(); else if (name === 'LOCATION') ev.place = unescape(value).trim(); else if (name === 'DESCRIPTION') ev.text = unescape(value); else if (name === 'URL') ev.url = value.trim();
    else if (name === 'X-GOOGLE-CONFERENCE' || name === 'X-MICROSOFT-SKYPETEAMSMEETINGURL') ev.join = value.trim();
  }
  return cal;
}

/* ───────────── repeating events ───────────── */
const dayOf = (y, m, d) => Date.UTC(y, m, d) / DAY;
// Days of one month that a monthly or yearly rule asks for.
function monthSet(r, y, m, d0) {
  const first = dayOf(y, m, 1), len = dayOf(y, m + 1, 1) - first, all = Array.from({ length: len }, (_, i) => first + i);
  const byDay = days => days.flatMap(({ nth, wd }) => { const l = all.filter(x => weekday(x) === wd); return !nth ? l : [l[nth > 0 ? nth - 1 : l.length + nth]].filter(x => x !== undefined); });
  if (r.monthDays) { const s = r.monthDays.map(n => n > 0 ? first + n - 1 : first + len + n).filter(x => x >= first && x < first + len); return r.days ? s.filter(x => r.days.some(d => d.wd === weekday(x))) : s; }
  return r.days ? byDay(r.days) : d0 <= len ? [first + d0 - 1] : [];       // "the 31st" skips shorter months
}
// Wall times of a rule from `lo` to `hi` (both generous: the caller filters exactly).
function repeat(start, r, lo, hi) {
  const d = new Date(start.wall), y0 = d.getUTCFullYear(), m0 = d.getUTCMonth(), d0 = d.getUTCDate(), day0 = Math.floor(start.wall / DAY), time = start.wall - day0 * DAY, out = [];
  const inMonth = x => !r.months || r.months.includes(new Date(x * DAY).getUTCMonth() + 1);
  const period = {
    DAILY: k => { const x = day0 + k * r.every, n = new Date(x * DAY); return [x].filter(() => (!r.days || r.days.some(w => w.wd === weekday(x))) && (!r.monthDays || r.monthDays.includes(n.getUTCDate()))); },
    WEEKLY: k => { const mon = day0 - (weekday(day0) - r.week + 7) % 7 + 7 * k * r.every; return (r.days ? r.days.map(w => w.wd) : [weekday(day0)]).map(w => mon + (w - r.week + 7) % 7); },
    MONTHLY: k => { const m = m0 + k * r.every; return monthSet(r, y0 + Math.floor(m / 12), m % 12, d0); },
    YEARLY: k => (r.months || [m0 + 1]).flatMap(m => monthSet(r, y0 + k * r.every, m - 1, d0)),
  }[r.freq];
  if (!period) return [start.wall];
  const past = w => r.until && (r.until.date ? w >= r.until.wall + DAY : r.until.tz === 'UTC' && start.tz !== 'UTC' ? instant(w, start.tz) > r.until.wall : w > r.until.wall);
  const len = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[r.freq] * r.every;
  let n = 1; if (start.wall >= lo) out.push(start.wall);                  // the first one always happens, even when the rule would not pick it
  // without a COUNT the years before the window can be skipped instead of walked through
  for (let k = r.count ? 0 : Math.max(0, Math.floor((lo / DAY - day0) / len) - 1), i = 0; i < 20000; k++, i++) {
    let set = [...new Set(period(k).filter(inMonth))].sort((a, b) => a - b);
    if (r.pos) set = [...new Set(r.pos.map(p => set[p > 0 ? p - 1 : set.length + p]).filter(x => x !== undefined))].sort((a, b) => a - b);
    for (const x of set) {
      const w = x * DAY + time;
      if (w <= start.wall) continue;
      if ((r.count && n >= r.count) || w > hi || past(w)) return out;
      n++; if (w >= lo) out.push(w);
    }
    if ((day0 + (k - 1) * { DAILY: 1, WEEKLY: 7, MONTHLY: 28, YEARLY: 365 }[r.freq] * r.every) * DAY > hi) return out;       // a rule that never matches anything
  }
  return out;
}

const web = u => /^https?:\/\//i.test(u || '') ? u : '';
const MEET = /https:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us\/(?:j|my|w|s)|teams\.microsoft\.com|teams\.live\.com|[\w.-]*webex\.com|meet\.jit\.si|whereby\.com)[^\s<>"'\\)]*/i;
// What happens in [from, to), soonest first. Times are moments in ms; a whole-day event runs from local midnight to midnight.
function occurrences(text, from, to, cap = 600) {
  const cal = parse(text), out = [], moved = new Set();
  const key = (uid, t, e) => uid + '|' + (t.date || e.start.date ? 'd' + Math.floor(t.wall / DAY) : instant(t.wall, t.tz));
  for (const e of cal.events) if (e.instead) moved.add(key(e.uid, e.instead, e));
  for (const e of cal.events) {
    if (e.off) continue;
    const s = e.start, dur = e.end ? (s.date ? e.end.wall - s.wall : instant(e.end.wall, e.end.tz) - instant(s.wall, s.tz)) : e.dur != null ? e.dur : s.date ? DAY : 0;
    const len = Math.max(s.date ? DAY : 0, dur), lo = from - len - 2 * DAY, hi = to + 2 * DAY;
    const skip = new Set(e.ex.map(t => t.date && !s.date ? 'd' + Math.floor(t.wall / DAY) : key('', t, e)));
    const walls = e.instead || !e.rule ? [s.wall] : repeat(s, e.rule, lo, hi);
    if (!e.instead) for (const t of e.extra) walls.push(t.tz === s.tz ? t.wall : s.tz && s.tz !== 'UTC' ? wallIn(instant(t.wall, t.tz), s.tz) : t.wall);
    for (const w of new Set(walls)) {
      const t = { ...s, wall: w };
      if (!e.instead && (skip.has(key('', t, e)) || skip.has('d' + Math.floor(w / DAY)) || moved.has(key(e.uid, t, e)))) continue;
      const start = instant(w, s.date ? '' : s.tz), end = s.date ? instant(w + len, '') : start + len;
      if (start >= to || (end <= from && !(end === start && start >= from))) continue;
      const join = web(e.join) || (MEET.exec([e.place, e.url, e.text].join(' ')) || [''])[0];
      out.push({ id: `${e.uid || e.title || ''}@${start}`, title: (e.title || '').slice(0, 200), start, end, all: s.date, place: e.place && e.place !== join ? e.place.slice(0, 200) : '', text: (e.text || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim().slice(0, 500), url: web(e.url).slice(0, 500), join: join.slice(0, 500) });
    }
  }
  return { name: cal.name, events: out.sort((a, b) => a.start - b.start || b.all - a.all || (a.title < b.title ? -1 : 1)).slice(0, cap) };
}

const out = { parse, occurrences, instant, zone };
(g.VEGA = g.VEGA || {}).ics = out;
if (typeof module !== 'undefined' && module.exports) module.exports = out;
})(typeof globalThis !== 'undefined' ? globalThis : this);
