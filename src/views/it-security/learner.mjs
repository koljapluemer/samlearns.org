// What a learner is ready for. Replays the view's learning events over the
// exercise graph and picks the next exercise, aiming at the zone of proximal
// development: not yet mastered, but likely to work out.
import { isDue, retrievability, review } from 'theadoc/srs';

/** @typedef {import('./graph.mjs').Graph} Graph */
/** @typedef {import('./graph.mjs').Node} Node */
/** @typedef {Pick<import('theadoc').LearningEvent, 'at' | 'data' | 'score'>} Event */
/**
 * `general` and `skill` move the expectation for every exercise and for one,
 * on the logistic scale. `answers` holds the last few results per exercise.
 * @typedef {{
 *   cards: Map<string, import('theadoc/srs').Card>, answers: Map<string, boolean[]>, counts: Map<string, number>,
 *   skill: Map<string, number>, general: number, recent: string[],
 * }} Learner
 */
/** @typedef {'blocked' | 'new' | 'learning' | 'due' | 'resting'} Status */

/** The chance of success the queue aims at, and how far from it an exercise still fits. */
export const TARGET = 0.72;
const SPREAD = 0.2;
/** The chance to get a calculation right by guessing among its three answers. */
const GUESS = 1 / 3;
/** How well the exercises that lead to one have to be known to make it neither easier nor harder. */
const FOOTING = 0.75;
/** How many started exercises may wait before new ones become less likely. */
const JUGGLE = 5;
/** How many exercises pass before one may return. */
const GAP = 4;
/** How many results are kept per exercise. */
const MEMORY = 5;
/** How much harder a card is the first time, when it may ask for a term never met before. */
const UNMET = 1;
/** How much of a card's failure counts: whoever fails sees the answer, and mostly has it the next time. */
const TAUGHT = 0.5;

const logistic = (/** @type {number} */ x) => 1 / (1 + Math.exp(-x));

/** A learner who has not practised yet. @returns {Learner} */
export const beginner = () => ({ cards: new Map(), answers: new Map(), counts: new Map(), skill: new Map(), general: 0, recent: [] });

/**
 * The expected chance that the learner can do an exercise. It starts from its
 * difficulty, moves with the learner's results, and rises or falls with the
 * exercises that lead to it. What was not practised for a while fades.
 * @param {Graph} graph @param {Learner} learner @param {Date} now
 * @returns {(id: string) => number} remembers what it worked out, so it holds until the next event
 */
export function expectation(graph, learner, now) {
  /** @type {Map<string, number>} */
  const found = new Map();
  /** @param {string} id @returns {number} */
  const expected = id => {
    const known = found.get(id);
    if (known !== undefined) return known;
    const before = graph.before.get(id) ?? [];
    const footing = before.length ? before.reduce((sum, { from }) => sum + expected(from), 0) / before.length : FOOTING;
    const card = learner.cards.get(id);
    const memory = card ? retrievability(card, now) : 1;
    const { difficulty, kind } = /** @type {Node} */ (graph.nodes.get(id));
    const unmet = kind === 'card' && !card ? UNMET : 0;
    const chance = memory * logistic(2.6 - 0.8 * difficulty - unmet + 3 * (footing - FOOTING) + learner.general + (learner.skill.get(id) ?? 0));
    found.set(id, chance);
    return chance;
  };
  return expected;
}

/** Updates the learner with one more event. Events of exercises that no longer exist count for nothing. @param {Graph} graph @param {Learner} learner @param {Event} event */
export function take(graph, learner, { at, data, score }) {
  const node = graph.nodes.get(String(data?.node));
  if (!node || score === undefined) return;
  const date = new Date(at);
  const { id, kind } = node;
  const expected = expectation(graph, learner, date)(id);
  const count = learner.counts.get(id) ?? 0;
  // How it went against how it was expected to go. A lucky guess proves little.
  const surprise = kind === 'card'
    ? ({ [-2]: 0, [-1]: 0.6, 1: 1, 2: 1.3 }[score] ?? 0) - expected
    : (score > 0 ? 1 : 0) - (GUESS + (1 - GUESS) * expected);
  const move = (/** @type {string} */ key, /** @type {number} */ by) => learner.skill.set(key, (learner.skill.get(key) ?? 0) + by);
  const step = Math.max(0.6, 1.8 / (1 + 0.3 * count)) * surprise * (kind === 'card' && surprise < 0 ? TAUGHT : 1);
  move(id, step);
  // Trouble may lie in what the exercise builds on, and success speaks for it.
  for (const { from } of graph.before.get(id) ?? []) move(from, 0.3 * step);
  learner.general += 0.25 * surprise;

  const right = kind === 'card' ? score > -2 : score > 0;
  review(learner.cards, id, date, /** @type {import('theadoc/srs').Score} */ (kind === 'card' ? score : right ? 1 : -2));
  learner.answers.set(id, [...learner.answers.get(id) ?? [], right].slice(-MEMORY));
  learner.counts.set(id, count + 1);
  learner.recent = [...learner.recent, id].slice(-GAP);
}

