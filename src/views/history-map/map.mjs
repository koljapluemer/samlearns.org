// The globe and what it shows: the physical base map, the story's shapes,
// labels and modern capitals, the learner's sketch or tap, and the callout
// that pins a stop's core line next to its shape. It reads the story, time
// and layers it draws from through the inputs it is given, once per frame.

import { geoArea, geoCircle, geoDistance, geoOrthographic, geoPath, select } from 'd3';
import { createBaseMap, createGlobeCamera, EARTH_KM } from 'theadoc/globe';
import { placeCallout, towards } from 'theadoc/callout';
import { fadeIn, fadeOut, iconOf } from './elements.mjs';
import { closedDashes, lerp, liveShape, resolvePath, shapeAt, shapeLabelPoint, smooth, visibleAt } from './geometry.mjs';
import { formatYear } from './story.mjs';

/**
 * @typedef {import('./story.mjs').Lesson} Lesson
 * @typedef {import('./story.mjs').Stop} Stop
 * @typedef {import('./story.mjs').Story} Story
 * @typedef {import('./story.mjs').LonLat} LonLat
 * @typedef {import('theadoc/globe').GlobeView} Camera
 * @typedef {{ name: string, country: string, lon: number, lat: number, wikidata?: string, countryWikidata?: string }} Capital
 * @typedef {{ key: string, stop: Stop, entity: string }} CalloutContent
 * @typedef {{ mode: 'region' | 'route', points: LonLat[], closed: boolean }} Sketch
 * @typedef {{ visible: string[] | null, labelled: Set<string> | null, emphasis: Set<string> | null, callout: CalloutContent | null,
 *   sketch?: Sketch, guess?: LonLat }} Scene
 *   Everything the map shows besides the camera and time: `visible` null means
 *   whatever the time and layers show, `labelled` null labels all of them.
 */

const MAX_ZOOM = 40;
const MIN_DOT_PX = 5;
const LINE_DASH = '10 6';

/**
 * @param {{ map: HTMLElement, canvas: HTMLCanvasElement, overlay: SVGSVGElement, callouts: HTMLElement,
 *   toolbar: HTMLElement, panel: HTMLElement, toggle: HTMLElement }} elements
 *   The callout keeps clear of the toolbar, the panel where it floats over
 *   the map, and the practice button.
 * @param {{
 *   story: () => Story | undefined, time: () => number, hidden: () => Set<string>,
 *   capitals: () => Capital[], recent: () => Map<string, number>, filter: (event: any) => boolean,
 * }} inputs `hidden` are the layers turned off, `capitals` the modern
 *   reference places to offer, `recent` how much each was practised elsewhere,
 *   by Wikidata ID. `filter` keeps gestures for the view, as the camera's.
 */
