# View folders

Add each activity under `src/views/<slug>/` with `activity.html`, `activity.css`, `activity.js`, and `view.yml`. The folder name becomes the published slug. Keep shared code outside this directory.

## Standalone views

A view is one self-contained HTML file. The build publishes it as `<slug>/view.html`, and the site embeds exactly that file. A view does all of its own learning logic: it generates questions, grades answers, schedules practice and shows feedback. It must work when opened on its own, in any iframe, or as a copied file. A host can listen to it, but a view never waits for one.

The site embeds views with `allow-same-origin`, so a view runs on the site's origin. Players such as YouTube's refuse to work in a frame without a real origin. A view may also offer downloads (`allow-downloads`), as IT security does for the learner's notes. Views are therefore trusted code: the sandbox no longer keeps one view away from another's history or from the host page. Keep that boundary by convention. Use the runtime for history and preferences, never `localStorage`, IndexedDB or service workers directly, and never `window.parent`. Show third-party text (Tatoeba sentences, captions, titles) with `textContent`, never `innerHTML`. Each view's Content-Security-Policy still lists what it may load and contact.

`activity.js` may import:

- the `theadoc` runtime,
- the packages declared in `libraries` (`d3`, `katex`, `three`); `katex` brings its styles and the fonts for ordinary formulas along; with `three`, also its addons under `three/examples/jsm/`,
- shared libraries declared in `libraries`, such as `theadoc/srs` (see [Shared libraries](#shared-libraries)),
- modules inside its own folder, such as `./scheduler.mjs` or `./projection.ts`.

The build bundles all of these into the page, so a built `view.html` stays one self-contained file. `npm run check:views` type-checks the activity and everything it imports.

## Shared libraries

Code that several views need, but that is not part of the runtime's contract with a host, lives in `src/lib/<name>/` and is imported as `theadoc/<name>`. A view declares it in `libraries` like a package:

```yaml
libraries: [d3, theadoc/srs]
```

- `scripts/build/activity-libraries.mjs` registers each library with the packages it `requires`. `package.json` exports it as `theadoc/<name>`, so Node tests import it by the same name.
- A library may import the runtime, files in its own folder and its required packages. It may not import view code or other folders.
- Add a library only once two views need the same code. Keep the rest in the view.
- A library that rebuilds learner state from history, like `theadoc/srs`, changes every learner's schedule when it changes. Pin its behaviour with tests on fixed histories, as `src/lib/srs/replay.test.mjs` does.

- `theadoc/callout`: `placeCallout` puts a box next to an anchor point, inside bounds and clear of what it should avoid, with `towards` and `nearestTo` for its leader line; `createFollower` keeps the box beside a moving anchor without jumps.
- `theadoc/globe`: `distanceKm`, `angle` and `EARTH_KM` for great circles; `createBaseMap` draws a `physical-map` dataset's land, lakes and rivers on an orthographic globe in a canvas: `use(pack)` loads the coarse layer (await it while loading, so the first paint shows land; without it the globe stays plain ocean), and finer layers follow the zoom. `createGlobeCamera(element, projection, { view, maxZoom, onChange, filter })` turns and zooms that globe: d3 zoom about the pointer or pinch centre, drag to pan short of the poles, `jumpTo`, `flyTo` along a great circle (instant under reduced motion; its `frame` callback moves other things along, such as a year), `zoomBy` for buttons, `panBy` for keys, `lonLatAt` for client positions, `onFront`, and `moving`/`flying` for drawing coarser while it moves. `filter` keeps gestures for the view, such as sketching.
- `theadoc/i18n`: the view's language and messages (`t`, `locale`, `languages`, `localize`, `negotiate`), which views get from the `theadoc` runtime; libraries that show text import it by this name. See [Languages](i18n.md).
- `theadoc/sketch`: `captureStroke` records a stroke drawn on a map, `regionScore` grades a drawn region against the real outline (`regionScoreText` says it in words), and `pointInRing`, `pointInRings` and `ringsOverlap` test rings of `[lon, lat]` points.
- `theadoc/srs`: `review` updates FSRS cards from learning event scores (-2, -1, 1, 2 as Again, Hard, Good, Easy), `isDue`, `isGraduated` and `retrievability` read them. It is the only way to FSRS: a view never imports `ts-fsrs` itself, so every view schedules by the same rules.
- `theadoc/daily`: a daily challenge, one short round per calendar day that is the same for everyone, so friends can compare. `today()` gives the day's number and key, `seeded(key)` a deterministic random to build the round from (never from the learner's history), `shareButton(shareText(...))` shares the result with a link that opens the daily (`#daily`, plus the datasets it depends on). Per-item learning events stay as usual with `daily: number` added to their `data`, so a daily counts as practice. A finished daily records one event with `data: { daily: { number, score, max, seconds, cells } }`, which `playedDaily` finds to allow one attempt per day.

## Learning events

`learn({ about, score, data })` records what the learner did with which things as a theadoc-core learning event: refs such as `topic:rounding` or `wikidata:Q36`, an integer score when assessed (-1/1 for wrong/right, -2/-1/1/2 for again/hard/good/easy), and a small JSON `data` object only the view reads back. For example, World Map records the country's ref and topics, its score, and the country code and review mode as data. `history()` returns this view's events, sorted by time and ID; the view replays them for its own scheduling. Use `await historyReady()` before the first replay; `datasetSession` and `datasetSetup` already wait for it. The runtime stores events and preferences itself, the same way on the site, in a copied file and in an embed. Where storage is blocked, as in a sandboxed frame, they last for the visit.

`await query({ ns })` returns summaries of other views' and apps' events. Declare what a view records and reads in the manifest's `signals`. See [Learning signals](signals.md) and the namespaces in use in [signals-graph.md](signals-graph.md). Other views' events should affect presentation or selection only; the view owns its scoring.

`state.get(key)` and `state.set(key, value)` keep preferences, available at once. The runtime scopes history and preferences to the view.

## Manifest

A manifest requires a `title` and one-sentence `description`. Add plain-text `tags` for search and browsing:

```yaml
title: Rounding to the nearest tenth
description: Use the hundredths digit to choose the value rounded to one decimal place.
tags: [mathematics, arithmetic, rounding]
```

Use `order` to place a view among others in catalog order, as in the front page's tag rows, `media: true` for audio and video from blob URLs, `images: true` for pictures from blob URLs, as views show them from a dataset pack, `modelTextures: true` for views that decode embedded glTF textures from blob URLs, `embeds: [youtube]` for views that embed YouTube's player (from youtube-nocookie.com), and `connect: [frankfurter]` for views that ask a service for public data, as Currency conversion asks Frankfurter for exchange rates. The view's Content-Security-Policy allows exactly these.

A service in `connect` (the names are in `scripts/build/activity-frame.mjs`) gets a request from the learner's browser, so it must need no key and learn nothing about the learner: ask it for the same public data for everyone. The view carries data to fall back on, since a copied file may be offline and the service may be gone. The browser checks answer such requests themselves (`scripts/check/standalone/bench.mjs`).

The front page's rows come from the views. `src/home.yml` only orders the kinds of row: tag rows, and the New and Recently updated rows from git history (see `scripts/build/home-rows.mjs`). Every tag has a page at `tags/<slug>/` with its views, views that are probably related by their other tags, and the tags that go with it (see `scripts/build/tags.mjs`). A tag carried by at least three views gets a front-page row unless its views nearly repeat a larger tag's; the front page shows the six largest. Tags are therefore the only way to group views: tag a view with what it is about, so that it lands on the right pages, and not to place it on the front page.

## Languages

Give a view's title, description and source in other languages under `translations` in the manifest. A view with `messages/en.yml` is localized: it takes its text from `t()` and `localize()`, and other languages go in `messages/<locale>.yml`. See [Languages](i18n.md).

## Datasets

Content is data: what a learner studies (cards, word lists, lessons, explanations) lives in a dataset, never in a view's code or messages, however little there is of it. Heavy static data lives there too. See `doc/datasets.md`. IT security shows the split: its cards, explanations and their order are the `it-security-deck` dataset, its calculations are code, and its buttons and prompts are messages. A view declares slots, each a choice between datasets of one kind:

```yaml
datasets:
  map:
    kind: country-map
    label: Map
    options: [world-countries, africa-countries]
```

The first option is the default. A URL fragment such as `view.html#map=africa-countries`, or `world-map/#map=africa-countries` on the site, selects a dataset directly, and the learner's last choice is remembered. Whenever the learner chooses a dataset, `slot.select` writes it into the address bar (the host's address bar, for a hosted view), so the page's link opens the view with that choice. `datasetPicker('map')` returns the standard selector, which also shows the dataset's source and license.

