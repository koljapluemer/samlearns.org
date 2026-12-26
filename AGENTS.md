# samlearns.org

## Core Idea

The app at www.samlearns.org: interactive visualizations and learning exercises across a wide, wide range of fields. Everything a learner does stays in their browser. It is a static website and an installable PWA.

Until 2026-12-13 this was theadoc/theadoc. The theadoc name now belongs to the exercise workshop for German teachers (koljapluemer/theadoc). Names inside the code stay `theadoc` on purpose: the runtime module, CSS classes, IndexedDB names and event sources such as `theadoc/world-map` identify code and stored learning history. Two older spellings also stay where stored or published data depends on them: the `vizint-view-state/["guest"]/…` preference key and the `.vzpk` pack format. Use neither name for anything new. Everything a visitor sees says samlearns.org.

## Structure

- Views record learning events (theadoc-core `learningEvent`, `learn`/`history`/`query`, see doc/signals.md) and own their scoring; flat tags support discovery; namespaced refs in events support cross-references
- Before a view emits or reads signals, read doc/signals-graph.md and reuse an existing namespace where one fits
- Content is data. What a learner studies (cards, word lists, lessons, explanations, example sentences, anything a subject expert would edit) lives in a dataset under `src/datasets/`, never in a view's code and never in its message files. View code holds behaviour; message files hold the interface's own words (buttons, prompts, feedback). A view that needs new content gets a dataset first, even for a handful of items, and loads it through a dataset session. The checks fail on text written out in several languages in view code. See doc/datasets.md
- The site is in English and German. Every text of the site itself (pages, site scripts, view runtime, shared libraries) comes from a message file through `t()`, never from a literal; the checks enforce it. See doc/i18n.md

## Where things go

- `src/` is what ships: views, datasets, the view runtime, shared libraries, the site's own scripts and messages. Nothing in `src/` imports from `scripts/`
- `scripts/build/` builds the site, `scripts/check/` holds the checks (`check/standalone/` the browser ones), `scripts/data/` the generators that write datasets, `scripts/dev/` the local server and preview capture, `scripts/cms/` the content admin
- A test sits beside the code it tests, as `<name>.test.mjs`: a view's in its folder, a library's in `src/lib/<name>/`, a build script's next to it. `npm test` finds them all

## Access

- The earlier sibling repos (theadoc-core, theadoc-desktop, viz.theadoc, olymp.theadoc, theadoc-mobile) are archived under koljapluemer. Read them for reference only.
- See doc/internal/deployment.md for deploying to Netlify.

## Misc

- Always commit cleanly to main. Never create feature branches or leave branches lying around.

## Shared formats

- `vendor/thia-gestalts` holds theadoc-core's record schemas. theadoc-core is archived, so this copy is final: never edit it by hand. Learning events must conform to it; the tests check this.
