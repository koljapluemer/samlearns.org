// The learning events theadoc records must conform to theadoc-core's vendored formats.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { gestalts, pin, root, treeDigest } from './gestalts.mjs';
import { isLearningEvent, learningEvent, report } from '../src/shared/signals.mjs';

const { check, kinds } = await gestalts();

test('the vendored tree matches its pin; refresh it with scripts/vendor-gestalts.sh', async () => {
  assert.equal(await treeDigest(), (await pin()).treeSha256);
});

test('the vendored schemas cover the kind theadoc writes', () => {
  assert.ok(kinds.includes('learningEvent'));
});

test('core examples conform at their newest versions', async () => {
  const dirs = (await readdir(new URL('examples/', root))).filter(name => /^v\d+$/u.test(name));
  const newest = `v${Math.max(...dirs.map(name => Number(name.slice(1))))}`;
  const records = JSON.parse(await readFile(new URL(`examples/${newest}/records.json`, root), 'utf8'));
  assert.ok(records.length);
  for (const record of records) assert.deepEqual(check(record), [], `${record.kind} ${record.id}`);
});

const uuids = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; };

test('what a view reports becomes a conforming learning event, and malformed reports are refused', () => {
  const uuid = uuids();
  const reports = [
    { about: [{ ref: 'wikidata:q419', label: 'Peru' }, 'topic:Geography'], score: -1, data: { answer: 'wikidata:Q298' } },
    { about: ['vie-word:Xin  chào'] },
    { about: ['topic:rounding'], score: 2 },
  ];
  for (const input of reports) {
    const reported = report(input);
    assert.ok(reported);
    assert.deepEqual(check(learningEvent(reported, 'theadoc/world-map', 1765000000000, uuid())), []);
  }
  for (const bad of [{ about: [] }, { about: ['topic:x'], score: 0 }, { about: ['topic:x'], score: 0.5 },
    { about: ['topic:x'], score: 3 }, { about: ['nope'] }, { about: ['topic:x'], data: [1] }]) {
    assert.equal(report(bad), undefined, JSON.stringify(bad));
  }
});

test('core example learning events are what isLearningEvent accepts', async () => {
  const events = JSON.parse(await readFile(new URL('examples/v7/records.json', root), 'utf8'));
  for (const event of events) assert.ok(isLearningEvent(event), event.id);
});