A view loads its datasets through one session:

```js
datasetSession({
  slots: { lesson: 'required', base: 'optional' },
  async load({ lesson, base }, signal) { return parse(lesson, base); },
  start(data, scoped, signal) { apply(data); scoped.get('stop'); },
  scope: data => data.language,           // optional, default: the first slot's dataset id
  onStatus(status) { /* loading, ready, or error: show loadProblem(status, 'Could not load the lesson.') */ },
});
```

- The session loads at once, and again whenever one of its slots changes. Create it once the view is ready to start.
- `load` turns packs into the view's data, and must not change the view. Only the latest load reaches `start`, which applies the data in one step. A failed optional slot arrives as `undefined`.
- `start` and the session's `signal` property get an `AbortSignal` that aborts when another load begins. Check it after any await or timer that outlives a load.
- `scoped` keeps state per dataset, stored as `<key>/<scope>`, for example `placement/ita`. Use it for anything that belongs to one dataset, such as progress in a lesson.
- `loadProblem` shows what went wrong and a retry button. When the data is not reachable from here, it also offers to open the pack file.

`slot(name)` stays available for slots the session does not load, such as a slot whose dataset follows from another one.

## Checks

- `npm test` runs the unit tests. A view's tests are in its folder as `<slug>.test.mjs`; the build, the signal graph and the front page's Recently updated row leave test files out.

