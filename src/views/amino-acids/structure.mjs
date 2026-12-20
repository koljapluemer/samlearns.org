// Structural formulas: builds a molecule from a layout in data.mjs, and draws
// it as SVG. Coordinates are computed, not transformed, so a formula can be
// turned and mirrored while its labels stay upright.

/**
 * @typedef {import('./data.mjs').Layout} Layout
 * @typedef {{ element: string, x: number, y: number, ring: boolean }} Atom
 * @typedef {{ a: number, b: number, order: number, ring?: number }} Bond `ring`: index into `rings`
 * @typedef {{ atoms: Atom[], bonds: Bond[], rings: number[][] }} Molecule
 */

const VALENCE = /** @type {Record<string, number>} */ ({ C: 4, N: 3, O: 2, S: 2 });
const rad = (/** @type {number} */ degrees) => degrees * Math.PI / 180;

/** Atoms one bond length (1) apart, y pointing up. @param {Layout} layout @returns {Molecule} */
export function build(layout) {
  /** @type {Molecule} */
  const molecule = { atoms: [], bonds: [], rings: [] };
  const { atoms, bonds, rings } = molecule;
  for (const step of layout) {
    if (Array.isArray(step)) {
      const [element, parent, angle, order = 1] = step;
      const from = atoms[parent] ?? { x: -Math.cos(rad(angle)), y: -Math.sin(rad(angle)) };
      atoms.push({ element, x: from.x + Math.cos(rad(angle)), y: from.y + Math.sin(rad(angle)), ring: false });
      if (parent >= 0) bonds.push({ a: parent, b: atoms.length - 1, order });
      continue;
    }
    const n = step.ring;
    const radius = 1 / (2 * Math.sin(Math.PI / n));
    /** @type {number[]} */
    let corners;
    let centre;
    let turn;      // +1 counter-clockwise, -1 clockwise
    let start;     // angle from the centre to corner 0
    if ('at' in step) {
      const first = atoms[step.at];
      centre = { x: first.x + radius * Math.cos(rad(step.toward)), y: first.y + radius * Math.sin(rad(step.toward)) };
      start = rad(step.toward) + Math.PI;
      turn = 1;
      corners = [step.at];
    } else {
      const [p, q] = step.edge.map(index => atoms[index]);
      const away = atoms[step.awayFrom];
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      // The centre lies off the bond's midpoint, on the side away from the third atom.
      let normal = { x: -(q.y - p.y), y: q.x - p.x };
      if (normal.x * (away.x - mid.x) + normal.y * (away.y - mid.y) > 0) normal = { x: -normal.x, y: -normal.y };
      const apothem = radius * Math.cos(Math.PI / n);
      centre = { x: mid.x + normal.x * apothem, y: mid.y + normal.y * apothem };
      start = Math.atan2(p.y - centre.y, p.x - centre.x);
      const next = Math.atan2(q.y - centre.y, q.x - centre.x);
      turn = Math.sin(next - start) > 0 ? 1 : -1;
      corners = [...step.edge];
    }
    const made = corners.length;
    for (const element of step.elements) {
      const angle = start + turn * corners.length * 2 * Math.PI / n;
      atoms.push({ element, x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle), ring: true });
      corners.push(atoms.length - 1);
    }
    if (corners.length !== n) throw new Error(`A ring of ${n} got ${corners.length} corners`);
    for (const corner of corners) atoms[corner].ring = true;
    rings.push(corners);
    for (let k = 0; k < n; k++) {
      const [a, b] = [corners[k], corners[(k + 1) % n]];
      const order = step.double?.includes(k) ? 2 : 1;
      const existing = bonds.find(bond => (bond.a === a && bond.b === b) || (bond.a === b && bond.b === a));
      // A fused ring shares its first bond with the ring it grows from.
      if (existing) { if (made === 2 && k === 0) continue; throw new Error('A ring bond exists already'); }
      bonds.push({ a, b, order, ring: rings.length - 1 });
    }
  }
  return molecule;
}

