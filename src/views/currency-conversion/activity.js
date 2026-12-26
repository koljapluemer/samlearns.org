import { history, historyReady, learn, locale, localize, state, t, topics } from 'theadoc';
import { CLOSE, ROUGH, SPOT_ON, amountFor, answers, errorOf, lean, levelOf, liveRates, magnitudeSlip, nextDirection, parseAmount, place, quote, rateKnown, ruleOfThumb, scoreOf } from './model.mjs';
import { snapshot } from './rates.mjs';

/** @typedef {import('./model.mjs').Direction} Direction */
/** @typedef {import('./model.mjs').Size} Size */
/** @typedef {import('./model.mjs').Snapshot} Snapshot */
/** The currency the learner thinks in, and the one to get used to. @typedef {{ home: string, foreign: string }} Pair */
/** `hidden`: asked without the rate in view; `peeked`: the learner looked it up. @typedef {{ from: string, to: string, amount: number, rate: number, level: number, hidden: boolean, peeked: boolean }} Question */

const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
const prompt = $('#prompt');
const amountText = $('#amount');
const nameText = $('#name');
const rateText = $('#rate');
const peekButton = /** @type {HTMLButtonElement} */ ($('#peek'));
const guessInput = /** @type {HTMLInputElement} */ ($('#guess'));
const unit = $('#unit');
const checkButton = /** @type {HTMLButtonElement} */ ($('#check'));
const feedback = $('#feedback');
const nextButton = /** @type {HTMLButtonElement} */ ($('#next'));
const cloud = $('#cloud');
// The settings may move into the site's menu, out of this document: hold on to them.
const panel = $('[data-theadoc-settings-sidebar]');
const inputs = /** @type {NodeListOf<HTMLInputElement>} */ (panel.querySelectorAll('input'));
const input = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (panel.querySelector(`input[name="${name}"]`));
const ways = /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('[data-way]'));
const customRow = /** @type {HTMLElement} */ (panel.querySelector('[data-custom]'));
const customLabel = /** @type {HTMLElement} */ (panel.querySelector('[data-custom-label]'));
const rateStatus = /** @type {HTMLElement} */ (panel.querySelector('[data-rate-status]'));
const dialog = /** @type {HTMLDialogElement} */ ($('[data-theadoc-setup]'));
const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
const selects = { home: /** @type {HTMLSelectElement} */ (form.elements.namedItem('home')), foreign: /** @type {HTMLSelectElement} */ (form.elements.namedItem('foreign')) };
const setupStatus = /** @type {HTMLElement} */ (form.querySelector('[role="status"]'));
const resume = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-resume]'));
const change = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-change]'));
const cancel = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-theadoc-close]'));

localize();

