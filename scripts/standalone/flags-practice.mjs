// Flags practice.
import assert from 'node:assert/strict';
import { check, copyOf, origin, pack, readEvents } from './bench.mjs';

await check('flags-practice: an offline copy opens its matching pack', async page => {
  await page.goto(await copyOf('flags-practice'));
  await page.locator('.theadoc-problem input[type="file"]').setInputFiles(pack('world-flags'));
  await page.locator('#answers button:enabled').first().waitFor();
  assert.ok(await page.locator('.flag img').evaluate(image => image.naturalWidth > 0));
}, { expectedErrors: /file:\/\/.*\.vzpk|net::ERR_FAILED/ });

await check('flags-practice: only the first choice counts and history survives reload', async page => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.goto(`${origin}flags-practice/`);
  const frame = page.frameLocator('#activity iframe');
  const buttons = frame.locator('#answers button');
  await buttons.first().waitFor();
  assert.equal(await buttons.first().textContent(), 'Andorra');
  await buttons.nth(1).press('Enter');
  assert.equal(await frame.locator('#answers .wrong').count(), 1);
  await buttons.first().press('Enter');
  await frame.locator('#answers button:enabled').first().waitFor();
  assert.notEqual(await buttons.first().textContent(), 'Andorra');
  const events = await page.evaluate(async () => (await import('/storage.mjs')).readEvents()
    .then(all => all.filter(event => event.source === 'theadoc/flags-practice')));
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].score, events[0].data], [-1, { country: 'AD' }]);
  await page.reload();
  await frame.locator('#answers button:enabled').first().waitFor();
  assert.notEqual(await buttons.first().textContent(), 'Andorra');
});