export function createMap(elements, { story, time, hidden, capitals, recent, filter }) {
  const mapElement = elements.map;
  const overlay = select(elements.overlay);
  const shapesLayer = overlay.append('g');
  const arrowsLayer = overlay.append('g');
  const referenceLayer = overlay.append('g');
  const labelsLayer = overlay.append('g');
  const guessLayer = overlay.append('g');
  const leaderLayer = overlay.append('g');
  const projection = geoOrthographic().clipAngle(90).precision(0.4);
  const context2d = /** @type {CanvasRenderingContext2D} */ (elements.canvas.getContext('2d'));
  let width = 0;
  let height = 0;
  /** @type {Scene} */
  let scene = { visible: [], labelled: null, emphasis: null, callout: null };

  const camera = createGlobeCamera(mapElement, projection, {
    view: { lon: 60, lat: 35, k: 1 }, maxZoom: MAX_ZOOM, onChange: () => draw(), filter,
  });
  const { onFront } = camera;

  // --- Framing ----------------------------------------------------------------

  /** Lon/lat points that outline the given entities at a time. @param {string[]} ids @param {number} at */
  function outline(ids, at) {
    const current = story();
    if (!current) return [];
    const entities = current.lesson.entities;
    return ids.flatMap(id => {
      const entity = entities[id];
      if (entity.shape === 'polygon') return liveShape(shapeAt(/** @type {any} */ (current.prepared.get(id)?.frames), Math.max(at, entity.span[0]))).flatMap(part => part[0]);
      if (entity.shape === 'line') return resolvePath(/** @type {any[]} */ (entity.path), entities);
      const [lon, lat] = /** @type {[number, number]} */ (entity.at);
      const degrees = Math.max(/** @type {number} */ (entity.radius), 150) / 111.2;
      return [[lon - degrees, lat], [lon + degrees, lat], [lon, lat - degrees], [lon, lat + degrees]];
    });
  }

  /** A camera that shows all points, with room to spare. @param {number[][]} points @param {number} [margin] @returns {Camera} */
  function cameraFor(points, margin = 1.25) {
    if (!points.length) return camera.view;
    const lons = points.map(p => p[0]);
    const lats = points.map(p => p[1]);
    const center = /** @type {[number, number]} */ ([(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]);
    const radius = Math.max(...points.map(p => geoDistance(center, /** @type {[number, number]} */ (p)))) * margin;
    const half = Math.min(width, height) / 2 * 0.9;
    const wanted = half / Math.sin(Math.min(radius, 1.45));
    return { lon: center[0], lat: center[1], k: Math.max(1, Math.min(MAX_ZOOM, wanted / camera.baseScale())) };
  }

  /** A camera on a point that shows about `radius` radians around it. @param {LonLat} center @param {number} radius @returns {Camera} */
  function viewAround([lon, lat], radius) {
    return { lon, lat, k: Math.max(1, Math.min(MAX_ZOOM, Math.min(width, height) / 2 / Math.sin(radius) / camera.baseScale())) };
  }

  /** The camera a stop asks for. @param {Stop} stop @returns {Camera} */
  function stopView(stop) {
    return stop.camera.fit ? cameraFor(outline(stop.camera.fit, stop.time))
      : { lon: /** @type {[number, number]} */ (stop.camera.center)[0], lat: /** @type {[number, number]} */ (stop.camera.center)[1], k: /** @type {number} */ (stop.camera.zoom) };
  }

  // --- Base map ---------------------------------------------------------------

  const baseMap = createBaseMap(() => draw());

  /** Map colours, read once per resize rather than every frame. */
  let palette = { ocean: '', land: '', coast: '', river: '' };
  function readPalette() {
    const styles = getComputedStyle(document.documentElement);
    const color = (/** @type {string} */ name) => styles.getPropertyValue(name).trim();
    palette = { ocean: color('--ocean'), land: color('--land'), coast: color('--coast'), river: color('--river') };
  }

  // --- History overlay --------------------------------------------------------

  /** Label points of polygon keyframes, by entity and frame, for one story. @type {Map<string, [number, number]>} */
  const labelCache = new Map();
  /** @type {Lesson | undefined} */
  let labelled;

  /** Visible entity ids right now. @param {Story} current */
  function visibleEntities({ lesson, prepared }) {
    if (scene.visible) return [...scene.visible];
    const at = time();
    return Object.keys(lesson.entities).filter(id => {
      const shape = prepared.get(id);
      return shape && visibleAt(shape, at) && !hidden().has(lesson.entities[id].layer);
    });
  }

  /** GeoJSON for an entity at the current time, oriented for d3's spherical rules. @param {Story} current @param {string} id */
  function geometryOf({ lesson, prepared }, id) {
    const entity = lesson.entities[id];
    if (entity.shape === 'line') {
      return /** @type {import('geojson').LineString} */ ({ type: 'LineString', coordinates: smooth(resolvePath(/** @type {any[]} */ (entity.path), lesson.entities), false) });
    }
    if (entity.shape === 'point') {
      return /** @type {import('geojson').Polygon} */ (geoCircle().center(/** @type {[number, number]} */ (entity.at)).radius(/** @type {number} */ (entity.radius) / 111.2).precision(4)());
    }
    // d3 fills to the right of a ring on the sphere: outer rings run clockwise,
    // holes the other way. A ring read as more than half the globe is reversed.
    const parts = liveShape(shapeAt(/** @type {any} */ (prepared.get(id)?.frames), time())).map(rings => rings.map((ring, i) => {
      const closed = [...ring, ring[0]];
      const large = geoArea({ type: 'Polygon', coordinates: [closed] }) > 2 * Math.PI;
      return (i === 0) === large ? closed.reverse() : closed;
    }));
    return /** @type {import('geojson').MultiPolygon} */ ({ type: 'MultiPolygon', coordinates: parts });
  }

  /**
   * A polygon's label point now: computed once per keyframe and blended between
   * them, so a flight through time costs nothing per frame. @param {Story} current @param {string} id
   */
  function polygonLabel({ lesson, prepared }, id) {
    if (labelled !== lesson) {
      labelCache.clear();
      labelled = lesson;
    }
    const frames = /** @type {[number, number[][][][]][]} */ (prepared.get(id)?.frames);
    const at = (/** @type {number} */ i) => {
      const key = `${id}#${i}`;
      const coarse = frames[i][1].map(part => part.map(ring => ring.filter((_, j) => j % 4 === 0)));
      if (!labelCache.has(key)) labelCache.set(key, /** @type {[number, number]} */ (shapeLabelPoint(coarse)));
      return /** @type {[number, number]} */ (labelCache.get(key));
    };
    const now = time();
    if (now <= frames[0][0]) return at(0);
    for (let i = 1; i < frames.length; i++) {
      if (now <= frames[i][0]) return /** @type {[number, number]} */ (lerp(at(i - 1), at(i), (now - frames[i - 1][0]) / (frames[i][0] - frames[i - 1][0])));
    }
    return at(frames.length - 1);
  }

  /** Where to put an entity's label, in screen coordinates, or null when it is out of sight. @param {Story} current @param {string} id */
  function labelPosition(current, id) {
    const entity = current.lesson.entities[id];
    /** @type {[number, number]} */
    let anchor;
    if (entity.labelAnchor) anchor = entity.labelAnchor;
    else if (entity.shape === 'point') anchor = /** @type {[number, number]} */ (entity.at);
    else if (entity.shape === 'line') {
      const points = smooth(resolvePath(/** @type {any[]} */ (entity.path), current.lesson.entities), false);
      anchor = /** @type {[number, number]} */ (points[Math.floor(points.length / 2)]);
    } else anchor = polygonLabel(current, id);
    return onFront(anchor) ? projection(anchor) : null;
  }

  // Label boxes come from measured text widths, so placing the callout reads no layout.
  const measureContext = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
  measureContext.font = '600 12px system-ui, sans-serif';
  /** @type {Map<string, number>} */
  const textWidths = new Map();
  const textWidth = (/** @type {string} */ text) => {
    if (!textWidths.has(text)) textWidths.set(text, measureContext.measureText(text).width);
    return /** @type {number} */ (textWidths.get(text));
  };

  /** @type {{ x: number, y: number, id: string, start: boolean }[]} */
  let labelBoxes = [];

  function drawOverlay() {
    const current = story();
    if (!current) return;
    const entities = current.lesson.entities;
    const path = geoPath(projection);
    const ids = visibleEntities(current);
    const focus = scene.emphasis;
    const order = { polygon: 0, line: 1, point: 2 };
    ids.sort((a, b) => order[entities[a].shape] - order[entities[b].shape]);

    shapesLayer.selectAll('path').data(ids, /** @param {any} d */ d => d).join('path')
      .attr('class', id => [
        'shape', entities[id].shape === 'line' ? 'line' : '',
        entities[id].directed ? 'marching' : '', focus ? (focus.has(id) ? 'emphasized' : 'muted') : '',
      ].join(' '))
      .attr('stroke', id => entities[id].color)
      .attr('fill', id => entities[id].shape === 'line' ? 'none' : entities[id].color)
      .attr('data-id', id => id)
      .each(function (id) {
        const element = /** @type {SVGPathElement} */ (this);
        const entity = entities[id];
        let d = path(geometryOf(current, id)) ?? '';
        if (entity.shape === 'point' && onFront(/** @type {[number, number]} */ (entity.at))) {
          const [x, y] = /** @type {[number, number]} */ (projection(/** @type {[number, number]} */ (entity.at)));
          const radius = /** @type {number} */ (entity.radius) / EARTH_KM * projection.scale();
          if (radius < MIN_DOT_PX) d = `M${x - MIN_DOT_PX},${y}a${MIN_DOT_PX},${MIN_DOT_PX} 0 1,0 ${2 * MIN_DOT_PX},0a${MIN_DOT_PX},${MIN_DOT_PX} 0 1,0 ${-2 * MIN_DOT_PX},0`;
        }
        element.setAttribute('d', d);
        if (entity.shape === 'line') element.setAttribute('stroke-dasharray', LINE_DASH);
        // Fitting dashes to a closed outline measures the path, so only at rest.
        else if (!d) element.removeAttribute('stroke-dasharray');
        else if (!camera.moving) element.setAttribute('stroke-dasharray', closedDashes(element.getTotalLength()).map(n => n.toFixed(2)).join(' '));
        else if (!element.hasAttribute('stroke-dasharray')) element.setAttribute('stroke-dasharray', LINE_DASH);
      });

    // Arrowheads at the visible end of directed lines.
    const arrows = ids.filter(id => entities[id].directed).flatMap(id => {
      const points = smooth(resolvePath(/** @type {any[]} */ (entities[id].path), entities), false);
      const end = /** @type {[number, number]} */ (points.at(-1));
      const before = /** @type {[number, number]} */ (points.at(-3));
      if (!onFront(end) || !onFront(before)) return [];
      const [x1, y1] = /** @type {[number, number]} */ (projection(end));
      const [x0, y0] = /** @type {[number, number]} */ (projection(before));
      const angle = Math.atan2(y1 - y0, x1 - x0);
      const tip = (/** @type {number} */ a, /** @type {number} */ r) => `${x1 + Math.cos(angle + a) * r},${y1 + Math.sin(angle + a) * r}`;
      return [{ id, d: `M${tip(0, 4)}L${tip(2.6, 10)}L${tip(-2.6, 10)}Z` }];
    });
    arrowsLayer.selectAll('path').data(arrows, /** @param {any} d */ d => d.id).join('path')
      .attr('d', d => d.d).attr('fill', d => entities[d.id].color)
      .attr('class', d => focus && !focus.has(d.id) ? 'muted' : '');

    // Modern capitals: a solid reference layer, distinct from the dashed history.
    const showCapitals = !hidden().has('reference') && camera.view.k >= 2.5;
    const dots = showCapitals ? capitals().filter(place => onFront([place.lon, place.lat])) : [];
    // The two visible capitals whose city or country was practised most recently elsewhere stand out.
    const recentPlaces = recent();
    const recency = (/** @type {Capital} */ place) => Math.max(
      recentPlaces.get(place.wikidata ?? '') ?? 0, recentPlaces.get(place.countryWikidata ?? '') ?? 0);
    const highlighted = new Set(dots.filter(place => recency(place) > 0)
      .sort((a, b) => recency(b) - recency(a)).slice(0, 2).map(place => place.name));
    referenceLayer.selectAll('g').data(dots, /** @param {any} d */ d => d.name).join(enter => {
      const group = enter.append('g');
      group.append('circle').attr('r', 2.5).attr('fill', '#5d6670');
      group.append('text').attr('x', 5).attr('y', 4).attr('fill', '#5d6670').style('font-weight', '400').style('font-size', '11px');
      return group;
    }).attr('transform', d => `translate(${projection([d.lon, d.lat])})`).select('text')
      .style('font-weight', d => highlighted.has(d.name) ? '700' : '400')
      .text(d => d.name);

    const labelled = scene.labelled;
    const labels = ids.filter(id => !labelled || labelled.has(id)).flatMap(id => {
      const position = labelPosition(current, id);
      return position ? [{ id, position }] : [];
    });
    labelBoxes = labels.map(({ id, position }) => {
      const start = entities[id].shape === 'point';
      return { id, start, x: position[0] + (start ? 8 : 0), y: position[1] + (start ? 4 : 0) };
    });
    // Labels fade in and out; a leaving label stays where it was while it fades.
    labelsLayer.selectAll('text:not(.leaving)').data(labelBoxes, /** @param {any} d */ d => d.id).join(
      enter => enter.append('text').each(function () { fadeIn(this); }),
      update => update,
      exit => exit.classed('leaving', true).each(function () { fadeOut(/** @type {Element} */ (this)); }),
    )
      .attr('x', d => d.x)
      .attr('y', d => d.y)
      .attr('text-anchor', d => d.start ? 'start' : 'middle')
      .attr('fill', d => entities[d.id].color)
      .attr('class', d => focus && !focus.has(d.id) ? 'muted' : '')
      .text(d => entities[d.id].label);

    drawSketch();
    drawCallout(current);
  }

  /** The learner's sketch or tap, in lon/lat so it stays put under zoom. */
  function drawSketch() {
    const sketch = scene.sketch;
    const path = geoPath(projection);
    /** @type {{ d: string, region: boolean }[]} */
    const lines = sketch && sketch.points.length > 1 ? [{
      region: sketch.mode === 'region',
      d: path({ type: 'LineString', coordinates: sketch.closed ? [...sketch.points, sketch.points[0]] : sketch.points }) ?? '',
    }] : [];
    guessLayer.selectAll('path').data(lines).join('path').attr('class', d => `sketch${d.region ? ' region' : ''}`).attr('d', d => d.d);
    const guess = scene.guess;
    const marks = guess && onFront(guess) ? [/** @type {[number, number]} */ (projection(guess))] : [];
    guessLayer.selectAll('circle').data(marks).join('circle').attr('class', 'guess').attr('r', 5)
      .attr('cx', d => d[0]).attr('cy', d => d[1]);
  }

  // --- Callout ----------------------------------------------------------------
  // One element per callout. A new one waits until the camera has arrived, is
  // placed once and fades in; the old one is let go where it stands and fades
  // out. Nothing that is leaving is ever repositioned.

  /** @type {{ key: string, entity: string, element: HTMLElement, w: number, h: number, shown: boolean } | undefined} */
  let callout;

  function presentCallout() {
    const content = scene.callout;
    if (callout && callout.key === content?.key) return;
    if (callout) {
      const leaving = callout.element;
      if (callout.shown) fadeOut(leaving, [{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }]);
      else leaving.remove();
      leaderLayer.selectAll('*').remove();
      callout = undefined;
    }
    const lesson = story()?.lesson;
    if (!content || !lesson) return;
    const element = document.createElement('div');
    element.className = 'callout';
    const icon = iconOf(lesson, content.stop);
    const year = document.createElement('b');
    year.textContent = formatYear(content.stop.time);
    const text = document.createElement('span');
    text.textContent = content.stop.core;
    element.append(...(icon ? [icon] : []), year, text);
    elements.callouts.append(element);
    callout = { key: content.key, entity: content.entity, element, w: element.offsetWidth, h: element.offsetHeight, shown: false };
  }

  /** Avoided areas (toolbar, floating panel, practice button) in map coordinates, refreshed when they resize. */
  let avoid = /** @type {{ left: number, top: number, right: number, bottom: number }[]} */ ([]);
  function refreshAvoid() {
    const map = mapElement.getBoundingClientRect();
    const local = (/** @type {DOMRect} */ r) => ({ left: r.left - map.left, top: r.top - map.top, right: r.right - map.left, bottom: r.bottom - map.top });
    const panel = local(elements.panel.getBoundingClientRect());
    // On wide screens the panel floats over the map; on narrow ones it sits below.
    avoid = [local(elements.toolbar.getBoundingClientRect()), ...(panel.top < map.height - 1 ? [panel] : [])];
    if (!elements.toggle.hidden) avoid.push(local(elements.toggle.getBoundingClientRect()));
  }

  /** Pins the core line next to its shape, clear of the toolbar, panel and labels, with a leader line. @param {Story} current */
  function drawCallout(current) {
    if (!callout) { leaderLayer.selectAll('*').remove(); return; }
    const entity = current.lesson.entities[callout.entity];
    const anchor = labelPosition(current, callout.entity);
    // Wait for the camera to arrive before showing a new callout.
    if (!callout.shown && camera.flying) return;
    const visible = Boolean(anchor && anchor.every(Number.isFinite));
    callout.element.style.visibility = visible ? '' : 'hidden';
    if (!anchor || !visible) { leaderLayer.selectAll('*').remove(); return; }
    const point = /** @type {[number, number]} */ ([anchor[0], anchor[1]]);
    const prefer = labelBoxes.map(box => {
      const w = textWidth(current.lesson.entities[box.id].label ?? '');
      const left = box.start ? box.x : box.x - w / 2;
      return { left, right: left + w, top: box.y - 11, bottom: box.y + 4 };
    });
    const { x, y, edge, length } = placeCallout({
      anchor: point, w: callout.w, h: callout.h,
      bounds: { left: 8, top: 8, right: width - 52, bottom: height - 8 }, avoid, prefer,
    });
    callout.element.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    if (!callout.shown) {
      callout.shown = true;
      callout.element.classList.add('shown');
      fadeIn(callout.element, [{ opacity: 0, transform: 'translateY(6px) scale(.97)' }, { opacity: 1, transform: 'none' }], 240);
    }
    const isPoint = entity.shape === 'point';
    // For labelled shapes the leader stops short of the label text.
    const end = isPoint ? point : towards(point, edge, 12);
    const hide = length < 14;
    leaderLayer.selectAll('line').data(hide ? [] : [0]).join(enter => enter.append('line').each(function () { fadeIn(this); }))
      .attr('class', 'leader').attr('x1', edge[0]).attr('y1', edge[1]).attr('x2', end[0]).attr('y2', end[1]);
    leaderLayer.selectAll('circle').data(hide || !isPoint ? [] : [0]).join('circle').attr('class', 'leader-dot').attr('r', 4)
      .attr('cx', point[0]).attr('cy', point[1]);
  }

  // --- Drawing ----------------------------------------------------------------

  let frame = 0;
  /** Draws the map in the next animation frame. */
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      baseMap.draw(context2d, projection, { width, height, moving: camera.moving, palette });
      drawOverlay();
    });
  }

  new ResizeObserver(() => {
    const box = mapElement.getBoundingClientRect();
    width = box.width;
    height = box.height;
    camera.resize(width, height);
    overlay.attr('viewBox', `0 0 ${width} ${height}`);
    readPalette();
    refreshAvoid();
    draw();
  }).observe(mapElement);
  const avoidObserver = new ResizeObserver(() => { refreshAvoid(); draw(); });
  for (const element of [elements.panel, elements.toolbar, elements.toggle]) avoidObserver.observe(element);

  return {
    camera, baseMap, draw, outline, cameraFor, viewAround, stopView,
    /** What the map shows besides the camera and time. */
    get scene() { return scene; },
    /** Changes what the map shows. @param {Scene} next */
    setScene(next) {
      scene = next;
      presentCallout();
      draw();
    },
  };
}
