// Motion for changes of layout, so that nothing on the page jumps: boxes grow
// and shrink, cards glide, new content fades in. Respects reduced motion.

const TIMING = { duration: 260, easing: 'cubic-bezier(.3, 0, .2, 1)' };
/** Boxes inside the root that change height, and pieces that move between them. */
const BOXES = '#tray, .bin, #options button';
const PIECES = '.card, #options .structure';

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const scrollBehavior = () => /** @type {ScrollBehavior} */ (reducedMotion() ? 'auto' : 'smooth');

/** @param {Element[]} elements */
export function fadeIn(...elements) {
  if (reducedMotion()) return;
  for (const element of elements) element.animate({ opacity: [0, 1] }, TIMING);
}

/** @type {Animation[]} */
let running = [];
let changing = false;

/**
 * Changes the layout inside `root` and animates from how it looked, also in the
 * middle of an earlier change. A change within a change is part of the outer one.
 * @param {HTMLElement} root @param {() => void} change @param {() => void} [done] called once all is in place, unless another change comes first
 */
export function morph(root, change, done) {
  if (changing) { change(); return; }
  if (reducedMotion()) { change(); done?.(); return; }
  const boxes = () => [root, .../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(BOXES))];
  const pieces = () => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(PIECES)]);
  const rects = (/** @type {Element[]} */ elements) => new Map(elements.map(element => [element, element.getBoundingClientRect()]));

  const before = rects([...boxes(), ...pieces()]);
  const scroll = scrollY;
  changing = true;
  try { change(); } finally { changing = false; }
  for (const animation of running) animation.cancel();
  running = [];
  const after = rects([...boxes(), ...pieces()]);

  for (const box of boxes()) {
    const from = before.get(box)?.height;
    const to = after.get(box)?.height;
    if (from === undefined || to === undefined || Math.abs(from - to) < 0.5) continue;
    // Cards glide across the tray and the bins, so those do not hide what does not fit yet.
    const clip = box === root || box.matches('button') ? { overflowY: ['clip', 'clip'] } : {};
    running.push(box.animate({ height: [`${from}px`, `${to}px`], ...clip }, TIMING));
  }
  for (const piece of pieces()) {
    const from = before.get(piece);
    const to = after.get(piece);
    if (!from || !to || (Math.abs(from.width - to.width) < 0.5 && Math.abs(from.height - to.height) < 0.5)) continue;
    // The place in the row has its final size at once, so that rows do not break anew on the way.
    const size = { width: [`${to.width}px`, `${to.width}px`], height: [`${to.height}px`, `${to.height}px`] };
    if (piece.parentElement) running.push(piece.parentElement.animate(size, TIMING));
    running.push(piece.animate({
      width: [`${from.width}px`, `${to.width}px`], height: [`${from.height}px`, `${to.height}px`], overflow: ['clip', 'clip'],
    }, TIMING));
  }
  // A page that was shorter for a moment may have lost its scroll position.
  if (scrollY !== scroll) scrollTo({ top: scroll, behavior: 'instant' });
  // Measured with the boxes at their old heights, so the two motions add up.
  const start = rects(pieces());
  for (const [piece, now] of start) {
    const from = before.get(piece);
    if (!from) continue;
    const [x, y] = [from.left - now.left, from.top - now.top];
    if (x || y) running.push(piece.animate({ transform: [`translate(${x}px, ${y}px)`, 'none'] }, TIMING));
  }
  if (!done) return;
  if (running.length) running[0].onfinish = done;
  else done();
}

/** Opens and closes a <details> smoothly. @param {HTMLDetailsElement} details @param {() => void} [fill] draws the content before it is measured */
export function smoothDetails(details, fill) {
  const summary = /** @type {HTMLElement} */ (details.querySelector('summary'));
  /** @type {Animation | undefined} */
  let animation;
  let closing = false;
  summary.addEventListener('click', event => {
    if (reducedMotion()) return;
    event.preventDefault();
    const from = details.getBoundingClientRect().height;
    animation?.cancel();
    closing = details.open && !closing;
    // Measured in the state it goes to; it stays open until it has closed.
    details.open = !closing;
    if (!closing) fill?.();
    const to = details.getBoundingClientRect().height;
    details.open = true;
    animation = details.animate({ height: [`${from}px`, `${to}px`], overflowY: ['clip', 'clip'] }, TIMING);
    animation.onfinish = () => {
      if (closing) details.open = false;
      closing = false;
    };
  });
}
