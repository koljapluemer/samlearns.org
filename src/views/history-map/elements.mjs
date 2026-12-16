// DOM helpers the map and the panels share: stop icons, and fades that
// respect reduced motion.

import { colorOf } from './story.mjs';

/** @typedef {import('./story.mjs').Lesson} Lesson @typedef {import('./story.mjs').Stop} Stop */

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The stop's icon, stroked in its colour, or undefined. @param {Lesson} lesson @param {Stop} stop @param {string} [className] */
export function iconOf(lesson, stop, className = 'icon') {
  const icon = stop.icon ? lesson.icons[stop.icon] : undefined;
  if (!icon) return undefined;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.style.stroke = colorOf(lesson, stop);
  for (const d of icon.paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** Fades an element in. @param {Element} element @param {Keyframe[]} [from] */
export function fadeIn(element, from = [{ opacity: 0 }, { opacity: 1 }], duration = 220) {
  if (!reducedMotion()) element.animate(from, { duration, easing: 'ease-out' });
}

/** Fades an element out where it is, then removes it. @param {Element} element @param {Keyframe[]} [to] */
export function fadeOut(element, to = [{ opacity: 1 }, { opacity: 0 }], duration = 160) {
  if (reducedMotion()) { element.remove(); return; }
  element.animate(to, { duration, easing: 'ease-in', fill: 'forwards' }).onfinish = () => element.remove();
}
