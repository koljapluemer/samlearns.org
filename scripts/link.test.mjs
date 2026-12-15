import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINK_KEY, withSelection } from '../src/shared/link.mjs';

test('withSelection sets one slot and keeps the rest of the fragment', () => {
  assert.equal(withSelection('', 'lesson', 'hanse'), '#lesson=hanse');
  assert.equal(withSelection('#lesson=hanse', 'lesson', 'viet-nam'), '#lesson=viet-nam');
  assert.equal(withSelection('#target=tatoeba-vie', 'gloss', 'tatoeba-gloss-deu'), '#target=tatoeba-vie&gloss=tatoeba-gloss-deu');
  assert.equal(withSelection('#daily&lesson=hanse', 'lesson', 'viet-nam'), '#daily&lesson=viet-nam');
  assert.equal(withSelection('daily', 'map', 'world-countries'), '#daily&map=world-countries');
});

test('LINK_KEY accepts slot names and dataset ids only', () => {
  for (const key of ['lesson', 'tatoeba-gloss-eng', 'world-physical']) assert.ok(LINK_KEY.test(key));
  for (const key of ['', '-x', 'Lesson', 'a b', 'a&b=c', 'x'.repeat(81)]) assert.ok(!LINK_KEY.test(key));
});
