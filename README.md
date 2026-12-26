<div align="center">

<img src="icons/icon-128.png" alt="VEGA logo" width="96" height="96">

# VEGA

**Visual Everyday Grid Assistant**

A keyboard-first tiling start page for Firefox and Chrome.<br>
Calendar, tasks and a task board, goal map, habit tracker, clock, weather, focus timer, notes, links, world clocks, countdowns, currency and crypto rates and ambient sounds on a grid you rearrange without touching the mouse.

![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Manifest V3](https://img.shields.io/badge/manifest-V3-informational)
![Firefox 140+](https://img.shields.io/badge/Firefox-140%2B-orange)
![Chrome](https://img.shields.io/badge/Chrome-supported-green)
![No dependencies](https://img.shields.io/badge/runtime%20dependencies-none-brightgreen)

![VEGA overview](docs/img/overview.png)

</div>

## Why VEGA

A new tab is the page you see a hundred times a day. VEGA makes it calm, fast and useful: it renders instantly from local storage, everything is reachable from the keyboard, and nothing leaves your machine except an optional weather lookup.

- **Keyboard first.** Move between tiles with `h j k l`, go inside one with `Enter`, jump anywhere with the command bar (`/`). Every mouse action has a keyboard path, and keys work on any keyboard layout (they are matched by physical position).
- **Tiling grid.** A 12-column board. Tiles snap to the grid, push each other out of the way, and can be moved and resized from the keyboard.
- **Quiet by design.** A refined HUD look with one loud detail: the corner brackets on the focused tile.
- **Private.** No accounts, no analytics, no remote code. Data lives in your browser.
- **Zero build.** Plain HTML, CSS and JavaScript. Open `index.html` directly, or load it as an extension.

## Features

| | |
| --- | --- |
| **Widgets** | Calendar, tasks, task board, GitHub, goal map, habits, notifications, clock (7 styles), weather, focus timer, notes, link groups, power outage schedule, world clocks, countdown, currency rates, ambient sounds, air-raid alerts, daylight (sunrise/sunset), bookmarks, RSS reader. Each adapts its layout to the size you give it and has its own settings. See [docs/WIDGETS.md](docs/WIDGETS.md). |
| **Workspaces** | Up to nine boards (`1`–`9`), i3-style, each with its own layout. Send a tile to another workspace with `Shift`+`1`–`9`, the tile menu, the command bar, or by dragging it onto the workspace button. |
| **Command bar** | `/` or `Ctrl+K`. Fuzzy search over your links and commands. `! g query` searches a specific engine, `+ buy milk @tomorrow` adds a task. Typing in the wrong layout is detected. |
| **Tile menu** | Hover a tile, or press `M`: delete, duplicate, move to a workspace, reset size. |
| **Undo** | `Z` undoes deletes, duplicates, resets and moves, up to 20 steps. Notes come back with a restored tile. |
| **Themes** | Gruvbox Material (default), Tokyo Night, Catppuccin Mocha, Nord, Rosé Pine, Paper (light), Arc Reactor. Live preview, optional accent colour. All pass WCAG AA contrast. |
| **Wallpapers** | An image, GIF, WebP, or a looping video (MP4/WebM), from a URL or a file on your disk. Fit modes, and a check that tells you if the source is too small for your screen. |
| **Browser search** | Optional: search open tabs, bookmarks and history from the command bar (asks permission only when you enable it). |
| **Narrow windows** | Below ~700 px wide the tiles stack in one column. Your saved layout is never changed by a small window. |

<p align="center">
  <img src="docs/img/palette.png" alt="Command bar" width="49%">
  <img src="docs/img/tile-menu.png" alt="Tile menu" width="49%">
</p>

<p align="center">
  <img src="docs/img/themes.png" alt="Seven themes" width="100%">
</p>

## Calendar, tasks and the board

<p align="center"><img src="docs/img/calendar-tasks.png" alt="Calendar, tasks and the task board" width="90%"></p>

Tasks take a priority, tags and a date as you type: `Write the report !high #work @fri`. The **board** shows the same tasks in three columns. The **calendar** puts them next to your goal dates, countdowns and the events of any calendar that has an ICS address.

**Google Calendar:** on calendar.google.com open the calendar's *Settings and sharing*, scroll to *Integrate calendar* and copy the *Secret address in iCal format*. In VEGA: calendar tile → `m` → *Configure…* → paste it. The connection is read-only. Anyone who has this address can read that calendar, so keep it private; it is part of the file when you export your data. Google can take several hours to pass changes on through it.

## GitHub

<p align="center"><img src="docs/img/github.png" alt="GitHub tile and its notifications" width="80%"></p>

Reviews that wait for you, your pull requests sorted by what needs doing, and your issues. Connect it with a token: tile → `Enter` → *Connect GitHub*.

- **Fine-grained token** (safer, read-only): give it read access to *Pull requests*, *Issues* and *Commit statuses*. It covers a single owner, and GitHub does not let such tokens see check runs, so most build results stay unknown.
- **Classic token** with the `repo` scope: every repository and all checks, but the token itself could also write. VEGA never does.

The token stays in this browser, separate from the board's data, and is not part of an export.

## Goal map and habits

The **goal map** is the 9×9 sheet Shohei Ohtani filled in at sixteen: one goal in the middle, eight areas it depends on, and eight small actions for each area. Write straight into the cells, add a date or a note, and watch the map light up as actions get done. Hints and ideas help with the empty cells, and Ohtani's own sheet is there to look at.

<p align="center">
  <img src="docs/img/goal-map.png" alt="Goal map and habits on the board" width="49%">
  <img src="docs/img/goal-map-editor.png" alt="Editing the goal map" width="49%">
</p>

**Habits** is a check a day with a commit-graph history: pick a colour, tick today, keep the streak. Its statistics page (tile menu → *Statistics*) shows trends, your hardest day of the week and simple advice. Both live only in your browser.

<p align="center"><img src="docs/img/habit-stats.png" alt="Habit statistics" width="80%"></p>

<p align="center">
  <img src="docs/img/notifications.png" alt="Notifications panel" width="49%">
  <img src="docs/img/weekly-review.png" alt="Weekly review" width="49%">
</p>

## Install

**Firefox (from a release).** Download the signed `.xpi` from the [Releases](../../releases) page and open it, or install it from addons.mozilla.org once it is listed there.

**Firefox (try it from source).** Open `about:debugging#/runtime/this-firefox`, choose *Load Temporary Add-on*, and select `manifest.json`. Temporary add-ons are removed when Firefox restarts.

**Chrome, Edge, Brave.** Open `chrome://extensions`, enable *Developer mode*, choose *Load unpacked*, and select this folder. Chrome may warn about the `browser_specific_settings` key; it is only used by Firefox.

**Without an extension.** Open `index.html` in any browser. Everything works except tab/bookmark/history search and the new-tab features.

## Quick start

<p align="center"><img src="docs/img/welcome.png" alt="Welcome screen with ready-made boards" width="70%"></p>

1. Open a new tab and pick one or more ready-made boards, or look at the demo. The focused tile has corner brackets.
2. `h j k l` (or arrows) move between tiles. `Shift` + the same keys moves the tile. `r` resizes it.
3. `Enter` goes inside a tile: type in notes, walk through tasks and links with the arrows. `Esc` comes back.
4. `/` opens the command bar. `,` opens settings. `?` shows every shortcut.

## Keyboard shortcuts

Shortcuts are matched by physical key (`event.code`), so they work with any keyboard layout. Press `?` in VEGA for this list.

| Key | Action |
| --- | --- |
| `/` or `Ctrl+K` | Command bar |
| `h` `j` `k` `l` / arrows | Move focus between tiles |
| `Shift` + `h` `j` `k` `l` | Move the focused tile |
| `r` | Resize mode (`h` narrower, `l` wider, `k` shorter, `j` taller), `Esc` to exit |
| `Enter` | Go inside the focused tile |
| `Esc` | Leave a tile, close a dialog, leave a mode |
| `m` | Tile menu (configure, duplicate, move, reset size, delete) |
| `x` / `z` | Delete the focused tile / undo (up to 20 steps) |
| `Shift` + `1`–`9` | Send the focused tile to workspace N |
| `1`–`9` | Switch workspace |
| `a` | Add a module |
| `e` | Edit mode (grid, tile buttons) |
| `Space` | Start or pause the timer (timer tile focused) |
| `,` | Settings |
| `?` | Keyboard shortcuts |

Inside a tile: **notes** `Enter` puts the caret in the text; **tasks** `↓`/`↑` or `j`/`k` move, `Space` ticks, `e` edits, `p` changes the priority, `x` removes, `i` types a new one; **task board** arrows walk, `Shift` + arrows move the card, `Space` sends it to the next column, `Enter` opens it, `x` removes it, `i` types a new one; **calendar** arrows choose a day, `Page Up`/`Page Down` a month, `t` goes to today, `Enter` goes to the day's list; **GitHub** arrows move, `Enter` opens, `t` adds to tasks, `r` refreshes; **links** arrows or `h j k l` move to the nearest link, `Enter` opens it, `Ctrl+Enter` opens a new tab; **goal map** arrows or `h j k l` walk the cells, `Space` changes an action's status, `Enter` opens the editor (there: arrows move, typing writes, `Enter` goes to the next cell, `Delete` clears); **habits** `↑`/`↓` pick a habit, `←`/`→` pick a day, `Space` marks it, `S` opens the statistics.

A habit can be due every day, on chosen days, or a number of times a week, and any action on the goal map becomes one with *Track as a habit*. **Notifications** (`N`, the bell in the footer, a tile, or VEGA's toolbar button) tell you what still needs you today, and on Sunday evening the **weekly review** shows how the week went. VEGA has no background process: notifications are worked out while a VEGA page or the popup is open.

## Power outage schedule (Ukraine)

> **This widget is specific to Ukraine.** Russia's attacks on Ukraine's energy infrastructure force the grid operators to switch power off by schedule, and people plan their day around those schedules. The *outages* widget exists for that. Outside Ukraine it has no use, and every other widget works without it.

The widget shows whether the power is on right now, a live countdown to the next change, and today's and tomorrow's schedule on a 24-hour bar (Kyiv time). The layout adapts to the tile size, and the last schedule is cached, so it still shows offline.

![Outages widget](docs/img/outages.png)

Three sources, chosen per tile:
- **[bezsvitla.com.ua](https://bezsvitla.com.ua/)** (default): automatic schedules for every region of Ukraine. You can find your queue by **street and house** (Kyiv and cities with street data) or pick or type it yourself (for example `3.1`).
- **[Yasno](https://yasno.ua/)**: automatic schedules for the operators Yasno publishes (Kyiv and Dnipro).
- **Paste a schedule**: works for any region. Paste the text from your Telegram bot or the operator's site. VEGA reads the time ranges, understands "today"/"tomorrow" and 🔴/🟢 lines, and rolls over at midnight.

Add several tiles and give each its own name (for example *Home* and *Work*) to follow more than one queue at once. Set up from the tile menu (`m` → *Configure…*) or press `Enter` on an unconfigured tile. The sites are asked for permission only when you configure the widget. VEGA does not work around sites that block automated access.

## Air-raid alerts (Ukraine)

> **This widget is specific to Ukraine too**, for the same reason as the outages widget: it exists to help people plan around Russia's attacks, not as general-purpose news.

Pin the oblast(s) you care about (click one on the map, or choose them in Settings) and the tile shows their live status, a rough estimate of how soon an alert might reach you based on how the alert area has been spreading, and a trip planner that compares that estimate against the places you might go. Notifications are optional. Choose your status source per tile: the official [alerts.in.ua](https://alerts.in.ua/) API (a personal token, the most precise) or kudyletyt.com (below, no token). See [docs/WIDGETS.md](docs/WIDGETS.md#air-raid-alerts-ukraine-) for exactly what the estimate can and cannot tell you — it is a planning aid, never a safety source.

With kudyletyt.com as the source, a pinned oblast always breaks down into its raions (districts) on the map, coloured only where there is a raion-level alert, so a "partial" oblast shows exactly which part — no setup needed. Turning on "pick individual raions" in Settings also makes them clickable: pin one too for a closer zoom and its own status row, or pick raions directly in Settings, grouped under their oblast. Off by default, so clicking an oblast on the map stays a plain one-click pin/unpin unless you turn it on.

Optionally (off by default), it can also show live drone/missile tracks from [kudyletyt.com](https://www.kudyletyt.com/), an independent, volunteer-run monitoring project — not alerts.in.ua, not affiliated with VEGA, and with no formal API terms published, so treat it as best-effort. A track that is heading your way sharpens the estimate; turning it on asks its own permission.

## Wallpapers

Settings → Background accepts a URL, or **Choose file…** for an image or video on your disk. Local files are kept in the browser's IndexedDB (up to 300 MB) and are not included in JSON exports.

**Why does my wallpaper look soft?** VEGA never blurs a wallpaper: at 100 % scaling it is shown pixel for pixel. A picture looks soft when its source is smaller than your screen in *device* pixels. A 1920×1080 image on a 4K screen, or on a laptop with 150 % scaling, is stretched and cannot be sharp. Settings shows the source size next to your screen size and tells you when it will be enlarged.

- **Fit**: fill the screen (crops edges), fit inside (no cropping), or actual size (no scaling).
- **Sharpen enlarged images**: an optional edge-sharpening filter for still images. It improves edges modestly. It cannot add detail that is not in the file.
- **Video**: MP4, WebM or OGV by URL or file. It is muted, loops, pauses when the tab is hidden, and does not autoplay if your system asks for reduced motion. Codec support depends on your browser.
- Some sites block hotlinking. If a URL does not load, download the file and choose it from disk.

<p align="center">
  <img src="docs/img/wallpaper-porsche.jpg" alt="Live wallpaper (Porsche)" width="49%">
  <img src="docs/img/wallpaper-minecraft.jpg" alt="Live wallpaper (Minecraft)" width="49%">
</p>

<sub>The screenshots use third-party live wallpapers from wallsflow.com for illustration. They are not part of this repository; all trademarks and artwork belong to their respective owners.</sub>

## New tab focus (Firefox)

Firefox puts the cursor in the address bar on a new tab, so shortcuts do nothing until you click the page. Settings → New tab → **Focus the page, not the address bar** re-opens the tab once so the page gets focus. It can flicker briefly. An optional second switch hides the helper tab from "recently closed"; it asks for the `sessions` permission when you turn it on.

## Privacy and permissions

VEGA collects nothing. Data stays in your browser. The ambient sounds widget streams recordings from archive.org only while a sound is playing; the rates widget contacts the source you choose; RSS and calendar tiles contact the addresses you give them; the GitHub tile contacts api.github.com once you add a token (GitHub allows this from any page, so it needs no permission). Nothing is contacted otherwise.

| Permission | Required | Used for |
| --- | --- | --- |
| `https://api.open-meteo.com/*` | yes | The weather tile. Sends only the coordinates you set. |
| `https://geocoding-api.open-meteo.com/*` | optional | Finding a city by name in Settings (weather) or a Daylight tile's own Configure. Asked the first time you search. |
| `https://bank.gov.ua/*` | optional | The rates widget (National Bank of Ukraine exchange rates). Asked when you set it up. |
| `https://api.monobank.ua/*` | optional | The rates widget, monobank buy/sell prices. Asked when you choose that source. |
| `https://data-api.binance.vision/*` | optional | The rates widget, crypto prices (Binance public market data). Asked when you choose that source. |
| `https://bezsvitla.com.ua/*` | optional | The outages widget, universal Ukrainian schedule & address lookup source. Asked when you configure it. |
| `https://app.yasno.ua/*` | optional | The outages widget, Yasno source. Asked when you choose it. |
| `https://api.alerts.in.ua/*` | optional | The air-raid alerts widget, official per-oblast status. Asked when you save a token. |
| `https://api.kudyletyt.com/*` | optional | The air-raid alerts widget, optional live drone/missile tracks (unofficial, see above). Asked only if you turn it on. |
| `tabs`, `bookmarks`, `history` | optional | Searching them from the command bar, or browsing bookmarks in a Bookmarks tile (same bundled permission either way). Asked when you enable either. |
| `*://*/*` | optional | The RSS reader and the calendar. A feed's address is whatever you paste in, so this is declared to make per-feed requests possible at all — but only the specific site of each feed you actually add is ever asked for or granted, one host at a time, the same way the rates and outages widgets ask for their own fixed hosts. |
| `alarms` | yes | Waking VEGA for system notifications at the right time. Gives no access to data; used only while they are on. |
| `notifications` | optional | System notifications with no VEGA tab open. Asked when you turn them on in Settings. |
| `sessions` | optional | Hiding the helper tab of "Focus the page" from recently closed tabs. Asked when you enable it. |

Where data lives:

| Where | What |
| --- | --- |
| `localStorage` `hud.v1` | Layout, tasks, notes, links, settings |
| `localStorage` `hud.v1.backup` | A copy of your previous data, taken before an update, import or reset |
| `localStorage` `hud.weather` | Weather cache (15 minutes) |
| `localStorage` `hud.outage` | Outage schedule cache (the last few schedules) |
| `localStorage` `hud.cal` | Events of the calendars you connected, this month and the next two (15 minutes) |
| `localStorage` `hud.gh.token` | Your GitHub token, if you added one. Never exported |
| `localStorage` `hud.gh` | What GitHub last answered (5 minutes) |
| IndexedDB `vega` | A local wallpaper file, if you chose one. While system notifications are on, also a copy of the open tasks with dates, habits, goals, countdowns, calendar events and GitHub items they are made of |

Wallpaper files are not part of exports. Move between browsers with **Settings → Export**, then **Import** in the other browser.

## Languages

English, Ukrainian, Spanish, German, French and Portuguese (Brazil). VEGA follows the browser; pick another one in *Settings → Language*. Keys stay the same in every language. Corrections from native speakers are welcome: each language is one file in `locales/`, and a string missing there simply shows in English.

## Customising

Open settings with `,`: theme, accent colour, weather location, timer lengths, default search engine and wallpaper. Links are edited per tile instead (each Links tile's own *Configure…*). The extension toolbar button opens a small menu with the same Settings entry, and the add-ons page has a *Preferences* button that does the same.

## Development

No build step: edit the files and reload. Tests are dev-only and need Node 18+:

```
npm install   # installs jsdom for the tests; nothing is bundled into the extension
npm test      # grid engine, data migration, moves and undo, keyboard modes, theme contrast, release hygiene
```

| File | Purpose |
| --- | --- |
| `manifest.json` | Extension manifest (Manifest V3, new tab override) |
| `index.html` | Page shell and script order |
| `theme-boot.js` | Applies the saved theme before first paint |
| `themes.css` | All theme colours, the only place with literal colours |
| `style.css` | Layout and components, derived from theme tokens |
| `strings.js` | All UI strings in English, and the choice of language |
| `locales/` | The same strings in Ukrainian, Spanish, German, French and Portuguese (Brazil), one file each |
| `grid.js` | Grid engine, pure functions |
| `state.js` | Defaults, `normalize()`, safe loading and backup |
| `bgstore.js` | IndexedDB storage for a local wallpaper |
| `outage.js` | Outage schedule logic (parsing, state, countdown), pure functions |
| `geo.js` | Simplified Ukraine oblast and raion outlines (© OpenStreetMap contributors, ODbL; raions from kudyletyt.com), pure data |
| `ics.js` | Calendar files: parsing, repeating events, time zones, pure functions |
| `lang.js` | Words of other languages understood in typed input, pure data |
| `widgets.js` | Settings, formatting and estimates for the 0.5+ widgets, pure functions |
| `app.js` | Widgets, command bar, hotkeys, rendering |
| `background.js` | System notifications while no VEGA tab is open |
| `_locales/` | The translated description for the add-on list and the stores |
| `popup.*`, `options.*` | Toolbar menu and the add-ons Preferences entry |
| `icons/` | Extension icons |
| `docs/` | [Widget reference](docs/WIDGETS.md) and README images |
| `store/` | Store listing: texts and screenshots (not shipped) |
| `tests/` | Smoke tests and a saved 0.1.0 data fixture (dev only) |

When you build a release zip, include the files the extension loads (everything above except `docs/`, `store/`, `tests/`, `node_modules/` and `package*.json`) with `manifest.json` at the zip root.

Design rules: vanilla HTML/CSS/JS only, no inline scripts, hotkeys by `event.code`, all colours from theme tokens, data changes are additive and backward compatible. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

See the checklist in [docs/WIDGETS.md](docs/WIDGETS.md#checklist) and the [changelog](CHANGELOG.md).

- **0.4** Power outage schedule widget (shipped), more automatic sources as open data allows.
- **0.5** Clock styles and alignment, per-tile link settings, world clocks, countdown, currency rates, ambient sounds (shipped).
- **0.6** Air-raid alerts widget (shipped): a real, animated map of Ukraine's oblasts that zooms to the one(s) you pin, a choice of status source (official alerts.in.ua or kudyletyt.com), raion-level drill-down with kudyletyt.com, a spread-based arrival estimate, a trip planner, and optional live tracks from an independent project.
- **0.7** Links: each tile now owns its groups outright, with an in-page editor (no more JSON) (shipped). A Daylight widget (sunrise, sunset, day length, offline), a Bookmarks widget, and an RSS reader (feeds merged newest-first, each fetched and cached on its own) (shipped).
- **0.9** Notifications (bell, tile, toolbar popup), weekly review, habit schedules, goal actions tracked as habits (shipped).
- **0.8** Goal map (a 9×9 mandala chart with an in-place editor, hints and Ohtani's own sheet as an example) and a habit tracker (shipped).
- **0.10** Calendar (ICS, Google Calendar through its secret address), tasks with dates, priorities and tags, a task board (shipped).
- **0.11** GitHub: reviews, your pull requests, your issues, with notifications (shipped).
- **0.12** Welcome screen with ready-made boards, checked in Firefox, faster start (shipped).
- **0.13** The interface in six languages (shipped).
- **0.14** System notifications (shipped).
- **Next** 1.0; live target positions for air-raid alerts, once a source permits reuse.
- **Ideas** a radio/music player, recorded sound loops.
- **Later** Google Calendar/Tasks through sign-in, Jira panel, optional AI in the command bar (your own key, stored locally), browser sync, packaging scripts, config export/import as a shareable code (your whole setup — workspaces, tile layout, widget settings — packed into one string someone else can paste in to reproduce it exactly, the way CS2 shares a settings/config string).

## License

[MIT](LICENSE)
