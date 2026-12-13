import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { cardKey, draw, replay } from '../src/views/dont-translate/scheduler.mjs';

const start = Date.UTC(2026, 0, 1);
/** @param {number} minutes */
const at = minutes => new Date(start + minutes * 60_000);
const items = ['bell', 'door'].map(id => ({ id, text: id }));
/** @typedef {import('../src/views/dont-translate/scheduler.mjs').Direction} Direction */
/** @param {string} picture @param {Direction} direction @param {number} minutes @param {-2 | -1 | 1 | 2} [score] */
const event = (picture, direction, minutes, score, dataset = 'd') =>
  ({ at: at(minutes).toISOString(), score, data: { dataset, picture, direction } });
/** @param {ReturnType<typeof event>[]} events @param {{ id: string, isNew: boolean }} [last] @param {number} [roll] */
const pick = (events, last, roll = 0.5, minutes = 1) => {
  const found = draw(items, replay(events, 'd'), last, at(minutes), () => roll);
  return found && [cardKey(found.item.id, found.direction), found.isNew];
};

test('replays only the cards of this dataset', () => {
  const progress = replay([
    event('bell', 'w2i', 0, 1, 'other'),
    { at: at(0).toISOString(), score: 1, data: { dataset: 'd' } },
    event('bell', 'w2i', 0),
  ], 'd');
  assert.deepEqual([...progress.memorized], ['bell:w2i']);
  assert.equal(progress.cards.size, 0);
});

test('a memorized card is due at once, but its picture does not repeat', () => {
  assert.deepEqual(pick([event('bell', 'w2i', 0)]), ['bell:w2i', false]);
  assert.deepEqual(pick([event('bell', 'w2i', 0)], { id: 'bell', isNew: true }), ['door:w2i', true]);
});

test('naming a picture unlocks once its word is rated and not due', () => {
  const last = { id: 'door', isNew: false };
  assert.deepEqual(pick([event('bell', 'w2i', 0)], last), ['bell:w2i', false]);
  assert.deepEqual(pick([event('bell', 'w2i', 0), event('bell', 'w2i', 0.5, 2)], last), ['bell:i2w', true]);
  assert.deepEqual(pick([event('bell', 'w2i', 0), event('bell', 'w2i', 0.5, 2)], last, 0.5, 60 * 24 * 365), ['bell:w2i', false]);
});

test('an unseen card sometimes precedes due ones, never right after memorizing', () => {
  const events = [event('bell', 'w2i', 0)];
  assert.deepEqual(pick(events, undefined, 0.05), ['door:w2i', true]);
  assert.deepEqual(pick(events, undefined, 0.1), ['bell:w2i', false]);
  assert.deepEqual(pick(events, { id: 'gone', isNew: true }, 0.05), ['bell:w2i', false]);
});

test('nothing is drawn when every card is rated and not due', () => {
  const events = items.flatMap(({ id }) => [event(id, 'w2i', 0, 2), event(id, 'i2w', 0, 2)]);
  assert.equal(pick(events), undefined);
});

test('every picture word has a picture and a text of its own', () => {
  const root = new URL('../src/datasets/', import.meta.url);
  for (const language of ['arb', 'deu', 'eng', 'spa', 'vie']) {
    /** @type {import('../src/views/dont-translate/scheduler.mjs').Item[]} */
    const words = JSON.parse(readFileSync(new URL(`picture-words-${language}/files/words.json`, root), 'utf8'));
    assert.equal(new Set(words.map(word => word.id)).size, words.length);
    assert.equal(new Set(words.map(word => word.text)).size, words.length, language);
    for (const { id } of words) assert.ok(existsSync(new URL(`emoji-pictures/files/${id}.webp`, root)), id);
  }
});
