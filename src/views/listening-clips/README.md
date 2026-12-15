# Listening clips

The learner watches a few seconds of an Italian YouTube video, someone saying what they are doing as they fold, pour or cut. They may replay it and show the caption, then rate how much they understood: Understood, Caught part of it or Missed it (keys 1–3; R replays, C shows the caption). Every third rating of a clip played once without its caption is followed by "Did you hear «form» (lemma)?" (Y/N, or Not sure). Ported from the HTC One X+ listening prototype in slop-on-hardware.

## Playing from YouTube

`player.mjs` embeds youtube-nocookie.com's player and drives it through its postMessage protocol, so no YouTube script runs in the view. The manifest's `embeds: [youtube]` adds the frame to the view's Content-Security-Policy. The player only works on a real origin: the site embeds views with `allow-same-origin`, and a copied `view.html` plays when served over http(s) but not as a file (YouTube's error 153, no Referer).

YouTube is contacted only after the learner presses Play once per visit; later clips load and play on their own. Each report of the playing time sets a timer for what is left of the cut, which stops it within a few hundredths of a second. A clip YouTube refuses (removed, private, not embeddable) is left out for the visit; when YouTube does not answer at all, the view offers to try again.

## Choosing the next clip

`scheduler.mjs` ports the prototype's `scheduler.rs`. It predicts how much of each clip the learner follows from its words (every word known, or all but one), slowed by fast speech and lifted by visual support. Words start from their tatoeba-ita frequency rank, moved halfway towards how they went in other views (`query` on `ita-word`). First-play ratings without the caption calibrate a listening offset; target checks update an FSRS memory of the target word. The pick favours clips predicted near 82% understood, with due words, a variation on the previous clip's action by another channel, and not seen lately. Unlike the prototype, a clip does not return within 5 ratings while another can play: for a beginner only a couple of clips are predicted followable, and the easiest came back after a single other one.

## Signals

Each gist rating reports the view's topics, scored -2, -1 or 1, with `{ kind: 'gist', language, clip, grade, plays, revealed, target }`. A clip understood at first play without its caption also reports each of its words as `ita-word`, score 1. A target check reports `ita-word:<lemma>`, score 1 or -1, with `{ kind: 'check', language, clip, heard }`. The scheduler replays these.

## Data

`listening-clips-ita-drafts` holds `clips.json` (`[{ id, video, start, end, match, title, channel, text, lemma, form, words, group, setting, visual, evidence, draft? }]`) and `ranks.json`, imported by `scripts/listening-clips.mjs` from the prototype. `listening-clips-ita` derives the reviewed clips.
