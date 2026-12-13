# Plan: Hebrew letters in Minimal pairs practice

Standalone: everything needed to execute this is here or in the files it names. It is independent of the `script-reading` view, which is done. Delete this file in the commit that finishes the work.

## Goal

Port the Hebrew exercise of the older sam-learns repo (hear a clip, choose between two spellings that differ in one letter) into the existing view `src/views/minimal-pairs-practice`. That view already has the exercise and nearly the same scheduler, but its rules only cover tones. Generalise them to contrasts: tones for Vietnamese and Mandarin, letters for Hebrew. Do not create a new view, and do not port the old app's statistics.

## Sources to read

The user allows reading these paths outside this repo for this task:

- `~/GITHUB/sam-learns/public/data/hebrewscript/`: `clips.json` (`filename`, `transcript`) and `audio/<filename>.opus`
- `~/GITHUB/sam-learns/src/apps/hebrewscript/app/`: the old logic, for reference (`model.ts`, `usePracticeSession.ts`)
- `~/GITHUB/learn-hebrew-script`: where the data was first prepared. `git show bffb7b6:public/data/DATA_README.md` and `git show bffb7b6:public/data/robo_shaul_terms.pdf` are the dataset's README and terms, deleted later.

In this repo, read all of `src/views/minimal-pairs-practice/`, plus `doc/datasets.md`, `doc/view-folders.md` and `doc/signals.md`.

## Data and licence

