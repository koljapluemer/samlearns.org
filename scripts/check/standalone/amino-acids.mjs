// Amino Acids: the first localized view, with rounds over several cards.
import assert from 'node:assert/strict';
import { check, copyOf, origin, readEvents, revisit, storeEvent } from './bench.mjs';
import { AMINO_ACIDS } from '../../../src/views/amino-acids/data.mjs';
import { FACETS } from '../../../src/views/amino-acids/scheduler.mjs';

const DAY = 86_400_000;
const own = async page => (await readEvents(page)).filter(event => event.source === 'theadoc/amino-acids').sort((a, b) => a.at - b.at);
const heading = scope => scope.locator('#prompt');
/** Waits until `count` of the view's events are stored. */
async function stored(page, count) {
  for (let tries = 0; tries < 100; tries++) {
    const events = await own(page);
    if (events.length >= count) return events;
    await page.waitForTimeout(50);
  }
  throw new Error(`Expected ${count} events`);
}
/** A learner who last practised some cards long ago, so that all are due. Opens a site page first, which can store. */
async function practised(page, keys, times = 1) {
  await page.goto(`${origin}learn/`);
  for (const id of new Set(keys.map(key => key.split('/')[0]))) {
    await storeEvent(page, { source: 'theadoc/amino-acids', at: Date.now() - 300 * DAY, about: [], data: { intro: id } });
  }
  for (let time = 0; time < times; time++) for (const card of keys) {
    await storeEvent(page, { source: 'theadoc/amino-acids', at: Date.now() - (200 - time) * DAY, about: [], score: 1, data: { card } });
  }
}

for (const [path, title, names] of [['', 'A new amino acid', ['Glycine', 'Alanine']], ['de/', 'Eine neue Aminosäure', ['Glycin', 'Alanin']]]) {
  await check(`amino-acids: /${path}amino-acids/ introduces, asks and keeps progress`, async page => {
    const url = `${origin}${path}amino-acids/`;
    await page.goto(url);
    const frame = page.frameLocator('#activity iframe');
    for (const name of names) {
      await frame.locator('.shown strong', { hasText: new RegExp(`^${name}$`) }).waitFor();
      assert.equal(await heading(frame).textContent(), title);
      await frame.locator('#exercise .primary').click();
    }
    // The first question is about glycine; its options are names or structures.
    await frame.locator('#options button').nth(3).waitFor();
    const formula = 'C2H5NO2';
    const byName = frame.locator('#options button', { hasText: new RegExp(`^${names[0]}$`) });
    const byStructure = frame.locator(`#options button:has(svg[aria-label$="${formula}"])`);
    await byName.or(byStructure).click();
    const events = await stored(page, 3);
    assert.deepEqual(events.map(event => event.data.intro ?? event.data.card), ['Gly', 'Ala', 'Gly/name']);
    assert.equal(events[2].score, 1);
    assert.ok(events[2].about.some(({ ref }) => ref === 'wikidata:Q620730'));
    await revisit(page, url);
    // Both are introduced, so the next question is about alanine.
    await frame.locator('#options button').nth(3).waitFor();
    assert.notEqual(await heading(frame).textContent(), title);
  });
}

// Glycine is asked either way at random; the lower half of the numbers picks names to choose from, the upper structures.
for (const [wants, from] of [['name', 0], ['structure', .5]]) {
  await check(`amino-acids: a wrong ${wants} is named beside the right one and waits`, async page => {
    await page.addInitScript(from => {
      const random = Math.random;
      Math.random = () => from + random() / 2;
    }, from);
    await page.goto(`${origin}amino-acids/view.html`);
    await page.locator('#exercise .primary').click();
    await page.locator('#exercise .primary').click();
    const options = page.locator('#options button');
    await options.nth(3).waitFor();
    assert.equal(await page.locator('#options.structures').count(), wants === 'structure' ? 1 : 0);
    const labels = await options.evaluateAll(nodes => nodes.map(node => node.querySelector('svg')?.getAttribute('aria-label') ?? node.textContent));
    await options.nth(labels.findIndex(text => !/^Glycine$|C2H5NO2/.test(text))).click();
    const last = (await stored(page, 3))[2];
    assert.equal(last.score, -2);
    const picked = AMINO_ACIDS.find(({ id }) => id === last.data.picked);
    assert.ok(picked);
    // Names are compared below the options; structures are named where they are.
    const [right, wrong] = wants === 'name'
      ? [page.locator('.compare .acid').first(), page.locator('.compare .acid').nth(1)]
      : [page.locator('#options .correct'), page.locator('#options .wrong')];
    assert.match(await right.locator('.names').textContent(), /Gly · G/);
    assert.ok((await wrong.locator('.names').textContent()).includes(`${picked.id} · ${picked.letter}`));
    assert.equal(await page.locator('.compare .acid').count(), wants === 'name' ? 2 : 0);
    await page.locator('#next').click();
    assert.equal(await page.locator('#feedback').textContent(), '');
  });
}

