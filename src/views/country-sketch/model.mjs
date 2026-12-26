// The sketch as data. Curves and shapes are lists of point IDs, so a border
// between two countries exists once: both shapes name the same points, and
// moving, adding or removing one changes both. Everything here is plain JSON
// and free of the page; functions change the sketch they are given.
import { pointInRing } from 'theadoc/sketch';
import {
  bezier, densify, distance, fitCurve, flatten, lengthOf, mix, nearestOnCurve, pointAt, reverse, signedArea,
} from './curve.mjs';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * @typedef {import('./curve.mjs').Bezier} Bezier
 * A drawn line, coloured as `country`. A closed one returns to its first point.
 * @typedef {{ id: number, country: string, nodes: number[], closed: boolean }} Curve
 * A finished outline. Its ring may run along curves of other countries.
 * @typedef {{ id: number, country: string, ring: number[] }} Shape
 * @typedef {{ nodes: Record<number, Point>, curves: Curve[], shapes: Shape[], next: number }} Sketch
 * A place on an existing curve where a stroke can attach: at a point, or between two.
 * @typedef {{ at: Point, distance: number, node?: number, between: [number, number] }} Hook
 */

/** @returns {Sketch} */
export const emptySketch = () => ({ nodes: {}, curves: [], shapes: [], next: 1 });

/** @param {number[]} nodes @param {boolean} closed @returns {[number, number][]} */
const edgesOf = (nodes, closed) => nodes.slice(closed ? 0 : 1).map((node, index) =>
  closed ? [node, nodes[(index + 1) % nodes.length]] : [nodes[index], node]);
/** @param {number} a @param {number} b */
const edgeKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;

/** Every curve's Bézier segments, by the two points each joins. @param {Sketch} sketch */
export function segments(sketch) {
  /** @type {Map<string, { from: number, to: number, bezier: Bezier, curve: Curve }>} */
  const found = new Map();
  for (const curve of sketch.curves) {
    const { nodes, closed } = curve;
    const at = (/** @type {number} */ index) =>
      sketch.nodes[closed ? nodes[(index + nodes.length) % nodes.length] : nodes[index]];
    edgesOf(nodes, closed).forEach(([from, to], index) => {
      found.set(edgeKey(from, to), { from, to, curve, bezier: bezier(at(index - 1), at(index), at(index + 1), at(index + 2)) });
    });
  }
  return found;
}

/** @typedef {ReturnType<typeof segments>} Segments */

/** @param {Segments} lines @param {number} from @param {number} to @returns {Bezier} */
function between(lines, from, to) {
  const line = lines.get(edgeKey(from, to));
  if (!line) throw new Error(`No curve joins ${from} and ${to}`);
  return line.from === from ? line.bezier : reverse(line.bezier);
}
/** @param {Segments} lines @param {number[]} nodes @param {boolean} closed */
export const beziers = (lines, nodes, closed) => edgesOf(nodes, closed).map(([from, to]) => between(lines, from, to));
/** A shape's outline as points. @param {Segments} lines @param {number[]} ring */
export const outline = (lines, ring) => flatten(beziers(lines, ring, true));

/** The shapes on either side of each edge. @param {Sketch} sketch */
function shapesByEdge(sketch) {
  /** @type {Map<string, Shape[]>} */
  const users = new Map();
  for (const shape of sketch.shapes) {
    for (const edge of edgesOf(shape.ring, true)) {
      const key = edgeKey(...edge);
      users.set(key, [...(users.get(key) ?? []), shape]);
    }
  }
  return users;
}

/** Curves that are not part of any shape yet. @param {Sketch} sketch @param {string} [country] */
export function drafts(sketch, country) {
  const used = shapesByEdge(sketch);
  return sketch.curves.filter(curve => (country === undefined || curve.country === country)
    && !edgesOf(curve.nodes, curve.closed).some(edge => used.has(edgeKey(...edge))));
}

/** @param {Sketch} sketch @param {number} node */
const curvesAt = (sketch, node) => sketch.curves.filter(({ nodes }) => nodes.includes(node));
/** Points where curves meet stay: removing one would tear the curves apart. @param {Sketch} sketch @param {number} node */
export const isJunction = (sketch, node) => curvesAt(sketch, node).length > 1;
/** @param {Sketch} sketch @param {number} node */
export const isFreeEnd = (sketch, node) => {
  const [curve, another] = curvesAt(sketch, node);
  return Boolean(curve) && !another && !curve.closed && (curve.nodes[0] === node || curve.nodes.at(-1) === node);
};

