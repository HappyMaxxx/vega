# Changelog

## 0.14.0

### Added
- **System notifications**, also when no VEGA tab is open: meetings ten minutes ahead, tasks and goals that are due, habits still open in the evening, streaks. Turn them on in *Settings → Notifications*. Each thing is said once, nothing but meetings before 8:00, and what you already see in VEGA is not repeated. A click opens the right place.
- The description in the browser's add-on list is translated.

### Permissions
- `notifications`, optional: asked when you turn system notifications on.
- `alarms`, required, because Firefox does not allow it to be optional: wakes VEGA at the right time. No access to any data, and browsers show no prompt for it.

Chrome 121 or newer is needed now.

## 0.13.0

### Added
- **Six languages.** The whole interface, the toolbar popup, dates and number formats in English, Ukrainian, Spanish, German, French and Portuguese (Brazil). VEGA starts in the browser's language when it has it. Change it in *Settings → Language* or on the welcome screen.
- The clock in words, goal ideas, hints, advice in the habit statistics and Ohtani's sheet are translated too. In Ukrainian, regions and districts have their Ukrainian names.
- New tasks understand the days and priorities of the language in use (`@vie !alta`, `@fr !hoch`). English and Ukrainian words work in every language.

### Changed
- Your own names (workspaces, tiles, link groups, tasks) are never translated. Only the untouched demo of a first run is.

No new permissions.

## 0.12.0

### Added
- **Welcome screen.** The first time VEGA opens it offers ready-made boards (Work, Code, Study, Life, Calm) and the themes. Pick one or several, or look at the demo. Existing users do not see it.
- The same boards can be added later as new workspaces: command bar → *Ready-made boards…*, or the button on an empty workspace.

### Changed
- Boards with habits and a calendar open faster: date formats and day checks are no longer repeated for every square.
- *Reset everything* brings the welcome screen back.

### Fixed
- Settings → Notifications showed `[object HTMLLabelElement]` instead of its switches (since 0.9.0).
- `Enter` on the number pad goes into a tile and saves a dialog, like the main one.

No new permissions.

## 0.11.0

### Added
- **GitHub.** Pull requests that wait for your review, your own pull requests with the one thing to know about each (checks failing, changes requested, conflicts, ready to merge), and issues assigned to you. What needs you comes first. Limit a tile to chosen owners or repositories, or shrink it to three numbers.
- `T` (or `+`) on a pull request or an issue adds it to your tasks.
- **Notifications** for reviews that wait for you, and for your pull requests when checks fail, changes are requested, a conflict appears or they can be merged.

### Privacy
You connect with a GitHub token of your own. It is kept apart from the board: never exported, never in a backup, sent only to `api.github.com`. *Disconnect* and *Reset* remove it. VEGA only reads.

No new permissions.

## 0.10.0

### Added
- **Calendar.** A month and what is coming, with the next event and its *Join* button on top. It shows your own dates right away (tasks, the goal map, countdowns), and events from any calendar with an ICS address: Google Calendar (its secret iCal address), Outlook, Apple, Proton. Repeating events, exceptions and time zones are worked out on your device. Up to ten calendars, each in its colour.
- **Tasks: dates, priorities, tags and notes.** Type them right in the line: `Write the report !high #work @fri`. A hint shows what was understood. Click a task (or `E`) for everything else. Late and important tasks come first; a tile can show one tag only.
- **Task board.** The same tasks in three columns: to do, doing, done. Drag the cards, or use the keyboard: arrows walk, `Shift` + arrows move a card, `Space` sends it to the next column.
- **Notifications** for tasks that are due or late, and for calendar events ten minutes before they start, with a *Join* link.
- **Toolbar popup:** add a task from any page, with the same shorthand.
- Deleting a task can be undone (`Z`).

### Fixed
- The notes text sat too close to the edge of its tile in 0.9.0.

### Permissions
No new entry in the manifest. A calendar's site is asked for when you add that calendar, through the optional permission the RSS reader already uses.

Existing tasks are kept as they are; everything new about a task is optional.

