// History map.
import assert from 'node:assert/strict';
import { check, origin, storeEvent } from './bench.mjs';

await check('history map keeps keyboard focus through exploration and practice', async page => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(`${origin}history-map/view.html`);
  await page.locator('[data-theadoc-setup] label:has(input[value=hanse])').click();
  await page.getByRole('button', { name: 'Explore story' }).click();
  await page.locator('#pins .pin').first().waitFor();
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
  await page.locator('#toolbar [data-theadoc-open-setup]').focus();
  for (const expected of ['daily', 'zoom-in', 'zoom-out', 'next', 'SUMMARY', 'time']) {
    await page.keyboard.press('Tab');
    assert.equal(await focused(), expected);
  }
  const slider = page.locator('#time');
  assert.equal(await slider.evaluate(input => getComputedStyle(input).outlineStyle), 'solid');
  await page.keyboard.press('ArrowRight');
  assert.ok(await page.locator('#browse-label').isVisible());
  assert.equal(await page.locator('.pin[aria-current]').count(), 0);
  assert.equal(await slider.getAttribute('aria-valuetext'), await page.locator('#year').textContent());
  await page.locator('#back-to-stop').focus();
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'time');
  assert.equal(await page.locator('.pin[aria-current=step]').count(), 1);
  const pins = await page.locator('#pins > .pin').evaluateAll(nodes => nodes.map(node => Number(node.dataset.stops.split(' ')[0])));
  assert.deepEqual(pins, [...pins].sort((a, b) => a - b));
  // Narrow the track enough to exercise the clustered-pin disclosures.
  await page.locator('#track').evaluate(track => { track.style.width = '125px'; });
  const cluster = page.locator('#pins > .cluster').first();
  await cluster.focus();
  await page.keyboard.press('Enter');
  const clusterEvent = page.locator('.pin-pop button').first();
  assert.ok(await clusterEvent.evaluate(button => button === document.activeElement));
  assert.equal(await cluster.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.ok(await cluster.evaluate(button => button === document.activeElement));
  assert.equal(await cluster.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.equal(await cluster.getAttribute('aria-current'), 'step');
  const next = page.locator('#next');
  await next.focus();
  for (let i = 0; i < 30 && await next.isEnabled(); i++) await page.keyboard.press('Enter');
  assert.equal(await focused(), 'prev');
  await page.locator('#practice-toggle').focus();
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'prompt');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'practice-toggle');
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'practice-toggle');
});

await check('history map highlights a capital whose country was practised, only with modern reference enabled', async page => {
  await page.goto(`${origin}world-map/`);
  const world = page.frameLocator('#activity iframe');
  await world.locator('[data-theadoc-setup] form button').click();
  await world.locator('#answers button').first().waitFor();
  await storeEvent(page, { source: 'theadoc/world-map', about: [{ ref: 'wikidata:Q36', label: 'Poland' }], score: 1 });
  await page.goto(`${origin}history-map/`);
  const history = page.frameLocator('#activity iframe');
  await history.locator('[data-theadoc-setup] label:has(input[value=hanse])').click();
  await history.getByRole('button', { name: 'Explore story' }).click();
  await history.locator('#stop-core').filter({ hasText: 'Henry the Lion rebuilds Lübeck' }).waitFor();
  const warsaw = history.locator('#overlay text').filter({ hasText: /^Warsaw$/ });
  assert.equal(await warsaw.count(), 0);
  // The settings are in the site's menu.
  await page.locator('#menu-open').click();
  const capitals = page.locator('#view-settings').getByRole('checkbox', { name: 'Modern capitals' });
  await capitals.check();
  await warsaw.waitFor({ state: 'attached' });
  assert.equal(await warsaw.evaluate(label => label.style.fontWeight), '700');
  await capitals.uncheck();
  await warsaw.waitFor({ state: 'detached' });
});
