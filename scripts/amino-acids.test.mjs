import assert from 'node:assert/strict';
import test from 'node:test';
import { AMINO_ACIDS, CLASSES, CONFUSABLE, FACTS, GROUPS, SETS, essentiality } from '../src/views/amino-acids/data.mjs';
import { build, draw, formula, hydrogens } from '../src/views/amino-acids/structure.mjs';
import { FACETS, isSettled, next, openCards, parts, replay } from '../src/views/amino-acids/scheduler.mjs';
import { distractors, peptideOptions, question, readCode, readName } from '../src/views/amino-acids/questions.mjs';

// The standard table: codes, formulas, essentiality and metabolic fate, as in
// any biochemistry textbook. Kept apart from data.mjs, so a slip in one shows.
const TABLE = `
Gly G C2H5NO2 conditional glucogenic   Ala A C3H7NO2 nonessential glucogenic   Val V C5H11NO2 essential glucogenic
Leu L C6H13NO2 essential ketogenic     Ile I C6H13NO2 essential both           Ser S C3H7NO3 nonessential glucogenic
Thr T C4H9NO3 essential both           Cys C C3H7NO2S conditional glucogenic   Met M C5H11NO2S essential glucogenic
Asp D C4H7NO4 nonessential glucogenic  Glu E C5H9NO4 nonessential glucogenic   Asn N C4H8N2O3 nonessential glucogenic
Gln Q C5H10N2O3 conditional glucogenic Lys K C6H14N2O2 essential ketogenic     Arg R C6H14N4O2 conditional glucogenic
His H C6H9N3O2 essential glucogenic    Phe F C9H11NO2 essential both           Tyr Y C9H11NO3 conditional both
Trp W C11H12N2O2 essential both        Pro P C5H9NO2 conditional glucogenic`.trim().split(/\s+/);
const table = new Map(Array.from({ length: 20 }, (_, i) => TABLE.slice(i * 5, i * 5 + 5)).map(([id, ...rest]) => [id, rest]));

/**
 * A SMILES string (uppercase atoms, branches, = bonds, ring digits) as a graph
 * of heavy atoms, each labelled with its element and hydrogen count.
 */
function fromSmiles(smiles) {
  const atoms = [];
  const bonds = [];
  const stack = [];
  const open = new Map();
  let previous = -1;
  let order = 1;
  for (const character of smiles) {
    if (character === '(') stack.push(previous);
    else if (character === ')') previous = stack.pop();
    else if (character === '=') order = 2;
    else if (/\d/.test(character)) {
      if (open.has(character)) { bonds.push({ a: open.get(character).atom, b: previous, order: open.get(character).order * order }); open.delete(character); }
      else open.set(character, { atom: previous, order });
      order = 1;
    } else {
      atoms.push({ element: character });
      if (previous >= 0) bonds.push({ a: previous, b: atoms.length - 1, order });
      previous = atoms.length - 1;
      order = 1;
    }
  }
  assert.equal(open.size, 0, `unclosed ring in ${smiles}`);
  return { atoms, bonds, rings: [] };
}

/** Whether two molecules are the same graph of atoms labelled with element and hydrogens. */
function sameGraph(one, other) {
  const describe = molecule => {
    const counts = hydrogens(molecule);
    const labels = molecule.atoms.map((atom, index) => atom.element + counts[index]);
    const next = molecule.atoms.map(() => []);
    for (const { a, b } of molecule.bonds) { next[a].push(b); next[b].push(a); }
    return { labels, next };
  };
  const [p, q] = [describe(one), describe(other)];
  if (p.labels.length !== q.labels.length || one.bonds.length !== other.bonds.length) return false;
  const image = new Array(p.labels.length).fill(-1);
  const taken = new Set();
  const place = index => {
    if (index === image.length) return true;
    for (let candidate = 0; candidate < q.labels.length; candidate++) {
      if (taken.has(candidate) || p.labels[index] !== q.labels[candidate] || p.next[index].length !== q.next[candidate].length) continue;
      if (!p.next[index].every(neighbour => image[neighbour] < 0 || q.next[candidate].includes(image[neighbour]))) continue;
      image[index] = candidate; taken.add(candidate);
      if (place(index + 1)) return true;
      image[index] = -1; taken.delete(candidate);
    }
    return false;
  };
  return place(0);
}