/**
 * Where a stroke for `country` would attach near `point`. Parts of one country
 * never touch, so its own finished shapes do not attract; its drafts do, at
 * their ends. Points attract a little more than the curve between them.
 * @param {Sketch} sketch @param {Segments} lines @param {Point} point @param {number} reach @param {string} country
 * @returns {Hook | undefined}
 */
export function findHook(sketch, lines, point, reach, country) {
  const own = new Set(drafts(sketch, country));
  for (const { nodes } of own) {
    for (const node of [nodes[0], /** @type {number} */ (nodes.at(-1))]) {
      const away = distance(point, sketch.nodes[node]);
      if (away <= reach && isFreeEnd(sketch, node)) return { at: sketch.nodes[node], distance: away, node, between: [node, node] };
    }
  }
  const users = shapesByEdge(sketch);
  /** @type {Hook | undefined} */
  let best;
  for (const [key, { from, to, bezier: line, curve }] of lines) {
    if (own.has(curve) || users.get(key)?.some(shape => shape.country === country)) continue;
    const near = nearestOnCurve(point, line);
    if (near.distance <= reach && near.distance < (best?.distance ?? Infinity)) best = { ...near, between: [from, to] };
  }
  if (!best) return;
  const [node] = best.between.map(id => ({ id, away: distance(best.at, sketch.nodes[id]) }))
    .filter(({ away }) => away <= reach * 0.45).sort((a, b) => a.away - b.away);
  return node ? { ...best, at: sketch.nodes[node.id], node: node.id } : best;
}

/** @param {Sketch} sketch @param {Point} point */
function addNode(sketch, point) {
  const id = sketch.next++;
  sketch.nodes[id] = [point[0], point[1]];
  return id;
}

/** Adds a point between two neighbours, in every curve and shape that joins them. @param {Sketch} sketch @param {[number, number]} edge @param {Point} point */
export function insertNode(sketch, [a, b], point) {
  const id = addNode(sketch, point);
  /** @param {number[]} nodes @param {boolean} closed */
  const insert = (nodes, closed) => {
    const index = edgesOf(nodes, closed).findIndex(edge => edgeKey(...edge) === edgeKey(a, b));
    if (index >= 0) nodes.splice(index + 1, 0, id);
  };
  for (const { nodes, closed } of sketch.curves) insert(nodes, closed);
  for (const { ring } of sketch.shapes) insert(ring, true);
  return id;
}

/** @param {Sketch} sketch @param {number} node */
export function canRemove(sketch, node) {
  const [curve] = curvesAt(sketch, node);
  if (!curve || isJunction(sketch, node) || curve.nodes.length <= (curve.closed ? 3 : 2)) return false;
  if (sketch.shapes.some(({ ring }) => ring.includes(node) && ring.length <= 3)) return false;
  const index = curve.nodes.indexOf(node);
  const before = curve.nodes.at(index - 1);
  const after = curve.nodes[(index + 1) % curve.nodes.length];
  if (!curve.closed && (index === 0 || index === curve.nodes.length - 1)) return true;
  // Two points can be joined only once, so the last point between them stays.
  return !segments(sketch).has(edgeKey(/** @type {number} */ (before), after));
}

/** @param {Sketch} sketch @param {number} node */
export function removeNode(sketch, node) {
  if (!canRemove(sketch, node)) return false;
  for (const curve of sketch.curves) curve.nodes = curve.nodes.filter(id => id !== node);
  for (const shape of sketch.shapes) shape.ring = shape.ring.filter(id => id !== node);
  delete sketch.nodes[node];
  return true;
}

/** Which curves lead where, without loose ends. @param {Sketch} sketch @param {Segments} lines */
function network(sketch, lines) {
  /** @type {Map<number, Set<number>>} */
  const links = new Map();
  for (const { from, to } of lines.values()) {
    links.set(from, (links.get(from) ?? new Set()).add(to));
    links.set(to, (links.get(to) ?? new Set()).add(from));
  }
  const loose = [...links.keys()].filter(node => links.get(node)?.size === 1);
  for (let node = loose.pop(); node !== undefined; node = loose.pop()) {
    for (const other of links.get(node) ?? []) {
      const rest = links.get(other);
      rest?.delete(node);
      if (rest?.size === 1) loose.push(other);
    }
    links.delete(node);
  }
  // Each point's neighbours in the order their curves leave it.
  return new Map([...links].map(([node, others]) => {
    const [x, y] = sketch.nodes[node];
    const leaving = [...others].map(other => {
      const [ax, ay] = pointAt(between(lines, node, other), 0.15);
      return { other, angle: Math.atan2(ay - y, ax - x) };
    });
    return [node, leaving.sort((a, b) => a.angle - b.angle).map(({ other }) => other)];
  }));
}

