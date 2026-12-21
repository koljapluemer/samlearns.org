// The end screen: the sketch, fitted to the map, morphs into it. One country
// at a time can be laid over its real outline to compare the shape alone.
import { easeCubicInOut, geoAzimuthalEqualArea, timer } from 'd3';
import { centroid, distance, mix, signedArea } from './curve.mjs';
import { matchSketch, pairOutlines, place, rate, remarks } from './compare.mjs';
import { reducedMotion } from './stage.mjs';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * @typedef {import('./compare.mjs').Country} Country
 * `from` and `own` are the drawn outline fitted with the whole sketch and by
 * itself, `to` the real one, all with the same number of points.
 * @typedef {{ country: Country, from: Point[], own: Point[], to: Point[] }} Morph
 * @typedef {{ country: Country, result: import('./compare.mjs').Result, remark: string }} Rated
 */

const MORPH_MS = 2600;
const FOCUS_MS = 700;
const pathThrough = (/** @type {Point[]} */ points) =>
  `M${points.map(([x, y]) => `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`).join('L')}Z`;

/** Without the first point repeated at the end. @param {Point[]} ring */
const openRing = ring => String(ring[0]) === String(ring.at(-1)) ? ring.slice(0, -1) : ring;

/** @param {import('./stage.mjs').Stage} stage @param {{ blend: HTMLInputElement }} ui */
export function createResult(stage, { blend }) {
  const root = stage.root.append('g').attr('display', 'none');
  const [missingLayer, morphLayer, realLayer, drawnLayer, nameLayer] = Array.from({ length: 5 }, () => root.append('g'));
  /** @type {Morph[]} */
  let morphs = [];
  /** @type {string | undefined} */
  let focus;
  // 0 shows the sketch, 1 the real map; `lone` is how far the focused country has moved onto its outline.
  let t = 0;
  let lone = 0;
  /** @type {ReturnType<typeof timer> | undefined} */
  let running;

  /** @param {number} duration @param {(share: number) => void} frame */
  function animate(duration, frame) {
    running?.stop();
    if (reducedMotion()) { frame(1); return; }
    running = timer(elapsed => {
      const share = Math.min(1, elapsed / duration);
      frame(easeCubicInOut(share));
      if (share === 1) running?.stop();
    });
  }

  function draw() {
    blend.value = String(t);
    missingLayer.attr('opacity', focus ? 0 : t);
    morphLayer.selectAll('path').data(morphs).join('path').attr('class', 'morphing')
      .attr('data-country', ({ country }) => country.code)
      .attr('fill', ({ country }) => country.color).attr('stroke', ({ country }) => country.color)
      .attr('opacity', ({ country }) => !focus || focus === country.code ? 1 : 0.12)
      .attr('d', ({ country, from, own, to }) => pathThrough(from.map((point, index) =>
        mix(focus === country.code ? mix(point, own[index], lone) : point, to[index], t))));
    const focused = morphs.filter(({ country }) => country.code === focus);
    drawnLayer.selectAll('path').data(focused).join('path').attr('class', 'drawn-at')
      .attr('stroke', ({ country }) => country.color).attr('opacity', lone).attr('d', ({ from }) => pathThrough(from));
    realLayer.selectAll('path').data(focused.slice(0, 1).flatMap(({ country }) => country.parts)).join('path')
      .attr('class', 'real').attr('d', ({ ring }) => pathThrough(ring));
  }

  function layoutNames() {
    const labels = morphs.filter(({ country }, index) => morphs.findIndex(morph => morph.country === country) === index)
      .map(({ country }) => ({ country, at: centroid(country.parts[0].ring), width: Math.sqrt(Math.abs(signedArea(country.parts[0].ring))) }));
    nameLayer.selectAll('text').data(labels).join('text').attr('class', 'name').text(({ country }) => country.name)
      .attr('transform', ({ at }) => `translate(${at}) scale(${1 / stage.scale})`)
      .attr('opacity', ({ width }) => !focus && t > 0.95 && width * stage.scale > 60 ? 1 : 0);
  }

  const update = () => { draw(); layoutNames(); };

  function play() {
    running?.stop();
    t = 0;
    update();
    animate(MORPH_MS, share => { t = share; update(); });
  }

  return {
    play,
    /** Keeps names the same size while the stage zooms. */
    zoomed: layoutNames,
    /** @param {number} value */
    scrub(value) { running?.stop(); if (focus) lone = 1; t = value; update(); },
    fit(animated = false) {
      const visible = morphs.filter(({ country }) => !focus || country.code === focus);
      // Where a country was placed shows only if it is near: from far off, its outline would be a dot.
      const near = (/** @type {Morph} */ { from, to }) =>
        !focus || distance(centroid(from), centroid(to)) < 3 * Math.sqrt(Math.abs(signedArea(to)));
      // All parts of a country, so that one left out is in view as well.
      stage.fit(visible.flatMap(morph => [...(near(morph) ? morph.from : []), ...(focus ? morph.own : []), ...morph.country.parts.flatMap(({ ring }) => ring)]), { animate: animated });
    },
    /** Shows one country alone, or all again. @param {string | undefined} code */
    focusOn(code) {
      focus = code;
      t = 0;
      lone = 0;
      update();
      this.fit(true);
      if (code) animate(FOCUS_MS, share => { lone = share; update(); });
      else running?.stop();
    },
    /**
     * @param {{ country: Country, rings: Point[][] }[]} sketch @param {Country[]} countries @param {Point} center of the map's projection
     * @returns {Rated[]} best match first
     */
    show(sketch, countries, center) {
      const projection = geoAzimuthalEqualArea().rotate([-center[0], -center[1]]).scale(6371).translate([0, 0]);
      const { fit, drawn } = matchSketch(sketch, projection);
      const alone = drawn.length === 1;
      /** A place and the ground direction there. North is not up everywhere on this projection. @param {Point} point */
      const ground = ([x, y]) => /** @type {Point} */ (projection.invert?.([x, y]) ?? [0, 0]);
      const rated = drawn.map(entry => ({ entry, result: rate(entry, fit, alone) }));
      morphs = rated.flatMap(({ entry, result: { own } }) => entry.matches.map(({ ring, part }) => {
        const [points, to] = pairOutlines(ring, openRing(entry.country.parts[part].ring));
        return { country: entry.country, from: points.map(point => place(fit, point)), own: points.map(point => place(own, point)), to };
      }));
      // Undrawn parts of a drawn country count as missing, too. Of a country with a limit, all lies below, for the rest beyond it.
      const matched = new Map(drawn.map(({ country, matches }) => [country.code, matches.map(({ part }) => part)]));
      const missing = countries.flatMap(({ code, limit, parts }) =>
        parts.filter((_, index) => limit || !matched.get(code)?.includes(index)).map(({ ring }) => ({ code, ring })));
      missingLayer.selectAll('path').data(missing).join('path')
        .attr('class', 'missing').attr('data-country', ({ code }) => code).attr('d', ({ ring }) => pathThrough(ring));
      root.attr('display', null);
      focus = undefined;
      t = 0;
      lone = 0;
      update();
      this.fit();
      return rated.map(({ entry, result }) => {
        const at = centroid(entry.country.parts[0].ring);
        const [lon, lat] = ground(at);
        const moved = ground([at[0] + result.offset[0], at[1] + result.offset[1]]);
        const east = ((moved[0] - lon + 540) % 360) - 180;
        const direction = /** @type {Point} */ ([east * Math.cos(lat * Math.PI / 180), lat - moved[1]]);
        const radius = Math.sqrt(Math.abs(signedArea(entry.country.parts[0].ring)) / Math.PI);
        return { country: entry.country, result, remark: remarks(result, { alone, radius, direction }) };
      }).sort((a, b) => b.result.match - a.result.match);
    },
    hide() {
      running?.stop();
      morphs = [];
      root.attr('display', 'none');
    },
  };
}
