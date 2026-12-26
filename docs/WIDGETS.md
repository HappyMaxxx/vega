# VEGA widgets

Every tile on a VEGA board is a widget ("module" in the code). This file is the reference for the widgets that exist, the settings they have, and the checklist of what is planned.

Status legend: ✅ shipped · 🚧 in progress · 📋 planned (scoped) · 💡 idea (not scoped yet)

- [Shipped widgets](#shipped-widgets)
- [Planned widgets](#planned-widgets)
- [Checklist](#checklist)
- [How a widget is built](#how-a-widget-is-built)

---

## Shipped widgets

Sizes are grid cells (the board is 12 columns wide, 8 rows visible). A tile can be resized between `min` and `max`; each widget re-lays itself out with container queries, so every allowed size is meant to look intentional.

| Widget | Type id | Default | Min | Max | Stored in |
| --- | --- | --- | --- | --- | --- |
| Clock | `clock` | 3×2 | 2×1 | 8×5 | nothing |
| Weather | `weather` | 3×2 | 2×1 | 8×6 | `settings.place/lat/lon`, cache `hud.weather` |
| Focus timer | `timer` | 3×3 | 2×2 | 8×8 | `timer`, `settings.focusMin/breakMin` |
| Tasks | `tasks` | 3×5 | 2×2 | 8×12 | `tasks` (shared by all task tiles) |
| Notes | `notes` | 4×3 | 2×2 | 12×12 | `data[tileId].text` |
| Links | `links` | 5×3 | 2×1 | 12×12 | `cfg.groups` per tile (own groups and links) |
| Outages | `outage` | 3×3 | 2×2 | 12×8 | `cfg` per tile, cache `hud.outage` |
| World clocks | `worldclock` | 4×2 | 2×1 | 8×8 | `cfg` per tile |
| Countdown | `countdown` | 3×2 | 2×1 | 8×8 | `cfg` per tile |
| Rates | `rates` | 3×2 | 2×1 | 8×8 | `cfg` per tile, cache `hud.rates` |
| Ambient sounds | `ambient` | 3×3 | 2×2 | 8×8 | `cfg` per tile |
| Air-raid alerts | `alerts` | 5×4 | 3×3 | 8×8 | `cfg` per tile, cache `hud.alerts` |
| Daylight | `daylight` | 3×2 | 2×2 | 6×4 | `cfg` per tile |
| Bookmarks | `bookmarks` | 3×4 | 2×2 | 8×12 | `cfg` per tile |
| RSS reader | `rss` | 4×4 | 2×2 | 8×16 | `cfg` per tile, cache `hud.rss` |
| Goal map | `goals` | 6×6 | 2×2 | 12×12 | `data[tileId].cells`, `cfg` per tile |
| Habits | `habits` | 4×4 | 2×2 | 12×12 | `data[tileId].habits` and `.log` |
| Task board | `board` | 6×5 | 3×3 | 12×12 | `tasks` (shared) |
| Calendar | `calendar` | 5×5 | 2×2 | 12×12 | `cfg.feeds`; cache in `hud.cal` |
| GitHub | `github` | 4×5 | 2×2 | 8×12 | `hud.gh` (last answer), `hud.gh.token` |
| Notifications | `inbox` | 4×4 | 2×2 | 8×12 | nothing of its own; `inbox` (seen and cleared ids), `settings.notify` |

### Goal map ✅
A 9×9 goal sheet (mandala chart), the one Shohei Ohtani filled in as a high-school student.
- **Method:** one goal in the centre, eight areas around it, and each area again in the middle of its own block with eight actions around it. An area is one cell shown in two places.
- **Editor:** opens from the tile (click a cell, `Enter`, or *Configure…*). Click a cell or just start typing to write in it; `Enter`/`Tab` goes to the next cell in filling order, `Shift` goes back, `Esc` leaves the field (what you typed is kept), `Space` changes the status, `Delete` clears the cell (with undo). The panel holds the date, note, status, area colour, the current step of the method, a hint for empty cells and clickable ideas (matched to the area's name, English or Ukrainian). Everything is saved as you go.
- **Example:** Ohtani's own sheet, read-only. It is never copied into your data.
- **Hint card:** on hover, or as you walk the tile with the keyboard: place, text, note, date ("in 4 days"), status, area progress.
- **Layout:** cells carry text when there is room and only colour when there is not (the hint card has the words); a wide tile adds a progress list.
- **Data:** `data[tileId].cells`, keyed `g`, `a0`–`a7`, `a0.0`–`a7.7`; a cell is `{ t, n, d, s, c, f }` (text, note, date, status `doing`/`done`, area colour, day it was finished), empty values are left out.
- **Config:** `name`, `view` (`map` / `areas`). Both are in the editor when the goal is selected.

### Habits ✅
One check per habit per day, with a commit-graph history.
- **Shows:** streak, best streak, total, and one square per day (Monday first); the shade is how much of the daily target was reached. Few habits get large squares or a longer history, a small tile gets a single row of recent days.
- **Marking:** the button marks today, a click on a square changes that day; each click adds one, and past the target it starts again from nothing. From the keyboard: `↑`/`↓` habit, `←`/`→` day, `Space` or `Enter`. Today does not break a streak until it is over.
- **Statistics:** tile menu → *Statistics*, the command bar, or `S` inside the tile (opens on the current habit). Read-only. Filter by habit and period (8 weeks, 6 months, year). A habit counts from the first day it was marked, and today counts only once it is done. Advice comes from fixed rules in `habitAdvice` (`widgets.js`), at most five at a time and one of each kind; the pattern rules (day of the week, pairs, slipping, growing) need a statistically clear difference, and a test keeps them quiet on random data.
- **Schedule:** every day; `days` (0 = Monday), only those days; or `per`, that many days a week, any of them. `habitUnits` turns a habit into the units it is judged by (planned days, or whole weeks), and streaks, rates and advice are all built on it. A week counts as lost only when it can no longer be saved.
- **Weekly review:** `weekReview` / `openReview`, over every habits tile and goal map on all workspaces.
- **Configure:** name, colour, schedule and times a day (1–20) for up to 20 habits. Removing one removes its history, with undo.
- **Data:** `data[tileId].habits` (`{ id, name, color, target, days?, per?, goal?: { tile, key } }`, `goal` being the goal-map action it tracks) and `data[tileId].log[habitId]['YYYY-MM-DD'] = count`.

### Notifications ✅
What needs you now. The same list is in the footer bell (`N`), this tile and the toolbar popup.
- **Kinds:** a week that only today can save, a streak still open in the evening, other open habits (one entry), goal dates (3 days before to 14 days after), countdowns today and tomorrow, streak milestones, the weekly review (Sunday evening to Wednesday).
- **How it works:** `notices(state, now)` in `widgets.js` computes the list from the board every time; nothing is queued or stored, so tabs and the popup cannot disagree. Only `inbox.seen` / `inbox.gone` (id → day, kept 60 days) are saved. An id names the thing and its day or stage, so a goal date speaks up again when it moves from "soon" to "today".
- **Keys:** `↑`/`↓` move, `Enter` opens the place it is about, `D` marks the habit, `X` or `Delete` clears.
- **Drawing:** `notices.js`, shared by the page and `popup.html`. The popup edits the stored state in one synchronous step; open tabs merge it in.
- **Limits:** no background script, so the toolbar number changes only while a VEGA page or the popup is open, and there are no system notifications.
- **Settings:** Settings → Notifications (`settings.notify`: kinds, `hour`, `badge`).

### Clock ✅
A clock with seven styles, set per tile in *Configure…* (tile menu `m`, or the command bar).
- **Styles:** *Standard* (time, seconds, date, day-progress bar), *Large*, *Minimal* (time only), *Stacked* (hours over minutes), *Analog* (SVG dial), *Binary* (BCD dots), *Words* ("quarter past nine").
- **Settings (`cfg`):** `style`, `align` (`left` | `center` | `right`), `valign` (`top` | `middle` | `bottom`), `weight` (`light` | `regular` | `bold`), `date` (`long` | `short` | `numeric` | `none`), `hour12`, `seconds`, `progress`, `name` (tile title). Defaults reproduce the pre-0.5 look, so existing clocks are unchanged.
- **Layouts:** by size: no progress bar below ~110 px tall, no date below ~70 px, one row (time left, date right) for the standard style when wide and short, seconds hidden below ~190 px wide. The analog dial scales to the free space and follows the alignment.
- **Keyboard:** no inner mode; `m` → *Configure…*.

### Weather ✅
Current temperature, condition, "feels like" and wind, plus a 3-day forecast when the tile is large enough.
- Data: Open-Meteo (`https://api.open-meteo.com`, the only required host permission). Cached for 15 minutes, shown from cache immediately, marked "(stale)" when offline.
- Layouts: one row (small) → temperature and condition → adds details → adds the 3-day forecast at ≥ 260 px wide and ≥ 170 px tall.
- Settings (global, in Settings): city label, latitude, longitude.
- Keyboard: `Enter` refreshes.

### Focus timer ✅
Focus and break countdown with a progress ring, shared across all timer tiles and across workspaces. Shows the running time in the bottom bar and in the tab title. Plays a short beep when a session ends.
- Layouts: ring with time inside and a label → ring with time inside → ring beside the time (short and wide, ≥ 270 px) → time and buttons only (short and narrow).
- Settings (global): focus minutes, break minutes.
- Keyboard: `Space` starts or pauses from tile level; `Enter` goes inside, `←`/`→` (or `h`/`l`) move between the buttons.

### Tasks ✅
One list shared by every tasks tile and every board.
- **Shorthand:** `!high` / `!low`, `#tag`, `@today`, `@tomorrow`, `@fri` (the next one), `@week`, `@+3`, `@30.12`, `@2027-01-15`; Ukrainian words work too (`lang.js`). Anything not recognised stays in the text. The same shorthand works in the command bar (`+ …`) and the toolbar popup.
- **Data (`tasks`):** `{ id, text, done }`, and optionally `doing`, `pri` (`high` | `low`), `due` (`YYYY-MM-DD`), `tags`, `note`, `at` (the day it was finished). `done` alone decides whether a task is finished, so lists from older versions keep working.
- **Order:** `smart` puts late and due tasks first, then high priority, then the rest by date, low priority last; `added` keeps the order of adding.
- **Settings (`cfg`):** `name`, `tag` (show only this tag, and give it to new tasks), `sort` (`smart` | `added`).
- **Keys:** `↓`/`↑` or `j`/`k` move, `Space` ticks, `E` edits, `P` changes the priority, `X` deletes (undo with `Z`), `I` types.

### Task board ✅
The shared task list in three columns: to do, doing, done (the most recently finished first).
- **Keys:** arrows or `h j k l` walk, `Shift` + arrows move the card to another column or reorder it, `Space` sends it on, `Enter` opens it, `X` deletes it, `I` types a new one. Cards can also be dragged.
- **Settings (`cfg`):** `name`, `tag`. *Delete all done* is in the tile menu.

### GitHub ✅
Reviews that wait for you, your open pull requests and the issues assigned to you.
- **Data:** one read-only GraphQL request for all tiles, every 5 minutes while a board with the tile is open. After a rate limit it waits at least 10 minutes; a refused token is not tried again until you change it or ask.
- **Token:** `hud.gh.token` in `localStorage`, outside the board's data, so it is not exported or backed up. The last answer is in `hud.gh`.
- **States of your pull requests, most urgent first:** checks failing, changes requested, conflicts, ready to merge, waiting for review, checks running, checks passed, open, draft.
- **Settings (`cfg`):** `name`, `reviews`, `mine`, `issues` (each on by default), `only` (up to 30 owners or `owner/repository`).
- **Permissions:** none. `api.github.com` answers requests from any page.
- **Limits:** the 30 most recently updated of each kind, and `only` picks from those. Fine-grained tokens cover one owner and cannot see check runs.
- **Sizes:** below about 190 px of height the tile shows three numbers.
- **Keys:** arrows move, `Enter` opens on GitHub, `T` adds to tasks, `R` refreshes.

### Calendar ✅
The month, the next days, and the next event with a *Join* button.
- **Data:** tasks with a date, goal map dates and countdowns, plus ICS feeds. `ics.js` expands repeating events (RRULE, EXDATE, RDATE, moved and cancelled instances) in their own time zones, including the Windows zone names Outlook writes.
- **Google Calendar:** the *Secret address in iCal format* from the calendar's settings.
- **Settings (`cfg`):** `name`, `feeds` (up to 10 × `{ id, name, url, color }`), `days` (1 to 31, 7 by default), `mine` (own dates), `month`.
- **Cache:** `hud.cal` in `localStorage`, by address: this month and the two after it, refreshed every 15 minutes while a board with the tile is open. A calendar that fails is asked again after five minutes and its last events stay.
- **Permissions:** the host of each feed, asked when you save it (through the optional `*://*/*`).
- **Limits:** read-only, and as fresh as the provider makes it (Google can take several hours). Rules repeating by the hour or more often are shown once.
- **Sizes:** the month needs about 430 px of height or 460 px of width; smaller tiles show the list.
- **Keys:** arrows choose a day, `Page Up`/`Page Down` a month, `T` today, `Enter` goes to the list, `←` back.

### Notes ✅
Free text, saved as you type. Each notes tile has its own text (it travels with the tile when you move or duplicate it, and goes into the undo entry when you delete it).
- Keyboard: `Enter` puts the caret in the text; `Esc` comes out.

### Links ✅
Groups of links, owned outright by each tile (since 0.7.0) — two Links tiles are fully independent, each with its own groups and links.
- **In-page editor, no JSON:** *Configure…* has a list editor for this tile's groups, each with its own nested list editor for that group's links (name, address, optional colour) — add, remove and rename either, right there.
- **Settings (`cfg`, in *Configure…*):** `groups` (this tile's own `{id, name, links: [{name, url, color}]}`, up to 20 groups of up to 40 links each), `layout` (`columns` | `list` | `chips`), `cols` (1–4, 0 = automatic), `align`, `icons` (`dot` | `letter` | `none`), `size` (`small` | `normal` | `large`), `color` (heading colour from a theme token), `headers`, `newTab`, `name`.
- **Colours:** link dots use each link's own colour, or the theme palette when "Use theme colours for link dots" is on (default for new installs).
- **Keyboard:** `Enter` goes inside; arrows or `h j k l` move to the nearest link in that direction; `Enter` opens it, `Ctrl+Enter` opens a new tab.
- **Upgrading from before 0.7.0:** a tile that followed a shared tab or a hand-picked set of groups copies that selection into its own `groups` the first time it renders after the update (one-time, additive) — nothing is lost, but from then on editing it no longer affects any other tile. The command bar's link search now looks at what is actually on your board (every Links tile's own groups) instead of the old shared pool. A brand-new tile always starts with no groups at all.
- **Importing a group from another tile:** *Configure…* offers an "Import a group from another tile" picker, listing every group on any other Links tile (any workspace) that this tile does not already have one named the same — pick one and it is copied in (its own links, a fresh group id), without retyping anything by hand. The source tile's own copy is never touched, and a group disappears from the picker once imported so it cannot be added twice by accident.

### Outages ✅
Whether the power is on right now, live second-by-second countdown to the next change, and today's and tomorrow's schedule (Kyiv time).
- **Sources (per tile):**
  - *bezsvitla.com.ua* (default): automatic for all regions of Ukraine (`kyiv`, 21 active oblasts, 3 limited oblasts), with optional address-based queue detection (Kyiv and cities with street data) and queue dropdown/manual fallback. Refreshes every 15 minutes and caches offline. Includes a clickable source link to `bezsvitla.com.ua` in the footer.
  - *Yasno*: automatic for the operators Yasno publishes (Kyiv, Dnipro).
  - *Paste a schedule*: works for any region by pasting text from a Telegram bot or operator site.
- **Settings:** open with the tile menu (`m` → *Configure…*), `Enter` on an unconfigured tile, or the command bar.
- **Config (`cfg`):** `source` (`bezsvitla` | `yasno` | `paste`), `regionSlug`, `regionName`, `queue`, `cityId`, `cityName`, `sourceUrl` for bezsvitla.com.ua; `region`, `dso`, `group` for Yasno; `paste` (`date`, `today`, `tomorrow`, `savedAt`, `raw`, `meaning`) for pasted text.
- **Permissions:** optional host permission for `https://bezsvitla.com.ua/*` (or `https://app.yasno.ua/*`), asked on save/search via `ensureOrigin()`. Pasted schedules need nothing.
- **Layouts:** vertical card view (live countdown pill, today/tomorrow tabs, slot rows with active slot highlighted) on portrait/square tiles → horizontal timeline (segmented 24h bar with explicit start/end boundary labels at every zone transition + today/tomorrow summary) on wide/short tiles → compact strip on minimal heights.
- **Keyboard:** `Enter` refreshes, or opens the setup dialog when unconfigured.

### World clocks ✅
Several time zones on one tile: name, time, the difference from your own time (`+7h`, `−5h 30m`) and `tomorrow`/`yesterday` when the date differs.
- **Settings (`cfg`):** `zones` (up to 8 × `{ tz, label }`, IANA names such as `Asia/Tokyo`; a fresh tile starts with New York, London, Tokyo), `local` (your own time first), `offsets`, `hour12`, `seconds`, `name`. Add and remove zones in *Configure…*; invalid names are refused.
- **Data:** none, it uses the browser's time-zone database (`Intl`). No permissions.
- **Layouts:** rows adapt to the tile; the difference column hides below ~160 px wide.

### Countdown ✅
Days (or days, hours, minutes) until your dates.
- **Settings (`cfg`):** `events` (up to 12 × `{ id, name, date, time?, yearly }`), `detail` (`days` | `full`), `order` (`soonest` | `manual`), `hidePast`, `name`. Yearly events roll over to next year; events with a time count down to the minute (to the second in `full`), all-day events count calendar days. A single event is shown large.
- **Data:** none. No permissions.

### Rates ✅
Exchange rates and crypto prices from one of three sources, chosen per tile.
- **Sources:**
  - *National Bank of Ukraine* (default): the official rate, with the change since the previous published day. Any currency the bank publishes can be the base, cross rates (EUR in USD) go through hryvnia.
  - *monobank*: **buy / sell** prices against the hryvnia, as on a bank board. Buy is what the bank pays you, sell is what you pay. Pairs without a buy/sell quote show the cross rate.
  - *Crypto (Binance)*: **buy / sell** are the best bid and ask, plus the 24-hour change. Choose the coins (any ticker Binance lists against the quote) and the quote currency (USDT, EUR or UAH). A pair that does not exist shows a dash.
- **Data and caching:** `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json` (cached 1 h), `https://api.monobank.ua/bank/currency` (cached 5 min; the API allows one request a minute), `https://data-api.binance.vision/api/v3/ticker/24hr?symbol=…` (cached 1 min). All cached in `hud.rates` (one entry per source), shown from the cache immediately and marked *offline* when the network fails. Prices are informational, not financial advice.
- **Settings (`cfg`):** `source` (`nbu` | `mono` | `crypto`), `codes` (up to 8 currencies, for NBU and monobank), `base` (NBU only), `coins` and `quote` (crypto), `amount` (price of N units), `decimals` (0–6), `change`, `name`. Add and remove currencies and coins in *Configure…*; codes a source does not publish are refused once its data has been loaded.
- **Permissions:** optional host, asked when you save a source: `https://bank.gov.ua/*`, `https://api.monobank.ua/*` or `https://data-api.binance.vision/*`.
- **Layouts:** buy/sell sources show two price columns with a header; the change column hides below ~250 px wide.

### Ambient sounds ✅
A mixer of background sounds with one slider each: real recordings (rain, thunderstorm, wind in the woods, ocean, stream and birds, birdsong, fireplace) plus three generated noises (white, pink, brown). You can also add your own sounds by link.
- **Where the sound comes from:** the recordings are streamed from archive.org while they play (public domain or CC0, 3–36 minutes, looped). Nothing is requested until you press *Play* with that sound above zero, and a stream pauses when its slider goes back to zero. The noises are generated with the Web Audio API and work offline. No extension permission is needed (browsers load `<audio>` from any https host); playing a recording contacts archive.org like opening any web page would.
- **Your own sounds (`cfg.custom`, up to 6):** a name and an `https://` link to an audio file or an internet radio stream. Files loop; radio streams just keep playing.
- **Settings (`cfg`):** `sounds` (which rows the tile shows), `levels` (sound id → 0–1, saved when you let go of a slider), `master`, `sleepMin` (0, 15, 30, 45, 60, 90; fades out over the last ten seconds), `withTimer` (play while the focus timer is running), `custom`, `name`.
- **Behaviour:** audio starts only after you press *Play* (browsers require a user gesture). The sound keeps playing when you switch workspace or save settings, and stops when the tile is deleted or the tab is closed. A sound that cannot be loaded (offline, blocked link) is greyed out with a tooltip.
- **Keyboard:** `Enter` goes inside (focus on *Play*); `Tab` moves between controls; sliders respond to the arrow keys.
- **Permissions:** none.
- **Credits (all from archive.org):** *Light Gentle Rain*, *Gentle Ocean*, *Relaxing Nature Sounds – Trickling Stream Sounds & Birds* and *– Birdsong Sound* (CC0, `naturesounds-soundtheraphy`, `ocean-sea-sounds`); *Fire Favorite* (CC0, recorded by inchadney, `FireFavorite`); *TedEllis binaural wind sounds birds woods* (CC0, Yarmonics, `soundica-fs-447408-tedellis-binaural-wind-sounds-birds-woods-mp3`); *thunderstorm* (public domain mark, `thunderstorm_ms_relax_water`). If a link ever disappears, the sound shows as unavailable and can be replaced in `widgets.js` (`STREAMS`) without any data migration.

---

## Planned widgets

Each entry says what it needs. Anything that talks to a new host asks for that host permission only when the widget is added or enabled, never at install.

### Air-raid alerts (Ukraine) ✅
One widget that answers two questions: *where are alerts right now*, and *how soon might one start where I am*, so you can decide whether to go to a shop or café that closes during an alert.
- **Map and focus:** the real outline of all 27 oblasts (simplified from OpenStreetMap boundary data, baked into the extension — no map tiles, no remote requests), coloured by current status (`red` / `yellow` / `partial` / none — the `partial` wash only ever appears with alerts.in.ua as the source; see below for kudyletyt.com). Click or (`Tab`, `Enter`/`Space`) an oblast to pin or unpin it — that is also how you choose your first one. Pinned oblasts get a highlighted border; with *focus* on (the default), the view zooms and pans to fit every pinned oblast (capped so neighbours stay reachable for adding more), the rest of the map dims sharply by distance (an exponential falloff, not linear — a near neighbour already reads as background, not half-bright), and both animate smoothly between selections (instant if `prefers-reduced-motion` is set). With *focus* off, it always shows the whole country, unzoomed. Up to 6 oblasts can be pinned at once. A small credit (`© OpenStreetMap contributors`, as the ODbL licence requires) sits in the corner.
- **Raion-level status (kudyletyt.com source):** every oblast's raions (districts) are always drawn on top of it as their own shapes — not just a pinned one — transparent where there is no raion-level alert, coloured directly where there is one. With this source the oblast's own outline never shows the generic `partial` wash: a sub-oblast alert is only ever shown as the specific raion it is in, not as a guess painted across the whole oblast. An oblast whose State-level row is silent but whose every known raion is independently red still reads fully `red`, not `partial` — the two are kept in sync rather than only resolving once you pin it.
- **Clicking a raion to pin it (same source, off by default):** turned on in *Configure…* ("pick individual raions"). Once on, a raion is clickable like an oblast: pin it (up to 6, a separate cap from the oblast one) and it keeps its own status row and keeps the map zoomed in on it, closer than the oblast alone. The same raions can be pinned from *Configure…* instead, grouped under the oblast they belong to (only oblasts you've already pinned list any); a raion you pinned there stays pinned even while its oblast is briefly unchecked, or the switch itself is briefly off. It defaults to off, and stays off for anyone who does not turn it on, because a raion's shape sits on top of its oblast's: with it off, raions are purely informational (`pointer-events: none`, so a click passes straight through to the oblast beneath, same one-click toggle as always); with it on, clicking the oblast on the map no longer unpins it (the raion on top takes the click) — a small **×** next to its name below the map does that instead (and the same next to a pinned raion's name). Geometry and English names come from kudyletyt.com's own `raions.geojson`, matched to its region-id hierarchy at build time — see *Known limits*.
- **Alert feed, two interchangeable sources (per tile):**
  1. *[alerts.in.ua](https://alerts.in.ua/)* (default): the official per-oblast status API, with a personal token (free for personal use, requested at alerts.in.ua/api-request), stored only in `localStorage` and sent only to that API. Gives both whole-oblast and partial (sub-oblast) status.
  2. *[kudyletyt.com](https://www.kudyletyt.com/)*: the same project behind *Live tracks* below also mirrors the official feed, with no token needed. Rows are matched by region id against that project's own oblast/raion/hromada hierarchy (`/regions`, baked in — not fetched live), so both whole-oblast and sub-oblast ("partial") alerts are detected, the same as alerts.in.ua. Same unofficial-source caveats as the tracks feed.

  Either way, polled every 30 seconds; the last status is cached and marked *offline* when a poll fails.
- **Arrival estimate ("ETA"):** two sources, used automatically when they apply:
  1. *From the alert feed (always available).* How the alert area has been spreading between polls (which oblast went active most recently, how long ago, and the distance to your pinned oblast), at a speed you choose per threat type (an editable table: Shahed-type drone, cruise missile, ballistic missile).
  2. *From a live track (when "Live tracks" is on and one points at you).* See below — it uses the track's own position, heading and a per-type speed instead of guessing from alert spread, which is usually a tighter, more specific estimate.

  Whichever is sooner is shown, as a ±30% range, labelled with where it came from ("from the alert feed", "from a live jet-powered drone track", …), and only while something fresh enough is still plausible — it disappears rather than show a number that would already be overdue. The wording itself depends on whether that pinned oblast's own alert is already active: "Possible alert in X–Y min" when it is quiet, "Target may arrive in X–Y min" when it already has an active alert (the estimate is then about a further threat, not the alert starting). You can also mark a threat by hand (an oblast and "as of saving now"), for a tip from a channel you follow. A dashed line on the map shows what the shown estimate is based on.
- **Live tracks (optional, off by default, unofficial):** individual drone/missile markers (type, heading, status) from [kudyletyt.com](https://www.kudyletyt.com/) (Telegram channel [t.me/kudy_letyt](https://t.me/kudy_letyt)), an independent volunteer project built from public monitoring channels — not alerts.in.ua, not affiliated with VEGA. Its API (`api.kudyletyt.com/tracks`) needs no key and answers with `Access-Control-Allow-Origin: *`, but the project publishes no formal terms of use, so this stays an opt-in, best-effort source: turn it on in *Configure…*, which asks its own optional host permission. A track only drives the estimate when it is `active` and its heading points within 45° of your pinned oblast; an arrow on the map shows every track regardless, fainter once it is no longer active. This note will be updated, or the feature adjusted or removed, if the project's maintainers (reachable via the Telegram channel) ask for that.
- **Trip planner:** save places with the minutes you need to get there; each gets a *comfortable* / *tight* / *won't make it* badge against the current estimate (the pessimistic end of the range, on purpose). It is planning advice, not a safety instruction.
- **Notifications:** an optional browser notification (and an optional short sound) the moment a *pinned* oblast turns active, once per activation. Both are off by default; enabling asks the ordinary browser notification permission, not a WebExtension one.
- **Settings (`cfg`):** `source` (`alertsinua` | `kudyletyt`), `token`, `pinned` (oblast ids, up to 6), `raionMode` (off by default), `pinnedRaions` (raion region ids, up to 6, kudyletyt.com and `raionMode` only), `focus`, `threat`, `speeds` (editable table), `useTracks`, `trackSpeeds` (editable table: propeller/jet-powered/fast attack drone), `manualFrom`/`manualSetAt`, `places` (name + minutes), `notify`, `sound`, `name`.
- **Data:** the alerts API (token-gated, polled every 30 s) and, if enabled, the tracks API (polled every 20 s); great-circle maths from built-in oblast centre coordinates otherwise. Cached in `hud.alerts` (`{ oblast, tracks }`); the kudyletyt.com cache also keeps a `raions` status map for the pinned ones.
- **Permissions:** optional host `https://api.alerts.in.ua/*`, asked when you save a token (if that is your source); optional host `https://api.kudyletyt.com/*`, asked if you choose it as your source, or if you turn on live tracks (one permission covers both).
- **Size:** default 5×4, min 3×3, max 8×8. The map hides on very short tiles (`@container`); the status line and the estimate stay.
- **Known limits, stated plainly:** the map's outlines are simplified for a small SVG, not surveying-grade. The kudyletyt.com alert source and live tracks both come from the same unofficial, volunteer-run project with no formal terms, and can be late, incomplete or wrong. Raion geometry only covers kudyletyt.com's ~122 official post-2020-reform raions nationwide (plus a handful of occupied Crimean and Luhansk raions missing even that); its feed also reports at a finer hromada ("Community") level that has no geometry anywhere, so a hromada-only alert still colours the whole oblast with no narrower overlay to show which part. A pinned raion shows its own status but not its own arrival estimate (too small a unit to honestly estimate for; the estimate stays oblast-level). Without a usable track on course the estimate falls back to alert spread and a speed you pick. Either way it ignores routing, altitude, manoeuvres, and alerts that start with no warning; a ballistic threat leaves minutes or none at all. In-memory alert and track history resets on reload (the current status survives, the history does not). **It is a planning aid, never a safety source — always follow the official alert and the sirens.** The widget repeats this in its own text.

### Daylight ✅
Sunrise, sunset and day length for a place — a quiet companion to the outages widget (how much daylight is left to get things done without power).
- **Data:** computed entirely offline from a standard solar-position formula (latitude, longitude, date) — no network request, no API, pure function like the clock widget.
- **Location:** its own saved place (name + lat/lon), set the same way as the weather widget's city search (reuses the existing optional geocoding permission, no new one). Independent per tile — does not require a weather tile to exist.
- **Shows:** sunrise and sunset time (12/24-hour, matching the clock setting), day length, and a line of daylight remaining — "sunrise in 1h 20m" before it starts, "sunset in 2h 14m" once the sun is up, "daylight is over for today" after it sets. Polar day/night are called out by name instead.
- **Settings (`cfg`):** `name`, `place`, `lat`, `lon`, `hour12`.
- **Size:** default 3×2, min 2×2, max 6×4.
- **Limits:** standard sunrise/sunset (atmospheric refraction and the sun's apparent radius included, the usual everyday definition), not civil/nautical/astronomical twilight, and no atmospheric-pressure or altitude correction beyond that standard approximation — good enough for "how much daylight is left", not an almanac.

### Bookmarks ✅
A searchable, flat view of your browser's bookmark folders, in a tile.
- **No search:** the most recently added bookmarks first, up to the configured limit. **Typing a search:** matches the title or address, in tree order, across every folder.
- **Settings (`cfg`):** `limit` (1–100, default 20), `newTab`, `name`.
- **Permissions:** the same bundled optional permission the command bar's link/tab/history search already asks for (`tabs`, `bookmarks` and `history` together — there is no bookmarks-only grant in the extension APIs). Asked once, from a button on the tile, the first time you add a Bookmarks tile or open one that was imported without it; every other bookmarks tile (and the command bar) then also has it.
- **Keyboard:** `Enter` focuses the search box; `↓` from it reaches the list; `↑`/`↓` or `j`/`k` move between results; a plain click or `Enter` on a result opens it, the usual browser modifiers (`Ctrl`/`Cmd`-click, middle-click) work as they do on any link.
- **Size:** default 3×4, min 2×2, max 8×12.
- **Limits:** outside the extension (the plain-HTML/dev build) there is no bookmarks API at all, so the tile says so instead of offering the permission button.

### RSS reader ✅
Headlines merged from your own list of RSS or Atom feeds, newest first.
- **Parsing:** a small regex-based RSS 2.0 / Atom parser (no `DOMParser`, no dependency) — title, link and date per item; CDATA and the common HTML entities are decoded. A feed with no name set in Configure falls back to its own `<title>`, then to its host.
- **Settings (`cfg`):** `name`, `feeds` (list of `{id, name, url}`, 15 at most), `limit` (1–100, default 30, applied to the merged, cross-feed list).
- **Permissions:** an optional host permission is requested per feed, the first time its host is needed (same pattern as the rates and outage widgets), but since a feed's address is whatever the user pastes in — not a fixed, known site — the manifest declares the broad `*://*/*` optional host permission so *any* host can be requested this way. Only the specific origin of each feed you actually add is ever granted; nothing is requested up front, and removing a feed does not revoke access already granted to its host (there is no per-origin "give back" API).
- **Resilience:** feeds are fetched and cached independently (`hud.rss`, 15-minute refresh); a feed that fails to load does not hide items from the others still working, and *Retry* only shows up when every feed has failed with nothing cached.
- **Keyboard:** `Enter` opens Configure when there are no feeds yet or permission is still needed, otherwise focuses the first item; `↑`/`↓` or `j`/`k` move between items; the usual link modifiers work on each headline (it is a plain link, opened in a new tab).
- **Size:** default 4×4, min 2×2, max 8×16.

### More outage sources 📋
Automatic schedules for more regions, as separate adapters behind the same widget.
- **Custom JSON URL:** point a tile at any URL that serves a documented JSON format (for example a community mirror or your own script). Needs an optional host permission for that host.
- **Operator adapters:** added only where the operator or a maintained open-data project publishes a stable, permitted feed. Requests for permission or an API go to the site owners first.
- **Config:** `source: "json"`, `url`, `group`.

### More for GitHub 📋 (unscheduled)
Workflow runs, mentions (GitHub's notifications API accepts only classic tokens), releases of watched repositories, security alerts, GitHub Enterprise hosts (each asks for its own permission).

### Google Calendar and Google Tasks 📋 (unscheduled, after the ICS calendar)
Calendar events plus your Google to-do list ("list of things to do"), with the ability to tick tasks off.
- **Phase 1:** events through the ICS link above (nothing to sign in to). Google Tasks cannot be read this way.
- **Phase 2:** Google Calendar and Google Tasks APIs through OAuth. Sign-in uses the browser's identity API (`identity` permission, optional) and read-only scopes first; write access (tick a task, add an event) is a separate opt-in.
- **Needs a decision before building:** Google requires an OAuth client. Either the project registers one (and passes Google's verification for the scopes it uses) or each user creates their own client ID and pastes it in. The second keeps the project independent but is more work for the user.
- **Config:** `calendars`, `taskLists`, `days`, `showCompleted`.

### Jira panel 📋 (unscheduled)
Your Jira work in one tile.
- **Shows:** issues assigned to you, or the result of any JQL query you save; status, priority, key and summary; a filter for the current sprint. Optional: move an issue to another status from the tile.
- **Data:** Jira Cloud REST API with your email and an API token (stored locally), or a personal access token for Jira Data Center. OAuth 2.0 may come later.
- **Permissions:** optional host permission for your own Jira site (`https://<your-site>.atlassian.net/*` or your self-hosted address), requested when the widget is enabled.
- **Config:** `site`, `auth`, `jql`, `maxResults`, `fields`, `groupBy` (`status` / `project` / `none`).
- **Size:** default 4×4, min 3×2, max 8×10. Compact layout: counters per status.
- **Keyboard:** same pattern as the GitHub panel (`Enter` inside, arrows, `Enter` to open, `Ctrl+Enter` in a new tab).

### More for tasks 📋 (unscheduled)
On top of the dates, priorities, tags and board of 0.10.0: repeating tasks, sub-tasks, projects with keys (for example `HOME-12`), estimates, own columns. Purely additive, like everything about tasks.

### Ambient sounds: recorded loops 💡
Birds, city and café loops from files you add yourself (kept in IndexedDB like local wallpapers) or from CC0 loops listed with their licences. The synthesised mixer is already shipped.

### Radio and music player 📋 (unscheduled)
Station-style playback: lofi and chill internet radio, plus your own songs.
- **Radio:** stations are internet radio stream URLs (MP3/AAC over HTTP). A short curated list ships with the credit and source of each station, and you can add your own URL. Only streams that allow this kind of listening are listed.
- **Your music:** audio files you add, stored locally (IndexedDB), as playlists with shuffle, shown as "stations" in the style of a game's in-car radio. Files never leave your machine.
- **Controls:** play/pause, next, volume, media keys through the Media Session API; keyboard-first (`Space`, `←`/`→`).
- **Config:** `station`, `playlist`, `volume`.
- **Permissions:** optional host permission per stream host. Local files need none.
- **Open questions:** how popular it will be (kept small on purpose), and the same autoplay and tab-lifetime limits as ambient sounds.

### Wallpaper presets 💡 (postponed)
A picker with ready-made wallpapers. Postponed because it needs content VEGA is allowed to redistribute: original animated loops generated for the project, or links to freely licensed sources with credit. Large files would be hosted as release assets, not in the git history.

### More integrations 💡
Ideas that follow the same pattern (token stored locally, optional host permission, one adapter per service): GitLab merge requests and pipelines, Linear issues, Todoist or Microsoft To Do lists, Notion database view, Slack or email unread counts (these need OAuth), Sentry issue counts, uptime/status pages.

### Recent history 💡
Recently visited pages. **Permissions:** optional `history`.

### Quick capture 💡
One-line inbox that appends to Tasks or to a Notes tile. **Config:** `target`.

### Ideas 💡
Clipboard shelf, an action on the goal map tracked as a habit, system stats (not possible from a page without extra permissions).

---

## Checklist

**Shipped**
- [x] Clock
- [x] Weather
- [x] Focus timer
- [x] Tasks
- [x] Notes
- [x] Links

**0.4.0**
- [x] Outages widget (Yasno + pasted schedule)
- [x] City search for the weather location (geocoding)
- [x] Toolbar menu reuses an open VEGA tab
- [ ] More outage sources (custom JSON URL, operator adapters)

**0.5.0**
- [x] Clock styles and alignment (7 styles, per-tile settings)
- [x] Links settings per tile (layout, columns, markers, groups, quick add)
- [x] World clocks
- [x] Countdown
- [x] Rates (NBU, monobank, crypto)
- [x] Ambient sounds

**0.6.0**
- [x] Air-raid alerts widget: real oblast outlines with an animated zoom to the chosen oblast(s), the alerts.in.ua feed, a spread-based arrival estimate, a trip planner, notifications
- [x] Air-raid alerts: optional live tracks from kudyletyt.com (unofficial, opt-in)
- [x] Air-raid alerts: choice of status source (alerts.in.ua or kudyletyt.com) and a real boundary map
- [x] Air-raid alerts: raion-level drill-down (kudyletyt.com), pinnable on the map or in Configure

**0.7.0**
- [x] Links: independent link sets per tile, with an in-page editor (no more JSON)
- [x] Daylight (sunrise, sunset, day length — offline, from a saved location)
- [x] Bookmarks (browse/search, reusing the command bar's existing permission)
- [x] RSS reader (feeds merged newest-first; a broad optional host permission, granted narrowly per feed)

**0.8.0**
- [x] Goal map (9×9 mandala chart: in-place editor, hints and ideas, dates, notes, Ohtani's sheet as an example)
- [x] Notifications: bell, tile and toolbar popup; weekly review; habit schedules; goal actions as habits (0.9.0)
- [x] Calendar (ICS, Google Calendar through its secret address), tasks with dates, priorities, tags and notes, task board (0.10.0)
- [x] GitHub: reviews, own pull requests with their state, issues, notifications (0.11.0)
- [x] Welcome screen and ready-made boards (`STARTERS` in `widgets.js`) (0.12.0)
- [x] The interface in six languages (`locales/`) (0.13.0)
- [x] System notifications with no tab open (`background.js`) (0.14.0)
- [x] Habits: statistics page with charts and advice (0.8.1)
- [x] Habits (commit-graph history, streaks, several times a day)

**Later (unscheduled)**
- [ ] More for GitHub: workflow runs, mentions, releases, Enterprise hosts
- [ ] Google Calendar and Google Tasks through OAuth
- [ ] Jira panel (assigned issues, JQL, sprint)
- [ ] More for tasks: repeating, sub-tasks, project keys, own columns
- [ ] Jira sync for tasks (optional, after the Jira panel)
- [ ] Recent history (idea, not committed to)
- [ ] Quick capture (idea, not committed to)
- [ ] More integrations (GitLab, Linear, Todoist, Notion, ...)
- [ ] Ambient sounds: recorded loops
- [ ] Radio and music player (internet radio, local songs)
- [ ] Wallpaper presets (postponed)

---

## How a widget is built

1. **Register the size limits** in `META` in `grid.js`: `def`, `min`, `max` as `[w, h]`. Add the title in `strings.js` (`mod.<type>`), and every new string in each file of `locales/` too.
2. **Implement `MODULES.<type>.render(body, ctx)`** in `app.js`. `ctx` gives you `it` (the tile: `id`, `cfg`, size), `setStatus(text|Node)` for the right side of the header, `setTitle(text)` for a custom tile name, and `editing`. Put pure logic (settings validation, formatting, maths) in `widgets.js` so the tests can cover it without a DOM.
   It may return any of these hooks:

   | Hook | When it runs |
   | --- | --- |
   | `tick()` | every second (global ticker) |
   | `refresh()` | when shared data changed (`refresh('<type>')`) |
   | `resize()` | after the tile was resized |
   | `commit()` | before the tile is removed or moved: flush pending input |
   | `destroy()` | when the tile is torn down: clear timers |
   | `enter()` | the user pressed `Enter` on the tile; focus your first control. Return `false` if there is nothing to go inside. |
   | `extra()` | more entries for the tile menu and the command bar: returns `[{ label, hint, run }]`. |
   | `configure()` | the tile has settings: shows *Configure…* in the tile menu and the command bar. Use `cfgModal()`, the field helpers (`fld`, `mkSel`, `mkChk`, `mkText`), `listEditor()` for add/remove lists and `applyCfg()` to store the result in `it.cfg`. |

3. **Persistence.** Per-tile configuration goes in `it.cfg`. Per-tile data goes in `state.data[it.id]` (it follows the tile through moves and undo). Shared data goes in a top-level key of `state`. Everything is additive: extend `normalize()` in `state.js` with safe defaults and never drop unknown fields.
4. **Layout.** The tile body is a size container. Use `@container` queries in `style.css` and check the minimum and maximum sizes. Add the widget to the size matrix when you test.
5. **Keyboard parity.** Every action needs a keyboard path. Implement `enter()` and handle arrows/`h j k l` inside the widget; `Esc` leaving is handled for you.
6. **Colours.** Use theme tokens only (`var(--accent)`, …). Literal colours are rejected by the tests.
7. **Network.** Request host permissions at runtime (`optional_permissions`/optional hosts), only when the widget is enabled, and document it in the README permissions table.
8. **Tests and docs.** Add smoke tests, add the widget here (settings, sizes, data, permissions), and tick it off in the checklist.
