// The exercises as a graph. A node is one exercise, a card or a generator. An
// edge leads from what comes first to what builds on it:
//
// - `blocks`: the second exercise makes no sense without the first, so it stays
//   out of the queue until the first is solid.
// - `supports`: the first helps with the second, so how well it is known
//   changes how hard the second is expected to be. It holds nothing back.
//
// learner.mjs reads the graph to find what a learner is ready for.
import { cards } from './cards.mjs';
import { generators } from './generators.mjs';

/** @typedef {'blocks' | 'supports'} EdgeType */
/** @typedef {{ from: string, to: string, type: EdgeType }} Edge */
/** @typedef {{ id: string, difficulty: number, kind: 'card', card: import('./cards.mjs').Card } | { id: string, difficulty: number, kind: 'calculation', generator: import('./generators.mjs').Generator }} Node */
/** @typedef {{ nodes: Map<string, Node>, edges: Edge[], before: Map<string, Edge[]> }} Graph */

/** Each exercise with those that block it. @type {Record<string, string[]>} */
const BLOCKED_BY = {
  // Protection goals
  'goal.cia': ['goal.confidentiality', 'goal.availability'],
  'goal.authenticity': ['goal.integrity'],
  'goal.non-repudiation': ['goal.authenticity'],
  'goal.implications': ['goal.non-repudiation', 'goal.integrity'],
  'goal.signature': ['goal.non-repudiation'],
  'goal.mac': ['goal.non-repudiation', 'crypto.symmetric'],
  'calc.availability': ['goal.availability'],

  // Cryptography
  'crypto.key-pair': ['crypto.symmetric'],
  'crypto.kerckhoffs-name': ['crypto.kerckhoffs', 'crypto.brute-force'],
  'crypto.necessary': ['crypto.brute-force', 'crypto.key-space'],
  'crypto.level': ['crypto.brute-force', 'calc.key-count'],
  'crypto.level-today': ['crypto.level'],
  'calc.key-longer': ['crypto.brute-force', 'calc.key-count'],
  'calc.security-level': ['crypto.level', 'calc.key-count'],

  // Modular arithmetic
  'calc.reduce': ['mod.definition'],
  'mod.range': ['mod.definition'],
  'mod.congruence': ['calc.reduce'],
  'mod.class': ['calc.reduce'],
  'mod.classes': ['mod.range', 'mod.class'],
  'mod.exponent': ['calc.power', 'calc.reduce-first'],
  'mod.zero-divisor': ['calc.multiply', 'mod.congruence'],
  'mod.group': ['inv.condition', 'mod.class'],
  'calc.reduce-large': ['calc.reduce'],
  'calc.negative': ['calc.reduce'],
  'calc.add': ['mod.definition'],
  'calc.subtract': ['calc.negative'],
  'calc.multiply': ['calc.reduce'],
  'calc.congruent': ['calc.reduce'],
  'calc.reduce-first': ['calc.multiply', 'calc.reduce'],
  'calc.near-modulus': ['calc.negative', 'calc.reduce-first'],
  'calc.power': ['calc.multiply'],
  'calc.power-of-one': ['calc.power', 'calc.reduce-first', 'calc.negative'],
  'calc.power-cycle': ['calc.power', 'calc.power-of-one'],

  // Greatest common divisors and inverses
  'gcd.coprime': ['calc.gcd'],
  'gcd.rule': ['calc.gcd', 'calc.reduce'],
  'gcd.end': ['gcd.rule'],
  'gcd.extended': ['gcd.rule'],
  'calc.gcd-step': ['gcd.rule'],
  'calc.gcd-euclid': ['calc.gcd-step', 'gcd.end'],
  'inv.definition': ['calc.multiply'],
  'inv.condition': ['inv.definition', 'calc.gcd'],
  'inv.prime': ['inv.condition'],
  'inv.extended': ['gcd.extended', 'inv.definition'],
  'calc.inverse-read': ['inv.definition'],
  'calc.inverse': ['inv.definition'],
  'calc.inverse-exists': ['inv.condition'],
  'calc.inverse-extended': ['calc.inverse-read', 'calc.negative'],
  'calc.divide': ['calc.inverse'],
  'calc.solve': ['calc.inverse'],

  // Classical ciphers
  'caesar.rule': ['calc.letter', 'mod.definition'],
  'caesar.keys': ['calc.caesar-encrypt', 'crypto.brute-force'],
  'calc.caesar-encrypt': ['calc.letter'],
  'calc.caesar-decrypt': ['calc.caesar-encrypt'],
  'calc.caesar-key': ['calc.caesar-encrypt'],
  'calc.caesar-frequency': ['calc.caesar-key', 'mono.common'],
  'mono.definition': ['calc.caesar-encrypt'],
  'mono.keys': ['caesar.keys', 'mono.definition'],
  'mono.frequency': ['mono.common', 'mono.keys'],
  'affine.rule': ['caesar.rule', 'calc.multiply'],
  'affine.caesar': ['affine.rule'],
  'affine.condition': ['affine.rule', 'inv.condition'],
  'affine.keys': ['affine.condition'],
  'affine.inverse': ['affine.rule', 'inv.definition'],
  'calc.affine-encrypt': ['affine.rule'],
  'calc.affine-letter': ['calc.affine-encrypt', 'calc.letter'],
  'calc.affine-key-valid': ['affine.condition'],
  'calc.affine-decrypt': ['affine.inverse', 'calc.affine-encrypt'],
  'calc.affine-find-b': ['affine.rule', 'calc.letter'],
  'calc.affine-find-a': ['calc.affine-encrypt'],
  'calc.affine-break': ['calc.affine-find-a', 'calc.solve'],
};