const API = 'https://api.frankfurter.dev/v2/rates?base=EUR';
/** Rates are asked for again after this long (ms). Central banks publish once a working day. */
const FRESH = 12 * 3_600_000;
/** How many answers the background shows. */
const SHOWN = 60;
/** Offered first: currencies many people think in or travel to. */
const COMMON = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CNY', 'INR', 'TRY', 'EGP', 'THB', 'VND', 'IDR', 'MXN', 'BRL', 'AUD', 'CAD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'MAD', 'ZAR', 'KRW', 'AED'];
/** A first guess at the currency someone thinks in, by the region of their browser's language. */
const AT_HOME = { US: 'USD', GB: 'GBP', CH: 'CHF', LI: 'CHF', JP: 'JPY', CN: 'CNY', IN: 'INR', AU: 'AUD', CA: 'CAD', NZ: 'NZD', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', TR: 'TRY', BR: 'BRL', MX: 'MXN', KR: 'KRW', ZA: 'ZAR' };

const names = new Intl.DisplayNames(locale, { type: 'currency' });
const decimal = new Intl.NumberFormat(locale).formatToParts(1.5).find(part => part.type === 'decimal')?.value ?? '.';
/** @param {number} value @param {Intl.NumberFormatOptions} [options] */
const number = (value, options) => new Intl.NumberFormat(locale, options).format(value);
/** An amount with its currency; cents only where they matter. @param {number} value @param {string} code */
const money = (value, code) => `${number(value, value >= 1000 ? { maximumFractionDigits: 0 } : value >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 })}\u00a0${code}`;
const percent = (/** @type {number} */ share) => number(share, { style: 'percent', maximumFractionDigits: 0 });
const day = (/** @type {string} */ date) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {string} className @param {(Node | string)[]} children
 */
function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

// Exchange rates: the ones the view carries, newer ones kept from an earlier visit, and today's when the service answers.
/** @param {unknown} kept @returns {Snapshot | undefined} */
function usable(kept) {
  const { date, rates } = /** @type {Partial<Snapshot>} */ (kept ?? {});
  if (typeof date !== 'string' || date < snapshot.date || !rates || typeof rates !== 'object') return undefined;
  const known = Object.entries(rates).filter(([code, rate]) => Object.hasOwn(snapshot.rates, code) && typeof rate === 'number' && rate > 0);
  return { date, rates: { ...snapshot.rates, ...Object.fromEntries(known) } };
}
/** @type {Snapshot} */
let market = usable(state.get('rates')) ?? snapshot;
let fetchFailed = false;

async function refreshRates() {
  const fetched = Number(state.get('rates')?.fetched);
  if (Date.now() - fetched < FRESH || navigator.onLine === false) return;
  try {
    const response = await fetch(API);
    const live = response.ok ? liveRates(await response.json(), snapshot) : undefined;
    if (!live) throw new Error('No usable rates');
    market = live;
    fetchFailed = false;
    state.set('rates', { ...live, fetched: Date.now() });
  } catch {
    // Offline, blocked or changed: practice goes on with the rates at hand.
    fetchFailed = true;
  }
  showRateStatus();
}

const settings = {
  /** @returns {Direction} */
  direction: () => ['home', 'away'].includes(state.get('direction')) ? state.get('direction') : 'both',
  /** @returns {Size} */
  size: () => ['large', 'both'].includes(state.get('size')) ? state.get('size') : 'everyday',
  alwaysRate: () => state.get('alwaysRate') === true,
  /** The learner's own rates, by `one-many`. @returns {Record<string, number>} */
  custom: () => state.get('custom') ?? {},
};

/** @param {unknown} value @returns {Pair | undefined} */
function pairOf(value) {
  const { home, foreign } = /** @type {Partial<Pair>} */ (value ?? {});
  return typeof home === 'string' && typeof foreign === 'string' && home !== foreign
    && Object.hasOwn(snapshot.rates, home) && Object.hasOwn(snapshot.rates, foreign) ? { home, foreign } : undefined;
}
/** A link such as `#pair=EUR-TRY`: the currency to think in, then the other. */
function linkedPair() {
  const [home, foreign] = (new URLSearchParams(location.hash.slice(1)).get('pair') ?? '').toUpperCase().split('-');
  return pairOf({ home, foreign });
}

/** @type {Pair | undefined} */
let pair;
/** @type {Question | undefined} */
let current;
let phase = /** @type {'asking' | 'answered'} */ ('asking');
/** @type {('home' | 'away')[]} */
let recentWays = [];
let asked = 0;

/** The pair as people quote it, at the learner's own rate if there is one. */
function quoted() {
  const { home, foreign } = /** @type {Pair} */ (pair);
  const { one, many, rate } = quote(market.rates, home, foreign);
  const own = settings.custom()[`${one}-${many}`];
  return { one, many, rate: own > 0 ? own : rate, own: own > 0 };
}
/** What one unit of `from` is in `to`. @param {string} from */
function rateFrom(from) {
  const { one, rate } = quoted();
  return from === one ? rate : 1 / rate;
}

function showRateStatus() {
  if (!pair) return;
  const { own } = quoted();
  rateStatus.textContent = own ? t('rates.custom') : t(fetchFailed ? 'rates.kept' : 'rates.live', { date: day(market.date) });
}

function showRate() {
  const { one, many, rate } = quoted();
  rateText.textContent = t('rate', { one, many, rate: number(rate, { maximumSignificantDigits: 4 }) });
  // Once the learner converts well, the rate is theirs to remember: it shows on request, and with every answer.
  const hidden = Boolean(current?.hidden && !current.peeked && phase === 'asking');
  rateText.hidden = hidden;
  peekButton.hidden = !hidden;
}

/** Moves the focus along, but not on arrival, when the page may be busy elsewhere. @param {HTMLElement} node */
const focus = node => { if (asked > 1 || document.hasFocus()) node.focus({ preventScroll: true }); };

function advance() {
  if (!pair) return;
  const { home, foreign } = pair;
  asked += 1;
  const way = nextDirection(Math.random, settings.direction(), recentWays);
  recentWays = [...recentWays, way].slice(-3);
  const [from, to] = way === 'home' ? [foreign, home] : [home, foreign];
  const level = levelOf(history(), from, to);
  const amount = amountFor(Math.random, { perEuro: market.rates[from], size: settings.size(), level, avoid: current?.amount });
  current = { from, to, amount, rate: rateFrom(from), level, hidden: !settings.alwaysRate() && rateKnown(history(), home, foreign), peeked: false };
  phase = 'asking';
  prompt.textContent = t('prompt', { currency: to });
  amountText.textContent = money(amount, from);
  nameText.textContent = names.of(from) ?? '';
  unit.textContent = to;
  guessInput.value = '';
  guessInput.disabled = checkButton.disabled = false;
  guessInput.removeAttribute('aria-invalid');
  guessInput.setAttribute('aria-label', t('guess', { currency: names.of(to) ?? to }));
  checkButton.hidden = false;
  nextButton.hidden = true;
  feedback.replaceChildren();
  showRate();
  focus(guessInput);
}

/** The error scale with this answer on it: exact in the middle, the close range shaded. @param {number} error */
function scale(error) {
  const at = (/** @type {number} */ value) => `${(50 + 50 * place(value)).toFixed(2)}%`;
  const band = (/** @type {string} */ className, /** @type {number} */ reach) => {
    const node = element('i', className);
    node.style.insetInline = `${at(-reach / (1 + reach))} calc(100% - ${at(reach)})`;
    return node;
  };
  const mark = element('b', '');
  mark.style.insetInlineStart = at(error);
  const tick = (/** @type {number} */ value) => {
    const node = element('span', '', number(value, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' }));
    node.style.insetInlineStart = at(value);
    return node;
  };
  const track = element('div', 'track', band('rough', ROUGH), band('close', CLOSE), band('spot', SPOT_ON), mark);
  const ticks = element('div', 'ticks', tick(-0.25), tick(-0.1), tick(0), tick(0.1), tick(0.25));
  const node = element('div', 'scale', element('div', 'ends', element('span', '', t('scale.low')), element('span', '', t('scale.high'))), track, ticks);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function check() {
  if (!current || phase !== 'asking') return;
  const guess = parseAmount(guessInput.value, decimal);
  if (guess === null) {
    guessInput.setAttribute('aria-invalid', 'true');
    feedback.replaceChildren(element('p', 'note', t('guess.invalid')));
    guessInput.focus({ preventScroll: true });
    return;
  }
  phase = 'answered';
  const { from, to, amount, rate, level, peeked } = current;
  // The earlier answers in this direction, before this one joins them.
  const before = answers(history()).filter(trial => trial.from === from && trial.to === to).map(trial => trial.error);
  const exact = amount * rate;
  const error = errorOf(guess, exact);
  const score = scoreOf(error);
  learn({ about: topics, score, data: { from, to, amount, rate: Number(rate.toPrecision(6)), guess, level, ...peeked && { peeked } } });

  const verdict = element('p', `verdict ${score > 0 ? 'good' : 'off'}`, t(score === 2 ? 'verdict.spot' : score === 1 ? 'verdict.close' : score === -1 ? 'verdict.rough' : 'verdict.far'));
  const said = { guess: money(guess, to), percent: percent(Math.abs(error)) };
  const told = Math.abs(error) < 0.005 ? t('said.exact', said) : error > 0 ? t('said.high', said) : t('said.low', said);
  const notes = [];
  const slip = magnitudeSlip(guess, exact);
  const leaning = lean([...before, error]);
  if (slip) notes.push(t(slip > 0 ? 'slip.high' : 'slip.low', { factor: number(10 ** Math.abs(slip)) }));
  else if (leaning && score < 2) notes.push(t(leaning > 0 ? 'lean.high' : 'lean.low', { percent: percent(Math.abs(leaning)) }));
  const { op, factor } = ruleOfThumb(rate);
  notes.push(op === 'same' ? t('thumb.same') : t(op === 'times' ? 'thumb.times' : 'thumb.divide', { factor: number(factor) }));
  feedback.replaceChildren(verdict, element('p', 'told', `${told} ${t('exact', { amount: money(amount, from), exact: money(exact, to) })}`), scale(error),
    ...notes.map(text => element('p', 'note', text)));

  guessInput.disabled = true;
  guessInput.removeAttribute('aria-invalid');
  checkButton.hidden = true;
  nextButton.hidden = false;
  nextButton.focus({ preventScroll: true });
  showRate();
  drawCloud();
}

/** The background: the last answers with this pair, oldest to newest, by how far off they were. */
function drawCloud() {
  if (!pair) return;
  const { home, foreign } = pair;
  const shown = answers(history()).filter(trial => [trial.from, trial.to].every(code => code === home || code === foreign)).slice(-SHOWN);
  cloud.replaceChildren(...shown.map(({ error, score }, index) => {
    const dot = element('i', `s${score > 0 ? score : `m${-score}`}`);
    dot.style.insetInlineStart = `${(100 - (shown.length - index - 0.5) * 100 / SHOWN).toFixed(2)}%`;
    dot.style.top = `${(50 - 46 * place(error)).toFixed(2)}%`;
    return dot;
  }));
}

/** Shows the settings as they are, with the pair's names in them. */
function showSettings() {
  if (!pair) return;
  const { home, foreign } = pair;
  const { one, many, rate, own } = quoted();
  for (const node of ways) node.textContent = node.dataset.way === 'home' ? t('direction.way', { from: foreign, to: home }) : t('direction.way', { from: home, to: foreign });
  for (const node of inputs) {
    if (node.name === 'direction') node.checked = node.value === settings.direction();
    else if (node.name === 'size') node.checked = node.value === settings.size();
    else if (node.name === 'alwaysRate') node.checked = settings.alwaysRate();
    else if (node.name === 'custom') node.checked = own;
    else if (node.name === 'customRate' && panel.ownerDocument.activeElement !== node) node.value = own ? number(rate, { maximumSignificantDigits: 6, useGrouping: false }) : '';
  }
  customRow.hidden = !own;
  customLabel.textContent = t('settings.customRate', { one, many });
  showRateStatus();
}

/** Keeps the learner's own rate for this pair, or drops it. @param {number | undefined} rate */
function setCustom(rate) {
  const { one, many } = quote(market.rates, /** @type {Pair} */ (pair).home, /** @type {Pair} */ (pair).foreign);
  const { [`${one}-${many}`]: _, ...others } = settings.custom();
  state.set('custom', rate === undefined ? others : { ...others, [`${one}-${many}`]: rate });
}

for (const node of inputs) {
  node.onchange = () => {
    if (!pair) return;
    if (node.name === 'direction' || node.name === 'size') state.set(node.name, node.value);
    else if (node.name === 'alwaysRate') state.set('alwaysRate', node.checked);
    else if (node.name === 'custom') setCustom(node.checked ? Number(quoted().rate.toPrecision(4)) : undefined);
    else if (node.name === 'customRate') {
      const rate = parseAmount(node.value, decimal);
      if (rate === null || rate <= 0) node.setAttribute('aria-invalid', 'true');
      else { node.removeAttribute('aria-invalid'); setCustom(rate); }
    }
    showSettings();
    // The rate may show or hide at once; everything else belongs to the next question.
    if (node.name === 'alwaysRate') {
      if (current && phase === 'asking') current.hidden = !node.checked && rateKnown(history(), pair.home, pair.foreign);
      showRate();
    }
    else if (phase === 'asking') advance();
    if (node.name === 'custom' && node.checked) input('customRate').focus({ preventScroll: true });
    else node.focus({ preventScroll: true });
  };
}

checkButton.onclick = check;
peekButton.onclick = () => {
  if (!current || phase !== 'asking') return;
  current.peeked = true;
  showRate();
  guessInput.focus({ preventScroll: true });
};
nextButton.onclick = advance;
guessInput.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  check();
});
guessInput.addEventListener('input', () => guessInput.removeAttribute('aria-invalid'));

/** @param {Pair} chosen */
function start(chosen) {
  pair = chosen;
  state.set('pair', chosen);
  current = undefined;
  recentWays = [];
  if (dialog.open) dialog.close();
  showSettings();
  drawCloud();
  advance();
}

// The setup dialog: two currencies to choose, or the last pair to resume.
/** @param {HTMLSelectElement} select */
function fillCurrencies(select) {
  const option = (/** @type {string} */ code) => {
    const node = element('option', '', t('currency', { code, name: names.of(code) ?? code }));
    node.value = code;
    return node;
  };
  const group = (/** @type {string} */ label, /** @type {string[]} */ codes) => {
    const node = element('optgroup', '', ...codes.map(option));
    node.label = label;
    return node;
  };
  const all = Object.keys(snapshot.rates);
  select.replaceChildren(group(t('setup.common'), COMMON.filter(code => all.includes(code))), group(t('setup.all'), all));
}
fillCurrencies(selects.home);
fillCurrencies(selects.foreign);

/** @param {Pair} chosen */
function showPair({ home, foreign }) {
  selects.home.value = home;
  selects.foreign.value = foreign;
  setupStatus.textContent = '';
}
function firstPair() {
  let region;
  try { region = new Intl.Locale(navigator.language).maximize().region; } catch { /* An odd language tag: the euro will do. */ }
  const home = /** @type {Record<string, string>} */ (AT_HOME)[region ?? ''] ?? 'EUR';
  return { home, foreign: home === 'USD' ? 'EUR' : 'USD' };
}

// A click rather than the form's submit event, which a sandboxed frame blocks. Enter in the form arrives here too.
/** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]')).addEventListener('click', event => {
  event.preventDefault();
  const chosen = pairOf({ home: selects.home.value, foreign: selects.foreign.value });
  if (chosen) start(chosen);
  else setupStatus.textContent = t('setup.same');
});
for (const select of Object.values(selects)) select.onchange = () => { setupStatus.textContent = ''; };
cancel.onclick = () => dialog.close();
dialog.addEventListener('cancel', event => { if (!pair) event.preventDefault(); });
change.onclick = () => {
  form.hidden = false;
  resume.hidden = change.hidden = true;
  selects.foreign.focus();
};
panel.querySelector('[data-theadoc-open-setup]')?.addEventListener('click', () => {
  if (pair) showPair(pair);
  form.hidden = false;
  resume.hidden = change.hidden = true;
  cancel.hidden = false;
  dialog.showModal();
});
addEventListener('hashchange', () => {
  const linked = linkedPair();
  if (linked && !dialog.open) start(linked);
});

void (async () => {
  // The first question depends on the earlier answers.
  await historyReady();
  void refreshRates();
  const linked = linkedPair();
  const saved = pairOf(state.get('pair'));
  if (linked) { start(linked); return; }
  showPair(saved ?? firstPair());
  cancel.hidden = true;
  if (saved) {
    form.hidden = true;
    resume.hidden = change.hidden = false;
    resume.textContent = t('setup.resume', { pair: t('direction.way', { from: saved.foreign, to: saved.home }).replace('→', '↔') });
    resume.onclick = () => start(saved);
  }
  dialog.showModal();
})();