test('the twenty amino acids match the standard table', () => {
  assert.equal(AMINO_ACIDS.length, 20);
  assert.equal(new Set(AMINO_ACIDS.map(acid => acid.letter)).size, 20);
  assert.equal(new Set(AMINO_ACIDS.map(acid => acid.wikidata)).size, 20);
  for (const acid of AMINO_ACIDS) {
    assert.deepEqual([acid.letter, acid.formula, acid.essential, acid.fate], table.get(acid.id), acid.id);
    assert.match(acid.wikidata, /^Q\d+$/);
    assert.ok(CLASSES.includes(acid.cls));
  }
  const count = scheme => Object.groupBy(AMINO_ACIDS, acid => essentiality(acid, scheme));
  assert.deepEqual(Object.entries(count('three')).map(([name, acids]) => [name, acids.length]).sort(),
    [['conditional', 6], ['essential', 9], ['nonessential', 5]]);
  assert.deepEqual(Object.entries(count('two')).map(([name, acids]) => [name, acids.length]).sort(), [['essential', 9], ['nonessential', 11]]);
  assert.deepEqual(GROUPS.flat().sort(), AMINO_ACIDS.map(acid => acid.id).sort());
});

for (const style of ['skeletal', 'fischer']) {
  test(`every ${style} drawing is the right molecule, evenly drawn`, () => {
    for (const acid of AMINO_ACIDS) {
      const molecule = build(acid[style]);
      assert.equal(formula(molecule), acid.formula, `${acid.id} formula`);
      assert.ok(sameGraph(molecule, fromSmiles(acid.smiles)), `${acid.id} is not ${acid.smiles}`);
      assert.equal(formula(fromSmiles(acid.smiles)), acid.formula, `${acid.id} reference`);
      for (const { a, b } of molecule.bonds) {
        const length = Math.hypot(molecule.atoms[a].x - molecule.atoms[b].x, molecule.atoms[a].y - molecule.atoms[b].y);
        assert.ok(Math.abs(length - 1) < 1e-9, `${acid.id} bond ${a}-${b} is ${length} long`);
      }
      molecule.atoms.forEach((atom, i) => molecule.atoms.slice(i + 1).forEach((other, j) => {
        assert.ok(Math.hypot(atom.x - other.x, atom.y - other.y) > 0.8, `${acid.id} atoms ${i} and ${i + 1 + j} overlap`);
      }));
      // The backbone leads every layout, which the side-chain drawing relies on.
      assert.deepEqual(molecule.atoms.slice(0, 5).map(atom => atom.element), ['C', 'C', 'O', 'O', 'N']);
    }
  });
}

test('leucine and isoleucine, and the acids and their amides, are told apart', () => {
  const molecule = id => build(AMINO_ACIDS.find(acid => acid.id === id).skeletal);
  for (const [one, other] of [['Leu', 'Ile'], ['Asp', 'Asn'], ['Glu', 'Gln'], ['Phe', 'Tyr'], ['Ser', 'Thr'], ['Val', 'Thr']]) {
    assert.equal(sameGraph(molecule(one), molecule(other)), false, `${one} and ${other}`);
  }
});

