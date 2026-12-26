/* System notifications with no VEGA tab open. The background has no localStorage in Chrome, so an open VEGA page (or the
   popup) hands over a small copy of what notifications are made of (W.mirrorOf) after every change, and it is kept in
   IndexedDB. The copy is only read here; the real data stays in localStorage. Nothing is fetched from the network.
   This script sleeps between the moments W.nextNotice names. Off by default: without the copy it does nothing. */
'use strict';
if (typeof importScripts === 'function') importScripts('locales/uk.js', 'locales/es.js', 'locales/de.js', 'locales/fr.js', 'locales/pt.js', 'strings.js', 'geo.js', 'widgets.js', 'notices.js', 'bgstore.js');
(function (g) {
const api = g.browser ?? g.chrome, { w: W, notices: N, bgstore: store } = g.VEGA, ALARM = 'vega:notices', ROW = 'notify';

const show = (id, title, message) => api.notifications.create(id, { type: 'basic', iconUrl: api.runtime.getURL('icons/icon-128.png'), title, message: message || '' });

// One thing at a time: several tabs and an alarm may ask at once, and nothing may be announced twice.
let queue = Promise.resolve();
const inTurn = fn => (queue = queue.then(fn).catch(() => {}));

async function check(kept, shown) {
  const now = new Date(), today = W.dayKey(now), L = g.VEGA.stringsFor(kept.mirror.lang).nt;
  const { list, push, hush } = W.pushList(kept.mirror, now, kept.pushed, shown);
  if (api.notifications && push.length) {
    // three at most; a pile ends with a line that leads to the whole list
    const some = push.length > 3 ? push.slice(0, 2) : push;
    for (const n of some) { const [title, text] = N.words(n, L); await show(`${N.target(n)}\n${n.id}`, title, text); }
    if (some.length < push.length) await show('list\n' + today, L.more(push.length - some.length), push.slice(2, 5).map(n => N.words(n, L)[0]).join(', '));
  }
  // without the permission nothing was announced, so nothing is remembered as announced
  const pushed = api.notifications ? W.inboxMark({ seen: kept.pushed }, 'seen', [...push, ...hush].map(n => n.id), today).seen : kept.pushed;
  await store.put(ROW, null, { mirror: kept.mirror, pushed });
  N.badge(api, W.notifyCfg(kept.mirror.settings.notify).badge ? list.filter(n => n.fresh).length : 0);
  await api.alarms.create(ALARM, { when: W.nextNotice(kept.mirror, now) });
}
const wake = () => inTurn(async () => { const kept = await store.get(ROW); if (!kept || !kept.mirror) return;
  let here = false; try { const r = await api.runtime.sendMessage({ type: 'vega:here' }); here = !!(r && r.here); } catch { /* no VEGA page is open */ }
  await check(kept, here);
});

async function take(msg) {
  const kept = await store.get(ROW);
  if (!msg.mirror) { if (kept) await store.del(ROW); await api.alarms.clear(ALARM); return; }
  if (!kept && api.notifications) { const L = g.VEGA.stringsFor(msg.mirror.lang).nt; await show('list\nhello', L.on[0], L.on[1]); }
  await check({ mirror: msg.mirror, pushed: (kept && kept.pushed) || {} }, msg.shown === true);
}

api.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'vega:mirror' || (sender && sender.id && sender.id !== api.runtime.id)) return undefined;
  inTurn(() => take(msg)).then(() => reply({ ok: true }));
  return true;                                                          // keeps the script awake until the copy is stored
});
api.alarms.onAlarm.addListener(a => { if (a.name === ALARM) wake(); });
api.runtime.onStartup.addListener(wake);                                // alarms may not survive a restart of the browser
api.runtime.onInstalled.addListener(wake);

// The permission may be granted while this script runs, so the listener is added then, too.
let listening = false;
const listen = () => {
  if (listening || !api.notifications) return;
  listening = true;
  api.notifications.onClicked.addListener(id => { api.notifications.clear(id); const to = id.split('\n')[0]; N.go(api, 'vega:go', '?go=' + encodeURIComponent(to), to); });
};
listen();
api.permissions.onAdded.addListener(listen);
})(globalThis);
