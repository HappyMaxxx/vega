# VEGA — notes for Claude

VEGA ("Visual Everyday Grid Assistant") is a keyboard-first tiling new-tab
browser extension (Firefox + Chrome, Manifest V3). Vanilla HTML/CSS/JS, no
build step, no runtime dependencies. Repo root is this directory.

Read `README.md` (features, permissions table, roadmap), `CONTRIBUTING.md`
(the rules, verbatim) and `docs/WIDGETS.md` (per-widget spec + the "how a
widget is built" recipe) before making changes — this file is a map and a
list of standing constraints, not a replacement for them.

## Working with the user

- The user writes to you in Ukrainian; reply to them in Ukrainian.
- Everything that ends up in the project — code, comments, commit messages,
  docs, CHANGELOG entries, release notes — must be in **English**. This is
  enforced for UI strings by a hygiene test (see Tests below); hold yourself
  to it for everything else too, even when just relaying a summary back to
  the user in a chat message (release notes specifically must be in English,
  not translated for the chat).
- **Never run `git commit` / `git push` yourself.** Prepare the diff, then
  give the user the exact command(s) to run. Same for anything else
  destructive or hard to reverse.
- **Do not add any permission (manifest `permissions` or
  `optional_permissions`/`optional_host_permissions`) without telling the
  user first and getting a decision from them** — e.g. via AskUserQuestion
  when there's a real design choice (as happened for the RSS reader's host
  permission). Document every new permission in the README permissions
  table in the same change.
- No personal data in the repo (a test enforces this) — defaults, fixtures
  and examples must be generic, not the user's own data.

## Hard constraints (see CONTRIBUTING.md for the full, authoritative list)

- Vanilla JS only. No frameworks, bundlers, or runtime deps. `index.html`
  must keep working opened directly as a file, not just as an extension.
- Manifest V3. The gecko add-on id `vega@happymaxxx.local` must never
  change. `browser_specific_settings.gecko.data_collection_permissions`
  must not change without an explicit decision to change it.
- Hotkeys use `event.code` (physical key), never `event.key` for letters.
- Full keyboard parity: every mouse action needs a keyboard path.
- All UI strings live in `strings.js` (`S.*`, English, the reference) and
  `locales/{uk,es,de,fr,pt}.js` (the same table), nowhere else. A new or
  changed string needs all six; a test compares the tables. Outside
  `locales/uk.js`, Cyrillic only where it's functional — parsing keywords,
  API values, the keyboard-layout map.
- Data model is additive-only: extend `normalize()` in `state.js`, never
  drop unknown fields, never change storage keys, never wipe user data.
- Persistence is `localStorage` only, with two exceptions in IndexedDB: local
  wallpaper files (too large for localStorage) and the read-only copy the
  background makes system notifications from.
- Several tabs share one storage key: never write `state` to storage
  directly, go through `save()` / `flush()` (they merge with what another
  tab stored; `syncIn()` reads it back). Anything created automatically in
  every tab (e.g. a migration) needs deterministic ids, or merging two tabs
  duplicates it.
- Instant render from local storage on a new tab; no work that delays
  first paint; respect `prefers-reduced-motion`.