test('a drawing turns and flips without changing size, and can show the side chain alone', () => {
  const tryptophan = build(AMINO_ACIDS.find(acid => acid.id === 'Trp').skeletal);
  const upright = draw(tryptophan, { label: 'x' });
  assert.match(upright, /^<svg class="structure"[^>]* aria-label="x">/);
  assert.equal(upright.match(/<line/g).length, draw(tryptophan, { rotation: 137, mirror: true }).match(/<line/g).length);
  assert.notEqual(upright, draw(tryptophan, { rotation: 90 }));
  // Carbons are corners in a skeletal formula and written out in a Fischer-style one.
  const valine = AMINO_ACIDS.find(acid => acid.id === 'Val');
  assert.doesNotMatch(draw(build(valine.skeletal)), />C</);
  assert.match(draw(build(valine.fischer), { explicit: true }), />C<\/text><text[^>]*>H₃</);
  // Glycine's side chain is a hydrogen; proline's ring keeps the backbone nitrogen.
  const side = id => draw(build(AMINO_ACIDS.find(acid => acid.id === id).skeletal), { sideChain: true });
  assert.match(side('Gly'), />H</);
  assert.match(side('Pro'), />N</);
  assert.doesNotMatch(side('Ala'), />N</);
  assert.doesNotMatch(side('Ala'), />O</);
});

test('facts, sets and confusions name real amino acids', () => {
  const ids = new Set(AMINO_ACIDS.map(acid => acid.id));
  for (const { answer } of FACTS) assert.ok(ids.has(answer));
  for (const { members } of SETS) for (const member of members) assert.ok(ids.has(member));
  for (const [id, others] of Object.entries(CONFUSABLE)) {
    assert.ok(ids.has(id) && others.every(other => ids.has(other) && other !== id), id);
  }
  assert.deepEqual(Object.keys(CONFUSABLE).sort(), [...ids].sort());
  assert.deepEqual(SETS.find(set => set.id === 'ketogenicOnly').members.sort(),
    AMINO_ACIDS.filter(acid => acid.fate === 'ketogenic').map(acid => acid.id).sort());
});

test('glycine alone shows its hydrogen on a bond, clear of the dot', () => {
  for (const [layout, explicit] of [['skeletal', false], ['fischer', true]]) {
    const svg = draw(build(AMINO_ACIDS.find(acid => acid.id === 'Gly')[layout]), { sideChain: true, explicit });
    const at = (pattern) => svg.match(pattern).slice(1).map(Number);
    const [hx, hy] = at(/<text x="([-\d.]+)" y="([-\d.]+)">H</);
    const [cx, cy] = at(/<circle cx="([-\d.]+)" cy="([-\d.]+)"/);
    assert.ok(Math.hypot(hx - cx, hy - cy) > 25);
    assert.equal(svg.match(/<line/g).length, 1);
  }
});

// The schedule. Changing what these pin changes every learner's next cards.

const START = Date.UTC(2026, 0, 1, 12);
const MINUTE = 60_000;
const DAY = 86_400_000;
const intro = (id, at) => ({ at, data: { intro: id } });
const answer = (card, score, at, more = {}) => ({ at, score, data: { card, ...more } });
/** Introduced, then answered right twice: settled. */
const settle = (id, facets, at) => [intro(id, at), ...facets.flatMap(facet => [answer(`${id}/${facet}`, 1, at), answer(`${id}/${facet}`, 1, at + 15 * MINUTE)])]
  .sort((a, b) => a.at - b.at);
const play = (events, scheme = 'three') => replay([...events].sort((a, b) => a.at - b.at), scheme);
/** A repeatable random source. */
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('a learner who answers everything right meets the first group in turn', () => {
  const events = [];
  let at = START;
  let last;
  const steps = [];
  for (let step = 0; step < 14; step++) {
    last = next(replay(events, 'three'), last, new Date(at));
    steps.push(`${last.kind} ${last.cards.join()}`);
    events.push(last.kind === 'intro' ? intro(parts(last.cards[0]).first, at) : answer(last.cards[0], 1, at));
    at += 10_000;
  }
  assert.deepEqual(steps, [
    'intro Gly/name', 'intro Ala/name', 'ask Gly/name', 'ask Ala/name',
    'intro Val/name', 'intro Leu/name', 'ask Val/name', 'ask Leu/name',
    'intro Ile/name', 'ask Gly/code3', 'ask Ile/name', 'ask Ala/code3', 'ask Val/code3', 'ask Gly/name',
  ]);
});