/**
 * Walks around the area beside the edge from a to b. Bounded areas come out
 * clockwise on screen, with a positive area; the outside comes out negative.
 * @param {ReturnType<typeof network>} links @param {number} a @param {number} b
 */
function walk(links, a, b) {
  const ring = [a];
  let [from, to] = [a, b];
  for (let steps = 0; steps < 100_000; steps++) {
    const around = links.get(to);
    if (!around?.includes(from)) return;
    const next = around[(around.indexOf(from) - 1 + around.length) % around.length];
    if (to === a && next === b) return ring;
    ring.push(to);
    [from, to] = [to, next];
  }
}

/** How much of an area finished shapes already cover, from 0 to 1. @param {Sketch} sketch @param {Segments} lines @param {Point[]} area */
function covered(sketch, lines, area) {
  const xs = area.map(([x]) => x);
  const ys = area.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
  const outlines = sketch.shapes.map(({ ring }) => outline(lines, ring));
  let inside = 0, taken = 0;
  for (let row = 0; row < 24; row++) {
    for (let column = 0; column < 24; column++) {
      const point = [left + (column + 0.5) * width / 24, top + (row + 0.5) * height / 24];
      if (!pointInRing(point, area)) continue;
      inside++;
      if (outlines.some(ring => pointInRing(point, ring))) taken++;
    }
  }
  return inside ? taken / inside : 1;
}

/**
 * The rings a curve can complete along the curves it is attached to, best
 * first: along the country's own drafts, then free areas, then small ones.
 * @param {Sketch} sketch @param {Curve} curve
 */
function enclosures(sketch, curve) {
  if (curve.closed) return [[...curve.nodes]];
  const lines = segments(sketch);
  const links = network(sketch, lines);
  const [a, b] = curve.nodes;
  const own = new Set(drafts(sketch, curve.country).filter(draft => draft !== curve)
    .flatMap(({ nodes, closed }) => edgesOf(nodes, closed).map(edge => edgeKey(...edge))));
  return [walk(links, a, b), walk(links, b, a)].flatMap(ring => {
    if (!ring || new Set(ring).size !== ring.length) return [];
    const points = outline(lines, ring);
    const area = signedArea(points);
    return area > 0 ? [{ ring, area, covered: covered(sketch, lines, points), own: edgesOf(ring, true).some(edge => own.has(edgeKey(...edge))) }] : [];
  }).sort((x, y) => Number(y.own) - Number(x.own)
    || (Math.abs(x.covered - y.covered) > 0.1 ? x.covered - y.covered : x.area - y.area)).map(({ ring }) => ring);
}

/** @param {Sketch} sketch @param {string} country @param {number[]} ring */
function addShape(sketch, country, ring) {
  const shape = { id: sketch.next++, country, ring };
  sketch.shapes.push(shape);
  return shape;
}

/** Joins a curve to a draft of the same country that ends where it begins or ends. @param {Sketch} sketch @param {Curve} curve @param {Set<Curve>} own */
function joinDrafts(sketch, curve, own) {
  for (const draft of own) {
    if (curve.closed || draft.closed || draft === curve) continue;
    const ends = [draft.nodes[0], draft.nodes.at(-1)];
    const last = curve.nodes.at(-1);
    if (!ends.includes(curve.nodes[0]) && !ends.includes(last)) continue;
    if (!ends.includes(last)) curve.nodes.reverse();
    const rest = draft.nodes[0] === curve.nodes.at(-1) ? draft.nodes : [...draft.nodes].reverse();
    curve.nodes.push(...rest.slice(1));
    sketch.curves.splice(sketch.curves.indexOf(draft), 1);
    if (curve.nodes[0] === curve.nodes.at(-1)) {
      curve.nodes.pop();
      curve.closed = true;
    }
  }
}

/** @param {Sketch} sketch @param {Set<Curve>} own @param {Point} point @param {number} reach */
const ownEndNear = (sketch, own, point, reach) => [...own].some(({ nodes }) =>
  [nodes[0], /** @type {number} */ (nodes.at(-1))].some(node => isFreeEnd(sketch, node) && distance(sketch.nodes[node], point) <= reach));

