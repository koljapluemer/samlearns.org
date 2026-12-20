import { history, historyReady, learn, locale, localize, state, t, topics } from 'theadoc';
import { retrievability } from 'theadoc/srs';
import { AMINO_ACIDS, BY_ID, FACTS, SETS } from './data.mjs';
import { fadeIn, morph, scrollBehavior, smoothDetails } from './motion.mjs';
import { categories, category, peptideOptions, question, readCode, readName } from './questions.mjs';
import { FACETS, next, parts, replay } from './scheduler.mjs';
import { build, draw } from './structure.mjs';

/** @typedef {import('./scheduler.mjs').Item} Item */
/** @typedef {import('./scheduler.mjs').Facet} Facet */
/** @typedef {import('./questions.mjs').Question} Question */
/** @typedef {import('./questions.mjs').Form} Form */

const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
const stage = $('#stage');
const prompt = $('#prompt');
const exercise = $('#exercise');
const feedback = $('#feedback');
const nextButton = /** @type {HTMLButtonElement} */ ($('#next'));
const overview = /** @type {HTMLDetailsElement} */ ($('#overview'));

localize();

// Settings.

/** @type {import('./scheduler.mjs').Scheme} */
let scheme = state.get('scheme') === 'two' ? 'two' : 'three';
/** @type {'skeletal' | 'fischer'} */
let drawing = state.get('drawing') === 'fischer' ? 'fischer' : 'skeletal';

for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('#settings input'))) {
  input.checked = input.value === (input.name === 'scheme' ? scheme : drawing);
  input.onchange = () => {
    state.set(input.name, input.value);
    if (input.name === 'scheme') scheme = input.value === 'two' ? 'two' : 'three';
    else drawing = input.value === 'fischer' ? 'fischer' : 'skeletal';
    drawOverview();
    // An open question is asked again in the new way; an answered one stays.
    if (current && !answered) present(current);
  };
}

// Small pieces.

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag @param {{ className?: string, id?: string, text?: string }} [options] @param {(Node | string)[]} children
 */
function element(tag, { className, id, text } = {}, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (id) node.id = id;
  if (text !== undefined) node.textContent = text;
  node.append(...children);
  return node;
}

/** @param {string} text @param {() => void} onclick @param {string} [className] */
function button(text, onclick, className) {
  const node = element('button', { text, className });
  node.type = 'button';
  node.onclick = onclick;
  return node;
}

/** @param {string} id */
const acidOf = id => /** @type {import('./data.mjs').AminoAcid} */ (BY_ID.get(id));
/** @param {string} id */
const nameOf = id => t(`aa.${id}`);
/** @param {string} id */
const spellings = id => [nameOf(id), ...(t.has(`aa.${id}.also`) ? t(`aa.${id}.also`).split(',') : [])];
const NAMES = new Map(AMINO_ACIDS.map(({ id }) => [id, spellings(id)]));

/** @param {Facet} facet @param {string} value */
function categoryName(facet, value) {
  if (facet === 'class') return t(`class.${value}`);
  return facet === 'essential' ? t(`essential.${value}`) : t(`fate.${value}`);
}

/** @param {string} id @param {{ turned?: boolean, sideChain?: boolean, label?: string }} [options] */
function structure(id, { turned = false, sideChain = false, label } = {}) {
  const acid = acidOf(id);
  const holder = document.createElement('template');
  // The drawing is made here from the view's own data and messages.
  holder.innerHTML = draw(build(acid[drawing]), {
    explicit: drawing === 'fischer', sideChain,
    rotation: turned ? Math.floor(Math.random() * 12) * 30 : 0, mirror: turned && Math.random() < 0.5,
    label: label ?? t('structure', { formula: acid.formula }),
  });
  return /** @type {SVGElement} */ (holder.content.firstElementChild);
}

