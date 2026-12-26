// The exercises as a graph. A node is one exercise, a card or a generator. An
// edge leads from what comes first to what builds on it:
//
// - `blocks`: the second exercise makes no sense without the first, so it stays
//   out of the queue until the first is solid.
// - `supports`: the first helps with the second, so how well it is known
//   changes how hard the second is expected to be. It holds nothing back.
//
// The cards and the edges are data: they come from the view's deck dataset
// (cards.json and graph.json). The calculations are code, in generators.mjs.
// learner.mjs reads the graph to find what a learner is ready for.
import { generators } from './generators.mjs';

/** @typedef {'blocks' | 'supports'} EdgeType */
/** @typedef {{ from: string, to: string, type: EdgeType }} Edge */
/** A cloze card with its text by language, as in the deck's cards.json. @typedef {{ id: string, difficulty: number, text: Record<string, string> }} Card */
/** Each exercise with those that block it, and with those that support it, as in the deck's graph.json. @typedef {{ blocks: Record<string, string[]>, supports: Record<string, string[]> }} Edges */
/** @typedef {{ id: string, difficulty: number, kind: 'card', card: Card } | { id: string, difficulty: number, kind: 'calculation', generator: import('./generators.mjs').Generator }} Node */
/** @typedef {{ nodes: Map<string, Node>, edges: Edge[], before: Map<string, Edge[]> }} Graph */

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

/**
 * The graph of a deck's cards and the calculations.
 * @param {Card[]} cards @param {Edges} edges @returns {Graph}
 */
export const deckGraph = (cards, edges) => graphOf([
  ...cards.map(card => /** @type {Node} */ ({ id: card.id, difficulty: card.difficulty, kind: 'card', card })),
  ...generators.map(generator => /** @type {Node} */ ({ id: generator.id, difficulty: generator.difficulty, kind: 'calculation', generator })),
], [...edgesOf(edges.blocks, 'blocks'), ...edgesOf(edges.supports, 'supports')]);
