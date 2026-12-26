// Drawing and editing on the stage. The pen draws while the selected country
// still has shapes to draw; then only its own points can be edited, because
// the other curves are there to attach to. Otherwise every curve is editable.
import { captureStroke, pointInRing } from 'theadoc/sketch';
import { centroid, distance, nearestOnCurve, pathOf, signedArea } from './curve.mjs';
import {
  addStroke, beziers, canRemove, claimGap, drafts, findGap, findHook, insertNode, isFreeEnd, isJunction, outline, removeNode, segments,
} from './model.mjs';

/**
 * @typedef {import('./curve.mjs').Point} Point
 * @typedef {import('./model.mjs').Sketch} Sketch
 * @typedef {import('./model.mjs').Shape} Shape
 * @typedef {import('./model.mjs').Curve} Curve
 */

/** Pixels within which a stroke's end attaches, a curve or point is hit, and the curve follows the hand. */
const REACH = { mouse: 14, touch: 22 };
const HIT = { mouse: 8, touch: 18 };
const DETAIL = 4;

/**
 * @param {HTMLElement} element
 * @param {import('./stage.mjs').Stage} stage
 * @param {{
 *   sketch: () => Sketch, selected: () => string | undefined, pen: () => boolean, moving: () => boolean,
 *   color: (country: string) => string, name: (country: string) => string,
 *   change: (edit: (sketch: Sketch) => unknown) => boolean, record: (before: Sketch) => void,
 *   drawn: (result: NonNullable<ReturnType<typeof addStroke>>) => void,
 *   pick: (country: string, shape: Shape) => void, pointSelected: () => void,
 * }} view `change` runs an edit as one undo step unless it returns nothing; `record` adds a step for an edit already made.
 */