test('the next group opens when all names are settled, and stays open after a slip', () => {
  const four = GROUPS[0].slice(0, 4).flatMap(id => settle(id, ['name'], START));
  const serine = progress => openCards(progress).includes('Ser/name');
  assert.equal(serine(play(four)), false);
  const all = [...four, ...settle('Ile', ['name'], START)];
  assert.equal(serine(play(all)), true);
  assert.equal(openCards(play(all))[0], 'Ser/name');
  const slipped = play([...all, answer('Gly/name', -2, START + DAY)]);
  assert.equal(isSettled(slipped, 'Gly/name'), false);
  assert.equal(serine(slipped), true);
  assert.equal(openCards(play(all)).includes('Asp/name'), false);
});

test('facets open one after the other, then facts and sets', () => {
  const open = facets => openCards(play(settle('Trp', facets, START)));
  assert.ok(!open(['name']).includes('Trp/code1'));
  assert.ok(!open(FACETS).includes('fact/gaba'));
  const everyone = AMINO_ACIDS.flatMap(({ id }) => settle(id, FACETS, START));
  assert.deepEqual(openCards(play(everyone)).sort(), [...FACTS.map(({ id }) => `fact/${id}`), ...SETS.map(({ id }) => `set/${id}`)].sort());
  const without = play(everyone.filter(({ data }) => data.card !== 'Leu/fate'));
  assert.ok(openCards(without).includes('set/sulfur'));
  assert.ok(!openCards(without).includes('set/bcaa'));
});

test('no new card while eight are unsettled, and practice goes on', () => {
  const ids = GROUPS[0];
  const events = [...ids.map(id => intro(id, START)), ...ids.map(id => answer(`${id}/name`, 1, START)), ...ids.slice(0, 3).map(id => answer(`${id}/code3`, 1, START))];
  const full = play(events);
  assert.deepEqual(openCards(full), []);
  const item = next(full, undefined, new Date(START + MINUTE));
  assert.equal(item.kind, 'ask');
  assert.ok(full.cards.has(item.cards[0]));
  assert.notDeepEqual(next(full, item, new Date(START + MINUTE)).cards, item.cards);
  assert.ok(openCards(play(events.slice(0, -1))).length);
});

test('due cards of one kind make a round, but not two of a kind running', () => {
  const now = new Date(START + 200 * DAY);
  const ids = [...GROUPS[0], ...GROUPS[1]];
  const classes = play(ids.map(id => answer(`${id}/class`, 1, START)));
  const sort = next(classes, undefined, now);
  assert.deepEqual([sort.kind, sort.facet, sort.cards.length], ['sort', 'class', 8]);
  assert.equal(next(classes, sort, now).kind, 'ask');
  assert.equal(next(play(ids.slice(0, 3).map(id => answer(`${id}/class`, 1, START))), undefined, now).kind, 'ask');
  for (const facet of ['name', 'code1']) {
    const progress = play(ids.map(id => answer(`${id}/${facet}`, 1, START)));
    const peptide = next(progress, undefined, now);
    assert.deepEqual([peptide.kind, peptide.facet, new Set(peptide.cards).size], ['peptide', facet, 3]);
    const after = next(progress, peptide, now);
    assert.equal(after.kind, 'ask');
    assert.ok(!peptide.cards.includes(after.cards[0]));
  }
});

test('answers about essentiality count under the other scheme only where the answer is the same', () => {
  const events = [answer('Gly/essential', 1, START, { scheme: 'three' }), answer('Val/essential', 1, START, { scheme: 'three' })];
  assert.deepEqual([...play(events, 'three').cards.keys()], ['Gly/essential', 'Val/essential']);
  assert.deepEqual([...play(events, 'two').cards.keys()], ['Val/essential']);
});

