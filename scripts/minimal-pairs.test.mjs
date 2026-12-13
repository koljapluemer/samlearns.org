import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { buildCatalog } from '../src/views/minimal-pairs-practice/languages.mjs';
import { selectRound } from '../src/views/minimal-pairs-practice/scheduler.mjs';

const datasets = new URL('../src/datasets/', import.meta.url);
/** @param {string} id @returns {import('../src/views/minimal-pairs-practice/languages.mjs').RawClip[]} */
const clipsOf = id => JSON.parse(readFileSync(new URL(`${id}/files/clips.json`, datasets), 'utf8'));
/** @param {string} transcript */
const hebrew = transcript => buildCatalog([{ filename: 'a.mp3', transcript }], 'heb')[0]?.candidates ?? [];
/** @param {string} transcript */
const asked = transcript => [...new Set(hebrew(transcript).map(candidate => candidate.index))];

const letters = 'בגדזחטכלמנספצקרשת';
const finals = new Map([['ך', 'כ'], ['ם', 'מ'], ['ן', 'נ'], ['ף', 'פ'], ['ץ', 'צ']]);
const hebrewCatalog = buildCatalog(clipsOf('heb-saspeech'), 'heb');

test('Vietnamese and Mandarin candidates stay as recorded', () => {
  for (const [id, code, hash] of [
    ['vie-fpt-speech', 'vie', '98a58cc756fa4a0c25cea32c32f9942b5fcdff33b51e6932d15915b811af3635'],
    ['cmn-aishell-speech', 'cmn', 'f82d2bb088dc438e5f09b4387f18c4584def029078a2295fb21b42a7958dd58a'],
  ]) {
    assert.equal(createHash('sha256').update(JSON.stringify(buildCatalog(clipsOf(id), code))).digest('hex'), hash, id);
  }
});

test('Hebrew asks about base letters that sound different', () => {
  const pairs = new Set();
  for (const { candidates } of hebrewCatalog) {
    for (const { correct, distractor, pair } of candidates) {
      assert.ok(letters.includes(correct) && letters.includes(distractor) && correct !== distractor, pair);
      assert.equal(pair, [correct, distractor].sort().join('-'));
      pairs.add(pair);
    }
  }
  for (const [first, second] of ['טת', 'כק', 'כח', 'סש']) assert.ok(!pairs.has([first, second].sort().join('-')));
  assert.equal(pairs.size, 132);
});

test('Hebrew final forms stand at the end of a word, and only there', () => {
  for (const { transcript, candidates } of hebrewCatalog) {
    for (const { label, index, correct, distractor } of candidates) {
      const end = !/[א-ת'׳]/u.test(label[index + 1] ?? '');
      for (const [text, letter] of [[label, distractor], [transcript, correct]]) {
        const final = [...finals].find(([, base]) => base === letter)?.[0];
        assert.equal(text[index], end && final ? final : letter, text);
      }
    }
  }
  const labels = (/** @type {string} */ text) => hebrew(text).map(candidate => candidate.label);
  assert.ok(labels('גל').includes('גם') && labels('גל').includes('מל'));
  assert.ok(labels('גם-10').includes('גל-10'));
});

test('Hebrew skips single letters, abbreviations, fillers and letters with a geresh', () => {
  assert.deepEqual(asked('ב-2016'), []);
  assert.deepEqual(asked('היו"ר'), []);
  assert.deepEqual(asked('צה״ל'), []);
  assert.deepEqual(asked('אהמ…'), []);
  assert.deepEqual(asked("ז'אנר"), [3, 4]);
  assert.deepEqual(asked('ג׳ז'), [2]);
  assert.deepEqual(asked("בז'"), [0]);
  assert.deepEqual(asked("צ'"), []);
  assert.deepEqual(asked('"גל"'), [1, 2]);
});

test('every label differs from its transcript in exactly the character at index', () => {
  const catalogs = [hebrewCatalog, buildCatalog(clipsOf('vie-fpt-speech'), 'vie'), buildCatalog(clipsOf('cmn-aishell-speech'), 'cmn')];
  for (const { transcript, candidates } of catalogs.flat()) {
    const original = [...transcript];
    for (const { label, index } of candidates) {
      const changed = [...label];
      assert.notEqual(changed[index], original[index]);
      changed[index] = original[index];
      assert.equal(changed.join(''), transcript);
    }
  }
});

test('heb-saspeech holds only the gold-standard clips, without vowel points', () => {
  const clips = clipsOf('heb-saspeech');
  assert.equal(clips.length, 435);
  for (const { filename, transcript } of clips) {
    assert.match(filename, /^gold_\w+\.mp3$/);
    assert.doesNotMatch(transcript, /[\u0591-\u05bd\u05bf-\u05c7]/u);
  }
  assert.deepEqual(readdirSync(new URL('heb-saspeech/files/audio/', datasets)).sort(), clips.map(clip => clip.filename).sort());
});

test('a missed pair comes before an unseen one, and that before one answered correctly', () => {
  /** @param {string} distractor */
  const candidate = distractor => ({ label: '', index: 0, word: 'גל', correct: 'ג', distractor, pair: ['ג', distractor].sort().join('-') });
  /** @param {string[]} distractors @param {[string, number][]} answers */
  const chosen = (distractors, answers) => {
    const catalog = [{ filename: 'a', transcript: 'גל', candidates: distractors.map(candidate) }];
    const events = answers.map(([distractor, score]) => ({ score, data: { correct: 'ג', distractor } }));
    // 0.5 and above takes the half of the rounds that goes to the weakest pair.
    return selectRound(catalog, new Set(), undefined, new Set(), events, () => 0.5)?.candidate.distractor;
  };
  for (const order of [['ב', 'ד', 'ז'], ['ז', 'ד', 'ב'], ['ד', 'ב', 'ז']]) {
    assert.equal(chosen(order, [['ב', -1], ['ז', 1]]), 'ב');
    assert.equal(chosen(order.filter(letter => letter !== 'ב'), [['ז', 1]]), 'ד');
  }
});
