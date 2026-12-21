import { datasetPicker, datasetSession, datasetSetup, history, learn, loadProblem, localize, slot, state, t, topics } from 'theadoc';
import { TASKS, deckOf, evidence, isRight, isSettled, isWaiting, next, numberKnown, replay } from './model.mjs';
import { tilesFor } from './tiles.mjs';

/** @typedef {import('./model.mjs').Answer} Answer */
/** @typedef {import('./model.mjs').Choice} Choice */
/** @typedef {import('./model.mjs').Deck} Deck */
/** @typedef {import('./model.mjs').Entry} Entry */
/** @typedef {import('./model.mjs').Task} Task */
/** @typedef {import('./model.mjs').Token} Token */
/** A deck with the name its answers are stored under, and the numbers asked last. @typedef {{ deck: Deck, id: string, digits: boolean, recent: number[] }} Material */
/** @typedef {{ language: string, lang: string, dir: string, digits?: string }} Meta */
/** Recordings: `play` a number in one of the voices. @typedef {{ voices: string[], url: (voice: string, n: number) => Promise<string> }} Recordings */

const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (document.querySelector(selector));
const prompt = $('#prompt');
const exercise = $('#exercise');
const feedback = $('#feedback');
const nextButton = /** @type {HTMLButtonElement} */ ($('#next'));
const overview = $('#overview');
const lookedUp = $('#looked-up');

localize();
const recordings = slot('audio');
$('#credits').append(datasetPicker('words', { selectable: false }), datasetPicker(recordings, { selectable: false }));
const player = new Audio();

/** Right answers quicker than this (ms) count as easy. */
const FAST = { read: 4000, hear: 4000, say: 7000 };
/** How long a right answer stays (ms). */
const STAY = 1300;
/** From here a number counts as known in the overview: three parts of it at about 90% each. */
const KNOWN = 0.7;
/** One question in this many is about a digit, while there are digits to learn. */
const DIGIT_EVERY = 3;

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

const settings = {
  tasks: () => {
    const saved = state.get('tasks');
    const chosen = Array.isArray(saved) ? TASKS.filter(task => saved.includes(task)) : [];
    return chosen.length ? chosen : TASKS;
  },
  hints: () => state.get('hints') === true,
  digits: () => state.get('digits') !== false,
};

