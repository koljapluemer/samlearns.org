// The camera of an orthographic globe that fills an element: d3's zoom
// behaviour turns and zooms it, about the pointer or pinch centre, and flights
// carry it along a great circle. The view draws; the camera says when.

import { easeCubicInOut, geoDistance, geoInterpolate, pointers, select, timer, zoom, zoomIdentity } from 'd3';

/**
 * @typedef {{ lon: number, lat: number, k: number }} GlobeView
 *   The centre of the view and the zoom, 1 showing the whole globe.
 * @typedef {[number, number]} LonLat
 */

/** Drags stop short of the poles, where turning the globe would flip it. */
const MAX_LAT = 85;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The centre after dragging the globe by a screen distance.
 * @param {GlobeView} view @param {number} dx @param {number} dy @param {number} scale pixels per radian
 * @returns {GlobeView}
 */
export function panned(view, dx, dy, scale) {
  const degrees = 180 / Math.PI / scale;
  return { lon: view.lon - dx * degrees, lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, view.lat + dy * degrees)), k: view.k };
}

/**
 * Part `t` of the way from one view to another: along the great circle, and
 * zooming at an even pace on a log scale.
 * @param {GlobeView} from @param {GlobeView} to @param {number} t
 * @returns {GlobeView}
 */
export function flightAt(from, to, t) {
  const [lon, lat] = geoInterpolate([from.lon, from.lat], [to.lon, to.lat])(t);
  return { lon, lat, k: Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * t) };
}

/**
 * @param {HTMLElement} element Takes the gestures; the globe fills it.
 * @param {import('d3').GeoProjection} projection Kept in step with the camera.
 * @param {{
 *   view: GlobeView, maxZoom: number, onChange: () => void,
 *   filter?: (event: any) => boolean, clickDistance?: number,
 * }} options `filter` says which gestures, besides other mouse buttons than
 *   the main one, the zoom behaviour leaves alone. `onChange` runs after every
 *   change of view or of `moving`. A press that moves at most `clickDistance`
 *   pixels still ends in a click, for views where the globe itself is clicked.
 */
export function createGlobeCamera(element, projection, { view: start, maxZoom, onChange, filter = () => true, clickDistance = 0 }) {
  let view = { ...start };
  let width = 0;
  let height = 0;
  let moving = false;
  let programmatic = false;
  let previous = zoomIdentity;
  /** @type {ReturnType<typeof timer> | undefined} */
  let flight;

  const baseScale = () => Math.min(width, height) / 2 * 0.92;
  const scale = () => baseScale() * view.k;
  const sync = () => projection.scale(scale()).translate([width / 2, height / 2]).rotate([-view.lon, -view.lat]);
  /** @param {LonLat} point */
  const onFront = point => geoDistance(point, [view.lon, view.lat]) < Math.PI / 2 - 0.01;

  const selection = select(element);
  const behavior = zoom()
    .clickDistance(clickDistance)
    .scaleExtent([1, maxZoom])
    .filter(event => !event.button && filter(event))
    .on('start', event => { if (event.sourceEvent) { stop(); moving = true; } else if (!programmatic) moving = true; })
    .on('zoom', event => {
      const next = event.transform;
      if (event.sourceEvent && !programmatic) {
        if (next.k !== previous.k) {
          // Zoom about the pointer (or pinch centre): move the centre towards the
          // place under it by the share of the view that the zoom removes.
          const points = pointers(event.sourceEvent, element);
          const at = points.length ? [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length] : [width / 2, height / 2];
          const place = projection.invert?.(/** @type {LonLat} */ (at));
          if (place && Number.isFinite(place[0]) && onFront(place)) {
            [view.lon, view.lat] = geoInterpolate([view.lon, view.lat], place)(1 - previous.k / next.k);
          }
        } else {
          view = panned(view, next.x - previous.x, next.y - previous.y, scale());
        }
      }
      view.k = next.k;
      previous = next;
      sync();
      onChange();
    })
    .on('end', () => { moving = Boolean(flight); onChange(); });
  selection.call(/** @type {any} */ (behavior)).on('dblclick.zoom', null);

  /** Tells d3 the new zoom without it moving the camera. @param {number} k */
  function setZoom(k) {
    programmatic = true;
    selection.call(/** @type {any} */ (behavior).transform, zoomIdentity.translate(previous.x, previous.y).scale(k));
    programmatic = false;
  }

  /** Ends a flight where it is. */
  function stop() {
    flight?.stop();
    flight = undefined;
  }

  return {
    /** The current view: read it, change it with `jumpTo`, `flyTo` or `panBy`. */
    get view() { return /** @type {Readonly<GlobeView>} */ (view); },
    /** True while a gesture or flight moves the globe, so drawing can be coarser. */
    get moving() { return moving; },
    get flying() { return Boolean(flight); },
    maxZoom,
    /** Pixels per radian at zoom 1. */
    baseScale,
    /** @param {number} w @param {number} h */
    resize(w, h) {
      width = w;
      height = h;
      sync();
    },
    onFront,
    /**
     * The place on the front of the globe at a client position, or undefined.
     * @param {number} x @param {number} y @param {boolean} [inside] only within the element
     * @returns {LonLat | undefined}
     */
    lonLatAt(x, y, inside = false) {
      const box = element.getBoundingClientRect();
      const [px, py] = [x - box.left, y - box.top];
      if (inside && (px < 0 || py < 0 || px > box.width || py > box.height)) return undefined;
      const place = projection.invert?.([px, py]);
      return place && Number.isFinite(place[0]) && onFront(place) ? place : undefined;
    },
    /** Stops any flight, with the globe at rest. */
    stop() {
      stop();
      moving = false;
    },
    /** @param {GlobeView} next */
    jumpTo(next) {
      stop();
      moving = false;
      view = { ...next };
      setZoom(view.k);
    },
    /**
     * Flies to a view. `frame` runs on every step with the eased progress, so
     * the view can move something else along, such as time.
     * @param {GlobeView} to @param {{ duration?: number, frame?: (t: number) => void }} [options]
     */
    flyTo(to, { duration = 1100, frame } = {}) {
      stop();
      const from = { ...view };
      const target = { ...to };
      const instant = reducedMotion();
      moving = true;
      flight = timer(elapsed => {
        const t = instant ? 1 : easeCubicInOut(Math.min(1, elapsed / duration));
        view = flightAt(from, target, t);
        if (t >= 1) {
          stop();
          moving = false;
        }
        frame?.(t);
        // The zoom events this sends keep the projection in step and call onChange.
        setZoom(view.k);
      });
    },
    /** Zooms about the centre, animated unless motion is reduced. @param {number} factor */
    zoomBy(factor, duration = 250) {
      const target = reducedMotion() || !duration ? selection : selection.transition().duration(duration);
      target.call(/** @type {any} */ (behavior).scaleBy, factor);
    },
    /** Turns the globe as a drag by this many pixels would. @param {number} dx @param {number} dy */
    panBy(dx, dy) {
      view = panned(view, dx, dy, scale());
      sync();
      onChange();
    },
  };
}
