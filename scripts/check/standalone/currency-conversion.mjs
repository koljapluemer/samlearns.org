// Currency conversion: setup, estimates in both directions, rates from the service, and the learner's own rate.
import assert from 'node:assert/strict';
import { check, copyOf, origin, readEvents, revisit, storeEvent } from './bench.mjs';
import { snapshot } from '../../../src/views/currency-conversion/rates.mjs';

const source = 'theadoc/currency-conversion';
const own = async page => (await readEvents(page)).filter(event => event.source === source).sort((a, b) => a.at - b.at);
async function stored(page, count) {
  for (let tries = 0; tries < 100 && (await own(page)).length < count; tries++) await page.waitForTimeout(50);
  return own(page);
}
/** The service's answer: one euro in each currency. */
const answerOf = rates => Object.entries(rates).map(([quote, rate]) => ({ date: '2099-01-02', base: 'EUR', quote, rate }));
const serve = (page, rates) => page.route('https://api.frankfurter.dev/**', route => route.fulfill({ json: answerOf(rates), headers: { 'access-control-allow-origin': '*' } }));
/** The amount asked for, as a number, from how English or German writes it. */
async function amount(root, german) {
  const digits = (await root.locator('#amount').textContent()).replace(/[^\d.,]/g, '');
  return Number(german ? digits.replaceAll('.', '').replace(',', '.') : digits.replaceAll(',', ''));
}
/** Types an estimate that is the exact value times `factor`, and gives the event it left. */
async function estimate(page, root, rate, factor, count, german = false) {
  const given = await amount(root, german);
  const from = (await root.locator('#amount').textContent()).slice(-3);
  const exact = from === 'EUR' ? given * rate : given / rate;
  const typed = String(Number((exact * factor).toPrecision(6)));
  await root.locator('#guess').fill(german ? typed.replace('.', ',') : typed);
  await page.keyboard.press('Enter');
  await root.locator('.verdict').waitFor();
  return (await stored(page, count)).at(-1);
}

await check('currency-conversion: setup, an estimate by keyboard, and a pair that is resumed', async page => {
  await page.goto(`${origin}de/currency-conversion/`);
  const frame = page.frameLocator('#activity iframe');
  await frame.getByText('Welche Währungen?').waitFor();
  assert.equal(await frame.locator('select[name="home"]').inputValue(), 'USD', 'the browser is American');
  await frame.locator('select[name="home"]').selectOption('TRY');
  await frame.locator('select[name="foreign"]').selectOption('TRY');
  await frame.getByRole('button', { name: 'Start' }).click();
  await frame.getByText('Wähle zwei verschiedene Währungen.').waitFor();
  await frame.locator('select[name="home"]').selectOption('EUR');
  await frame.getByRole('button', { name: 'Start' }).click();
  await frame.locator('#amount:not(:empty)').waitFor();
  const rate = snapshot.rates.TRY;
  assert.match(await frame.locator('#rate').textContent(), /^1 EUR = [\d,]+ TRY$/);
  await frame.locator('#guess').fill('viel');
  await page.keyboard.press('Enter');
  await frame.getByText('Gib eine Zahl ein').waitFor();
  assert.equal((await own(page)).length, 0);
  const event = await estimate(page, frame, rate, 1.02, 1, true);
  assert.equal(await frame.locator('.verdict').textContent(), 'Genau getroffen');
  assert.equal(event.score, 2);
  assert.deepEqual(Object.keys(event.data), ['from', 'to', 'amount', 'rate', 'guess', 'level']);
  assert.equal(event.data.level, 1);
  assert.equal(await frame.locator('#cloud i').count(), 1);
  // Enter goes on to the next amount.
  await page.keyboard.press('Enter');
  await frame.locator('#guess:enabled').waitFor();
  assert.equal(await frame.locator('.verdict').count(), 0);
  await revisit(page, `${origin}de/currency-conversion/`);
  await frame.getByRole('button', { name: 'Weiter mit TRY ↔ EUR' }).click();
  await frame.locator('#amount:not(:empty)').waitFor();
  assert.equal(await frame.locator('#cloud i').count(), 1);
});