/** @param {{ meta: Meta, words: Material, digits: Material | undefined, opening: Promise<Recordings | undefined> }} data @param {AbortSignal} signal */
function run({ meta, words, digits, opening }, signal) {
  const replayed = (/** @type {Material} */ { deck, id }) => replay(history(), deck, id);
  /** @type {{ from: Material, choice: Choice } | undefined} */
  let current;
  /** @type {Recordings | undefined} */
  let audio;
  let opened = false;
  /** The skill the overview shows. @type {Task} */
  let skill = settings.tasks()[0];
  let phase = /** @type {'intro' | 'asking' | 'answered'} */ ('intro');
  let shownAt = 0;
  let asked = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** What the keyboard does while a question is open. @type {((key: string) => boolean) | undefined} */
  let onKey;

  /** Text in the language being learned. @template {HTMLElement} T @param {T} node @returns {T} */
  function foreign(node) {
    node.lang = meta.lang;
    node.dir = meta.dir;
    return node;
  }

  const entryOf = (/** @type {Deck} */ deck, /** @type {number} */ n) => /** @type {Entry} */ (deck.numbers.get(n));

  /**
   * Plays a number. Resolves once it has ended, or to why it did not play.
   * @param {number} n @param {string} [voice] @returns {Promise<'ended' | 'blocked' | 'failed' | 'stopped'>}
   */
  async function play(n, voice) {
    if (!audio) return 'failed';
    const { voices, url } = audio;
    try {
      const source = await url(voice ?? voices[Math.floor(Math.random() * voices.length)], n);
      if (signal.aborted) return 'stopped';
      player.src = source;
      const ended = new Promise(resolve => {
        player.onended = () => resolve('ended');
        player.onemptied = player.onpause = () => { if (!player.ended) resolve('stopped'); };
      });
      await player.play();
      return /** @type {'ended' | 'stopped'} */ (await ended);
    } catch (error) {
      const { name } = /** @type {Error} */ (error);
      return name === 'NotAllowedError' ? 'blocked' : name === 'AbortError' ? 'stopped' : 'failed';
    }
  }

  /** A number with the pieces it is made of. @param {Material} from @param {number} n @param {{ heading?: string, missed?: string[] }} [options] */
  function breakdown({ deck }, n, { heading, missed = [] } = {}) {
    const entry = entryOf(deck, n);
    const card = element('div', { className: 'breakdown' });
    if (heading) card.append(element('h3', { text: heading }));
    const whole = element('div', { className: 'whole' }, element('b', { text: String(n) }), foreign(element('span', { text: entry.text })));
    if (audio && deck === words.deck) {
      const listen = button('▶', () => void play(n), 'listen');
      listen.setAttribute('aria-label', t('listen', { n: String(n) }));
      whole.append(listen);
    }
    card.append(whole);
    if (entry.hint) card.append(element('span', { className: 'hint', text: entry.hint }));
    if (entry.tokens.length > 1) {
      card.append(foreign(element('ul', { className: 'pieces' }, ...entry.tokens.map(({ part, text }) => {
        const { value } = deck.parts.get(part) ?? {};
        return element('li', { className: missed.includes(part) ? 'missed' : '' }, element('span', { text }), element('small', { text: value === undefined ? '·' : String(value) }));
      }))));
    }
    return card;
  }

  /** Digits the learner reads well replace ours in what is to be built. @param {number} n */
  function written(n) {
    if (!digits || !settings.digits()) return String(n);
    const progress = replayed(digits);
    const all = [...String(n)];
    return all.every(digit => isSettled(digits.deck, progress, 'read', digit)) ? all.map(digit => entryOf(digits.deck, Number(digit)).text).join('') : String(n);
  }

  function advance() {
    clearTimeout(timer);
    const now = new Date();
    asked += 1;
    const drill = digits && settings.digits() && asked % DIGIT_EVERY === 0 && isWaiting(digits.deck, replayed(digits), 'read', now) ? digits : undefined;
    const from = drill ?? words;
    const progress = replayed(from);
    const possible = settings.tasks().filter(task => task !== 'hear' || audio);
    if (!drill && !possible.length && !opened) {
      show(t('loading'));
      void opening.then(() => { if (!signal.aborted) advance(); });
      return;
    }
    const choice = next(from.deck, progress, { recent: from.recent, tasks: drill || !possible.length ? ['read'] : possible, now });
    from.recent = [...from.recent, choice.n].slice(-2);
    current = { from, choice };
    drawOverview();
    // What can be understood already needs no introduction before it is built.
    if (choice.fresh.some(id => !progress.cards.has(`read/${id}`))) introduce();
    else ask();
  }

  /** Moves the focus along, but not on arrival, when the page may be busy elsewhere. @param {HTMLElement} node */
  const focus = node => { if (asked > 1 || document.hasFocus()) node.focus({ preventScroll: true }); };

  /** @param {string} title @param {Node[]} content */
  function show(title, ...content) {
    player.pause();
    prompt.textContent = title;
    exercise.replaceChildren(...content);
    feedback.replaceChildren();
    nextButton.hidden = true;
    onKey = undefined;
  }

  function introduce() {
    if (!current) return;
    const { from, choice: { n, fresh } } = current;
    phase = 'intro';
    const part = from.deck.parts.get(fresh[0]);
    const like = part?.like ? from.deck.parts.get(part.like) : undefined;
    const title = from.digits ? t('intro.digit') : part?.rule ? t('intro.rule') : like && like.value === part?.value ? t('intro.form') : t('intro.word');
    const done = button(t('intro.done'), ask, 'primary');
    show(title, breakdown(from, n),
      ...like && !like.rule ? [element('p', { className: 'note', text: t('intro.like', { word: like.text, value: String(like.value) }) })] : [], done);
    focus(done);
  }

  function ask() {
    if (!current) return;
    phase = 'asking';
    shownAt = performance.now();
    if (current.choice.task === 'say') askSay();
    else askNumber();
    focus(prompt);
  }

  /** The spoken number, played at once and again on request. @param {number} n */
  function spoken(n) {
    const asking = current;
    const voice = audio?.voices[Math.floor(Math.random() * audio.voices.length)];
    const note = element('p', { className: 'note' });
    note.setAttribute('role', 'status');
    let heard = false;
    const start = async () => {
      note.textContent = '';
      const result = await play(n, voice);
      if (current !== asking || phase !== 'asking') return;
      // The time to answer counts from the end of the first hearing.
      if (result === 'ended' && !heard) { heard = true; shownAt = performance.now(); }
      else if (result === 'blocked') note.textContent = t('audio.start');
      else if (result === 'failed') note.textContent = t('audio.failed');
    };
    const node = button(`▶ ${t('play')}`, () => void start());
    node.id = 'play';
    return { node: element('div', { className: 'shown' }, node, note), start };
  }

  /** From the written or spoken word to the digits. */
  function askNumber() {
    if (!current) return;
    const { from, choice: { n, task } } = current;
    const entry = entryOf(from.deck, n);
    const sound = task === 'hear' ? spoken(n) : undefined;
    const word = sound?.node ?? element('div', { className: 'shown' }, foreign(element('strong', { id: 'word', text: entry.text })));
    if (!sound && settings.hints() && entry.hint) word.append(element('span', { className: 'hint', text: entry.hint }));
    const typed = element('output', { id: 'typed' });
    typed.setAttribute('aria-label', t('typed'));
    let value = '';
    const check = button(t('check'), () => { if (value) answer(Number(value)); }, 'primary');
    const set = (/** @type {string} */ now) => {
      value = now.slice(0, 3);
      typed.textContent = value;
      check.disabled = !value;
    };
    set('');
    const press = (/** @type {string} */ digit) => set(value === '0' ? digit : value + digit);
    const erase = button('⌫', () => set(value.slice(0, -1)));
    erase.setAttribute('aria-label', t('key.delete'));
    const digit = (/** @type {string} */ key) => button(key, () => press(key));
    const keypad = element('div', { id: 'keypad' }, ...[...'123456789'].map(digit), erase, digit('0'));
    // The mouse leaves the focus where it is, so that Enter checks the answer rather than typing again.
    keypad.onmousedown = event => event.preventDefault();
    show(from.digits ? t('ask.digit') : sound ? t('ask.hear') : t('ask.read'), word, typed, keypad,
      element('div', { className: 'actions' }, button(t('unknown'), () => answer(null)), check));
    onKey = key => {
      if (/^[0-9]$/u.test(key)) press(key);
      else if (key === 'Backspace') set(value.slice(0, -1));
      else if (key === 'Enter' && value) answer(Number(value));
      else if (key === ' ' && sound) void sound.start();
      else return false;
      return true;
    };
    if (sound) void sound.start();
  }

  function askSay() {
    if (!current) return;
    const { from, choice: { n } } = current;
    const tiles = tilesFor(from.deck, n);
    /** @type {number[]} */
    let laid = [];
    const tray = foreign(element('div', { id: 'tray' }));
    tray.setAttribute('role', 'group');
    tray.setAttribute('aria-label', t('built'));
    const pool = foreign(element('div', { id: 'pool' }));
    pool.setAttribute('role', 'group');
    pool.setAttribute('aria-label', t('tiles'));
    const check = button(t('check'), () => { if (laid.length) answer(laid.map(index => tiles[index])); }, 'primary');
    const tile = (/** @type {number} */ index, /** @type {() => void} */ onclick) => {
      const { part, text } = tiles[index];
      const node = button(text, onclick, 'tile');
      const hint = from.deck.parts.get(part)?.hint;
      if (settings.hints() && hint) node.append(element('small', { text: hint }));
      return node;
    };
    const offered = tiles.map((_, index) => tile(index, () => lay(index)));
    pool.append(...offered);
    const update = () => {
      tray.replaceChildren(...laid.map((index, position) => {
        const node = tile(index, () => { laid = laid.filter((_, other) => other !== position); update(); prompt.focus({ preventScroll: true }); });
        node.setAttribute('aria-label', t('tile.remove', { word: tiles[index].text }));
        return node;
      }));
      offered.forEach((node, index) => {
        node.classList.toggle('used', laid.includes(index));
        node.disabled = laid.includes(index);
      });
      check.disabled = !laid.length;
    };
    const lay = (/** @type {number} */ index) => {
      if (laid.includes(index)) return;
      laid.push(index);
      update();
      // A tile that was used is gone; the keyboard goes on from the next one.
      (offered.find((node, other) => other > index && !node.disabled) ?? offered.find(node => !node.disabled) ?? check).focus({ preventScroll: true });
    };
    pool.onmousedown = event => event.preventDefault();
    update();
    show(t('ask.say'), element('div', { className: 'shown' }, element('strong', { id: 'number', text: written(n) })), tray, pool,
      element('div', { className: 'actions' }, button(t('unknown'), () => answer(null)), check));
    onKey = key => {
      if (/^[1-9]$/u.test(key) && Number(key) <= tiles.length) lay(Number(key) - 1);
      else if (key === 'Backspace') { laid.pop(); update(); }
      else if (key === 'Enter' && laid.length) answer(laid.map(index => tiles[index]));
      else return false;
      return true;
    };
  }

  /** @param {Answer} given */
  function answer(given) {
    if (!current || phase !== 'asking') return;
    phase = 'answered';
    onKey = undefined;
    const { from, choice: { task, n, fresh } } = current;
    const right = isRight(from.deck, n, given);
    // Never on the first meeting, when the answer was just in view.
    const fast = right && !fresh.length && performance.now() - shownAt < FAST[task];
    learn({ about: topics, score: right ? (fast ? 2 : 1) : -2, data: { dataset: from.id, task, n, answer: given, ...fast && { fast } } });

    for (const node of exercise.querySelectorAll('button')) node.disabled = true;
    exercise.querySelector('.actions')?.remove();
    exercise.querySelector('#keypad, #pool')?.remove();
    // The answer has a button of its own.
    exercise.querySelector('.shown:has(#play)')?.remove();
    if (given !== null) exercise.querySelector('#typed, #tray')?.classList.add(right ? 'correct' : 'wrong');
    else exercise.querySelector('#typed, #tray')?.remove();

    const { missed } = evidence(from.deck, n, given);
    const cards = [breakdown(from, n, { missed: right ? [] : missed, ...right ? {} : { heading: t('answer') } })];
    if (!right && typeof given === 'number' && from.deck.numbers.has(given)) cards.push(breakdown(from, given, { heading: t('answer.typed', { n: String(given) }) }));
    const joined = !right && missed.length === 1 && from.deck.parts.get(missed[0])?.rule;
    feedback.replaceChildren(
      ...given === null ? [] : [element('p', { className: 'verdict', text: right ? t('right') : t('wrong') })],
      ...joined ? [element('p', { className: 'note', text: t('answer.joined') })] : [],
      element('div', { className: 'answers' }, ...cards),
    );
    nextButton.hidden = false;
    nextButton.focus({ preventScroll: true });
    drawOverview();
    if (right) timer = setTimeout(advance, STAY);
  }

  /** What the learner can do by now, whether it was ever shown or not. */
  function drawOverview() {
    const { deck } = words;
    const progress = replayed(words);
    const now = new Date();
    const task = skill;
    for (const node of /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll('#skills button'))) {
      node.setAttribute('aria-pressed', String(node.dataset.task === task));
      node.onclick = () => { skill = /** @type {Task} */ (node.dataset.task); drawOverview(); };
    }
    let count = 0, unseen = 0;
    const cells = [...deck.numbers.keys()].map(n => {
      const p = numberKnown(deck, progress, task, n, now);
      const known = p >= KNOWN;
      const never = known && !progress.seen.has(`${task}/${n}`);
      count += Number(known);
      unseen += Number(never);
      const met = deck.partsOf.get(n)?.every(id => progress.cards.has(`${task}/${id}`));
      const level = known ? 'high' : met ? 'middle' : '';
      const node = button(String(n), () => lookedUp.replaceChildren(breakdown(words, n)), `${level}${never ? ' unseen' : ''}`);
      node.setAttribute('aria-label', `${n}, ${never ? t('legend.unseen') : known ? t('legend.known') : level ? t('legend.learning') : t('legend.closed')}`);
      return node;
    });
    const focused = [...$('#grid').children].indexOf(/** @type {Element} */ (document.activeElement));
    $('#grid').replaceChildren(...cells);
    if (focused >= 0) cells[focused].focus({ preventScroll: true });
    $('#summary').textContent = `${t('overview.count', { count, unseen })}. ${t('overview.help')}`;
    overview.hidden = false;
  }

  nextButton.onclick = advance;
  addEventListener('keydown', event => {
    if (!onKey || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]')) return;
    const target = /** @type {Element | null} */ (event.target);
    if (target?.closest?.('input, select, summary, a')) return;
    // Enter and space on a button press that button.
    if ((event.key === 'Enter' || event.key === ' ') && target?.closest?.('button')) return;
    if (onKey(event.key)) event.preventDefault();
  }, { signal });
  signal.addEventListener('abort', () => { clearTimeout(timer); player.pause(); });

  $('#script').hidden = !digits;
  if (meta.digits) $('#digits-label').textContent = t('settings.digits', { digits: `${meta.digits[0]}–${meta.digits.at(-1)}` });
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('#settings input'))) {
    const task = /** @type {Task} */ (input.value);
    input.checked = input.name === 'tasks' ? settings.tasks().includes(task) : input.name === 'hints' ? settings.hints() : settings.digits();
    input.onchange = () => {
      if (input.name === 'tasks') {
        const chosen = TASKS.filter(other => other === task ? input.checked : settings.tasks().includes(other));
        // One has to stay.
        if (!chosen.length) { input.checked = true; return; }
        state.set('tasks', chosen);
        if (!chosen.includes(skill)) skill = chosen[0];
      } else state.set(input.name, input.checked);
      const stays = input.name === 'tasks' && current && (current.from.digits || settings.tasks().includes(current.choice.task));
      if (phase === 'answered' || stays) drawOverview();
      else if (input.name === 'hints') { if (phase === 'asking') ask(); }
      else advance();
      input.focus({ preventScroll: true });
    };
  }

  lookedUp.replaceChildren();
  $('#audio-status').textContent = '';
  void opening.then(found => {
    if (signal.aborted) return;
    audio = found;
    opened = true;
    if (!found) $('#audio-status').textContent = t('audio.none');
  });
  advance();
}