export function createEditor(element, stage, view) {
  const root = stage.root.append('g');
  const [fills, gapLayer, lineLayer, strokeLayer, nameLayer, endLayer, pointLayer, hookLayer] =
    Array.from({ length: 8 }, () => root.append('g'));
  let active = false;
  let lines = segments(view.sketch());
  /** Points shown for editing, and the curve they were shown for. @type {{ nodes: number[], key: string } | undefined} */
  let shown;
  /** @type {number | undefined} */
  let selectedNode;
  /** @type {{ node: number, pointer: number, before: Sketch, moved: boolean, x: number, y: number } | undefined} */
  let drag;
  /** @type {Point | undefined} */
  let hook;
  /** @type {number[] | undefined} */
  let gap;
  let kind = /** @type {'mouse' | 'touch'} */ ('mouse');
  let pressed = { x: 0, y: 0, used: false };
  let lastTap = { node: 0, at: 0 };
  /** @type {{ points: Point[], closed: boolean }} */
  const stroke = { points: [], closed: false };

  const drawing = () => active && view.pen() && !view.moving();
  const reach = () => REACH[kind] / stage.scale;
  const hit = () => HIT[kind] / stage.scale;

  /** What can be edited at a point: the curve under it and the points to show. @param {Point} point */
  function editableAt(point) {
    const sketch = view.sketch();
    const country = view.selected();
    const own = view.pen();
    /** @type {{ between: [number, number], at: Point, distance: number, curve: Curve } | undefined} */
    let best;
    for (const { from, to, bezier, curve } of lines.values()) {
      const near = nearestOnCurve(point, bezier);
      if (near.distance <= hit() && near.distance < (best?.distance ?? Infinity)) best = { ...near, between: [from, to], curve };
    }
    if (!best) return;
    const { between, curve } = best;
    if (!own) return { ...best, nodes: curve.nodes, key: `curve ${curve.id}` };
    const shape = sketch.shapes.find(({ country: code, ring }) => code === country && ring.some((node, index) => {
      const next = ring[(index + 1) % ring.length];
      return node === between[0] && next === between[1] || node === between[1] && next === between[0];
    }));
    if (shape) return { ...best, nodes: shape.ring, key: `shape ${shape.id}` };
    if (curve.country === country && drafts(sketch, country).includes(curve)) return { ...best, nodes: curve.nodes, key: `curve ${curve.id}` };
  }

  /** The free ends of a draft are for continuing it with the pen. @param {number} node */
  const movable = node => Boolean(view.sketch().nodes[node]) && !(view.pen() && isFreeEnd(view.sketch(), node));

  /** @param {Point} point */
  const pointUnder = point => shown?.nodes.filter(movable)
    .map(node => ({ node, away: distance(point, view.sketch().nodes[node]) }))
    .filter(({ away }) => away <= hit() * 1.2).sort((a, b) => a.away - b.away)[0]?.node;

  /** @param {number | undefined} node */
  function selectNode(node) {
    selectedNode = node;
    view.pointSelected();
  }

  function render() {
    if (!active) return;
    const sketch = view.sketch();
    lines = segments(sketch);
    const country = view.selected();
    if (selectedNode && !sketch.nodes[selectedNode]) selectNode(undefined);
    if (shown) shown.nodes = shown.nodes.filter(node => sketch.nodes[node]);

    fills.selectAll('path').data(sketch.shapes, shape => /** @type {Shape} */ (shape)?.id).join('path')
      .attr('class', shape => shape.country === country ? 'fill selected' : 'fill')
      .attr('data-country', shape => shape.country)
      .attr('fill', shape => view.color(shape.country))
      .attr('d', shape => pathOf(beziers(lines, shape.ring, true), true));
    const open = new Set(drafts(sketch));
    lineLayer.selectAll('path').data(sketch.curves, curve => /** @type {Curve} */ (curve)?.id).join('path')
      .attr('class', 'line').attr('stroke', curve => view.color(curve.country))
      .attr('data-country', curve => curve.country)
      .attr('d', curve => pathOf(beziers(lines, curve.nodes, curve.closed), curve.closed));

    const labels = sketch.shapes.map(shape => {
      const ring = outline(lines, shape.ring);
      return { text: view.name(shape.country), at: centroid(ring), width: Math.sqrt(Math.abs(signedArea(ring))) };
    });
    nameLayer.selectAll('text').data(labels).join('text').attr('class', 'name').text(({ text }) => text);

    const ends = [...open].filter(curve => !curve.closed).flatMap(curve => [curve.nodes[0], /** @type {number} */ (curve.nodes.at(-1))]
      .filter(node => isFreeEnd(sketch, node)).map(node => ({ at: sketch.nodes[node], color: view.color(curve.country) })));
    endLayer.selectAll('circle').data(ends).join('circle').attr('class', 'end').attr('stroke', ({ color }) => color);
    renderPointer();
  }

  /** What follows the pointer and the zoom, which changes more often than the sketch. */
  function renderPointer() {
    if (!active) return;
    const sketch = view.sketch();
    const px = 1 / stage.scale;
    strokeLayer.selectAll('path').data(stroke.points.length > 1 ? [stroke.points] : []).join('path')
      .attr('class', 'stroke').attr('stroke', view.color(view.selected() ?? ''))
      .attr('d', points => 'M' + points.map(point => point.join(' ')).join('L'));
    gapLayer.selectAll('path').data(gap ? [gap] : []).join('path').attr('class', 'gap')
      .attr('d', ring => pathOf(beziers(lines, ring, true), true));
    nameLayer.selectAll('text').data(/** @type {{ at: Point, width: number }[]} */ (nameLayer.selectAll('text').data()))
      .attr('transform', ({ at }) => `translate(${at}) scale(${px})`)
      .attr('opacity', ({ width }) => width / px > 45 ? 1 : 0);
    endLayer.selectAll('circle').attr('r', 6.5 * px).attr('cx', d => /** @type {any} */ (d).at[0]).attr('cy', d => /** @type {any} */ (d).at[1])
      .style('stroke-width', 3.5 * px);
    const nodes = shown?.nodes.filter(movable) ?? [];
    pointLayer.selectAll('circle').data(nodes).join('circle')
      .attr('class', node => `point${isJunction(sketch, node) ? ' junction' : ''}${node === selectedNode ? ' selected' : ''}`)
      .attr('data-node', node => node)
      .attr('cx', node => sketch.nodes[node][0]).attr('cy', node => sketch.nodes[node][1])
      .attr('r', 5 * px).style('stroke-width', 2 * px);
    hookLayer.selectAll('circle').data(hook ? [hook] : []).join('circle').attr('class', 'hook')
      .attr('cx', at => at[0]).attr('cy', at => at[1]).attr('r', 10 * px).style('stroke-width', 2.5 * px);
    element.classList.toggle('pen', drawing());
    element.classList.toggle('panning', view.moving());
  }

  /** Where the pen would attach: a curve, or the start of the stroke itself. @param {Point} point */
  function hookAt(point) {
    const start = stroke.points[0];
    if (start && stroke.points.length > 8 && distance(start, point) <= reach() * 1.5) return start;
    return findHook(view.sketch(), lines, point, reach(), view.selected() ?? '')?.at;
  }

  /** @param {PointerEvent} event */
  function hover(event) {
    const point = stage.pointAt(event.clientX, event.clientY);
    const under = pointUnder(point);
    const line = view.moving() ? undefined : editableAt(point);
    if (under === undefined) shown = line && { nodes: line.nodes, key: line.key };
    hook = drawing() && under === undefined && !line ? hookAt(point) : undefined;
    gap = drawing() && !line && !hook ? findGap(view.sketch(), point) : undefined;
    element.classList.toggle('on-point', under !== undefined);
    element.classList.toggle('on-line', under === undefined && Boolean(line));
    renderPointer();
  }

  // Before captureStroke's own listener, so that a point is dragged and not drawn from.
  element.addEventListener('pointerdown', event => {
    if (!active) return;
    kind = event.pointerType === 'touch' ? 'touch' : 'mouse';
    pressed = { x: event.clientX, y: event.clientY, used: false };
    gap = undefined;
    if (event.button || !event.isPrimary || view.moving()) return;
    const node = pointUnder(stage.pointAt(event.clientX, event.clientY));
    if (node === undefined) return;
    event.stopImmediatePropagation();
    element.setPointerCapture(event.pointerId);
    drag = { node, pointer: event.pointerId, before: structuredClone(view.sketch()), moved: false, x: event.clientX, y: event.clientY };
    selectNode(node);
    renderPointer();
  }, { capture: true });

  element.addEventListener('pointermove', event => {
    if (!active) return;
    if (!drag) {
      if (!event.buttons && event.pointerType !== 'touch') hover(event);
      return;
    }
    if (event.pointerId !== drag.pointer) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3) return;
    drag.moved = true;
    view.sketch().nodes[drag.node] = stage.pointAt(event.clientX, event.clientY);
    render();
  });

  /** @param {PointerEvent} event */
  function release(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { node, moved, before } = drag;
    drag = undefined;
    pressed.used = true;
    if (moved) view.record(before);
    else if (event.type === 'pointerup') {
      // Two taps on a point remove it. Counted here, as dragging hides the browser's double click.
      if (lastTap.node === node && event.timeStamp - lastTap.at < 400) removeSelected();
      else lastTap = { node, at: event.timeStamp };
    }
  }
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('pointerleave', () => {
    if (!active || drag || stroke.points.length) return;
    hook = gap = undefined;
    if (kind === 'mouse') shown = undefined;
    renderPointer();
  });

  const capture = captureStroke(element, {
    current: () => drawing() ? stroke : undefined,
    coordinate: event => stage.pointAt(event.clientX, event.clientY),
    update(_stroke, complete) {
      if (!complete) {
        const last = stroke.points.at(-1);
        shown = undefined;
        hook = last && hookAt(last);
        renderPointer();
        return;
      }
      pressed.used = true;
      const points = stroke.points.splice(0);
      hook = undefined;
      const country = view.selected();
      /** @type {ReturnType<typeof addStroke>} */
      let result;
      if (country) view.change(sketch => result = addStroke(sketch, country, points, { reach: reach(), detail: DETAIL / stage.scale }));
      if (result) view.drawn(result);
      renderPointer();
    },
  });

  element.addEventListener('click', event => {
    if (!active || pressed.used || view.moving() || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 4) return;
    const point = stage.pointAt(event.clientX, event.clientY);
    const line = editableAt(point);
    if (line) {
      // A finger cannot hover, so its first tap only shows the points.
      const visible = shown?.key === line.key;
      shown = { nodes: line.nodes, key: line.key };
      if (visible) {
        view.change(sketch => {
          const node = insertNode(sketch, line.between, line.at);
          selectNode(node);
          lastTap = { node, at: event.timeStamp };
          return true;
        });
        const again = editableAt(line.at);
        if (again) shown = { nodes: again.nodes, key: again.key };
      }
      renderPointer();
      return;
    }
    shown = undefined;
    selectNode(undefined);
    const country = view.selected();
    if (view.pen() && country) {
      /** @type {Shape | undefined} */
      let shape;
      view.change(sketch => shape = claimGap(sketch, country, point));
      gap = undefined;
    } else {
      const under = view.sketch().shapes.map(shape => ({ shape, ring: outline(lines, shape.ring) }))
        .filter(({ ring }) => pointInRing(point, ring)).sort((a, b) => Math.abs(signedArea(a.ring)) - Math.abs(signedArea(b.ring)));
      if (under.length) view.pick(under[0].shape.country, under[0].shape);
    }
    renderPointer();
  });

  function removeSelected() {
    const node = selectedNode;
    if (node === undefined || !view.change(sketch => removeNode(sketch, node))) return;
    selectNode(undefined);
    renderPointer();
  }

  return {
    render,
    renderPointer,
    removeSelected,
    canRemoveSelected: () => selectedNode !== undefined && canRemove(view.sketch(), selectedNode),
    /** A point is being dragged, so the canvas must not pan along. */
    get busy() { return Boolean(drag); },
    /** Whether a drag on the canvas draws. */
    drawing,
    /** Every drawn point, to show the whole sketch. */
    points: () => [...lines.values()].flatMap(({ bezier }) => [bezier[0], bezier[3]]),
    /** Forgets what the pointer was over, as when the selection changes. */
    reset() {
      capture.cancel();
      shown = hook = gap = undefined;
      selectNode(undefined);
    },
    /** @param {boolean} on */
    setActive(on) {
      active = on;
      root.attr('display', on ? null : 'none');
      if (on) render();
      else element.classList.remove('pen', 'panning', 'on-point', 'on-line');
    },
  };
}