## 0.9.0

### Added
- **Notifications.** A bell in the footer (or `N`) shows what needs you: a streak to keep tonight, a week that can only be saved today, dates on the goal map, countdowns, streak milestones, the weekly review. Mark a habit done right there. They are worked out from your board, so doing the thing makes its notification go away everywhere by itself. Choose the kinds and the evening hour in Settings.
- **Notifications tile**, the same list on the board.
- **Toolbar button:** the popup now shows today's habits, which you can tick without opening a tab, and the notifications. The button carries the number of new ones; it is brought up to date whenever a VEGA page or the popup is open.
- **Habits: flexible schedules.** Every day, weekdays, chosen days, or 1 to 6 times a week. Rest days neither break a streak nor count against you, and "n times a week" is judged by whole weeks. Statistics, streaks and advice all follow the schedule, and a daily habit you really keep a few times a week is offered that plan.
- **Goal map: track an action as a habit.** One button turns "Train 3 × a week" into a habit with that schedule (English or Ukrainian wording) in the colour of its area. Its week shows as a bar on the map, and it can be marked from there.
- **Weekly review:** the week day by day, what went well, what slipped, one thing to change, and what was finished or is coming up on the goal map. From the bell, the popup or the command bar; arrow keys go through past weeks.

### Changed
- Changing a habit's schedule judges its whole history by the new one.
- Finished goal actions now remember the day they were finished.

No new permissions.

## 0.8.1

### Added
- **Habits: a statistics page.** Tile menu (`…`) → *Statistics*, the command bar, or `S` inside the tile. Completion, streaks and perfect days for the last 8 weeks, 6 months or year, compared with the period before; completion week by week and by day of the week; habits side by side; and, for one habit, its longest streaks and the whole year on one map. Every chart can be read with the mouse, with the arrow keys, or as a table.
- **What stands out:** short advice worked out on your device from your own marks: a streak to keep today, a record within reach, a habit that is slipping or growing, a hard day of the week, a target set too high, two habits that go together. Patterns are shown only when chance alone is unlikely to explain them.

## 0.8.0

Two new widgets. No new permissions; existing data is untouched.

### Added
- **Goal map: the 9×9 sheet Shohei Ohtani made famous.** One goal in the middle, eight areas around it, eight small actions for each. Click a cell and write straight into it; `Enter` moves on to the next one. Every cell can have a date and a note, actions have a status (to do, doing, done), and finished ones light up the map in their area's colour. A panel leads you through the method step by step, with a question for every empty cell and ideas you can click. Ohtani's own sheet is built in as a read-only example.
- **Goal map, on the tile:** point at a cell, or walk the board with the arrow keys, and a hint card shows its text, note, date and progress. `Space` changes the status without opening anything. Show the whole map or only the eight areas.
- **Habits: a check a day, drawn like a commit graph.** Each habit has its own colour, a streak, and as many weeks of history as fit the tile. Habits can be counted several times a day (glasses of water), and past days can be corrected with a click or from the keyboard.

### Changed
- Nord's red and purple and Paper's yellow and aqua are a touch stronger, so text on and in these colours stays readable.

## 0.7.4

### Fixed
- **Two open VEGA tabs no longer overwrite each other's data.** Every tab kept its own copy of the board and wrote all of it back when it was closed, so closing an old tab could silently undo a note, task or layout change made in a newer one. A tab now writes only when something changed in it, merges its own changes into whatever another tab has stored, and picks up the other tab's changes by itself (without interrupting typing, an open dialog or a drag). Each tab stays on its own workspace.
- **Notes: text typed in the last moment before a tab closes is saved.**
- **Links, *Configure…*: the colour picker of each link is now labelled "Link colour"** for screen readers; it used to share the "Heading colour" label with the tile-wide setting.

## 0.7.3

### Added
- **Links: import a group from another tile.** *Configure…* now offers a picker listing every group on any other Links tile (any workspace) that this tile does not already have — pick one to copy it in, links included, instead of retyping everything by hand. The source tile's own copy is never touched.

