# Tag discovery

The browser search indexes view titles, descriptions, and flat
`tags` from the catalog. Matching lives in `src/shared/search-core.mjs`, shared
by the search page (`/learn/`) and the header search on every other page. The
header search suggests the top three views while typing; Enter on a suggestion
opens it, Enter otherwise opens the search page with the query.

Every tag also has a built page, `/tags/<slug>/`: its views, views that are
probably related (their other tags resemble those of the tag's views, rarer
tags counting more), and the tags that go with it. Tag links on a view's menu,
and the front page's tag rows open it. See
`scripts/build/tags.mjs`. The search page still filters by `?tag=`.

A tag's identity is `tagKey()` in `src/shared/tags.mjs`: the spelling tidied
(NFC, white space collapsed) and case-folded, the same as the value of its
`topic:` ref. `Straße` and `STRASSE` are therefore one tag with one page, one
filter and one ref, and a view may not list both. The page's folder name
(`tagSlug()`) is made from that key. Search words match more loosely
(accents aside); the tag filter and everything else about a tag use the key.

What a learner did across views is shared through [learning signals](signals.md),
where manifest tags become `topic:` refs.