/** An amino acid in one of its forms. @param {string} id @param {Form} form @param {boolean} turned @returns {Node} */
function written(id, form, turned) {
  if (form === 'structure') return structure(id, { turned });
  if (form === 'name') return element('span', { text: nameOf(id) });
  return element('span', { className: 'code', text: form === 'code3' ? id : acidOf(id).letter });
}

/** The name and codes of an amino acid. @param {string} id */
const names = id => element('span', { className: 'names' }, element('strong', { text: nameOf(id) }),
  element('span', { className: 'codes', text: `${id} · ${acidOf(id).letter}` }));

/** Everything that names an amino acid, with a heading. @param {string} id @param {string} [heading] @param {string} [more] */
function profile(id, heading, more) {
  const card = element('div', { className: 'acid' });
  if (heading) card.append(element('h2', { text: heading }));
  card.append(structure(id), names(id));
  if (more) card.append(element('p', { text: more }));
  return card;
}

// The session.

/** @type {Item | undefined} */
let current;
let answered = false;
let shownAt = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;
const FAST = { pick: 4000, type: 7000 };

const progress = () => replay(history(), scheme);

/**
 * Records one answered card. A right answer is easy when it was fast, but not
 * the first time, when it may be a lucky guess or still in view.
 * @param {string} card @param {string} about @param {boolean} right @param {Record<string, unknown>} data @param {boolean} [fast]
 */
function record(card, about, right, data, fast = false) {
  const known = fast && progress().cards.has(card);
  learn({
    about: [{ ref: `wikidata:${acidOf(about).wikidata}`, label: nameOf(about) }, ...topics],
    score: right ? (known ? 2 : 1) : -2,
    data: { card, ...data, ...(parts(card).second === 'essential' ? { scheme } : {}) },
  });
}

function advance() {
  clearTimeout(timer);
  present(next(progress(), current));
  prompt.focus({ preventScroll: true });
  prompt.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
}
nextButton.onclick = advance;

/** Shows what follows an answer. @param {boolean} wait whether the learner goes on by themself */
function settle(wait) {
  answered = true;
  drawOverview();
  if (!wait) {
    timer = setTimeout(advance, 900);
    return;
  }
  nextButton.hidden = false;
  nextButton.focus({ preventScroll: true });
  fadeIn(nextButton);
}

/** Shows the outcome of an answer, with room for it opening up. @param {() => void} change */
function reveal(change) {
  morph(stage, () => { change(); fadeIn(feedback); }, () => {
    if (!nextButton.hidden) nextButton.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  });
}

/** @param {boolean} right */
const verdict = right => element('p', { className: 'verdict', text: right ? t('feedback.right') : t('feedback.wrong') });

/** @param {Item} item */
function present(item) {
  clearTimeout(timer);
  const first = !current;
  current = item;
  answered = false;
  const show = () => {
    nextButton.hidden = true;
    nextButton.classList.add('primary');
    feedback.replaceChildren();
    exercise.replaceChildren();
    if (item.kind === 'intro') introduce(parts(item.cards[0]).first);
    else if (item.kind === 'ask') ask(question(item.cards[0], progress(), scheme));
    else if (item.kind === 'sort') sort(item.facet, item.cards.map(card => parts(card).first));
    else peptide(item.facet, item.cards.map(card => parts(card).first));
  };
  if (first) show();
  else {
    morph(stage, show);
    fadeIn(prompt, exercise);
  }
  shownAt = performance.now();
}

/** @param {string} id */
function introduce(id) {
  prompt.textContent = t('intro.title');
  const go = button(t('intro.next'), () => {
    learn({ about: [{ ref: `wikidata:${acidOf(id).wikidata}`, label: nameOf(id) }, ...topics], data: { intro: id } });
    advance();
  }, 'primary');
  exercise.append(element('div', { className: 'shown' }, structure(id), element('strong', { text: nameOf(id) }),
    element('span', { className: 'codes', text: `${id} · ${acidOf(id).letter}` })), go);
}