### Fixed
- **Links: a brand-new tile no longer comes in pre-filled with every group from every other tile.** The one-time migration that copies a pre-0.7 tile's old shared selection into its own groups could not tell a genuinely-unmigrated pre-0.7 tile apart from a tile you just added today — both start with no `groups` at all — so it ran on the new tile too and copied in the entire old shared pool. A new Links tile now starts out already "owning" an empty group list, so it opens blank, as it always should have.

## 0.7.2

### Fixed
- **RSS reader: a wider range of HTML entities now decodes properly.** A leading-zero numeric reference (`&#039;`) and hex references (`&#x27;`) are now handled, not just the bare decimal form; emoji and other characters outside the basic plane decode correctly; and common typographic entities (curly quotes, dashes, ellipsis, `&nbsp;`, …) are recognised. Previously these showed up literally in headlines (e.g. `February&#039;s …`) instead of as the actual character.

## 0.7.1

### Fixed
- **Air-raid alerts, kudyletyt.com source: an oblast no longer gets stuck reading "partial".** When an oblast's own feed never sends a whole-oblast ("State") row, but every one of its raions is independently red, the oblast itself now reads fully red too — previously this only became visible once you pinned it and the raion overlay was drawn.
- **Raion-level detail is now drawn for every oblast, not just a pinned one**, and the oblast's own outline no longer carries a generic "partial" wash. A sub-oblast alert is shown only as the specific raion it is in, on the whole map, with no setup needed.
- **Oblast and raion borders are now always visible**, including between two neighbours that share the same status (previously a coloured shape's border matched its own fill, so e.g. two adjacent fully-red raions shared an invisible seam).
- **A pinned oblast or raion keeps its own highlighted border on top of the above**, so which ones you're watching stays clear even with several pinned at once.
- **The arrival estimate reads differently once an oblast's own alert is already active:** "Target may arrive in X–Y min" instead of "Possible alert in X–Y min" (which only makes sense before an alert has started).
- **"Dim the rest of the map" (*focus*) no longer fades an oblast that actually has an active status** — only genuinely quiet oblasts dim by distance now, so a real alert never reads as "nothing happening" just because it is far from what you are currently watching.

## 0.7.0

Existing data is kept: every new setting is optional.

### Added
- **Links: independent link sets per tile.** Each Links tile owns its groups outright instead of sharing one global pool, with an in-page editor (add/remove/reorder groups and links, no more JSON). A pre-0.7 tile's selection is copied into its own groups the first time it renders, additively; nothing is lost.
- **Daylight widget.** Sunrise, sunset and day length for a place, computed entirely offline (no network request) from a saved location — its own, set the same way as the weather widget's city search. Shows a line of time remaining until sunrise or sunset, and calls out polar day/night where they occur.
- **Bookmarks widget.** Browse and search your browser bookmarks in a tile — most recently added first, or filter by title/address. Reuses the same bundled permission the command bar's bookmark/tab/history search already asks for; nothing new to grant if you already use that.
- **RSS reader widget.** Headlines merged from your own list of RSS or Atom feeds, newest first, with each feed fetched and cached independently so one broken feed does not blank out the others. Since a feed's address is whatever you paste in rather than a fixed, known site, the optional host permission is requested narrowly per feed, the first time it is needed — but the manifest now declares the broader `*://*/*` optional host permission so any site can be asked for this way; nothing is granted beyond the specific feeds you actually add.

## 0.6.0

Existing data is kept: every new setting is optional.

### Added
- **Air-raid alerts widget (Ukraine).** Pin up to 6 oblasts and see their live alert status on a real, simplified map of Ukraine's oblast outlines (© OpenStreetMap contributors, ODbL, baked in — no map tiles) — click an oblast to pin or unpin it. The view zooms and pans to fit every pinned oblast, animated, and strongly dims the rest by distance (or shows the whole country with *focus* off). A rough, honestly-ranged arrival estimate derives from how the alert area has been spreading between polls, at a speed you pick per threat type; you can also mark a threat point and time by hand. A trip planner compares the estimate against places you might go (*comfortable* / *tight* / *won't make it*). Optional browser notification and sound when a pinned oblast turns active.
- **Choice of alert status source, per tile.** The official [alerts.in.ua](https://alerts.in.ua/) API (a personal token, stored only in your browser), or [kudyletyt.com](https://www.kudyletyt.com/) (no token; an independent, volunteer-run mirror of the same feed, matched by region id against its own oblast/raion/hromada hierarchy, so whole-oblast and partial status both work — see *Known limitations*).
- **Raion-level status (kudyletyt.com only).** A pinned oblast's raions (districts) always appear as their own shapes on the map, each with its own live status — so a "partial" oblast shows exactly which part, with no setup needed.
- **Clicking a raion to pin it (same source, off by default).** Turn on "pick individual raions" in *Configure…* to make raions clickable like oblasts. Pin one on the map, or from the raion list (grouped under its oblast, up to 6 at a time), to keep it zoomed and listed even when its status is quiet. Off by default so the plain one-click oblast toggle stays that simple for everyone who does not need this — a raion's shape sits on top of its oblast's, so with it off a click passes straight through to the oblast beneath, and with it on, unpinning the oblast itself moves to the **×** next to its name below the map. A handful of occupied Crimean and Luhansk raions have no tracking data at all through this source (see *Known limitations*).
- **Live tracks (optional, off by default).** The alerts widget can also show individual drone/missile tracks from kudyletyt.com. A track heading your way sharpens the estimate and draws its own line on the map; turning it on (or choosing kudyletyt.com as the alert source) asks a shared permission.
- Every configurable tile's *Configure…* now has a consistent list-editor pattern for add/remove rows (places, custom sounds, events, zones), shared across widgets.

### Changed
- New optional host permission `https://api.alerts.in.ua/*`, asked only when alerts.in.ua is your source and you save a token.
- New optional host permission `https://api.kudyletyt.com/*`, asked only if you choose kudyletyt.com as your source or turn on live tracks.
- New cache key `hud.alerts` (the last known oblast statuses and, if enabled, tracks — no personal data).

### Known limitations
- The map's outlines are simplified for a small SVG, not surveying-grade.
- kudyletyt.com (both as an alert source and for live tracks) is an unofficial, volunteer-run project with no formal terms; its data can be late, incomplete or wrong, and the feature may be adjusted if its maintainers ask.
- Raion boundaries and status come from kudyletyt.com only. A handful of occupied Crimean and Luhansk raions are not in its hierarchy at all, so they show no status; a few raions renamed since this was baked in are matched under their current name.
- A pinned raion shows its own status but not its own arrival estimate — the estimate stays oblast-level, since a raion is too small to honestly estimate for from this data.
- It is a planning aid, not a safety source. Always follow the official alert and the sirens.

## 0.5.0

Existing data is kept: every new setting is optional and the defaults look exactly like before.

### Added
- **Rename workspaces in place.** Double-click a workspace tab (or press `F2`) and type, like a sheet tab. `Enter` saves, `Esc` cancels.
- **Clock styles.** *Configure…* on a clock tile: Standard, Large, Minimal, Stacked, Analog, Binary or Words, with left/centre/right and top/middle/bottom alignment, font weight, date format, 12/24-hour time, seconds and the day-progress bar. Each clock has its own settings.
- **Links settings per tile.** Layout (columns, one column, chips), number of columns, alignment, marker (dot, first letter, none), text size, heading colour, group names on/off, open in a new tab, and a hand-picked set of groups. The same dialog can add a link to a group.
- **World clocks.** Several time zones on one tile with the difference from your time. Add and remove zones, rename them, choose 12/24-hour time.
- **Countdown.** Days, or days/hours/minutes, until your dates. Yearly events, optional time, sorting, hide past events.
- **Rates.** Three sources per tile: official National Bank of Ukraine rates (with the change since the previous day), monobank **buy / sell** prices, and **crypto** (Binance best bid / ask and 24-hour change). Choose the currencies or coins, the base or quote currency, the amount and the decimals. Works from a cache when offline.
- **Ambient sounds.** Real recordings of rain, thunderstorm, wind in the woods, ocean, stream and birds, birdsong and a fireplace (public domain / CC0, streamed from archive.org only while playing), plus white, pink and brown noise generated in the browser. One slider each; add your own sounds by link (an audio file or a radio stream). Sleep timer with a fade-out, optional "play while the focus timer runs". The sound keeps playing when you switch workspace.
- **Tile names.** Every configurable tile can have its own title.

### Changed
- New optional host permissions for the rates widget: `https://bank.gov.ua/*`, `https://api.monobank.ua/*`, `https://data-api.binance.vision/*`. Nothing new is required at install.
- New cache key `hud.rates` (exchange rates and prices). It holds no personal data and can be deleted at any time.
- The air-raid alerts widget (map with your region in focus, plus an arrival estimate) moves to 0.6.0 as a single widget.

## 0.4.0

Existing data is kept. This release adds the outages widget, city search for the weather, and fixes the toolbar menu opening duplicate tabs.

### Added
- **Outages widget.** Shows whether the power is on, a live countdown to the next change, and today's and tomorrow's schedule on a 24-hour bar, in a layout that adapts to the tile size. Three sources: *bezsvitla.com.ua* (every region of Ukraine; find your queue by street and house, or enter it manually), *Yasno* (Kyiv and Dnipro) and *Paste a schedule* (any region). Schedules are cached, so the tile works offline. Each tile has its own name, so you can add several (for example *Home* and *Work*). Set up from the tile menu (*Configure…*), with `Enter` on an unconfigured tile, or from the command bar.
- **Per-tile setup:** *Configure…* in the tile menu and the command bar for widgets that have settings.
- **City search** in Settings: find a city by name and fill the weather location. The geocoding host is an optional permission, asked on first use.
- Video wallpapers show duration, size and bitrate (local files) and warn about 4K.
- README: widget screenshots, wallpaper examples, permissions and data tables. `docs/WIDGETS.md`: outages shipped; ambient sounds, radio/music player, more outage sources and wallpaper presets recorded as planned.

### Fixed
- The toolbar button's *Settings* and *Open VEGA*, and the add-ons *Preferences* page, now reuse an open VEGA tab instead of always opening a new one. No extra permission is needed.

### Changed
- All interface text is English.
- Minimum Firefox version is now 140 (needed for optional host permissions and for the data-collection declaration). `web-ext lint`: 0 errors, 0 warnings.
- New optional host permissions: `https://bezsvitla.com.ua/*`, `https://geocoding-api.open-meteo.com/*` and `https://app.yasno.ua/*`. Nothing new is required at install.

### Known issues and follow-ups
- Schedules depend on third-party sites. If one changes its page format, use *Paste a schedule* until the adapter is updated.
- Local wallpapers are not included in JSON exports.
- "Focus the page on a new tab" still needs a check on your own Firefox.

## 0.3.0

Existing data is kept: layout, tasks, notes and links load unchanged, and links saved by earlier builds keep their own colours.

### Added
- **Go inside a tile from the keyboard.** `Enter` on a tile goes inside it, `Esc` comes back. Notes get the caret; tasks and links are walked with arrows or `h j k l` (`Space` ticks a task, `x` removes it, `Enter` opens a link, `Ctrl+Enter` opens it in a new tab); the timer's buttons are reached with left/right.
- **Wallpapers.** The background is now a real image/video element: fit modes (fill, fit inside, actual size), MP4/WebM/OGV by URL (muted, looping, pauses when hidden, respects reduced motion), and local files of up to 300 MB stored in IndexedDB. Settings reports the source size against your screen in device pixels and warns when an image will be enlarged and look soft. Optional edge sharpening for enlarged still images.
- **Settings from the toolbar button and from the add-ons Preferences page.**
- **Focus the page on a new tab (Firefox)**, optional, in Settings. An optional second switch hides the helper tab from "recently closed" (asks for the optional `sessions` permission).
- `docs/WIDGETS.md` (widget reference and checklist), `CONTRIBUTING.md`, `SECURITY.md`, a new README with screenshots.
- `Referrer-Policy: no-referrer` for wallpaper requests, so more image hosts accept them.

### Changed
- Default link groups and the default weather location are now neutral. Dots follow the theme for new installs; existing data keeps its colours.
- Test fixture content is placeholder data, and a test fails if personal strings enter the repository.
- Video wallpapers turn off the tile blur (it is expensive over moving video).

### Known issues and follow-ups
- Local wallpapers are not included in JSON exports.
- "Focus the page" works by re-opening the tab, so it can flicker briefly. It could not be verified inside the browser's own address bar in automated tests; try it on your Firefox.
- `web-ext lint` reports 0 errors and 2 warnings: `data_collection_permissions` is officially supported from Firefox 140, while the minimum version stays 115.
- Stacked narrow layout still has no drag, resize or keyboard move.
- Links are still edited as JSON (an in-page editor is planned).

## 0.2.0

Existing data is kept: the layout, tasks, notes and links saved by 0.1.0 load unchanged. Before the first run after the update, the old data is copied to `localStorage['hud.v1.backup']`. The storage keys and the Firefox add-on id are unchanged.

### Added
- Extension icon (compass star with HUD corner brackets) in 16, 32, 48, 96 and 128 px, also used as the page favicon.
- **Themes** in Settings: Gruvbox Material (default), Tokyo Night, Catppuccin Mocha, Nord, Rosé Pine, Paper (light), Arc Reactor. Swatch cards with live preview, optional accent colour, and a switch to colour link dots from the theme. The theme is applied before first paint. Every theme passes WCAG AA (enforced by tests).
- **Tile menu** (hover or keyboard focus, or `m`): delete, duplicate, move to workspace, reset size. Hover close button.
- **Move tiles between workspaces**: `Shift+1`–`9`, the menu, the command bar, or drag a tile onto a workspace button. Identity, settings, size and notes are kept; the tile takes the first free slot (or lands below when the target is full). Undoable.
- **Undo stack** (20 steps) for delete, duplicate, reset size and moves.
- Empty workspaces show add-module buttons. Command bar has a key-hint footer.
- Tests (`npm test`): grid engine, migration of real 0.1.0 data, moves and undo, theme contrast, release hygiene.

### Changed
- **UI language is English** (all strings in `strings.js`). Fresh installs get English default group names; existing data is untouched.
- Visual redesign: quieter HUD, 4 px tiles, longer corner brackets on the focused tile, opaque tiles (blur only with a background image).
- Clock, weather and timer re-layout by tile size down to the minimum. The timer has four layouts (ring and time, ring beside time, time only, compact buttons).
- Below ~700 px wide, tiles stack in one column. This is display only; the saved layout is never changed.
- Notes of a deleted tile move into its undo entry instead of staying behind.

### Fixed
- "null" shown in toasts; the "4 4" workspace button; tiles flying in from the corner on every workspace switch.
- Deleting a workspace now removes its tiles' notes.
- Unknown tile types are kept in the data instead of being dropped.
- `--dim` text failed AA contrast.

### Known issues and follow-ups
- Undo lives in memory. If you delete a tile and close the tab before undoing, that tile's notes are gone (the layout itself is saved). The `hud.v1.backup` copy is only taken on update, import and reset.
- Verified as a plain page in Chromium and Firefox, and as an unpacked Manifest V3 extension in Chromium. A signed Firefox build and `web-ext lint` have not been run.
- In Firefox the minus sign in the weather temperature falls back to a wider glyph.
- The ring-beside timer layout shows an empty ring (time is next to it).
- Stacked narrow layout has no drag, resize or keyboard move. Touch drag is not supported.
- Links are still edited as JSON (planned: in-page editor).
- No in-app language switch yet (strings are centralised for it).
- Palette ranking: workspace and tile commands could be ranked or grouped better.