/** Hydrogens on each atom, from its element's valence. @param {Molecule} molecule */
export function hydrogens({ atoms, bonds }) {
  const used = atoms.map(() => 0);
  for (const { a, b, order } of bonds) { used[a] += order; used[b] += order; }
  return atoms.map(({ element }, index) => {
    const free = VALENCE[element] - used[index];
    if (!(free >= 0)) throw new Error(`${element} has ${used[index]} bonds`);
    return free;
  });
}

/** The molecular formula in Hill order, such as `C6H13NO2`. @param {Molecule} molecule */
export function formula(molecule) {
  /** @type {Record<string, number>} */
  const counts = { H: hydrogens(molecule).reduce((sum, count) => sum + count, 0) };
  for (const { element } of molecule.atoms) counts[element] = (counts[element] ?? 0) + 1;
  const order = ['C', 'H', ...Object.keys(counts).filter(element => element !== 'C' && element !== 'H').sort()];
  return order.filter(element => counts[element]).map(element => element + (counts[element] > 1 ? counts[element] : '')).join('');
}

const SUBSCRIPT = ['', '', '₂', '₃', '₄'];
const UNIT = 30;           // pixels per bond
const FONT = 15;
const GAP = 0.3;           // how far a bond stops before a label, in bonds
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];   // east, west, south, north on screen

/**
 * Draws a molecule as an SVG string.
 * - `explicit` writes every chain carbon with its hydrogens (CH₃, CH₂), as in a
 *   Fischer-style structural formula; otherwise carbons are corners, as in a
 *   skeletal formula. Ring carbons are corners either way.
 * - `rotation` (degrees) and `mirror` turn and flip the drawing; labels stay upright.
 * - `sideChain` draws only the side chain, hanging from a dot for the α carbon.
 * @param {Molecule} molecule
 * @param {{ explicit?: boolean, rotation?: number, mirror?: boolean, sideChain?: boolean, label?: string }} [options]
 */