test('unknown cards and unscored answers are left out of the replay', () => {
  assert.equal(play([answer('Xxx/name', 1, START), answer('Gly/taste', 1, START), { at: START, data: { card: 'Gly/name' } }, { at: START }]).cards.size, 0);
});

// The questions.

test('every card gives a question with its right answer once among the options', () => {
  const events = AMINO_ACIDS.flatMap(({ id }) => settle(id, FACETS, START));
  const random = seeded();
  const keys = [...AMINO_ACIDS.flatMap(({ id }) => FACETS.map(facet => `${id}/${facet}`)), ...FACTS.map(({ id }) => `fact/${id}`), ...SETS.map(({ id }) => `set/${id}`)];
  for (const progress of [play([]), play(events)]) {
    for (const scheme of ['three', 'two']) for (const key of keys) for (let round = 0; round < 6; round++) {
      const asked = question(key, progress, scheme, random);
      assert.notEqual(asked.shows, asked.wants);
      if (asked.typed) { assert.notEqual(asked.wants, 'structure'); continue; }
      assert.equal(asked.options.filter(option => option === asked.right).length, 1, key);
      assert.equal(new Set(asked.options).size, asked.options.length);
      const { first, second } = parts(key);
      if (first === 'set') assert.equal(asked.options.filter(id => SETS.find(({ id }) => id === second).members.includes(id)).length, 1);
      if (asked.wants === 'name') assert.equal(asked.options.length, 4);
    }
  }
});

test('typing waits for a stable card', () => {
  const random = seeded(7);
  const typed = progress => Array.from({ length: 40 }, () => question('Gly/name', progress, 'three', random)).some(asked => asked.typed);
  assert.equal(typed(play(settle('Gly', ['name'], START))), false);
  assert.equal(typed(play([...settle('Gly', ['name'], START), answer('Gly/name', 1, START + 3 * DAY)])), true);
});

test('the learner\'s own wrong picks come back as options', () => {
  const progress = play([intro('Gly', START), answer('Gly/name', -2, START, { picked: 'Trp' })]);
  assert.ok(question('Gly/name', progress, 'three', seeded()).options.includes('Trp'));
  assert.ok(!distractors('Glu', [], new Set(), seeded(), ['Gln']).includes('Gln'));
});

test('a peptide\'s wrong options differ at every position in turn', () => {
  const random = seeded(3);
  const right = ['Leu', 'Ile', 'Val'];
  for (let round = 0; round < 50; round++) {
    const options = peptideOptions(right, play([]), 'code1', random);
    assert.equal(new Set(options.map(String)).size, 4);
    assert.equal(options.filter(option => String(option) === String(right)).length, 1);
    right.forEach((id, index) => assert.ok(options.some(option => option[index] !== id)));
  }
});

test('typed names forgive one letter, case and umlauts, but not another amino acid', () => {
  const names = new Map([['Asp', ['Asparaginsäure', 'Aspartat']], ['Asn', ['Asparagin']], ['Glu', ['Glutaminsäure', 'Glutamat']], ['Gln', ['Glutamin']], ['Ala', ['Alanin']], ['Val', ['Valin']]]);
  for (const [typed, id] of [['aspartat', 'Asp'], ['Asparaginsaeure', 'Asp'], ['Asparagin Säure', 'Asp'], ['asparagin', 'Asn'], ['Glutamin', 'Gln'], ['Glutamatt', 'Glu'],
    ['Alannin', 'Ala'], ['', undefined], ['Serin', undefined]]) {
    assert.equal(readName(typed, names), id, typed);
  }
  assert.deepEqual([readCode(' gln', 'code3'), readCode('q', 'code1'), readCode('B', 'code1')], ['Gln', 'Gln', undefined]);
});
