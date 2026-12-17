// Curve geometry: a stroke becomes a few points, and the points a smooth curve.

/** @typedef {[number, number]} Point */
/** A cubic Bézier curve: start, two controls, end. @typedef {[Point, Point, Point, Point]} Bezier */

/** @param {Point} a @param {Point} b */
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** @param {Point} a @param {Point} b @param {number} t @returns {Point} */
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Adds points so that no step is longer than `step`. @param {Point[]} points @param {number} step */
export function densify(points, step) {
  /** @type {Point[]} */
  const dense = points.slice(0, 1);
  for (let i = 1; i < points.length; i++) {
    const count = Math.max(1, Math.ceil(distance(points[i - 1], points[i]) / step));
    for (let part = 1; part <= count; part++) dense.push(mix(points[i - 1], points[i], part / count));
  }
  return dense;
}

/** @param {Point[]} points */
export function lengthOf(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  return length;
}

/** @param {Point} point @param {Point} a @param {Point} b */
function nearestOnLine(point, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const size = dx * dx + dy * dy;
  const t = size ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / size)) : 0;
  const at = mix(a, b, t);
  return { t, at, distance: distance(point, at) };
}

/** Ramer-Douglas-Peucker: the indexes of the points that matter. @param {Point[]} points @param {number} tolerance */
function corners(points, tolerance) {
  const keep = [0, points.length - 1];
  const pending = [[0, points.length - 1]];
  while (pending.length) {
    const [from, to] = /** @type {number[]} */ (pending.pop());
    let farthest = -1;
    let most = tolerance;
    for (let i = from + 1; i < to; i++) {
      const off = nearestOnLine(points[i], points[from], points[to]).distance;
      if (off > most) { most = off; farthest = i; }
    }
    if (farthest < 0) continue;
    keep.push(farthest);
    pending.push([from, farthest], [farthest, to]);
  }
  return keep.sort((a, b) => a - b);
}

/**
 * The curve between b and c, on its way from a to d: a centripetal
 * Catmull-Rom spline, which passes through every point without loops.
 * @param {Point | undefined} a @param {Point} b @param {Point} c @param {Point | undefined} d @returns {Bezier}
 */
export function bezier(a, b, c, d) {
  const middle = Math.sqrt(distance(b, c));
  /** @param {Point | undefined} outer @param {Point} near @param {Point} far @returns {Point} */
  const control = (outer, near, far) => {
    const side = outer ? Math.sqrt(distance(outer, near)) : 0;
    if (!outer || !side || !middle) return mix(near, far, 1 / 3);
    const weight = 2 * side * side + 3 * side * middle + middle * middle;
    const at = (/** @type {0 | 1} */ axis) =>
      (side * side * far[axis] - middle * middle * outer[axis] + weight * near[axis]) / (3 * side * (side + middle));
    return [at(0), at(1)];
  };
  return [b, control(a, b, c), control(d, c, b), c];
}

/** @param {Bezier} curve @param {number} t @returns {Point} */
export function pointAt([a, b, c, d], t) {
  const s = 1 - t;
  const at = (/** @type {0 | 1} */ axis) =>
    s * s * s * a[axis] + 3 * s * s * t * b[axis] + 3 * s * t * t * c[axis] + t * t * t * d[axis];
  return [at(0), at(1)];
}

/** @param {Bezier} curve @returns {Bezier} */
export const reverse = ([a, b, c, d]) => [d, c, b, a];

const STEPS = 12;
/** @param {Point} point @param {Bezier} curve */
export function nearestOnCurve(point, curve) {
  let best = { at: curve[0], distance: distance(point, curve[0]) };
  let from = curve[0];
  for (let step = 1; step <= STEPS; step++) {
    const to = pointAt(curve, step / STEPS);
    const near = nearestOnLine(point, from, to);
    if (near.distance < best.distance) best = { at: pointAt(curve, (step - 1 + near.t) / STEPS), distance: near.distance };
    from = to;
  }
  return best;
}

/**
 * Picks the points of a stroke whose smooth curve stays within `tolerance` of
 * it. A closed stroke ends where it starts, and the end is not repeated.
 * @param {Point[]} stroke @param {number} tolerance @param {boolean} closed
 */
export function fitCurve(stroke, tolerance, closed) {
  const points = closed ? [...stroke, stroke[0]] : stroke;
  const kept = corners(points, tolerance);
  // Straight stretches between corners bulge, so add points where the curve strays.
  for (let changed = true; changed;) {
    changed = false;
    const ring = closed ? kept.slice(0, -1) : kept;
    const at = (/** @type {number} */ index) => points[closed ? ring[(index + ring.length) % ring.length] : ring[index]];
    /** @type {number[]} */
    const added = [];
    for (let i = 0; i + 1 < kept.length; i++) {
      const curve = bezier(at(i - 1), at(i), at(i + 1), at(i + 2));
      let farthest = -1;
      let most = tolerance;
      for (let index = kept[i] + 1; index < kept[i + 1]; index++) {
        const off = nearestOnCurve(points[index], curve).distance;
        if (off > most) { most = off; farthest = index; }
      }
      if (farthest >= 0) added.push(farthest);
    }
    if (added.length) {
      kept.push(...added);
      kept.sort((a, b) => a - b);
      changed = true;
    }
  }
  return (closed ? kept.slice(0, -1) : kept).map(index => points[index]);
}

/** A closed or open run of curves as points, without repeating the first. @param {Bezier[]} curves @param {number} [steps] */
export const flatten = (curves, steps = 6) => curves.flatMap(curve =>
  Array.from({ length: steps }, (_, step) => pointAt(curve, step / steps)));

const round = (/** @type {number} */ value) => Math.round(value * 100) / 100;
/** SVG path data. @param {Bezier[]} curves @param {boolean} closed */
export function pathOf(curves, closed) {
  if (!curves.length) return '';
  const parts = curves.map(([, b, c, d]) => `C${[...b, ...c, ...d].map(round).join(' ')}`);
  return `M${curves[0][0].map(round).join(' ')}${parts.join('')}${closed ? 'Z' : ''}`;
}

/** Twice the signed area; positive when clockwise on screen, where y points down. @param {Point[]} ring */
function cross(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum;
}
/** @param {Point[]} ring */
export const signedArea = ring => cross(ring) / 2;

/**
 * The part of a ring to the right of a line, as seen when looking along it:
 * west of one that runs south. The ring follows the line where it is cut.
 * @param {Point[]} ring @param {[Point, Point]} line
 */
export function cutRing(ring, [[ax, ay], [bx, by]]) {
  const side = (/** @type {Point} */ [x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  return ring.flatMap((point, index) => {
    const next = ring[(index + 1) % ring.length];
    const [here, there] = [side(point), side(next)];
    return [...(here >= 0 ? [point] : []), ...(here * there < 0 ? [mix(point, next, here / (here - there))] : [])];
  });
}

/** @param {Point[]} ring @returns {Point} */
export function centroid(ring) {
  // Relative to the first point, which keeps tiny shapes far from the origin exact.
  const [ox, oy] = ring[0];
  let x = 0, y = 0, sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay, bx, by] = [ring[j][0] - ox, ring[j][1] - oy, ring[i][0] - ox, ring[i][1] - oy];
    const part = ax * by - bx * ay;
    x += (ax + bx) * part; y += (ay + by) * part; sum += part;
  }
  return sum ? [ox + x / (3 * sum), oy + y / (3 * sum)] : [ox, oy];
}