/** @param {Graph} graph @param {Event[]} events oldest first */
export function replay(graph, events) {
  const learner = beginner();
  for (const event of events) take(graph, learner, event);
  return learner;
}

/**
 * Whether what builds on an exercise may come. A card has to be remembered. A
 * calculation has to come out right twice in a row, which shows that its kind is
 * understood. After a recent mistake it takes three in a row or four of five
 * tries, or twice where that was to be expected.
 * @param {Node} node @param {Learner} learner @param {number} expected
 */
export function isSolid({ id, kind }, learner, expected) {
  const answers = learner.answers.get(id) ?? [];
  if (kind === 'card') return answers.at(-1) === true;
  const streak = answers.length - 1 - answers.lastIndexOf(false);
  return streak >= 3 || (streak >= 2 && (streak === answers.length || expected >= 0.85)) || answers.filter(Boolean).length >= 4;
}

/** Where every exercise stands. @param {Graph} graph @param {Learner} learner @param {Date} now */
export function survey(graph, learner, now) {
  const expected = expectation(graph, learner, now);
  const solid = new Set([...graph.nodes.values()].filter(node => isSolid(node, learner, expected(node.id))).map(({ id }) => id));
  /** @type {Map<string, { expected: number, status: Status }>} */
  const found = new Map();
  for (const [id, { kind }] of graph.nodes) {
    const chance = expected(id);
    const blocked = (graph.before.get(id) ?? []).some(({ from, type }) => type === 'blocks' && !solid.has(from));
    /** @type {Status} */
    const status = blocked ? 'blocked'
      : !learner.cards.has(id) ? 'new'
        : isDue(learner.cards.get(id), now) ? 'due'
          // Calculations are practised until solid, and again when what builds on them goes wrong.
          : kind === 'calculation' && (!solid.has(id) || chance < 0.6) ? 'learning' : 'resting';
    found.set(id, { expected: chance, status });
  }
  return found;
}

/**
 * The next exercise. There always is one: with nothing left to learn or review,
 * the shakiest calculations come round again.
 * @param {Graph} graph @param {Learner} learner @param {Date} now @param {() => number} [random]
 * @returns {{ node: Node, expected: number }}
 */
export function choose(graph, learner, now, random = Math.random) {
  const standing = survey(graph, learner, now);
  const last = graph.nodes.get(learner.recent.at(-1) ?? '');
  const waiting = [...standing.values()].filter(({ status }) => status === 'learning' || status === 'due').length;
  const open = [...graph.nodes.values()].filter(({ id }) => standing.get(id)?.status !== 'blocked' && !learner.recent.includes(id));
  const ready = open.filter(({ id }) => standing.get(id)?.status !== 'resting');
  const pool = ready.length ? ready : open.filter(({ kind }) => kind === 'calculation');
  /** How many blocked exercises wait for each. @type {Map<string, number>} */
  const opens = new Map();
  for (const { from, to, type } of graph.edges) if (type === 'blocks' && standing.get(to)?.status === 'blocked') opens.set(from, (opens.get(from) ?? 0) + 1);
  /** @type {{ node: Node, expected: number } | undefined} */
  let best;
  let highest = -Infinity;
  for (const node of pool.length ? pool : graph.nodes.values()) {
    const { expected, status } = /** @type {{ expected: number, status: Status }} */ (standing.get(node.id));
    if (status === 'blocked') continue;
    const fit = Math.exp(-(((expected - TARGET) / SPREAD) ** 2));
    const waitingFor = opens.get(node.id) ?? 0;
    const value = fit
      + 0.3 * waitingFor / (waitingFor + 2)
      + (status === 'due' ? 0.5 : status === 'learning' ? 0.3 : 0)
      - (status === 'new' && waiting >= JUGGLE ? 0.5 : 0)
      - (node.kind === last?.kind ? 0.25 : 0)
      + 0.2 * random();
    if (value > highest) { highest = value; best = { node, expected }; }
  }
  if (!best) throw new Error('No exercise is open');
  return best;
}
