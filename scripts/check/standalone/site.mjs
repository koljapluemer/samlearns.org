// The site's page around a view, and what views share.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { check, origin, readEvents, storeEvent } from './bench.mjs';

await check('view page fills the window and its menu holds the view details', async page => {
  await page.goto(`${origin}rounding/`);
  const frame = await page.locator('#activity iframe').boundingBox();
  const viewport = page.viewportSize();
  const line = await page.locator('#credit-line').boundingBox();
  assert.deepEqual([frame.x, frame.y, frame.width, frame.height], [0, 0, viewport.width, viewport.height - line.height]);
  assert.equal(line.y + line.height, viewport.height);
  const open = page.locator('#menu-open');
  const menu = page.locator('#view-menu');
  await open.focus();
  await page.keyboard.press('Enter');
  await menu.waitFor();
  assert.ok(await menu.evaluate(dialog => dialog.contains(document.activeElement)));
  assert.equal(await menu.locator('h2').textContent(), 'Rounding to the nearest tenth');
  assert.ok(await menu.locator('a[href^="../tags/"]').count() > 0);
  assert.match(await menu.textContent(), /Stembridge/);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'menu-open');
});

await check('the credit line stays under the view and opens the credits', async page => {
  await page.goto(`${origin}history-map/`);
  const line = page.getByRole('button', { name: /Natural Earth/ });
  await line.waitFor();
  await page.waitForTimeout(7000);
  assert.equal(await line.isVisible(), true);
  await line.click();
  await page.locator('#view-menu').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'credits');
});

await check('site: tag discovery and cross-view signals survive navigation', async page => {
  await page.goto(`${origin}rounding/`);
  await page.locator('#menu-open').click();
  const math = page.getByRole('list', { name: 'Activity tags' }).getByRole('link', { name: 'mathematics' });
  await math.waitFor();
  assert.equal(await page.getByRole('heading', { name: /^(Topics|What this teaches|Questions answered|What you practice|What this checks)$/ }).count(), 0);
  await math.click();
  await page.getByRole('heading', { level: 1, name: 'Mathematics' }).waitFor();
  await page.locator('.tag-grid').first().getByRole('link', { name: 'Rounding to the nearest tenth' }).waitFor();
  await page.goto(`${origin}learn/?q=math`);
  await page.locator('#search-results').getByRole('link', { name: 'Rounding to the nearest tenth' }).waitFor();

  await page.goto(`${origin}learn/?tag=languages`);
  const tprResults = page.locator('#search-results a[href^="../tprboard/"]');
  await tprResults.first().waitFor();
  assert.deepEqual(await tprResults.evaluateAll(links => links.map(link => link.getAttribute('href'))), ['../tprboard/']);

  await page.goto(`${origin}typing-practice/`);
  const frame = page.frameLocator('#activity iframe');
  const input = frame.locator('#typing-input:enabled');
  await input.waitFor();
  const prompts = await frame.locator('#current .prompt').allTextContents();
  await input.fill(prompts.join(' '));
  await page.waitForFunction(async () => {
    try {
      const { readEvents } = await import('/storage.mjs');
      return (await readEvents()).filter(event => event.source === 'theadoc/typing-practice'
        && event.about.some(({ ref }) => ref.startsWith('vie-word:'))).length >= 1;
    } catch {
      return false;
    }
  });

  await page.goto(`${origin}tatoeba-reading/`);
  await page.frameLocator('#activity iframe').locator('[data-theadoc-setup]').waitFor();
  const stored = await readEvents(page);
  assert.ok(prompts.every(prompt => stored.some(event => event.source === 'theadoc/typing-practice'
    && event.score !== undefined && event.about.some(({ ref }) => ref === `vie-word:${prompt.normalize('NFC').toLowerCase()}`))));
  // A word missed in another view comes up first.
  await storeEvent(page, { source: 'theadoc/tatoeba-reading', about: [{ ref: 'vie-word:xin chào' }], score: -1 });
  await page.goto(`${origin}typing-practice/`);
  await page.frameLocator('#activity iframe').locator('#typing-input:enabled').waitFor();
  assert.equal(await page.frameLocator('#activity iframe').locator('#current .prompt').first().textContent(), 'xin chào');
});
