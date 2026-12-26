// Number words: understanding and building numbers from their parts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, copyOf, origin, readEvents, revisit, storeEvent } from './bench.mjs';

const DAY = 86_400_000;
const source = 'theadoc/number-words';
const words = code => JSON.parse(readFileSync(new URL(`../../../src/datasets/number-words-${code}/files/numbers.json`, import.meta.url), 'utf8')).numbers;
const url = (code, base = origin) => `${base}number-words/view.html#words=number-words-${code}`;
const own = async page => (await readEvents(page)).filter(event => event.source === source).sort((a, b) => a.at - b.at);
async function stored(page, count) {
  for (let tries = 0; tries < 100; tries++) {
    const events = await own(page);
    if (events.length >= count) return events;
    await page.waitForTimeout(50);
  }
  throw new Error(`Expected ${count} events`);
}
/** A learner who understood these numbers on several earlier days, the last one `ago` days back. */
async function practised(page, code, numbers, ago = 0, task = 'read') {
  await page.goto(`${origin}learn/`);
  const list = words(code);
  let step = 0;
  for (const back of [3, 2, 1]) for (const n of numbers) {
    const answer = task === 'read' ? n : list[n].tokens;
    await storeEvent(page, { source, at: Date.now() - (back + ago) * DAY + step++ * 1000, about: [], score: 1, data: { dataset: `number-words-${code}`, task, n, answer } });
  }
}
/** Chooses the one skill that is practised, in the settings, without the digits in between. */
async function only(page, task, digits = false) {
  await page.locator('.theadoc-settings-open').click();
  if (!digits && await page.locator('input[name="digits"]').isVisible()) await page.locator('input[name="digits"]').uncheck();
  await page.locator(`input[value="${task}"]`).check();
  for (const other of ['read', 'hear', 'say']) if (other !== task) await page.locator(`input[value="${other}"]`).uncheck();
  await page.locator('.theadoc-settings-close').click();
}
/** How well the background says a number is known. */
const known = (page, n) => page.locator('#grid i').nth(n).evaluate(cell => Number(cell.style.getPropertyValue('--known')));
/** The number asked for by its word. */
const asked = async (page, code) => {
  const text = await page.locator('#word').textContent();
  return words(code).find(entry => entry.text === text).n;
};

await check('number-words: setup, a first word, and progress that is kept', async page => {
  await page.goto(`${origin}de/number-words/`);
  const frame = page.frameLocator('#activity iframe');
  await frame.getByText('Zahlen in welcher Sprache?').waitFor();
  assert.equal(await frame.locator('.theadoc-choice-list label').count(), 4);
  await frame.locator('.theadoc-choice-list label', { hasText: 'Italian' }).click();
  await frame.getByRole('button', { name: 'Start' }).click();
  await frame.locator('#exercise .breakdown').waitFor();
  assert.equal(await frame.locator('#prompt').textContent(), 'Ein neues Wort');
  await frame.getByRole('button', { name: 'Verstanden' }).click();
  assert.equal(await frame.locator('#word').textContent(), 'zero');
  await page.keyboard.press('0');
  await page.keyboard.press('Enter');
  await frame.locator('.verdict').waitFor();
  assert.equal(await frame.locator('.verdict').textContent(), 'Richtig');
  const [event] = await stored(page, 1);
  assert.deepEqual([event.score, event.data], [1, { dataset: 'number-words-ita', task: 'read', n: 0, answer: 0 }]);
  await revisit(page, `${origin}de/number-words/#words=number-words-ita`);
  await frame.locator('#exercise .breakdown', { hasText: 'uno' }).waitFor();
});

await check('number-words: numbers never shown count as known in the background', async page => {
  await practised(page, 'arz', [31, 42, 53, 34]);
  await page.goto(url('arz'));
  await page.locator('#exercise .primary, .actions').first().waitFor();
  await only(page, 'read');
  assert.ok(await known(page, 34) > .7);
  assert.ok(await known(page, 44) > .7, 'never shown, but its parts were');
  assert.ok(await known(page, 13) < .5, 'resembling 3 is not enough');
  assert.ok(await known(page, 75) < .5);
  assert.equal(await page.locator('#grid').textContent(), '');
});