/**
 * The shape a stroke completed, and what it could be instead: the area on the
 * stroke's other side, if that is enclosed as well. `cut` is the shape that
 * filled both areas before and keeps the one not taken.
 * @typedef {{ shape: number, ring?: number[], cut?: number }} Choice
 */

/** The finished shape of another country that both areas were part of. @param {Sketch} sketch @param {Curve} curve @param {number[]} ring @param {number[]} other */
function filledBefore(sketch, curve, ring, other) {
  const stroke = new Set(edgesOf(curve.nodes, curve.closed).map(edge => edgeKey(...edge)));
  return sketch.shapes.find(shape => {
    if (shape.country === curve.country) return false;
    const edges = new Set(edgesOf(shape.ring, true).map(edge => edgeKey(...edge)));
    return [ring, other].every(area => edgesOf(area, true).every(edge => edges.has(edgeKey(...edge)) || stroke.has(edgeKey(...edge))));
  });
}

/**
 * Takes the other side of the stroke that completed a shape. Where that side
 * is open, the stroke becomes a border to go on from.
 * @param {Sketch} sketch @param {Choice} choice @returns {Choice | undefined} the way back, if the shape still exists
 */
export function takeOtherSide(sketch, { shape: id, ring, cut }) {
  const shape = sketch.shapes.find(candidate => candidate.id === id);
  if (!shape) return;
  if (!ring) {
    sketch.shapes.splice(sketch.shapes.indexOf(shape), 1);
    return;
  }
  const before = shape.ring;
  const neighbour = sketch.shapes.find(candidate => candidate.id === cut);
  if (neighbour) neighbour.ring = before;
  shape.ring = ring;
  return { shape: id, ring: before, cut };
}

/**
 * Adds a stroke to the sketch. Its ends attach to curves within `reach`, with
 * what overshoots cut off. It becomes a shape when it closes itself or
 * encloses an area together with the curves it is attached to; until then it
 * stays a draft, which a later stroke can continue.
 * @param {Sketch} sketch @param {string} country @param {Point[]} points
 * @param {{ reach: number, detail: number }} options how near an end attaches, and how closely the curve follows the hand
 * @returns {{ curve: Curve, shape?: Shape, choice?: Choice } | undefined}
 */
export function addStroke(sketch, country, points, { reach, detail }) {
  let path = densify(points, reach / 5);
  const length = lengthOf(path);
  if (path.length < 3 || length < reach * 1.2) return;
  const own = new Set(drafts(sketch, country));

  // Looks for the closest approach near each end, so an end may overshoot.
  const window = Math.min(reach * 2.5, length / 4);
  /** @param {boolean} end */
  const attach = end => {
    const lines = segments(sketch);
    const ordered = end ? [...path].reverse() : path;
    /** @type {{ hook: Hook, index: number } | undefined} */
    let best;
    let walked = 0;
    for (let index = 0; index < ordered.length && walked <= window; index++) {
      if (index) walked += distance(ordered[index - 1], ordered[index]);
      const hook = findHook(sketch, lines, ordered[index], reach, country);
      if (hook && hook.distance < (best?.hook.distance ?? Infinity) - 1e-9) best = { hook, index };
    }
    if (!best) return;
    const { hook, index } = best;
    const rest = ordered.slice(index + 1);
    path = end ? rest.reverse() : rest;
    return hook.node ?? insertNode(sketch, hook.between, hook.at);
  };
  const [from, to] = [path[0], path[path.length - 1]];
  // A stroke back to its own start is an outline by itself, however near a neighbour is.
  const loop = length > reach * 4 && distance(from, to) <= reach && !ownEndNear(sketch, own, from, reach);
  const start = loop ? undefined : attach(false);
  const end = loop ? undefined : attach(true);
  const closed = loop || start !== undefined && start === end
    || length > reach * 4 && !(start && end) && distance(from, to) <= reach * 1.5;

  const ends = [start && sketch.nodes[start], end && sketch.nodes[end]];
  // A closed stroke begins at its attached end, if it has one.
  const line = closed
    ? [...(ends[0] || ends[1] ? [ends[0] || ends[1]] : []), ...path]
    : [...(ends[0] ? [ends[0]] : []), ...path, ...(ends[1] ? [ends[1]] : [])];
  const kept = fitCurve(/** @type {Point[]} */ (line), detail, closed);
  const nodes = kept.map((point, index) => {
    if (index === 0 && (start || closed && end)) return /** @type {number} */ (start ?? end);
    if (index === kept.length - 1 && end && !closed) return end;
    return addNode(sketch, point);
  });
  // Two points can be joined only once, so a straight stroke gets a point between its ends.
  while (nodes.length < 3) nodes.splice(1, 0, addNode(sketch, mix(sketch.nodes[nodes[0]], sketch.nodes[nodes[nodes.length - 1]], 0.5)));
  /** @type {Curve} */
  const curve = { id: sketch.next++, country, nodes, closed };
  sketch.curves.push(curve);
  joinDrafts(sketch, curve, own);

  const [ring, other] = enclosures(sketch, curve);
  if (!ring) return { curve };
  const cut = other && filledBefore(sketch, curve, ring, other);
  if (cut) cut.ring = [...other];
  const shape = addShape(sketch, country, ring);
  return { curve, shape, ...(curve.closed ? {} : { choice: { shape: shape.id, ring: other, cut: cut?.id } }) };
}