export function draw(molecule, { explicit = false, rotation = 0, mirror = false, sideChain = false, label = '' } = {}) {
  const counts = hydrogens(molecule);
  if (sideChain && molecule.atoms.length === 5) {
    // Glycine's side chain is a hydrogen, drawn where the others have their first carbon.
    const angle = rad(explicit ? 270 : 150);
    const { x, y } = molecule.atoms[0];
    const hydrogen = { element: 'H', x: x + Math.cos(angle), y: y + Math.sin(angle), ring: false };
    molecule = { ...molecule, atoms: [...molecule.atoms, hydrogen], bonds: [...molecule.bonds, { a: 0, b: 5, order: 1 }] };
    counts.push(0);
  }
  // The backbone is atoms 0 to 4; a ring through the nitrogen (proline) keeps it.
  const kept = molecule.atoms.map((atom, index) => !sideChain || index === 0 || index >= 5
    || (index === 4 && molecule.bonds.some(bond => bond.ring !== undefined && (bond.a === 4 || bond.b === 4))));
  const [cos, sin] = [Math.cos(rad(rotation)), Math.sin(rad(rotation))];
  // Screen coordinates: mirrored, turned, and with y pointing down.
  const points = molecule.atoms.map(({ x, y }) => {
    const mx = mirror ? -x : x;
    return { x: (mx * cos - y * sin) * UNIT, y: -(mx * sin + y * cos) * UNIT };
  });
  const neighbours = molecule.atoms.map((_, index) => molecule.bonds
    .filter(bond => (bond.a === index || bond.b === index) && kept[bond.a] && kept[bond.b])
    .map(bond => (bond.a === index ? bond.b : bond.a)));

  // What is written at each atom: nothing for a corner carbon.
  const labels = molecule.atoms.map((atom, index) => {
    if (!kept[index]) return null;
    if (sideChain && index === 0) return null;
    if (atom.element === 'C' && (atom.ring || !explicit)) return null;
    return { text: atom.element, h: counts[index] };
  });

  let out = '';
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const reach = (/** @type {number} */ x, /** @type {number} */ y, pad = 0) => {
    minX = Math.min(minX, x - pad); maxX = Math.max(maxX, x + pad);
    minY = Math.min(minY, y - pad); maxY = Math.max(maxY, y + pad);
  };
  const line = (/** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ x2, /** @type {number} */ y2) => {
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  };

  for (const bond of molecule.bonds) {
    if (!kept[bond.a] || !kept[bond.b]) continue;
    const [p, q] = [points[bond.a], points[bond.b]];
    const [dx, dy] = [(q.x - p.x) / UNIT, (q.y - p.y) / UNIT];
    const from = labels[bond.a] ? GAP : 0;
    const to = labels[bond.b] ? GAP : 0;
    const [x1, y1, x2, y2] = [p.x + dx * from * UNIT, p.y + dy * from * UNIT, q.x - dx * to * UNIT, q.y - dy * to * UNIT];
    if (bond.order === 1) { line(x1, y1, x2, y2); continue; }
    const [nx, ny] = [-dy * UNIT * 0.14, dx * UNIT * 0.14];
    if (bond.ring === undefined) {
      line(x1 + nx / 2, y1 + ny / 2, x2 + nx / 2, y2 + ny / 2);
      line(x1 - nx / 2, y1 - ny / 2, x2 - nx / 2, y2 - ny / 2);
      continue;
    }
    // In a ring, the second line runs inside it, a little shorter.
    const corners = molecule.rings[bond.ring].map(index => points[index]);
    const centre = { x: corners.reduce((sum, c) => sum + c.x, 0) / corners.length, y: corners.reduce((sum, c) => sum + c.y, 0) / corners.length };
    const inward = nx * (centre.x - p.x) + ny * (centre.y - p.y) > 0 ? 1 : -1;
    line(x1, y1, x2, y2);
    const trim = (/** @type {number} */ end) => (end ? 0 : 0.14) * UNIT;
    line(x1 + inward * nx + dx * trim(from), y1 + inward * ny + dy * trim(from), x2 + inward * nx - dx * trim(to), y2 + inward * ny - dy * trim(to));
  }

  let text = '';
  labels.forEach((item, index) => {
    const { x, y } = points[index];
    reach(x, y, 3);
    if (!item) return;
    reach(x, y, FONT * 0.7);
    text += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${item.text}</text>`;
    if (!item.h) return;
    // The hydrogens go on the side with the most room between the bonds.
    const directions = neighbours[index].map(other => {
      const length = Math.hypot(points[other].x - x, points[other].y - y);
      return [(points[other].x - x) / length, (points[other].y - y) / length];
    });
    const room = SIDES.map(([sx, sy]) => Math.min(...directions.map(([bx, by]) => 1 - (sx * bx + sy * by)), 2));
    const side = room.indexOf(Math.max(...room));
    const [sx, sy] = SIDES[side];
    const hydrogen = `H${SUBSCRIPT[item.h]}`;
    const wide = item.h > 1 ? 1.1 : 0.72;
    if (sy === 0) {
      const hx = x + sx * FONT * (0.36 + wide / 2);
      text += `<text x="${hx.toFixed(1)}" y="${y.toFixed(1)}">${hydrogen}</text>`;
      reach(hx, y, FONT * wide / 2 + 2);
    } else {
      const hy = y + sy * FONT * 0.95;
      text += `<text x="${(x + (item.h > 1 ? FONT * 0.18 : 0)).toFixed(1)}" y="${hy.toFixed(1)}">${hydrogen}</text>`;
      reach(x, hy, FONT * 0.7);
    }
  });
  if (sideChain) {
    const { x, y } = points[0];
    text += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5"/>`;
  }
  const pad = 6;
  const box = [minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad].map(value => value.toFixed(1));
  return `<svg class="structure" xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}" role="img" aria-label="${label}">`
    + `<g class="bonds">${out}</g><g class="atoms">${text}</g></svg>`;
}