/** @param {Facet} facet @returns {string | undefined} */
function hint(facet) {
  if (facet === 'fate') return t('hint.fate');
  if (facet === 'essential') return scheme === 'two' ? t('hint.essential2') : t('hint.essential3');
  return undefined;
}

/** @param {Question} asked */
function ask(asked) {
  const { card, about, shows, wants, turned, right } = asked;
  const { first, second } = parts(card);
  const isCategory = wants === 'class' || wants === 'essential' || wants === 'fate';
  if (shows === 'fact') prompt.textContent = t(`fact.${second}`);
  else if (shows === 'set') prompt.textContent = t(`set.${second}`);
  else {
    prompt.textContent = asked.typed ? t(`type.${wants}`) : t(`ask.${wants}`);
    const shown = element('div', { className: 'shown' });
    if (shows === 'both') shown.append(structure(about), element('strong', { text: nameOf(about) }));
    else if (shows === 'structure') shown.append(structure(about, { turned }));
    else shown.append(element('strong', {}, written(about, shows, false)));
    exercise.append(shown);
  }
  const explanation = isCategory ? hint(wants) : undefined;
  if (explanation) exercise.append(element('p', { className: 'hint', text: explanation }));

  /** @param {string | undefined} picked @param {string} [typed] */
  function grade(picked, typed) {
    if (answered) return;
    const correct = picked === right;
    record(card, about, correct, { exercise: asked.typed ? 'type' : 'pick', shows, wants, ...(correct || !picked ? {} : { picked }) },
      performance.now() - shownAt < (asked.typed ? FAST.type : FAST.pick));
    feedback.append(verdict(correct));
    // What the fact or group is about, whether or not the answer was right.
    let note;
    if (first === 'fact') note = t(`fact.${second}.note`);
    if (first === 'set') {
      const members = SETS.find(({ id }) => id === second)?.members ?? [];
      note = t('set-members', { members: new Intl.ListFormat(locale).format(members.map(nameOf)) });
    }
    if (correct) {
      // A forgiven slip of the pen: show how it is written.
      if (typed !== undefined && wants === 'name') feedback.append(element('strong', { text: nameOf(right) }));
    } else if (isCategory) {
      // Asked by name alone, the structure helps to see why.
      if (shows === 'name') feedback.append(element('div', { className: 'compare' }, profile(about, t('feedback.answer'), categoryName(wants, right))));
    } else if (wants !== 'structure') {
      // Structures to choose from are named where they are.
      const compare = element('div', { className: 'compare' }, profile(right, t('feedback.answer')));
      if (picked) compare.append(profile(picked, t('feedback.picked')));
      feedback.append(compare);
    }
    if (note) feedback.append(element('p', { text: note }));
    settle(!correct || note !== undefined);
  }

  if (asked.typed) {
    const form = element('form');
    const input = element('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-labelledby', 'prompt');
    const submit = element('button', { className: 'primary', text: t('check') });
    const read = () => (wants === 'code3' || wants === 'code1' ? readCode(input.value, wants) : readName(input.value, NAMES));
    const finish = (/** @type {string | undefined} */ picked) => {
      reveal(() => grade(picked, input.value));
      for (const control of form.elements) /** @type {HTMLButtonElement} */ (control).disabled = true;
      input.classList.add(picked === right ? 'correct' : 'wrong');
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (!answered && input.value.trim()) finish(read());
    };
    form.append(input, submit, button(t('type.giveUp'), () => finish(undefined)));
    exercise.append(form);
    // After the prompt took the focus.
    queueMicrotask(() => { if (document.hasFocus()) input.focus({ preventScroll: true }); });
    return;
  }

  const options = element('div', { id: 'options', className: isCategory ? 'categories' : wants === 'structure' ? 'structures' : '' });
  options.setAttribute('role', 'group');
  options.setAttribute('aria-labelledby', 'prompt');
  const buttons = asked.options.map(option => {
    const node = button('', () => {
      reveal(() => {
        grade(option);
        if (wants !== 'structure' || option === right) return;
        asked.options.forEach((other, index) => {
          if (other !== right && other !== option) return;
          const label = names(other);
          buttons[index].append(label);
          fadeIn(label);
        });
      });
      buttons.forEach((other, index) => {
        other.disabled = true;
        if (asked.options[index] === right) other.classList.add('correct');
        else if (other === node) other.classList.add('wrong');
      });
    });
    node.append(isCategory ? categoryName(wants, option) : written(option, /** @type {Form} */ (wants), turned));
    return node;
  });
  options.append(...buttons);
  exercise.append(options);
}

