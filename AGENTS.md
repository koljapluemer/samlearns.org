# theadoc

## Core Idea

The theadoc app: interactive visualizations and learning exercises across a wide, wide range of fields. Everything a learner does stays in their browser. The website (an installable PWA, also the phone app) is one build target; theadoc-desktop is a host that runs the same app with native capabilities. theadoc-mobile is archived.

## Structure

- Views record learning events (theadoc-core `learningEvent`, `learn`/`history`/`query`, see doc/signals.md) and own their scoring; flat tags support discovery; namespaced refs in events support cross-references
- Before a view emits or reads signals, read doc/signals-graph.md and reuse an existing namespace where one fits

## Access

- Other theadoc repos are checked out as sibling projects. Feel free to read them, ask for access if lacking. Do not guess at their contents.

## Misc

- Always commit cleanly to main. Never create feature branches or leave branches lying around.

## Shared formats

- `vendor/thia-gestalts` holds theadoc-core's record schemas. Refresh it with `scripts/vendor-gestalts.sh [commit]` and never edit it by hand. Learning events must conform to it; the tests check this.
