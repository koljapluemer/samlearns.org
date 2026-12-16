// The timeline under the map: the year readout on the time slider, and the
// story's stops as pins along the track. Pins too close together merge into a
// cluster that opens a row of its stops.

import { select } from 'd3';
import { fadeIn, iconOf } from './elements.mjs';
import { layoutPins, nearestPin } from './pins.mjs';
import { colorOf, formatYear } from './story.mjs';

/** @typedef {import('./story.mjs').Lesson} Lesson */

const PIN_SIZE = 26;

/**
 * @param {{ pins: HTMLElement, stems: SVGSVGElement, time: HTMLInputElement, year: HTMLElement }} elements
 * @param {{
 *   lesson: () => Lesson | undefined, seen: () => Map<string, number>, current: () => number,
 *   enabled: () => boolean, choose: (index: number) => void,
 * }} inputs `seen` are the stops the learner has visited, `current` the stop
 *   to mark, or -1. Pins take clicks only while `enabled`; `choose` shows a stop.
 */
export function createTimeline(elements, { lesson, seen, current, enabled, choose }) {
  const { pins } = elements;
  const stems = select(elements.stems);

  /** @type {import('./pins.mjs').Pin[]} */
  let pinLayout = [];
  let cluster = /** @type {{ trigger: HTMLButtonElement, pop: HTMLElement } | undefined} */ (undefined);

  /** Shows a year on the slider and its readout. @param {number} time */
  function sync(time) {
    elements.time.value = String(Math.round(time));
    const label = formatYear(time);
    elements.year.textContent = label;
    elements.time.setAttribute('aria-valuetext', label);
  }

  /** Lays the event pins out along the track. */
  function render() {
    const story = lesson();
    if (!story) return;
    const [start, end] = story.domain;
    const box = pins.getBoundingClientRect();
    if (!box.width) return;
    const stops = story.stops;
    const focusedPin = pins.contains(document.activeElement)
      ? /** @type {HTMLElement | null} */ (document.activeElement)?.closest('[data-stops]') : null;
    const focusedIndex = Number(/** @type {HTMLElement | null} */ (focusedPin)?.dataset.stops?.split(' ')[0]);
    close();
    pinLayout = layoutPins(stops.map(stop => (stop.time - start) / (end - start) * box.width), { width: box.width, size: PIN_SIZE }).sort((a, b) => a.stops[0] - b.stops[0]);
    const middle = box.height / 2;
    pins.replaceChildren(...pinLayout.map(pin => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `pin ${pin.lane}`;
      button.style.left = `${pin.x}px`;
      button.dataset.stops = pin.stops.join(' ');
      if (pin.stops.length > 1) {
        button.classList.add('cluster');
        button.setAttribute('aria-expanded', 'false');
        button.textContent = String(pin.stops.length);
        const years = pin.stops.map(i => formatYear(stops[i].time));
        button.setAttribute('aria-label', `${pin.stops.length} events, ${years[0]} to ${years.at(-1)}`);
      } else {
        const stop = stops[pin.stops[0]];
        button.append(iconOf(story, stop) ?? Object.assign(document.createElement('span'), { className: 'dot' }));
        const dot = /** @type {HTMLElement | null} */ (button.querySelector('.dot'));
        if (dot) dot.style.background = colorOf(story, stop);
        button.setAttribute('aria-label', `${formatYear(stop.time)}: ${stop.title}`);
        button.title = `${formatYear(stop.time)}: ${stop.title}`;
      }
      return button;
    }));
    /** @type {{ x1: number, y1: number, x2: number, stops: number[] }[]} */
    const lines = pinLayout.flatMap(pin => pin.stops.map(i => ({
      x1: pin.x, y1: pin.lane === 'above' ? PIN_SIZE : box.height - PIN_SIZE,
      x2: (stops[i].time - start) / (end - start) * box.width, stops: pin.stops,
    })));
    stems.attr('viewBox', `0 0 ${box.width} ${box.height}`);
    stems.selectAll('line').data(lines).join('line')
      .attr('x1', d => d.x1).attr('y1', d => d.y1).attr('x2', d => d.x2)
      .attr('y2', d => d.y1 < middle ? middle - 7 : middle + 7);
    update();
    if (Number.isFinite(focusedIndex)) {
      const pin = pinLayout.find(pin => pin.stops.includes(focusedIndex));
      /** @type {HTMLElement | null} */ (pins.querySelector(`[data-stops="${pin?.stops.join(' ')}"]`))?.focus();
    }
  }

  /** Marks the current and the not yet seen events. */
  function update() {
    const story = lesson();
    if (!story) return;
    const visited = seen();
    const now = current();
    for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (pins.querySelectorAll('.pin'))) {
      const indices = (button.dataset.stops ?? '').split(' ').map(Number);
      button.classList.toggle('current', indices.includes(now));
      const unseen = indices.filter(i => !visited.has(story.stops[i].id)).length;
      button.classList.toggle('unseen', unseen > 0);
      if (unseen) button.setAttribute('aria-description', indices.length > 1 ? `${unseen} unvisited` : 'Unvisited');
      else button.removeAttribute('aria-description');
      if (indices.includes(now)) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
    }
    stems.selectAll('line').classed('current', /** @param {any} d */ d => d.stops.includes(now));
  }

  /** Closes an open cluster, optionally handing focus back to its pin. */
  function close(restoreFocus = false) {
    if (!cluster) return;
    const { trigger, pop } = cluster;
    cluster = undefined;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus();
    pop.remove();
  }

  /** A cluster pin opens a row of its events. @param {Lesson} story @param {HTMLButtonElement} button @param {number[]} indices */
  function open(story, button, indices) {
    if (cluster?.trigger === button) { close(true); return; }
    close();
    const pop = document.createElement('div');
    pop.className = 'pin-pop';
    pop.setAttribute('role', 'group');
    pop.setAttribute('aria-label', 'Events close together');
    for (const i of indices) {
      const stop = story.stops[i];
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'pin';
      item.dataset.stops = String(i);
      item.textContent = `${formatYear(stop.time)} · ${stop.title}`;
      item.title = item.ariaLabel = `${formatYear(stop.time)}: ${stop.title}`;
      item.addEventListener('click', event => { event.stopPropagation(); close(true); choose(i); });
      pop.append(item);
    }
    button.after(pop);
    cluster = { trigger: button, pop };
    button.setAttribute('aria-expanded', 'true');
    const left = Math.max(0, Math.min(button.offsetLeft, pins.clientWidth - pop.offsetWidth));
    pop.style.left = `${left}px`;
    update();
    fadeIn(pop);
    /** @type {HTMLElement} */ (pop.firstElementChild)?.focus();
  }

  pins.addEventListener('click', event => {
    const story = lesson();
    if (!story || !enabled()) return;
    const target = /** @type {HTMLElement} */ (event.target);
    let button = /** @type {HTMLButtonElement | null} */ (target.closest('.pin'));
    if (!button) {
      // A click between pins goes to the nearest one in that lane.
      const box = pins.getBoundingClientRect();
      const lane = event.clientY - box.top < box.height / 2 ? 'above' : 'below';
      const pin = nearestPin(pinLayout, event.clientX - box.left, lane);
      if (!pin) return;
      button = /** @type {HTMLButtonElement | null} */ (pins.querySelector(`.pin[data-stops="${pin.stops.join(' ')}"]`));
      if (!button) return;
    }
    const indices = (button.dataset.stops ?? '').split(' ').map(Number);
    if (indices.length > 1) open(story, button, indices);
    else choose(indices[0]);
  });
  pins.addEventListener('focusout', event => {
    if (cluster && !cluster.pop.contains(/** @type {Node | null} */ (event.relatedTarget))) close();
  });
  pins.addEventListener('keydown', event => {
    if (event.key === 'Escape' && cluster) {
      event.stopPropagation();
      close(true);
    }
  });
  document.addEventListener('pointerdown', event => {
    if (cluster && !cluster.pop.contains(/** @type {Node} */ (event.target)) && event.target !== cluster.trigger) close();
  });
  new ResizeObserver(() => render()).observe(pins);

  return { sync, render, update, close };
}