/** Each exercise with those that support it. @type {Record<string, string[]>} */
const SUPPORTED_BY = {
  'goal.cia': ['goal.integrity'],
  'goal.mac': ['goal.signature', 'goal.implications'],
  'goal.signature': ['crypto.key-pair'],
  'goal.pseudonymity': ['goal.confidentiality'],
  'goal.authentication': ['goal.authenticity'],
  'crypto.active': ['crypto.passive'],
  'crypto.kerckhoffs': ['crypto.symmetric'],
  'crypto.correctness': ['crypto.symmetric'],
  'crypto.absolute': ['crypto.brute-force'],
  'crypto.necessary': ['mono.frequency'],
  'crypto.key-space': ['calc.key-count'],
  'crypto.level': ['calc.key-longer'],

  'calc.add': ['calc.reduce'],
  'mod.congruence': ['calc.congruent'],
  'calc.reduce-large': ['calc.multiply'],
  'calc.negative': ['mod.range', 'calc.congruent'],
  'calc.subtract': ['calc.add'],
  'calc.multiply': ['calc.add'],
  'calc.reduce-first': ['mod.congruence'],
  'calc.power': ['calc.reduce-large'],
  'calc.power-cycle': ['mod.exponent'],
  'mod.group': ['mod.zero-divisor', 'mod.classes'],

  'calc.gcd-step': ['calc.reduce-large'],
  'inv.condition': ['gcd.coprime'],
  'inv.extended': ['calc.inverse-read'],
  'calc.inverse': ['calc.inverse-read'],
  'calc.inverse-exists': ['gcd.coprime'],
  'calc.inverse-extended': ['inv.extended'],
  'calc.solve': ['calc.divide'],
  'calc.divide': ['calc.reduce-first'],

  'caesar.rule': ['calc.caesar-encrypt', 'calc.add'],
  'calc.caesar-encrypt': ['calc.add'],
  'calc.caesar-decrypt': ['calc.subtract'],
  'calc.caesar-key': ['calc.caesar-decrypt'],
  'calc.caesar-frequency': ['mono.frequency'],
  'calc.affine-encrypt': ['calc.reduce-large'],
  'affine.condition': ['calc.inverse-exists'],
  'calc.affine-decrypt': ['calc.divide', 'calc.subtract'],
  'calc.affine-find-a': ['calc.affine-find-b', 'calc.caesar-key'],
  'calc.affine-break': ['calc.affine-decrypt'],
};

/**
 * Builds a graph, its nodes ordered so that each comes after what leads to it.
 * Throws on an unknown exercise, an edge given twice, or a circle.
 * @param {Node[]} nodes @param {Edge[]} edges @returns {Graph}
 */
export function graphOf(nodes, edges) {
  const known = new Map(nodes.map(node => [node.id, node]));
  if (known.size !== nodes.length) throw new Error('Two exercises share an id');
  /** @type {Map<string, Edge[]>} */
  const before = new Map(nodes.map(({ id }) => [id, []]));
  for (const edge of edges) {
    const list = before.get(edge.to);
    if (!known.has(edge.from) || !list) throw new Error(`Unknown exercise in ${edge.from} → ${edge.to}`);
    if (list.some(({ from }) => from === edge.from)) throw new Error(`Two edges for ${edge.from} → ${edge.to}`);
    list.push(edge);
  }
  /** @type {Map<string, Node>} */
  const ordered = new Map();
  const open = new Set();
  const visit = (/** @type {string} */ id) => {
    if (ordered.has(id)) return;
    if (open.has(id)) throw new Error(`The exercises go round in a circle at ${id}`);
    open.add(id);
    for (const { from } of before.get(id) ?? []) visit(from);
    ordered.set(id, /** @type {Node} */ (known.get(id)));
  };
  for (const { id } of nodes) visit(id);
  return { nodes: ordered, edges, before };
}

const edgesOf = (/** @type {Record<string, string[]>} */ table, /** @type {EdgeType} */ type) =>
  Object.entries(table).flatMap(([to, list]) => list.map(from => ({ from, to, type })));

export const graph = graphOf([
  ...cards.map(card => /** @type {Node} */ ({ id: card.id, difficulty: card.difficulty, kind: 'card', card })),
  ...generators.map(generator => /** @type {Node} */ ({ id: generator.id, difficulty: generator.difficulty, kind: 'calculation', generator })),
], [...edgesOf(BLOCKED_BY, 'blocks'), ...edgesOf(SUPPORTED_BY, 'supports')]);
