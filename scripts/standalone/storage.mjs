// A view keeps its progress, with and without the site around it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { answerWorldMap, check, copyOf, origin, readEvents, storeEvent } from './bench.mjs';

await check('a view records under its own name and replays only its own events', async page => {
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.goto(`${origin}robots.txt`);
  // Practice of Andorra in another view must not count here.
  await storeEvent(page, { source: 'theadoc/world-map', about: [{ ref: 'wikidata:Q228' }], score: 1, data: { country: 'AD' } });
  await page.goto(`${origin}flags-practice/`);
  const buttons = page.frameLocator('#activity iframe').locator('#answers button:enabled');
  await buttons.first().waitFor();
  assert.equal(await buttons.first().textContent(), 'Andorra');
  await buttons.first().click();
  await page.waitForFunction(async () => (await (await import('/storage.mjs')).readEvents()).length === 2);
  assert.deepEqual((await readEvents(page)).map(event => event.source).sort(), ['theadoc/flags-practice', 'theadoc/world-map']);
});

// The view once gave up on its history after 800 ms and overwrote the round with an empty one.
await check('city-map: a slow history does not cost the round in progress', async page => {
  const key = 'vizint-view-state/["guest"]/city-map';
  const round = () => page.evaluate(name => JSON.parse(localStorage.getItem(name) ?? '{}')['round/world-cities'], key);
  const cities = page.frameLocator('#activity iframe').locator('#cities li');
  await page.goto(`${origin}city-map/`);
  await cities.first().waitFor();
  await page.goto(`${origin}robots.txt`);
  await page.evaluate(name => {
    const state = JSON.parse(localStorage.getItem(name));
    const saved = state['round/world-cities'];
    saved.placed[saved.ids[0]] = [10, 20];
    localStorage.setItem(name, JSON.stringify(state));
  }, key);
  const before = await round();
  await page.addInitScript(() => {
    const { getAll } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.getAll = function (...args) {
      const transaction = this.transaction;
      Object.defineProperty(transaction, 'oncomplete', {
        set: done => transaction.addEventListener('complete', () => setTimeout(done, 1500)),
      });
      return getAll.apply(this, args);
    };
  });
  await page.goto(`${origin}city-map/`);
  await cities.first().waitFor();
  await page.waitForTimeout(2000);
  const after = await round();
  assert.deepEqual([after.ids, after.placed], [before.ids, before.placed]);
});

await check('progress that could not be saved is kept and saved on Retry', async page => {
  await page.addInitScript(() => {
    const { add } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.add = function (...args) {
      if (!sessionStorage.allowed) throw new DOMException('Full', 'QuotaExceededError');
      return add.apply(this, args);
    };
  });
  await page.goto(`${origin}flags-practice/`);
  await page.frameLocator('#activity iframe').locator('#answers button:enabled').first().click();
  const retry = page.getByRole('button', { name: 'Retry' });
  await retry.waitFor();
  assert.equal(await page.locator('#save-status').textContent(), 'Could not save your progress.');
  assert.equal((await readEvents(page)).length, 0);
  await page.evaluate(() => { sessionStorage.allowed = '1'; });
  await retry.click();
  await retry.waitFor({ state: 'hidden' });
  assert.equal((await readEvents(page)).length, 1);
});

await check('a copy takes over what an older copy had stored', async page => {
  const copied = await copyOf('flags-practice');
  // Any other copied file shares the storage.
  await page.goto(await copyOf('rounding'));
  const event = { kind: 'learningEvent', id: randomUUID(), at: Date.now(), about: [{ ref: 'wikidata:Q228' }], score: 1,
    source: 'theadoc/flags-practice', data: { country: 'AD' } };
  await page.evaluate(record => {
    localStorage.setItem('vizint/flags-practice/events', JSON.stringify([record]));
    localStorage.setItem('vizint/flags-practice/example', '"kept"');
  }, event);
  await page.goto(copied);
  await page.waitForFunction(() => !localStorage.getItem('vizint/flags-practice/events'));
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('vizint-view-state/["guest"]/flags-practice')));
  assert.equal(state.example, 'kept');
  assert.deepEqual(await readEvents(page), [event]);
}, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED/ });

await check('a view runs in a sandbox that blocks its storage', async page => {
  await page.goto(`${origin}robots.txt`);
  await page.setContent(`<iframe sandbox="allow-scripts" src="${origin}world-map/view.html" width="800" height="600"></iframe>`);
  const frame = page.frameLocator('iframe');
  await frame.locator('[data-vizint-setup] form button').click();
  await answerWorldMap(frame);
});
