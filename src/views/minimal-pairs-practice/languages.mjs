/**
 * The contrasts practised per language: tones, or the letters of a script.
 * Datasets of kind speech-clips name their language in meta.language.
 * @typedef {{ label: string, index: number, word: string, correct: string, distractor: string, pair: string }} Candidate
 * @typedef {{ name: string, lang: string, dir: 'ltr' | 'rtl', letters: boolean, candidates: (transcript: string) => Candidate[] }} Language
 *   `letters`: whether `correct` and `distractor` name letters
 * @typedef {{ filename: string, transcript: string, nativeScript?: string }} RawClip
 * @typedef {RawClip & { candidates: Candidate[] }} Clip
 */

/** @param {string} first @param {string} second */
export const pairKey = (first, second) => [first, second].sort().join('-');

/**
 * The transcript with the character at a string offset replaced.
 * @param {string} transcript @param {number} offset @param {string} replacement
 * @param {string} word @param {string} correct @param {string} distractor @returns {Candidate}
 */
const candidate = (transcript, offset, replacement, word, correct, distractor) => ({
  label: transcript.slice(0, offset) + replacement + transcript.slice(offset + 1),
  index: [...transcript.slice(0, offset)].length,
  word, correct, distractor,
  pair: pairKey(correct, distractor),
});

/**
 * Swaps the tone of one vowel, leaving at most one tone mark per word.
 * @param {{ tones: string[], vowels: string[], alphabet: RegExp, marked: string, distinctive?: string }} rules
 *   `vowels`: each vowel in the order of `tones`; `marked`: the vowels with a tone mark;
 *   `distinctive`: if given, words with neither these letters nor a tone mark are skipped
 * @returns {Language['candidates']}
 */
function toneCandidates({ tones, vowels, alphabet, marked, distinctive }) {
  const variants = new Map(vowels.flatMap(family => Array.from(family, letter => [letter, family])));
  return transcript => {
    /** @type {Candidate[]} */
    const candidates = [];
    for (const match of transcript.matchAll(/\p{L}+/gu)) {
      const word = match[0].toLowerCase();
      if (!alphabet.test(word)) continue;
      if (distinctive && ![...word].some(letter => marked.includes(letter) || distinctive.includes(letter))) continue;
      const markCount = [...word].filter(letter => marked.includes(letter)).length;
      for (const [offset, letter] of [...word].entries()) {
        const family = variants.get(letter);
        if (!family) continue;
        const correct = family.indexOf(letter);
        for (const [wrong, alternate] of [...family].entries()) {
          if (correct === wrong || markCount - Number(marked.includes(letter)) + Number(marked.includes(alternate)) > 1) continue;
          const index = match.index + offset;
          const replacement = transcript[index] === letter ? alternate : alternate.toUpperCase();
          candidates.push(candidate(transcript, index, replacement, word, tones[correct], tones[wrong]));
        }
      }
    }
    return candidates;
  };
}

// Unpointed א ה ו י ע are often silent or stand for vowels, so they are left out.
const hebrewLetters = [...'בגדזחטכלמנספצקרשת'];
// Letters that sound or can sound the same in modern Hebrew.
const hebrewHomophones = new Set(['טת', 'כק', 'כח', 'סש'].map(([first, second]) => pairKey(first, second)));
/** @type {Record<string, string>} */
const hebrewFinals = { כ: 'ך', מ: 'ם', נ: 'ן', פ: 'ף', צ: 'ץ' };
const hebrewBases = new Map(Object.entries(hebrewFinals).map(([base, final]) => [final, base]));

/**
 * Swaps one letter for another that sounds different. Final forms count as
 * their base letter and are written where the position needs them.
 * @type {Language['candidates']}
 */
function hebrewCandidates(transcript) {
  /** @type {Candidate[]} */
  const candidates = [];
  // A geresh or a quotation mark inside a word belongs to it.
  for (const match of transcript.matchAll(/[א-ת]+(?:['׳"״][א-ת]+)*['׳]?/gu)) {
    const word = match[0];
    const last = word.length - 1;
    if (/["״]/u.test(word) || word.replace(/['׳]/gu, '').length < 2) continue;
    // No ordinary word ends in the base form of a letter that has a final one;
    // the transcripts write fillers and slips of the tongue that way (אהמ).
    if (Object.hasOwn(hebrewFinals, word[last])) continue;
    for (const [offset, letter] of [...word].entries()) {
      const correct = hebrewBases.get(letter) ?? letter;
      // A geresh changes the sound of the letter before it.
      if (!hebrewLetters.includes(correct) || /['׳]/u.test(word[offset + 1] ?? '')) continue;
      for (const distractor of hebrewLetters) {
        if (distractor === correct || hebrewHomophones.has(pairKey(correct, distractor))) continue;
        const replacement = offset === last ? hebrewFinals[distractor] ?? distractor : distractor;
        candidates.push(candidate(transcript, match.index + offset, replacement, word, correct, distractor));
      }
    }
  }
  return candidates;
}

const vietnameseVowels = ['aàáảãạ', 'ăằắẳẵặ', 'âầấẩẫậ', 'eèéẻẽẹ', 'êềếểễệ', 'iìíỉĩị',
  'oòóỏõọ', 'ôồốổỗộ', 'ơờớởỡợ', 'uùúủũụ', 'ưừứửữự', 'yỳýỷỹỵ'];
const mandarinVowels = ['āáǎà', 'ēéěè', 'īíǐì', 'ōóǒò', 'ūúǔù', 'ǖǘǚǜ'];

/** @type {Record<string, Language>} */
export const languages = {
  vie: {
    name: 'Vietnamese',
    lang: 'vi',
    dir: 'ltr',
    letters: false,
    candidates: toneCandidates({
      tones: ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'],
      vowels: vietnameseVowels,
      alphabet: /^[aăâbcdđeêghiklmnoôơpqrstuưvxyàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]+$/u,
      marked: vietnameseVowels.map(family => family.slice(1)).join(''),
      distinctive: 'ăâêôơưđ',
    }),
  },
  cmn: {
    name: 'Mandarin',
    lang: 'zh-Latn',
    dir: 'ltr',
    letters: false,
    candidates: toneCandidates({
      tones: ['tone1', 'tone2', 'tone3', 'tone4'],
      vowels: mandarinVowels,
      alphabet: /^[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+$/u,
      marked: mandarinVowels.join(''),
    }),
  },
  heb: { name: 'Hebrew', lang: 'he', dir: 'rtl', letters: true, candidates: hebrewCandidates },
};

/** @param {RawClip[]} clips @param {string} code @returns {Clip[]} */
export function buildCatalog(clips, code) {
  return clips.flatMap(clip => {
    const transcript = clip.transcript.normalize().replace(/(^|\s)-N(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    const candidates = languages[code].candidates(transcript);
    return candidates.length ? [{ ...clip, transcript, candidates }] : [];
  });
}
