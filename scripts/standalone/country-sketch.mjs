// Country sketch, with real pointer input.
import assert from 'node:assert/strict';
import { check, origin, readEvents, revisit } from './bench.mjs';

/** Draws through corners in small steps, as a hand does. @param {import('playwright-core').Page} page @param {[number, number][]} corners */
async function draw(page, ...corners) {
  await page.mouse.move(...corners[0]);
  await page.mouse.down();
  for (const corner of corners.slice(1)) await page.mouse.move(...corner, { steps: 12 });
  await page.mouse.up();
}
const pick = (page, code) => page.locator(`#countries button[data-country=${code}]`).click();
const fill = (page, code) => page.locator(`#stage .fill[data-country=${code}]`);
const own = events => events.filter(event => event.source === 'theadoc/country-sketch');

/** Germany as a square, and Poland attached to its right side. */
async function drawTwo(page) {
  await page.locator('#countries button').first().waitFor();
  await pick(page, 'DEU');
  await draw(page, [120, 200], [300, 200], [300, 400], [120, 400], [120, 203]);
  await page.locator('#countries button[data-country=DEU].complete').waitFor();
  await pick(page, 'POL');
  await draw(page, [294, 240], [440, 240], [440, 370], [306, 370]);
  await page.locator('#countries button[data-country=POL].complete').waitFor();
}

await check('country-sketch: borders are shared, edited, undone and kept', async page => {
  const url = `${origin}country-sketch/view.html`;
  await page.goto(url);
  await drawTwo(page);
  assert.equal(await page.locator('#stage .line').count(), 2);

  const paths = async () => [await fill(page, 'DEU').getAttribute('d'), await fill(page, 'POL').getAttribute('d')];
  const before = await paths();
  // A click on the shared border adds a point, which then drags both countries along.
  await page.mouse.move(300, 320);
  const points = await page.locator('#stage .point').count();
  assert.ok(points >= 4);
  await page.mouse.click(300, 320);
  const added = page.locator('#stage .point.selected');
  await added.waitFor();
  await draw(page, [300, 320], [345, 320]);
  const after = await paths();
  assert.ok(after[0] !== before[0] && after[1] !== before[1], 'both countries changed');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await paths(), before);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await paths(), after);
  await page.mouse.move(345, 320);
  await page.mouse.dblclick(345, 320);
  await page.mouse.move(300, 320);
  assert.equal(await page.locator('#stage .point').count(), points, 'a double click removes the point');

  const kept = await paths();
  await revisit(page, url);
  await fill(page, 'POL').waitFor({ state: 'attached' });
  assert.deepEqual(await paths(), kept);

  await pick(page, 'DEU');
  await page.locator('#delete-shape').click();
  assert.equal(await fill(page, 'DEU').count(), 0);
  assert.equal(await fill(page, 'POL').count(), 1, 'Poland keeps the border');
  await page.locator('#undo').click();
  assert.deepEqual(await paths(), kept);
});

await check('country-sketch: the end screen compares and records once', async page => {
  const url = `${origin}country-sketch/view.html`;
  await page.goto(url);
  await drawTwo(page);
  // Left open, so it is named and left out.
  await pick(page, 'CZE');
  await draw(page, [200, 396], [200, 520], [260, 520]);
  assert.ok(await page.locator('#close-shape').isVisible());
  await page.locator('#finish').click();
  await page.locator('#results button').first().waitFor();
  assert.match(await page.locator('#message').textContent(), /not closed: Czechia/);
  assert.equal(await page.locator('#results button').count(), 2);

  const germany = page.locator('#stage .morphing[data-country=DEU]');
  const sketched = await germany.getAttribute('d');
  await page.locator('#blend').press('End');
  assert.equal(await page.locator('#blend').inputValue(), '1');
  assert.notEqual(await germany.getAttribute('d'), sketched);
  await page.locator('#blend').press('Home');
  assert.equal(await germany.getAttribute('d'), sketched);

  await page.locator('#results button[data-country=DEU]').click();
  assert.ok(await page.locator('#results button[data-country=DEU] .remark').isVisible());
  assert.equal(await page.locator('#stage .real').count(), 1);
  await page.locator('#show-all').click();
  assert.equal(await page.locator('#stage .real').count(), 0);

  const events = own(await readEvents(page));
  assert.deepEqual(events.map(({ data }) => data.country).sort(), ['DEU', 'POL']);
  const poland = events.find(({ data }) => data.country === 'POL');
  assert.ok(poland.about.some(({ ref }) => ref === 'wikidata:Q36') && poland.about.some(({ ref }) => ref === 'topic:geography'));
  assert.ok([-2, -1, 1, 2].includes(poland.score));

  // The real map has been seen, so finishing again records nothing, also after a reload.
  await page.locator('#keep-editing').click();
  await page.locator('#finish').click();
  await revisit(page, url);
  await page.locator('#finish:enabled').click();
  await page.locator('#results button').first().waitFor();
  assert.equal(own(await readEvents(page)).length, 2);
  await page.locator('#new-sketch').click();
  assert.equal(await page.locator('#stage .line').count(), 0);
  assert.ok(await page.locator('#finish').isDisabled());
});

await check('country-sketch: parts left out of a drawn country are grey on the map', async page => {
  await page.goto(`${origin}country-sketch/view.html`);
  await page.locator('#countries button').first().waitFor();
  await pick(page, 'ITA');
  // The mainland only, without Sicily and Sardinia.
  await draw(page, [150, 150], [300, 130], [320, 260], [450, 420], [400, 480], [250, 300], [150, 220], [150, 153]);
  await page.locator('#finish').click();
  await page.locator('#blend').press('End');
  assert.equal(await page.locator('#stage .morphing[data-country=ITA]').count(), 1);
  assert.equal(await page.locator('#stage .missing[data-country=ITA]').count(), 2);
  assert.equal(await page.locator('#stage g:has(> .missing)').getAttribute('opacity'), '1');
});
