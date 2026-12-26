# Listening clips

One short Italian clip follows the other, as large as the window allows, over a blurred copy of its first picture. When a clip ends, one tap says how it went (Understood, Partly or Missed) and starts the next. Nothing has to be read or memorized. Ported from the HTC One X+ listening prototype in slop-on-hardware, whose `doc/evaluation.md` says why it works this way.

- The video itself is the button: it pauses, goes on, and replays after the end.
- A clip paused in its first play can be skipped; once heard, it is rated. The trash icon takes a bad clip out for good; the settings bring such clips back.
- After the end, the caption icon shows what was said.
- Keys: Space plays and pauses, 1–3 rate, R replays, C shows the caption, N skips.
- The one setting, in the sidebar, leaves out the clips from YouTube.
- `#clip=<id>` opens with that clip.

## Two kinds of clip

**Drawn clips** are short scenes with synthetic voices that show what a phrase means. Up to four lead up to a target, in steps, and there are stories in four episodes. An agent writes, draws, voices and judges them in the prototype's `content/animated`; `lab.py` there makes more, and the import brings them here. The videos are in the dataset, one pack entry each.

**Natural clips** play from YouTube: 52 where the picture shows the action, and 370 of expressions such as «mi sa che», most of them with a little of the conversation around them. `player.mjs` drives youtube-nocookie.com's player through its postMessage protocol, so no YouTube script runs in the view. It only works on a real origin: a copied `view.html` plays these when served over http(s) but not as a file (YouTube's error 153, no Referer). YouTube is contacted only after a tap on one of its clips, once per visit. A clip it refuses (removed, private, not embeddable) gives way to the next for the visit.

## Choosing the next clip

`scheduler.mjs` ports policy 4 of the prototype's `scheduler.rs`:

- The same clip, or another with the same words, waits at least 20 hours. With nothing else left, the one heard longest ago plays.
- A target's drawn clips play first, step by step, and its natural clips wait for them. A missed step returns another day and counts as done after three plays.
- Three of four clips are expressions. Up to five are in play at a time, each in up to five different clips a day, at least six clips apart. Then an expression rests for a day, and longer each time it returns and goes well.
- The fourth clip shows an action. These also open a session, and take every other turn after two misses in four clips.
- Among a target's clips, new ones come first, then clear scenes, familiar words, slow speech and short clips. Once the wait reaches a week, clips play without the conversation around them.

Unlike the prototype, the guess of which words are familiar also moves halfway towards how they went in other views (`query` on `ita-word`).

## Signals

A rating reports the view's topics, scored -2, -1 or 1, with `{ kind: 'gist', language, clip, target, level, grade, plays, revealed }`. A clip understood at first play without its caption also reports each of its words as `ita-word`, score 1. Unscored events with `kind` `skip`, `trash` and `restore` keep what was skipped, removed and brought back. The scheduler replays these. Events of kind `check` are from before 2026-12-25, when the view asked about single words; they are ignored.

## Data

`scripts/data/listening-clips.mjs` imports `listening-clips-ita` from the prototype, with the sound of drawn clips levelled to -16 LUFS:

- `clips.json`: `[{ id, lemma, ratio, passages: [{ level, start, end, text, words }], … }]`, with `file`, `step` and `clarity` for drawn clips, and `video`, `title`, `channel` and `visual` or `clarity` for the others
- `drawn/*.mp4`: the drawn clips
- `stills.json`: a 32-pixel picture of each clip, for the blurred background
- `ranks.json`: frequency ranks of the words
- `notes.json`: what the prototype knows besides (glosses, scene notes, styles, voices); the view does not load it
