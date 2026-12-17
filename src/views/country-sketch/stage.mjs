// The drawing surface: an SVG that pans and zooms. The editor and the end
// screen take turns drawing on it, each in coordinates of its own.
import { select, zoom, zoomIdentity } from 'd3';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * @typedef {ReturnType<typeof createStage>} Stage
 */

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @param {HTMLElement} element @param {{ filter: (event: any) => boolean, onZoom: () => void }} options */
export function createStage(element, { filter, onZoom }) {
  const svg = select(element).append('svg').attr('aria-hidden', 'true');
  svg.append('defs').append('pattern').attr('id', 'hatch').attr('width', 8).attr('height', 8)
    .attr('patternUnits', 'userSpaceOnUse').attr('patternTransform', 'rotate(45)')
    .append('rect').attr('width', 3).attr('height', 8).attr('fill', '#20282755');
  const hatch = svg.select('pattern');
  const root = svg.append('g');
  const host = select(element);
  let current = zoomIdentity;

  const behaviour = /** @type {import('d3').ZoomBehavior<HTMLElement, unknown>} */ (zoom())
    .scaleExtent([0.005, 400]).filter(filter).clickDistance(4)
    .on('zoom', event => {
      current = event.transform;
      root.attr('transform', current.toString());
      // The pattern lies in the drawing, so undo the zoom to keep its size.
      hatch.attr('patternTransform', `scale(${1 / current.k}) rotate(45)`);
      onZoom();
    });
  host.call(behaviour).on('dblclick.zoom', null);

  const size = () => ({ width: element.clientWidth, height: element.clientHeight });
  /** @param {import('d3').ZoomTransform} next @param {boolean} animate */
  const show = (next, animate) => {
    host.interrupt();
    if (animate && !reducedMotion()) host.transition().duration(700).call(behaviour.transform, next);
    else host.call(behaviour.transform, next);
  };
  return {
    root,
    get scale() { return current.k; },
    get transform() { return current; },
    show,
    /** @param {number} clientX @param {number} clientY @returns {Point} */
    pointAt(clientX, clientY) {
      const box = element.getBoundingClientRect();
      return current.invert([clientX - box.left, clientY - box.top]);
    },
    /** Shows all the given points. @param {Point[]} points @param {{ animate?: boolean, most?: number }} [options] */
    fit(points, { animate = false, most = Infinity } = {}) {
      const { width, height } = size();
      if (!points.length || !width || !height) return;
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of points) {
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      // Leaves room at the bottom for the controls.
      const room = { width: width - Math.min(80, width * 0.2), height: height - Math.min(140, height * 0.3) };
      const k = Math.min(most, room.width / Math.max(right - left, 1e-6), room.height / Math.max(bottom - top, 1e-6));
      show(zoomIdentity.translate(width / 2, height / 2 - Math.min(25, height * 0.05)).scale(k)
        .translate(-(left + right) / 2, -(top + bottom) / 2), animate);
    },
    /** @param {number} factor */
    zoomBy(factor) { host.interrupt(); host.call(behaviour.scaleBy, factor); },
  };
}