await check('amino-acids: a sort round scores each card on its own', async page => {
  const ids = ['Gly', 'Ala', 'Val', 'Leu', 'Ser'];
  await practised(page, ids.map(id => `${id}/class`));
  await page.goto(`${origin}amino-acids/view.html`);
  await page.locator('#bins').waitFor();
  assert.equal(await page.locator('#tray .card').count(), 5);
  // All into "Nonpolar", which is wrong for serine only.
  for (let n = 0; n < 5; n++) await page.getByRole('button', { name: 'Put into Nonpolar' }).click();
  await page.locator('#exercise .primary').click();
  assert.equal(await page.locator('.verdict').textContent(), '4 of 5 right');
  const events = (await stored(page, 15)).slice(-5);
  assert.deepEqual(Object.fromEntries(events.map(({ data, score }) => [data.card, score])),
    { 'Gly/class': 1, 'Ala/class': 1, 'Val/class': 1, 'Leu/class': 1, 'Ser/class': -2 });
  assert.equal(events.find(({ score }) => score < 0).data.picked, 'nonpolar');
});

await check('amino-acids: peptides are read from letters and from side chains', async page => {
  await practised(page, ['Gly/code1', 'Ala/code1', 'Val/code1']);
  await page.goto(`${origin}amino-acids/view.html`);
  await page.locator('.shown .code').waitFor();
  const names = { G: 'Glycine', A: 'Alanine', V: 'Valine' };
  const right = [...await page.locator('.shown .code').textContent()].map(letter => names[letter]).join(' – ');
  await page.locator('#options button', { hasText: right }).click();
  assert.deepEqual((await stored(page, 9)).slice(-3).map(({ score }) => score), [1, 1, 1]);
});

await check('amino-acids: both settings apply at once and are kept', async page => {
  await page.goto(`${origin}amino-acids/view.html`);
  await page.locator('#exercise .structure').waitFor();
  const letters = () => page.locator('#exercise .structure text').count();
  const skeletal = await letters();
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[value="fischer"]').check();
  assert.ok(await letters() > skeletal);
  await page.locator('input[value="two"]').check();
  await page.reload();
  await page.locator('#exercise .structure').waitFor();
  assert.ok(await letters() > skeletal);
  assert.ok(await page.locator('input[value="two"]').isChecked());
});

await check('amino-acids: the overview covers every card', async page => {
  await practised(page, ['Gly/name', 'Gly/code3']);
  await page.goto(`${origin}amino-acids/view.html`);
  await page.locator('#overview summary').click();
  await page.locator('#grid td').first().waitFor();
  assert.equal(await page.locator('#grid table').first().locator('td').count(), AMINO_ACIDS.length * FACETS.length);
  assert.equal(await page.locator('#grid td:not(:empty)').count(), 2);
});

await check('amino-acids: a copied file follows the browser language', async page => {
  const context = await page.context().browser().newContext({ locale: 'de-DE' });
  try {
    const copy = await context.newPage();
    await copy.goto(await copyOf('amino-acids'));
    await copy.locator('.shown strong', { hasText: /^Glycin$/ }).waitFor();
    assert.equal(await copy.evaluate(() => document.documentElement.lang), 'de');
  } finally {
    await context.close();
  }
});
