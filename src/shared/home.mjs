// The front page: fills the recent row from what this learner opened lately,
// and gives mouse users arrow buttons to scroll a row. The rows are built ahead
// of time and scroll without this script.
import { cardHTML } from './card.mjs';
import { readOpened } from './storage.mjs';
import { t } from './i18n.mjs';

const { root = '' } = document.documentElement.dataset;

const arrowIcon = step => `<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${step < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'}"/></svg>`;

/** @param {HTMLElement} scroller */
function addArrows(scroller) {
  const row = scroller.querySelector('.home-row');
  const title = scroller.closest('section')?.querySelector('h2')?.textContent ?? '';
  const arrows = [-1, 1].map(step => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'home-arrow btn btn-circle btn-sm border-base-300 bg-base-100 shadow-sm';
    button.dataset.step = String(step);
    button.setAttribute('aria-label', step < 0 ? t('home.scrollBack', { title }) : t('home.scrollForward', { title }));
    button.innerHTML = arrowIcon(step);
    button.addEventListener('click', () => row.scrollBy({ left: step * row.clientWidth * 0.9, behavior: 'smooth' }));
    scroller.append(button);
    return button;
  });
  const update = () => {
    arrows[0].hidden = row.scrollLeft <= 1;
    arrows[1].hidden = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  };
  row.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(row);
}

/**
 * @param {{ view: string }[]} opened most recent first
 * @param {Map<string, { path: string, label: string, description: string, preview?: string }>} cards
 */
function fillRecent(opened, cards) {
  const section = /** @type {HTMLElement | null} */ (document.querySelector('[data-row="recent"]'));
  if (!section) return;
  const limit = Number(section.dataset.limit) || 20;
  const shown = opened.map(({ view }) => cards.get(`${view}/`)).filter(item => item !== undefined).slice(0, limit);
  if (!shown.length) return;
  /** @type {HTMLElement} */ (section.querySelector('.home-row')).innerHTML = shown.map(({ path, label, description, preview }) =>
    cardHTML({ href: `./${path}`, title: label, description, image: preview ? root + preview : undefined })).join('');
  section.hidden = false;
}

const finePointer = matchMedia('(pointer: fine)').matches;
const [opened, index] = await Promise.all([
  readOpened().catch(() => []),
  fetch('./learn/search-index.json').then(response => response.json()).catch(() => []),
]);
const cards = new Map(index.map(item => [item.path, item]));
fillRecent(opened, cards);
if (finePointer) for (const scroller of document.querySelectorAll('.home-scroller')) addArrows(/** @type {HTMLElement} */ (scroller));