await check('currency-conversion: both directions, graded by how close, and harder amounts after close answers', async page => {
  await page.goto(`${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  const rate = snapshot.rates.TRY;
  const scores = [];
  const directions = new Set();
  const factors = [1.02, 0.93, 1.2, 0.5, 10, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  for (const [index, factor] of factors.entries()) {
    const event = await estimate(page, page, rate, factor, index + 1);
    scores.push(event.score);
    directions.add(`${event.data.from}>${event.data.to}`);
    if (factor === 10) await page.getByText('The digits fit, but that is 10 times too much.').waitFor();
    assert.match(await page.locator('#feedback').textContent(), /Rule of thumb: (multiply|divide) by 55\./);
    await page.locator('#next').click();
  }
  assert.deepEqual(scores.slice(0, 5), [2, 1, -1, -2, -2]);
  assert.deepEqual([...directions].sort(), ['EUR>TRY', 'TRY>EUR']);
  const events = await own(page);
  assert.ok(events.some(event => event.data.level === 2), 'two digits after four close answers out of five');
  for (const { data } of events) assert.equal(String(Number(data.amount.toPrecision(data.level))), String(data.amount));
});

await check('currency-conversion: one direction at the learner’s own rate, which hides once it is known', async page => {
  await serve(page, snapshot.rates);
  await page.goto(`${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  await page.locator('.theadoc-settings-open').click();
  assert.equal(await page.locator('label', { hasText: 'TRY → EUR' }).count(), 1);
  await page.locator('input[name="direction"][value="away"]').check();
  assert.equal(await page.locator('[data-rate-status]').textContent(), 'Central banks’ rates of Jan 2, 2099, from Frankfurter.');
  await page.locator('input[name="custom"]').check();
  await page.locator('input[name="customRate"]').fill('50');
  await page.locator('input[name="customRate"]').blur();
  assert.equal(await page.locator('[data-rate-status]').textContent(), 'You practise with your own rate.');
  await page.locator('.theadoc-settings-close').click();
  // The rate shows until three answers in a row are close.
  for (let count = 1; count <= 3; count++) {
    assert.equal(await page.locator('#rate').textContent(), '1 EUR = 50 TRY');
    assert.equal(await page.locator('#rate').isVisible(), true);
    const event = await estimate(page, page, 50, 1, count);
    assert.deepEqual([event.data.from, event.data.to, event.data.rate, event.score, event.data.peeked], ['EUR', 'TRY', 50, 2, undefined]);
    await page.locator('#next').click();
  }
  assert.equal(await page.locator('#rate').isVisible(), false);
  // It can be looked up, which the answer remembers, and it comes with every answer.
  await page.getByRole('button', { name: 'Show the rate' }).click();
  assert.equal(await page.locator('#rate').isVisible(), true);
  assert.equal(await page.locator('#peek').isVisible(), false);
  assert.equal((await estimate(page, page, 50, 1, 4)).data.peeked, true);
  await page.locator('#next').click();
  assert.equal(await page.locator('#rate').isVisible(), false);
  assert.equal((await estimate(page, page, 50, 1, 5)).data.peeked, undefined);
  assert.equal(await page.locator('#rate').isVisible(), true);
  await revisit(page, `${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  assert.match(await page.locator('#amount').textContent(), /EUR$/);
  assert.equal(await page.locator('#rate').isVisible(), false);
  // Two misses without it bring it back.
  for (const count of [6, 7]) {
    await estimate(page, page, 50, 3, count);
    await page.locator('#next').click();
  }
  assert.equal(await page.locator('#rate').isVisible(), true);
  for (const count of [8, 9, 10]) {
    await estimate(page, page, 50, 1, count);
    await page.locator('#next').click();
  }
  assert.equal(await page.locator('#rate').isVisible(), false);
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[name="alwaysRate"]').check();
  await page.locator('.theadoc-settings-close').click();
  assert.equal(await page.locator('#rate').isVisible(), true);
});

await check('currency-conversion: today’s rates from the service, kept for later visits', async (page, { requests }) => {
  await serve(page, { ...snapshot.rates, TRY: 80, BTC: 0.00001 });
  await page.goto(`${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  assert.equal(requests.filter(url => url.startsWith('https://api.frankfurter.dev/')).length, 1);
  // The question on screen keeps its rate; the next one has today's.
  await page.locator('#guess').fill('1');
  await page.keyboard.press('Enter');
  await page.locator('#next').click();
  assert.equal(await page.locator('#rate').textContent(), '1 EUR = 80 TRY');
  await page.locator('.theadoc-settings-open').click();
  assert.equal(await page.locator('[data-rate-status]').textContent(), 'Central banks’ rates of Jan 2, 2099, from Frankfurter.');
  // Later the service is down: the rates are still there, and it is not asked twice in a day.
  await page.unroute('https://api.frankfurter.dev/**');
  await page.route('https://api.frankfurter.dev/**', route => route.abort());
  await revisit(page, `${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  assert.equal(await page.locator('#rate').textContent(), '1 EUR = 80 TRY');
  assert.equal(requests.filter(url => url.startsWith('https://api.frankfurter.dev/')).length, 1);
});

await check('currency-conversion: a copied file works offline with the rates it carries', async page => {
  await page.context().setOffline(true);
  await page.goto(`${await copyOf('currency-conversion')}#pair=USD-JPY`);
  await page.locator('#amount:not(:empty)').waitFor();
  assert.match(await page.locator('#rate').textContent(), /^1 USD = [\d.]+ JPY$/);
  await page.locator('.theadoc-settings-open').click();
  assert.match(await page.locator('[data-rate-status]').textContent(), /^Central banks’ rates of .+, from Frankfurter\.$/, 'offline is no failure');
  await page.locator('.theadoc-settings-close').click();
  await page.locator('#guess').fill('1,000');
  await page.keyboard.press('Enter');
  await page.locator('.verdict').waitFor();
  assert.match(await page.locator('.told').textContent(), /^You said 1,000\u00a0(USD|JPY)/);
});

await check('currency-conversion: the background shows earlier answers, and a lean is pointed out', async page => {
  await page.goto(`${origin}learn/`);
  for (let index = 0; index < 8; index++) {
    await storeEvent(page, { source, at: Date.now() - (9 - index) * 60_000, about: [], score: -1, data: { from: 'EUR', to: 'TRY', amount: 20, rate: 50, guess: 1150, level: 1 } });
  }
  await storeEvent(page, { source, at: Date.now() - 60_000, about: [], score: 2, data: { from: 'USD', to: 'JPY', amount: 20, rate: 150, guess: 3000, level: 1 } });
  await page.goto(`${origin}currency-conversion/view.html#pair=EUR-TRY`);
  await page.locator('#amount:not(:empty)').waitFor();
  assert.equal(await page.locator('#cloud i').count(), 8, 'only this pair');
  await page.locator('.theadoc-settings-open').click();
  await page.locator('input[name="direction"][value="away"]').check();
  await page.locator('.theadoc-settings-close').click();
  await estimate(page, page, snapshot.rates.TRY, 1.15, 10);
  await page.getByText('Lately your answers in this direction run about 15% high.').waitFor();
  assert.equal(await page.locator('#cloud i').count(), 9);
});