await check('number-words: typing 43 for 34 is about the order', async page => {
  await practised(page, 'arz', [34], 60);
  await page.goto(url('arz'));
  await only(page, 'read');
  // Every number with a due part is a compound of 3, 4 and 30.
  for (let tries = 0; tries < 6 && !await page.locator('#word').count(); tries++) await page.locator('#exercise .primary').click();
  let n = await asked(page, 'arz');
  for (let tries = 0; tries < 10 && n !== 34; tries++) {
    for (const digit of String(n)) await page.locator('#keypad button', { hasText: digit }).click();
    await page.locator('.actions .primary').click();
    await page.locator('#next').click();
    if (!await page.locator('#word').count()) await page.locator('#exercise .primary').click();
    n = await asked(page, 'arz').catch(() => NaN);
  }
  assert.equal(n, 34);
  await page.locator('#keypad button', { hasText: '4' }).click();
  await page.locator('#keypad button', { hasText: '3' }).click();
  await page.locator('.actions .primary').click();
  assert.equal(await page.locator('.verdict').textContent(), 'Not quite');
  assert.match(await page.locator('#feedback .note').textContent(), /go together differently/);
  assert.equal(await page.locator('#feedback .breakdown').count(), 2);
  assert.equal(await page.locator('.pieces .missed').textContent(), 'و·');
});

await check('number-words: building from tiles by mouse and keyboard', async page => {
  await practised(page, 'vie', [33], 60, 'say');
  await page.goto(url('vie'));
  await only(page, 'say');
  await page.locator('#number').waitFor();
  const before = (await own(page)).length;
  const n = Number(await page.locator('#number').textContent());
  const { tokens } = words('vie')[n];
  for (const { text } of tokens) await page.locator('#pool button:not(:disabled)').filter({ hasText: new RegExp(`^${text}$`) }).first().click();
  assert.deepEqual(await page.locator('#tray button').allTextContents(), tokens.map(({ text }) => text));
  // Taken back and laid again.
  await page.locator('#tray button').last().click();
  assert.equal(await page.locator('#tray button').count(), tokens.length - 1);
  await page.locator('#pool button:not(:disabled)').filter({ hasText: new RegExp(`^${tokens.at(-1).text}$`) }).first().click();
  await page.locator('.actions .primary').click();
  assert.equal(await page.locator('.verdict').textContent(), 'Right');
  const event = (await stored(page, before + 1)).at(-1);
  assert.deepEqual(event.data.answer, tokens);
  await page.locator('#next').click();
  if (!await page.locator('#number').count()) await page.locator('#exercise .primary').click();
  await page.locator('#prompt').focus();
  await page.keyboard.press('1');
  assert.equal(await page.locator('#tray button').count(), 1);
  await page.keyboard.press('Backspace');
  assert.equal(await page.locator('#tray button').count(), 0);
});

await check('number-words: Arabic digits are drilled, shared, and then used', async page => {
  await page.goto(`${origin}learn/`);
  const digits = '٠١٢٣٤٥٦٧٨٩';
  for (const back of [3, 2, 1]) for (let n = 0; n < 10; n++) {
    await storeEvent(page, { source, at: Date.now() - back * DAY + n * 1000, about: [], score: 1, data: { dataset: `digits/${digits}`, task: 'read', n, answer: n } });
  }
  await page.goto(url('arb'));
  await only(page, 'say', true);
  await page.locator('#exercise .primary, #number').first().waitFor();
  if (!await page.locator('#number').count()) await page.locator('#exercise .primary').click();
  assert.match(await page.locator('#number').textContent(), /^[٠-٩]+$/);
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[name="digits"]').uncheck();
  await page.locator('.theadoc-settings-close').click();
  if (!await page.locator('#number').count()) await page.locator('#exercise .primary').click();
  assert.match(await page.locator('#number').textContent(), /^\d+$/);
});