- `npm run check:views` validates manifests and activity scripts.
- `npm run check:standalone` builds the site. It then checks that every `view.html` runs without a host and that a copied view works offline on its inline data. It also checks that views replay only their own history and keep progress when storage is slow, full or blocked. The checks are in `scripts/check/standalone/`, one file per view or theme; `npm run check:standalone -- --no-build tprboard` runs one of them against the last build.

Planned and considered changes to dataset loading, scheduling and shared libraries are in [views-future.md](views-future.md).


## Viewport sizing

The site shows every view in the full browser window. Content views use ordinary document flow; the frame centres them, at most 56rem wide, and they scroll when taller than the window.

Use `sizing: viewport` for maps, boards, and other layouts that fill the window. Size the stage to its available space, observe the drawing container when rendering depends on pixel dimensions, and preserve learner state as the viewport changes. Both modes also run standalone.

The site floats its menu button over the view's top-left corner. Viewport views keep controls out of that corner by offsetting them with `var(--theadoc-menu-clearance)` from the shared frame CSS; content views get that room on narrow screens automatically.

A view with a source credit gets a thin credit line under its frame, so the frame ends above it and nothing covers the view. The site's notices (a failed save) float over the bottom edge for a while. While one shows, `var(--theadoc-notice-clearance)` holds how far up it reaches (0 otherwise); viewport views with controls along the bottom add it to their offset so those controls move up out of the way.

## Setup, settings, and instructions

Declare both fields in every view manifest. Use `setup: screen` when learners choose the material or complete a prerequisite before entry, and `settings: sidebar` when the view has preferences. Declare `none` for each surface the view does not need.

Settings have one place: the sidebar. Every preference a learner can change (layers, hints, notation, sound) goes there, never into the activity's own layout as a details box or toolbar control. Mark one element, a direct child of the body, with `data-theadoc-settings-sidebar`, and give it a `<fieldset>` and `<legend>` per group, with ordinary labelled inputs. On the site, the host moves this element into the site's menu once the view has loaded; elsewhere the runtime puts it in a drawer of the view's own. Both style it, so the view does not: no CSS of the view applies to it on the site.

Reach the panel only through the runtime:

```js
import { settingsPanel } from 'theadoc';

const { find, findAll } = settingsPanel();
const hints = find('input[name="hints"]');
for (const input of findAll('input')) input.onchange = apply;
```

`settingsPanel()` holds the panel from the moment the script starts, so `find` and `findAll` work wherever the panel is, and listeners keep working after the move. `document.querySelector` and `getElementById` do not find it on the site, so never use them for anything in the panel, and use no ids the site's page has. The buttons that open setup and dataset credits may go in the panel too.

Mark the setup dialog with `data-theadoc-setup` and the buttons that open it with `data-theadoc-open-setup`. They reference the dialog ID through `aria-controls`. Provide a submit action in setup. Use `datasetSetup` for a staged dataset picker.

Instructions are the view's own: write them where, when and how the view needs them, or leave them out when the activity explains itself.

Give returning learners a Resume action, and preserve explicit dataset links. Preview capture can use `previewHash` to show the running activity. `npm run previews` saves two screenshots: `preview.png` (768×464) for the home page and search, and `og.png` (1200×630) for link cards in social media and chat apps. Test the fresh setup separately.

### Illustrated settings

For a dataset setup dialog, put a `<fieldset data-theadoc-choices>` with a
visible `<legend>` inside the form. `datasetSetup` fills it with illustrated
radios, pictured by each dataset's `drawing` or language (see
[datasets.md](datasets.md)).
For another setting, import `illustratedChoice` from `theadoc` and pass a
fieldset and options with `id`, `title`, and `drawing`. Set the returned
control's `value` to the initial selection and listen for `change` on the
fieldset. When rebuilding dependent options with `setOptions`, set their
selection again.

Draw SVG strokes on a 48 × 48 square. Leave roughly 5 units of
padding and aim for at most 24 drawing commands. The component applies a
2.4-unit stroke with rounded caps and joins. Pick one recognizable feature
that distinguishes each option and check the whole group together at the
rendered size of 36 CSS pixels, including at a narrow viewport. The visible
titles name the native radios, so the SVGs are decorative. The component
uses compact rows for groups of more than six options. Supply `drawing` as
a path string or as a list of `{ path, color }` strokes. Use the same stroke
width throughout and keep every shape unfilled. Suggest flags with a few
slightly curved lines or a distinctive symbol in the flag's colors.