/** @param {Facet} facet @param {string[]} ids */
function peptide(facet, ids) {
  const fromCode = facet === 'code1';
  prompt.textContent = fromCode ? t('peptide.code1') : t('peptide.name');
  if (fromCode) {
    exercise.append(element('div', { className: 'shown' }, element('strong', { className: 'code', text: ids.map(id => acidOf(id).letter).join('') })));
  } else {
    exercise.append(element('div', { className: 'peptide' },
      ...ids.map((id, index) => structure(id, { sideChain: true, label: t('sideChain', { number: index + 1 }) }))),
    element('p', { className: 'hint', text: t('peptide.help') }));
  }
  const sequence = (/** @type {string[]} */ option) => option.map(id => (fromCode ? nameOf(id) : id)).join(' – ');
  const choices = peptideOptions(ids, progress(), facet);
  const isRight = (/** @type {string[]} */ option) => option.every((id, index) => id === ids[index]);
  const options = element('div', { id: 'options' });
  options.setAttribute('role', 'group');
  options.setAttribute('aria-labelledby', 'prompt');
  const buttons = choices.map(option => {
    const node = button(sequence(option), () => {
      if (answered) return;
      ids.forEach((id, index) => {
        const correct = option[index] === id;
        record(`${id}/${facet}`, id, correct, { exercise: 'peptide', ...(correct ? {} : { picked: option[index] }) });
      });
      buttons.forEach((other, index) => {
        other.disabled = true;
        if (isRight(choices[index])) other.classList.add('correct');
        else if (other === node) other.classList.add('wrong');
      });
      reveal(() => {
        feedback.append(verdict(isRight(option)));
        ids.forEach((id, index) => {
          if (option[index] !== id) feedback.append(element('div', { className: 'compare' }, profile(id, t('feedback.answer')), profile(option[index], t('feedback.picked'))));
        });
        settle(!isRight(option));
      });
    });
    return node;
  });
  options.append(...buttons);
  exercise.append(options);
}