/** Finishes a draft with a line between its ends. @param {Sketch} sketch @param {Curve} curve */
export function closeDraft(sketch, curve) {
  const [first, last] = [curve.nodes[0], /** @type {number} */ (curve.nodes.at(-1))];
  if (segments(sketch).has(edgeKey(first, last))) curve.nodes.push(addNode(sketch, mix(sketch.nodes[first], sketch.nodes[last], 0.5)));
  curve.closed = true;
  return addShape(sketch, curve.country, [...curve.nodes]);
}

/** The free area around `point` that drawn borders enclose, if any. @param {Sketch} sketch @param {Point} point */
export function findGap(sketch, point) {
  const lines = segments(sketch);
  if (sketch.shapes.some(({ ring }) => pointInRing(point, outline(lines, ring)))) return;
  const links = network(sketch, lines);
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {{ ring: number[], area: number } | undefined} */
  let best;
  for (const [node, others] of links) {
    for (const other of others) {
      if (seen.has(`${node}>${other}`)) continue;
      const ring = walk(links, node, other);
      if (!ring) continue;
      for (const [a, b] of edgesOf(ring, true)) seen.add(`${a}>${b}`);
      const points = outline(lines, ring);
      const area = signedArea(points);
      if (area > 0 && area < (best?.area ?? Infinity) && new Set(ring).size === ring.length && pointInRing(point, points)) best = { ring, area };
    }
  }
  return best?.ring;
}

/** @param {Sketch} sketch @param {string} country @param {Point} point */
export function claimGap(sketch, country, point) {
  const ring = findGap(sketch, point);
  return ring && addShape(sketch, country, ring);
}

/** Drops points no curve uses. @param {Sketch} sketch */
function dropUnused(sketch) {
  const used = new Set(sketch.curves.flatMap(({ nodes }) => nodes));
  for (const id of Object.keys(sketch.nodes)) if (!used.has(Number(id))) delete sketch.nodes[Number(id)];
}

/** @param {Sketch} sketch @param {Curve} curve */
export function deleteDraft(sketch, curve) {
  sketch.curves.splice(sketch.curves.indexOf(curve), 1);
  dropUnused(sketch);
}

/** Deletes a shape but keeps the stretches of border that other shapes use. @param {Sketch} sketch @param {Shape} shape */
export function deleteShape(sketch, shape) {
  const loose = new Set(drafts(sketch));
  sketch.shapes.splice(sketch.shapes.indexOf(shape), 1);
  const users = shapesByEdge(sketch);
  sketch.curves = sketch.curves.flatMap(curve => {
    if (loose.has(curve)) return [curve];
    const edges = edgesOf(curve.nodes, curve.closed).map(([from, to]) => ({ from, to, users: users.get(edgeKey(from, to)) }));
    const owner = (/** @type {Shape[]} */ shapes) => shapes.some(({ country }) => country === curve.country) ? curve.country : shapes[0].country;
    if (edges.every(edge => edge.users)) return [{ ...curve, country: owner(edges.flatMap(edge => edge.users ?? [])) }];
    // Start a closed curve behind an unused stretch, so that no used stretch is split.
    if (curve.closed) edges.push(...edges.splice(0, edges.findIndex(edge => !edge.users)));
    /** @type {Curve[]} */
    const runs = [];
    let running = false;
    for (const { from, to, users: shapes } of edges) {
      if (shapes && running) /** @type {Curve} */ (runs.at(-1)).nodes.push(to);
      else if (shapes) runs.push({ id: sketch.next++, country: owner(shapes), nodes: [from, to], closed: false });
      running = Boolean(shapes);
    }
    return runs;
  });
  dropUnused(sketch);
}