void datasetSetup('words', () => datasetSession({
  slots: { words: 'required' },
  async load({ words: loaded }) {
    if (!loaded) throw new Error('Missing number words');
    const meta = /** @type {Meta} */ (loaded.meta);
    /** @type {Material} */
    const words = { deck: deckOf(await loaded.json('numbers.json')), id: loaded.id, digits: false, recent: [] };
    // The digits are a deck of their own, shared by the languages that write them.
    const each = [...meta.digits ?? ''].map((text, n) => ({ n, text }));
    /** @type {Material | undefined} */
    const digits = each.length ? {
      deck: deckOf({
        parts: each.map(({ n, text }) => ({ id: String(n), text, value: n })),
        numbers: each.map(({ n, text }) => ({ n, text, tokens: [{ part: String(n), text }] })),
      }),
      id: `digits/${meta.digits}`, digits: true, recent: [],
    } : undefined;
    // The recordings are large and not needed to begin.
    const id = `number-audio-${meta.language}`;
    recordings.select(id);
    const opening = recordings.load(id).then(async pack => {
      const { voices } = /** @type {{ voices: string[] }} */ (await pack.json('voices.json'));
      return { voices, url: (/** @type {string} */ voice, /** @type {number} */ n) => pack.blobUrl(`audio/${voice}/${n}.mp3`) };
    }).catch(() => undefined);
    return { meta, words, digits, opening };
  },
  start(data, _state, signal) {
    run(data, signal);
  },
  onStatus(status) {
    if (status.state === 'ready') return;
    overview.hidden = nextButton.hidden = true;
    feedback.replaceChildren();
    prompt.textContent = status.state === 'error' ? '' : t('loading');
    exercise.replaceChildren(...status.state === 'error' ? [loadProblem(status, t('load.failed'))] : []);
  },
}));