Use **only** the 435 clips whose filename starts with `gold_`. They are from SASPEECH (https://www.openslr.org/134/), gold-standard subset: Shaul Amsterdamski, © Israeli Public Broadcasting Corporation. The other clips must not be copied: `anki_` is Forvo audio and `table_` has no known source.

Terms as found so far: clause 6.2 of the terms PDF lets third parties copy, distribute and adapt the dataset. Clause 6.4 excludes harm to the speaker or the corporation, unlawful use, political use, advertising or promotion, and broadcasting on competing channels. The README's English summary also says non-commercial only and no suggestion of endorsement.

Before committing the data:

1. The README says the online terms take precedence. Read them through the link in the README and compare clauses 6.2 and 6.4. If they are unreachable, say so to the user.
2. Ask the user to confirm that theadoc is non-commercial. If not, stop.

## Dataset

`src/datasets/heb-saspeech/`, with `files/clips.json` and `files/audio/`, laid out like `vie-fpt-speech`:

```yaml
title: Hebrew
kind: speech-clips
source: SASPEECH, gold-standard subset
sourceUrl: https://www.openslr.org/134/
license: Robo Shaul terms, non-commercial use only
licenseUrl: …            # the online terms
notice: Recordings of Shaul Amsterdamski, © Israeli Public Broadcasting Corporation (IPBC), prepared by Orian
  Sharoni and Roee Shenberg of Up·AI. Non-commercial use only; not for political, advertising or broadcast use.
  The IPBC does not endorse this activity. This is a subset; clips were re-encoded and vowel points removed.
meta: { language: heb }
```

- Rename the kind `tone-speech` to `speech-clips` in both existing datasets, `view.yml` and the comment in `languages.mjs`. Dataset IDs stay, so learners' choices survive.
- Write `scripts/hebrew-speech.py <sam-learns data folder>`, which filters to `gold_`, strips vowel points and cantillation, and converts audio to mono 64k MP3 (the packs' MIME table knows `.mp3`, not `.opus`). `filename` includes `.mp3`, as in the other datasets.
- Strip U+0591 to U+05C7 except the maqaf U+05BE. The points were added automatically by a neural net and are not reliable.
- Expect 435 clips, about 13 minutes, and a pack of about 6 MB.
- Add a `heb` picture to `languageDrawings` in `src/runtime/choice-drawings.js`, following "Illustrated settings" in `doc/view-folders.md`: e.g. two horizontal stripes and a hexagram in `#0038b8`.

## Contrasts

`languages.mjs` now assumes `tones` and `vowels`. Keep the `Candidate` shape (`label`, `index`, `word`, `correct`, `distractor`, `pair`), since history and the scheduler depend on it, and let each language supply its own candidate rule. Vietnamese and Mandarin must produce exactly the candidates they do today.

The old app swapped in any letter, which asked questions that cannot be answered by ear. Rules for Hebrew:

- **Letters used**, on both sides: ב ג ד ז ח ט כ ל מ נ ס פ צ ק ר ש ת. Leave out א ה ו י ע: unpointed, they are often silent or stand for vowels.
- **Never paired**, because they sound or can sound the same in modern Hebrew: ט/ת, כ/ק, כ/ח, ס/ש. That leaves 132 pairs.
- **Final forms** are the same letter: `correct`, `distractor` and `pair` use base letters. Write the form the position needs: ם ן ץ ף ך at the end of a word, the base form elsewhere. A final form in the wrong place would give the answer away.
- **Skip** words of one letter, words containing `"` or ״ (abbreviations), and letters followed by a geresh (`'` or ׳), which changes their sound.
- A word is a run of Hebrew letters; digits and punctuation stay in the label untouched.

## View changes

- `.spelling` gets `dir` from the language (`rtl` for Hebrew). The arrow keys and the positions of the two buttons stay as they are.
- `view.yml`: add `heb-saspeech` as the third option. Description: "Listen to Vietnamese, Mandarin or Hebrew speech and choose the spelling you heard." Keep the tags.
- Check all learner-visible text for wording that assumes tones.

## Scheduler

`selectRound` scores a pair never practised as -1, below every practised one. With 15 tone pairs that passes quickly. With 132 letter pairs, a missed pair would hardly return for a long time. Score unseen pairs with the prior instead, `(0 + 2) / (0 + 3)`, so a missed pair (0.5) comes before an unseen one (0.67), and that before one answered correctly (0.75). The other half of the rounds still goes to pairs with fewer than ten answers. Apply this to all languages rather than adding an option. `selectRound` has no tests yet; give it an injectable `random`, defaulting to `Math.random`.

## Signals

Own history stays as it is: `data: { language, correct, distractor }`. For Hebrew only, also record the letter that was heard, in the same event: `about: [{ ref: `letter:${correct}` }, ...topics]`. Only the correct letter, not the distractor. The ref must be a template literal starting with `letter:` inside the `learn` call or a `ref:` property, or the signal scan will not find it.

```yaml
    - ns: letter
      title: Letters
      values: A base letter of a non-Latin script, lower case, without accents or points, positional forms merged (ς as σ, ך as כ)
      when: the first answer of a Hebrew round, about the letter that was heard; score 1 if correct, else -1
```

If `doc/signals-graph.md` already lists `letter` (the Script reading view may exist by then), reuse its `title` and `values` wording. Do not read the namespace here. Declare no `refs` in the dataset: its items are phrases.

## Tests

`scripts/minimal-pairs.test.mjs`:

- Vietnamese and Mandarin candidates are unchanged: record them from the real datasets before refactoring (a hash of the full catalog is enough) and compare after
- Hebrew: no excluded letter or forbidden pair, final forms only at word ends and always there, base letters in `correct`, `distractor` and `pair`, skipped words and geresh letters
- every label differs from its transcript in exactly the character at `index`
- dataset: 435 clips, only `gold_`, every file exists, no vowel points left
- scheduler: a missed pair is preferred to an unseen one, an unseen one to one answered correctly

## Finish

1. `npm run signals:graph`, then `npm run check:views`, `node --test scripts/*.test.mjs`, `npm run build`.
2. Do not drive a browser or make visual checks. `npm run previews` and `npm run check:standalone` both open one: leave them to the user and say so.
3. Commit to `main`. Do not push or deploy unless asked.