- Colours come from theme tokens (`themes.css`); literal colours elsewhere
  are only for user-chosen data (e.g. a link's own colour). Every theme
  must keep WCAG AA contrast — a test checks it.

## Repo map

| File | What it is |
| --- | --- |
| `index.html`, `style.css`, `themes.css`, `theme-boot.js` | the new-tab page shell, styling, theme tokens, FOUC-avoiding theme bootstrap |
| `app.js` | the bulk of the app: grid rendering, tile lifecycle, command bar, undo, all widget `render()` implementations (`MODULES.<type>.render`) |
| `grid.js` | grid engine (placement, collision, resize) + `META` (per-widget-type default/min/max size — this is what makes a new widget type auto-register everywhere) |
| `widgets.js` | **pure** widget logic, DOM-free, Node + browser dual-compatible (`require`/`module.exports`). Parsing, config validation/sanitizing (`*Cfg` functions), merging — anything unit-testable without a DOM goes here. A hygiene test fails if this file touches `document`/`window` or contains Cyrillic. |
| `notices.js` | the notification list and today's habits as elements, shared by the page and the toolbar popup |
| `strings.js` | every user-visible string in English (`S.*`), plus `S.mod` (widget type → display name); its end picks the language and lays the locale over English |
| `locales/*.js` | the same table per language, as a function so only the used one is built; loaded before `strings.js` |
| `state.js` | storage shape, `normalize()` (migration), load/save |
| `geo.js` | geography data (oblast/raion boundaries etc. for the alerts widget) |
| `ics.js` | **pure** calendar-file parser: repeating events, exceptions, time zones |
| `lang.js` | words of other languages understood in typed input (`VEGA.words`); the only place for them outside `outage.js`/`geo.js` |
| `outage.js` | power-outage schedule sources/parsing |
| `background.js` | system notifications with no tab open (service worker in Chrome, event page in Firefox) |
| `bgstore.js`, `popup.html/js/css`, `options.html/js` | extension background bits, toolbar popup, options page |
| `manifest.json` | MV3 manifest — permissions, version |
| `tests/smoke.js` | the whole test suite (pure-logic tests + jsdom tests + hygiene/contrast/no-personal-data checks) |
| `docs/WIDGETS.md` | per-widget reference, planned/idea backlog, and the "how a widget is built" recipe |
| `CHANGELOG.md`, `README.md`, `CONTRIBUTING.md`, `SECURITY.md` | release notes, user docs, contributor rules, security policy |

### Module system (for adding/changing a widget)

`MODULES.<type>.render(body, ctx)` returns hooks:
`{ tick, refresh, resize, commit, destroy, enter, configure }`.
`ctx` provides `it` (the tile), `setStatus(text)`, `setTitle(text)`.

Adding a new widget type is meant to be purely data-driven:
1. Add `META.<type>` in `grid.js` (`def`/`min`/`max` size).
2. Add a title in `S.mod` and any `S.<type>` strings block in `strings.js`,
   and the same in every `locales/*.js`.
3. Implement `MODULES.<type>.render` in `app.js`; pure helpers go in
   `widgets.js`.
4. Add CSS in `style.css`.
5. Add tests in `tests/smoke.js` (pure + jsdom).
6. Move the widget from Planned to Shipped in `docs/WIDGETS.md`, update
   its table row and the checklist, add a CHANGELOG entry, mention new
   permissions (if any) in the README permissions table.

No other file needs special-casing per widget type — the add-tile menu,
command bar `+Add X` entries, and size clamping all read `META`/`S.mod`.

Reusable settings-UI helpers already exist in `app.js`: `cfgModal`, `fld`,
`mkSel`, `mkChk`, `mkText`, `chkRow`, `listEditor`, `applyCfg(it, ctx, next)`
(only deletes a cfg key when `next[k] === undefined || next[k] === ''` — an
explicit `null` is kept, not stripped), and the `h(tag, attrs, ...kids)`
DOM-builder (attrs: `class`→className, `text`→textContent, `on*`→listener,
`null`/`false`→skipped, everything else→`setAttribute`).

Host-permission-per-origin pattern (used by weather/rates/outage/daylight/
RSS): `hasOrigin(origin)` / `ensureOrigin(origin)` in `app.js`, each
accepting either a single origin string or an array of origins.

## Tests

`npm test` runs `tests/smoke.js` under Node (needs `npm install` once for
`jsdom`, dev-only). Covers: grid engine, state migration, moves/undo,
keyboard modes, theme contrast (WCAG AA), widget pure-logic tests, widget
jsdom behaviour tests, and hygiene checks (no personal data, no Cyrillic
in the English strings, `widgets.js` stays DOM-free).

`node`, `npm` and `zip` are available here (Node 24): run the tests after
every change and report the real result. If they are ever missing, say so
explicitly — do not claim a test run happened if it didn't.

Look at visual changes in a real browser too: jsdom has no layout, focus
quirks or container queries. Headless `google-chrome` with a temporary
profile works here, and so does `firefox-esr --headless
--remote-debugging-port` (WebDriver BiDi; `webExtension.install` loads this
folder as the real extension). Check both before a release.

## Releases

See `CONTRIBUTING.md` → Releases for the authoritative steps. Key points:
- Bump `version` in `manifest.json` for every release — *except* when
  shipping a version that was set but never actually released before
  (e.g. 0.7.0 sat as "(in progress)" across several commits; the zip that
  finalizes it keeps `0.7.0`, no bump needed).
- Add a `CHANGELOG.md` entry; drop the "(in progress)" marker from the
  changelog header, `docs/WIDGETS.md`'s checklist header, and the README
  roadmap bullet once the zip for that version is actually built.
- Zip contents = exactly the shipped runtime files (see any existing
  `vega-X.Y.Z.zip` for the canonical list) with `manifest.json` at the zip
  root, no parent folder, no `.git`, no `tests/`, no docs/changelog/
  contributing/package files. `*.zip` is gitignored — release zips are
  never committed.
- Keep the gecko add-on id and `data_collection_permissions` unchanged.

## Current state (as of 2026-12-26)

0.7.0 shipped (finalized in commit `c2addd9`): Links tiles now own their
groups independently (in-page editor, no JSON), plus three new widgets —
Daylight, Bookmarks, RSS reader.

0.7.1 shipped (commit `f497588`): a bug-fix pass on the air-raid alerts
widget's kudyletyt.com source — an oblast no longer gets stuck reading
"partial" once every one of its raions is independently red; raion-level
detail is drawn for every oblast, not just a pinned one, and the
oblast's own shape no longer carries a generic "partial" wash;
oblast/raion borders stay visible even between same-status neighbours,
with a pinned one's own highlighted border always on top; the
arrival-estimate wording distinguishes an oblast already under alert
("Target may arrive…") from one that is still quiet ("Possible
alert…"); "Dim the rest of the map" no longer fades an oblast that
actually has an active status.

0.7.2 shipped (commit `25464bd`): the RSS reader's entity decoder
(`decodeFeedText` in `widgets.js`) only handled the bare `&#39;` form
plus a handful of named entities, so e.g. `&#039;` (leading zero) showed
up literally in headlines. It now decodes any numeric reference (decimal
or hex, including emoji outside the basic plane) and a wider set of
common named entities.

0.7.3 shipped (commit `9fcf7ec`): a brand-new Links tile (`addTile` in
`app.js`) used to come in pre-filled with every group from every other
tile, because the one-time pre-0.7 migration could not tell "genuinely
unmigrated" apart from "just created today" — both start with no
`cfg.groups` at all. A new Links tile is now born already owning an
empty group list, so the migration correctly leaves it alone and it
opens blank. Also added: Configure's "Import a group from another tile"
picker, to copy a group (with its links) in from any other Links tile
instead of retyping it by hand. No new permissions, no data-model
changes.

0.7.4 shipped (commit `c840b35`): open tabs no longer overwrite each other's
data (`merge3` in `state.js`, `flush`/`syncIn` in `app.js`), notes typed
right before a tab closes are saved, each link's colour picker has its own
label, and five stale/failing tests are fixed. No new permissions, no
data-model changes.

0.8.0 shipped (commit `202acd8`): two new widgets, Goal map (`goals`, a 9×9
mandala chart) and Habits (`habits`). Pure logic is in `widgets.js`
(`goal*`, `habit*`), the shared hint card is `showTip`/`hideTip` and the
colour dots are `huePicker` in `app.js`. User content lives in
`state.data[tileId]`, not in `cfg`. No new permissions.

0.8.1 shipped (commit `ab1626d`): the Habits statistics page
(`openHabitStats`, `statBars` in `app.js`; `habitReport`, `habitAdvice` in
`widgets.js`) and a generic `extra()` widget hook for tile-menu entries.
No new permissions, no data-model changes.

0.9.0 shipped (commit `32a02ce`): habit schedules (`habitUnits`, `habitNow`
in `widgets.js`), goal actions tracked as habits (`trackGoal` in `app.js`),
the weekly review (`weekReview`, `openReview`) and notifications (`notices`
in `widgets.js`, drawing in `notices.js`, bell and tile in `app.js`, popup).
Notifications are computed, never stored; only seen/cleared ids are saved.
No new permissions.

0.10.0 shipped (commit `8448827`): tasks with dates, priorities, tags and notes
(`parseTask`, `taskInfo`, `sortTasks` in `widgets.js`; one editor, `openTask`,
in `app.js`), the task board (`board`), the calendar (`calendar`; feeds are
parsed by `ics.js`, only expanded events are cached in `hud.cal`), and
notifications for both. No new manifest permission: feeds use the optional
`*://*/*` per host, like RSS.

0.11.0 shipped (commit `906d2b8`): the GitHub widget (`github`; `gh*` in
`widgets.js`, `askGitHub`/`loadGitHub` in `app.js`). The token is under its own
key `hud.gh.token`, never in `state`, so it is not exported or backed up: keep
it that way. No new permissions.

0.12.0 shipped (commit `8a1b189`): the welcome screen (`openStarters` in `app.js`,
layouts in `STARTERS` in `widgets.js`). `state.fresh` marks a first run and is
dropped once it is answered. `h()` flattens nested arrays at any depth.
No new permissions.

0.13.0 shipped (commit `b7a262e`): six languages (`locales/`, chosen at the end of
`strings.js`; `settings.lang`, '' = the browser's, exposed early by
`theme-boot.js`). Changing it reloads the page. The demo is stored in English and
named by `nameDemo` only while `state.fresh`; user data is never translated.
Typed words per language are in `lang.js`. No new permissions.

0.14.0 is not yet committed: system notifications (`background.js`; `mirrorOf`,
`pushList`, `nextNotice` in `widgets.js`; `mirror`, `go` in `notices.js`). A page or
the popup hands the background a stripped copy in IndexedDB (row `notify`), never
notes or tokens. New permissions, agreed with the user: `alarms` (required),
`notifications` (optional). The file list is in the manifest's `background.scripts`
(Firefox) and in `importScripts` (Chrome): keep both equal, a test compares them.
`_locales/` holds only the description. `store/` has the store texts and
screenshots. `zip/vega-0.14.0.zip` is built.

The user is holding all versions since 0.7.4 back for one big release: keep
building them, do not push to publish. Next: 1.0.

Next up, per `docs/WIDGETS.md`'s Planned section / Checklist (unscheduled,
pick based on what the user asks for next): more outage sources, Google Calendar
and Google Tasks via OAuth, Jira panel, more for tasks (repeating, sub-tasks),
Jira sync, recorded ambient-sound loops, radio/music player,
wallpaper presets, recent history, quick capture, more integrations
(GitLab, Linear, Todoist, Notion…).
