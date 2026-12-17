import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { replay, seedFromStored, sentenceKey, taskObjects } from '../src/views/tprboard/learner.ts';
import { createRelationshipIndex, planRound } from '../src/views/tprboard/tasks.ts';

const json = (/** @type {string} */ path) => JSON.parse(readFileSync(new URL(`../src/datasets/${path}`, import.meta.url), 'utf8'));
const objects = json('tprboard-models/files/objects.json');
const tasks = json('tprboard-fra/files/tasks.json');
const index = createRelationshipIndex(objects, tasks);

const HOUR = 3_600_000;
const start = Date.UTC(2026, 11, 1, 12);
const task = 'ambulance_drive-to_factory';
/** @param {number} at @param {1 | -2} score @param {Record<string, unknown>} [data] */
const round = (at, score, data = {}) =>
  ({ at, score, data: { language: 'fra', task, text: 0, difficulty: 1.3, ...data } });

/** @param {() => void} run @param {number} value */
function withRandom(value, run) {
  const random = Math.random;
  Math.random = () => value;
  try { run(); } finally { Math.random = random; }
}

test('every task key names its source and target object', () => {
  const names = new Set(objects.map((/** @type {{ name: string }} */ item) => item.name));
  for (const key of Object.keys(tasks)) {
    const [source, target] = taskObjects(key);
    assert.ok(names.has(source) && names.has(target), key);
    const edge = index.playableEdgesByKey.get(key);
    if (edge) assert.deepEqual([edge.sourceName, edge.targetName], [source, target]);
  }
  assert.deepEqual(taskObjects(task), ['ambulance', 'factory']);
});

test('replay keeps one card per sentence, the objects seen and the last round', () => {
  const learner = replay([
    round(start, 1),
    round(start + HOUR, -2, { text: 1, difficulty: 4 }),
    round(start + 2 * HOUR, 1, { language: 'deu' }),
    { at: start + 3 * HOUR, score: -1 },
  ], 'fra');
  assert.deepEqual([...learner.sentences.keys()], [sentenceKey(task, 0), sentenceKey(task, 1)]);
  assert.deepEqual([...learner.seenObjects], ['ambulance', 'factory']);
  assert.deepEqual(learner.lastRound, { languageCode: 'fra', difficulty: 4, outcome: 'wrong' });
  const missed = learner.sentences.get(sentenceKey(task, 1))?.card;
  const known = learner.sentences.get(sentenceKey(task, 0))?.card;
  assert.ok(missed && known && missed.stability < known.stability);
});

test('a sentence missed yesterday comes back for review, one recalled does not', () => {
  const now = start + 24 * HOUR;
  const plan = (/** @type {1 | -2} */ score) => {
    /** @type {import('../src/views/tprboard/types.ts').RoundPlan | undefined} */
    let planned;
    // Review mode, first candidate everywhere.
    withRandom(0, () => { planned = planRound({ learner: replay([round(start, score)], 'fra'), relationshipIndex: index, now }); });
    return /** @type {import('../src/views/tprboard/types.ts').RoundPlan} */ (planned);
  };
  const missed = plan(-2);
  assert.equal(missed.activeTask.key, task);
  assert.equal(missed.activeTask.textIndex, 0);
  // Seen objects and a wrong last round cap the board below its difficulty.
  assert.deepEqual([missed.difficultyTarget.kind, missed.difficultyTarget.value], ['ceiling', 1.3]);
  assert.ok(missed.difficulty < 1.3);
  assert.notEqual(plan(1).activeTask.key, task);
});

