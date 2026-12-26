import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRef } from '../../src/shared/signals.mjs';
import { tagKey, tagSlug, tagTitle } from '../../src/shared/tags.mjs';
import { validateTags } from './catalog.mjs';
import { relatedTags, relatedViews, rowTags, tagIndex } from './tags.mjs';

const view = (slug, ...tags) => ({ slug, title: slug.toUpperCase(), tags });
const slugs = list => list.map(item => item.slug ?? item.key ?? item.tag.key);

test('tags are one by spelling, case aside, and each has a page', () => {
  const tags = tagIndex([view('a', 'lorentz force', 'k-space'), view('b', 'Lorentz force')]);
  assert.deepEqual([...tags.values()].map(tag => [tag.key, tag.name, tag.slug, slugs(tag.views)]), [
    ['lorentz force', 'Lorentz force', 'lorentz-force', ['a', 'b']],
    ['k-space', 'k-space', 'k-space', ['a']],
  ]);
  assert.equal(tagSlug('Théorie des graphes'), 'theorie-des-graphes');
  assert.equal(tagTitle('magnetic field'), 'Magnetic field');
  assert.equal(tagTitle('fMRI'), 'fMRI');
  assert.equal(tagTitle('k-space'), 'K-space');
  assert.equal(tagTitle('BOLD signal'), 'BOLD signal');
  assert.throws(() => tagIndex([view('a', 'k space', 'k-space')]), /would share the page tags\/k-space/);
});

test('a tag, its page and its topic ref share one identity', () => {
  for (const [one, other] of [['Straße', 'STRASSE'], ['k  space', ' K\u00a0Space '], ['Cafe\u0301', 'café'], ['İstanbul', 'i\u0307stanbul']]) {
    assert.equal(tagKey(one), tagKey(other));
    assert.equal(tagSlug(one), tagSlug(other));
    assert.equal(parseRef(`topic:${one}`).value, tagKey(one));
    assert.equal(parseRef(`topic:${other}`).ref, `topic:${tagKey(one)}`);
  }
  assert.equal(tagSlug('Straße'), 'strasse');
  const tags = tagIndex([view('a', 'Straße'), view('b', 'STRASSE')]);
  assert.deepEqual([...tags.values()].map(tag => [tag.key, tag.slug, slugs(tag.views)]), [['strasse', 'strasse', ['a', 'b']]]);
  assert.throws(() => validateTags(['Straße', 'maps', 'STRASSE']), /Straße and STRASSE are the same tag/);
  assert.doesNotThrow(() => validateTags(['street', 'maps']));
});

test('a narrower tag keeps its row; one that nearly repeats a larger tag does not', () => {
  const tags = tagIndex([
    view('p', 'physics', 'mri'), view('q', 'physics', 'mri'), view('r', 'physics'), view('s', 'physics'),
    view('t', 'languages', 'vocabulary'), view('u', 'languages', 'vocabulary'), view('v', 'languages', 'vocabulary'),
    view('w', 'languages', 'vocabulary'), view('x', 'languages'), view('y', 'history'),
  ]);
  // vocabulary shares 4 of the 5 views it and languages have; mri lies inside physics but is half of it.
  assert.deepEqual(slugs(rowTags(tags, 2)), ['languages', 'physics', 'mri']);
  assert.deepEqual(slugs(rowTags(tags, 2, 1)), ['languages', 'physics', 'vocabulary', 'mri']);
  assert.deepEqual(slugs(rowTags(tags, 3)), ['languages', 'physics']);
});

test("related views share the tag views' other tags, rare ones most", () => {
  const entries = [
    view('a', 'fmri', 'mri', 'physics'), view('b', 'fmri', 'mri', 'physics'),
    view('c', 'mri', 'physics'), view('d', 'physics'), view('e', 'physics'), view('f', 'history'),
  ];
  const tags = tagIndex(entries);
  // c shares the rare mri; d and e only physics, which most views carry.
  assert.deepEqual(slugs(relatedViews(tags, entries, 'fmri')), ['c', 'd', 'e']);
  assert.deepEqual(slugs(relatedViews(tags, entries, 'fmri', 1)), ['c']);
  assert.deepEqual(relatedViews(tags, entries, 'missing'), []);
  assert.deepEqual(relatedTags(tags, 'fmri').map(({ tag, shared }) => [tag.key, shared]), [['mri', 2], ['physics', 2]]);
});