await check('number-words: a new learner meets digits and words, on a phone and offline', async (page, { requests }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${await copyOf('number-words')}#words=number-words-arz`);
  await page.locator('#exercise .breakdown').waitFor();
  const titles = new Set();
  for (let step = 0; step < 6; step++) {
    if (await page.locator('#exercise .breakdown').count()) {
      titles.add(await page.locator('#prompt').textContent());
      await page.locator('#exercise .primary').click();
    }
    await page.locator('.actions button').first().click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'nothing sticks out');
    await page.locator('#next').click();
  }
  assert.ok(titles.has('A new word') && titles.has('A new digit'), [...titles].join());
  assert.deepEqual(requests.filter(request => /^https?:/.test(request)), []);
  // The recordings are not in the copy.
}, { expectedErrors: /number-audio-arz|net::ERR_FAILED/ });

await check('number-words: a heard number is typed, and played again on request', async page => {
  await page.addInitScript(() => {
    window.played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.played.push(this.src); return play.call(this); };
  });
  await practised(page, 'arz', [31, 42, 53, 34], 0, 'hear');
  const before = (await own(page)).length;
  await page.goto(url('arz'));
  await page.locator('#exercise .primary, .actions').first().waitFor();
  await only(page, 'hear');
  assert.equal(await page.locator('input[value="hear"]').isChecked(), true);
  // One skill has to stay.
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[value="hear"]').click();
  assert.equal(await page.locator('input[value="hear"]').isChecked(), true);
  await page.locator('.theadoc-settings-close').click();
  for (let tries = 0; tries < 6 && !await page.locator('#play').count(); tries++) await page.locator('#exercise .primary').click();
  assert.equal(await page.locator('#prompt').textContent(), 'Which number do you hear?');
  assert.equal(await page.locator('#word').count(), 0, 'the word is not given away');
  await page.waitForFunction(() => window.played.length > 0);
  const [first] = await page.evaluate(() => window.played.slice(-1));
  const count = await page.evaluate(() => window.played.length);
  await page.locator('#play').click();
  await page.waitForFunction(count => window.played.length > count, count);
  assert.equal(await page.evaluate(() => window.played.at(-1)), first, 'the same voice again');
  await page.locator('.actions button').first().click();
  const event = (await stored(page, before + 1)).at(-1);
  assert.equal(event.data.task, 'hear');
  assert.equal(await page.locator('#feedback .listen').count(), 1);
});

await check('number-words: without the recordings there are no listening questions', async page => {
  await page.route(/number-audio/, route => route.abort());
  await practised(page, 'arz', [31, 42], 60, 'hear');
  await page.goto(url('arz'));
  await page.locator('#exercise .primary, .actions').first().waitFor();
  await only(page, 'hear');
  await page.locator('#audio-status', { hasText: 'not available' }).waitFor({ state: 'attached' });
  await page.locator('#exercise .primary').first().waitFor();
  assert.equal(await page.locator('#play').count(), 0);
}, { expectedErrors: /ERR_FAILED/ });

await check('number-words: on the site, the settings are in its menu', async page => {
  await page.goto(`${origin}de/number-words/#words=number-words-ita`);
  const frame = page.frameLocator('#activity iframe');
  await frame.locator('#exercise .breakdown').waitFor();
  const menu = page.locator('#view-menu');
  await page.locator('#menu-open').click();
  await menu.getByLabel('Lesen').waitFor();
  assert.equal(await frame.locator('.theadoc-settings-open').isVisible(), false, 'one menu is enough');
  assert.equal(await menu.locator('#script-settings').isVisible(), false);
  await menu.getByLabel('Lesen').uncheck();
  await menu.getByLabel('Hören').uncheck();
  await menu.getByRole('button', { name: 'Sprache ändern' }).click();
  await menu.waitFor({ state: 'hidden' });
  const setup = frame.locator('#theadoc-setup');
  await setup.waitFor();
  await setup.locator('.theadoc-choice-list label').nth(1).click();
  await setup.getByRole('button', { name: 'Start' }).click();
  await setup.waitFor({ state: 'hidden' });
  // The panel follows the view after its move: these numbers have a script of their own.
  await page.locator('#menu-open').click();
  await menu.locator('#script-settings').waitFor();
  await menu.getByLabel('Bilden').click();
  assert.equal(await menu.getByLabel('Bilden').isChecked(), true, 'one skill has to stay');
});