test('new objects cap the board, and a right last round raises the floor', () => {
  /** @param {import('../src/views/tprboard/learner.ts').Learner} learner */
  const target = learner => {
    /** @type {import('../src/views/tprboard/types.ts').DifficultyTarget | undefined} */
    let found;
    withRandom(0, () => { found = planRound({ learner, relationshipIndex: index, now: start }).difficultyTarget; });
    return found;
  };
  assert.deepEqual(target(replay([], 'fra'))?.value, 2);
  const seenAll = replay([round(start, 1)], 'fra');
  for (const { name } of objects) seenAll.seenObjects.add(name);
  assert.deepEqual([target(seenAll)?.kind, target(seenAll)?.value], ['floor', 1.3]);
});

test('no board allows a second task with the active sentence', () => {
  const spoken = (/** @type {string} */ text) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const packs = readdirSync(new URL('../src/datasets/', import.meta.url))
    .filter(name => name.startsWith('tprboard-') && name !== 'tprboard-models');
  let ambiguous = 0;
  for (const pack of packs) {
    const relationshipIndex = createRelationshipIndex(objects, json(`${pack}/files/tasks.json`));
    const edges = [...relationshipIndex.playableEdgesByKey.values()];
    for (const { key, formulations } of edges) formulations.forEach((text, textIndex) => {
      const rivals = edges.filter(edge => edge.key !== key && edge.formulations.some(other => spoken(other) === spoken(text)));
      if (!rivals.length) return;
      ambiguous += 1;
      // A missed sentence is the only one due; a hard last round fills the board.
      const learner = replay([round(start, -2, { task: key, text: textIndex })], 'fra');
      learner.lastRound = { languageCode: 'fra', difficulty: 40, outcome: 'correct' };
      const random = Math.random;
      for (let run = 0; run < 100; run += 1) {
        let first = true;
        Math.random = () => { if (first) { first = false; return 0; } return random(); };
        try {
          const { activeTask, placedObjects } = planRound({ learner, relationshipIndex, now: start + 24 * HOUR });
          assert.equal(activeTask.key, key);
          assert.ok(placedObjects.length > 2);
          const names = new Set(placedObjects.map(({ name }) => name));
          for (const rival of rivals) {
            assert.ok(!(names.has(rival.sourceName) && names.has(rival.targetName)), `${pack}: ${key} beside ${rival.key}`);
          }
        } finally { Math.random = random; }
      }
    });
  }
  assert.ok(ambiguous > 0);
});

test('progress stored before rounds were events seeds the replay', () => {
  const stored = {
    objects: [{ objectName: 'ambulance' }, { objectName: 'factory' }, { objectName: 'apple' }],
    sentences: [
      { taskKey: task, textIndex: 0, correctCount: 3, incorrectCount: 1, lastReviewedAt: start, seenCount: 4 },
      { taskKey: task, textIndex: 1, correctCount: 0, incorrectCount: 2, lastReviewedAt: start, seenCount: 2 },
    ],
    progress: { languageCode: 'fra', lastBoardDifficulty: 2.6, lastOutcome: 'correct' },
  };
  const seed = seedFromStored(stored, 'fra');
  assert.deepEqual([...seed.seenObjects].sort(), ['ambulance', 'apple', 'factory']);
  assert.deepEqual(seed.lastRound, { languageCode: 'fra', difficulty: 2.6, outcome: 'correct' });
  const right = seed.sentences.get(sentenceKey(task, 0))?.card;
  const wrong = seed.sentences.get(sentenceKey(task, 1))?.card;
  assert.ok(right && wrong && right.reps === 1 && right.stability > wrong.stability);

  // Events build on the seed without changing it, even when one predates it.
  const learner = replay([round(start - HOUR, 1), round(start + HOUR, -2, { difficulty: 0.6 })], 'fra', seed);
  assert.equal(learner.sentences.get(sentenceKey(task, 0))?.card.reps, 3);
  assert.equal(seed.sentences.get(sentenceKey(task, 0))?.card.reps, 1);
  assert.deepEqual(learner.lastRound, { languageCode: 'fra', difficulty: 0.6, outcome: 'wrong' });
  assert.equal(seedFromStored(undefined, 'fra').sentences.size, 0);
});