/** @param {Facet} facet @param {string[]} ids */
function sort(facet, ids) {
  prompt.textContent = facet === 'class' ? t('sort.class') : facet === 'essential' ? t('sort.essential') : t('sort.fate');
  /** @type {Map<string, string>} */
  const placed = new Map();
  /** @type {string | undefined} */
  let selected = ids[0];
  const tray = element('ul', { id: 'tray' });
  tray.setAttribute('aria-label', t('sort.tray'));
  const bins = element('div', { id: 'bins' });
  const check = button(t('check'), () => { if (!answered) reveal(finish); }, 'primary');

  const cards = new Map(ids.map(id => {
    const node = button(nameOf(id), () => {
      if (answered) return;
      const bin = placed.get(id);
      // A tap on a card lying in a group, with another card in hand, means the group.
      if (bin !== undefined && selected !== undefined && selected !== id) place(bin);
      else { selected = selected === id ? undefined : id; update(); }
    }, 'card');
    return [id, node];
  }));
  const items = new Map([...cards].map(([id, node]) => [id, element('li', {}, node)]));
  const lists = new Map(categories(facet, scheme).map(value => {
    const name = categoryName(facet, value);
    const list = element('ul');
    list.setAttribute('aria-label', name);
    const target = button(name, () => {});
    target.setAttribute('aria-label', t('sort.place', { group: name }));
    const bin = element('div', { className: 'bin' }, target, list);
    bin.onclick = event => {
      if (!(event.target instanceof Element && event.target.closest('.card'))) place(value);
    };
    bins.append(bin);
    return [value, list];
  }));

  /** @param {string} value */
  function place(value) {
    if (answered || selected === undefined) return;
    placed.set(selected, value);
    selected = ids.find(id => !placed.has(id));
    morph(stage, update);
  }
  function update() {
    for (const [id, node] of cards) {
      const home = lists.get(placed.get(id) ?? '') ?? tray;
      const item = /** @type {HTMLElement} */ (items.get(id));
      if (item.parentElement !== home) home.append(item);
      node.setAttribute('aria-pressed', String(id === selected));
    }
    check.disabled = placed.size < ids.length;
  }
  function finish() {
    let right = 0;
    for (const id of ids) {
      const value = category(id, facet, scheme);
      const picked = placed.get(id);
      const correct = picked === value;
      if (correct) right++;
      record(`${id}/${facet}`, id, correct, { exercise: 'sort', ...(correct ? {} : { picked }) });
      const node = /** @type {HTMLElement} */ (cards.get(id));
      node.classList.add(correct ? 'correct' : 'wrong');
      node.setAttribute('aria-pressed', 'false');
      if (!correct) {
        const belongs = element('small', { text: t('sort.belongs', { group: categoryName(facet, value) }) });
        node.append(belongs);
        fadeIn(belongs);
      }
    }
    check.hidden = true;
    feedback.append(element('p', { className: 'verdict', text: t('sort.result', { right, total: ids.length }) }));
    settle(true);
  }

  const explanation = hint(facet);
  exercise.append(element('p', { className: 'hint', text: t('sort.help') }), tray, bins);
  if (explanation) exercise.append(element('p', { className: 'hint', text: explanation }));
  exercise.append(check);
  update();
}

// The overview.

function drawOverview() {
  if (!overview.open) return;
  const { cards } = progress();
  const now = new Date();
  /** @param {string} key */
  const cell = key => {
    const card = cards.get(key);
    const node = element('td');
    if (!card) {
      node.title = t('overview.unseen');
      return node;
    }
    const recall = retrievability(card, now);
    node.className = recall >= 0.9 ? 'high' : recall >= 0.7 ? 'middle' : 'low';
    node.textContent = String(Math.round(recall * 100));
    return node;
  };
  /** @param {string} text @param {'row' | 'col'} scope */
  const header = (text, scope) => {
    const node = element('th', { text });
    node.scope = scope;
    return node;
  };
  const acids = element('table', {},
    element('thead', {}, element('tr', {}, header(t('overview.acid'), 'col'), ...FACETS.map(facet => header(t(`overview.${facet}`), 'col')))),
    element('tbody', {}, ...AMINO_ACIDS.map(({ id }) => element('tr', {}, header(nameOf(id), 'row'), ...FACETS.map(facet => cell(`${id}/${facet}`))))));
  const more = element('table', { className: 'facts' },
    element('caption', { text: t('overview.more') }),
    element('tbody', {}, ...FACTS.map(({ id }) => element('tr', {}, header(t(`fact.${id}`), 'row'), cell(`fact/${id}`))),
      ...SETS.map(({ id }) => element('tr', {}, header(t(`set.${id}`), 'row'), cell(`set/${id}`)))));
  $('#grid').replaceChildren(acids, more);
}
overview.ontoggle = drawOverview;
smoothDetails(overview, drawOverview);
smoothDetails(/** @type {HTMLDetailsElement} */ ($('#settings')));

void historyReady().then(() => present(next(progress(), undefined)));
