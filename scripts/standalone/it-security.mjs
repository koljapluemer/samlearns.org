// IT security: the queue, its two kinds of exercise, notes and their download.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { check, copyOf, origin, readEvents, revisit } from './bench.mjs';

const own = async page => (await readEvents(page)).filter(event => event.source === 'theadoc/it-security').sort((a, b) => a.at - b.at);
/** The view's events, once there are as many as expected: saving takes a moment. */
async function stored(page, count) {
  for (let tries = 0; tries < 100 && (await own(page)).length < count; tries++) await page.waitForTimeout(50);
  return own(page);
}
/** Does the exercise in view, by keyboard, and gives its kind. @param root the page or the view's frame */
async function doOne(page, root) {
  await root.locator('#exercise button').first().waitFor();
  // A new kind of calculation is explained first.
  if (await root.locator('.lesson').count()) {
    await page.keyboard.press('Enter');
    await root.locator('#answers').waitFor();
  }
  assert.equal(await root.locator('.katex-error').count(), 0);
  if (await root.locator('.reveal').count()) {
    await page.keyboard.press('Space');
    await root.locator('#ratings').waitFor();
    await page.keyboard.press('3');
    return 'card';
  }
  await page.keyboard.press('1');
  await root.locator('.solution').waitFor();
  assert.equal(await root.locator('#answers .correct').count(), 1);
  await page.keyboard.press('Enter');
  return 'calculation';
}

await check('it-security: cards and calculations alternate, by keyboard, and are recorded', async page => {
  await page.goto(`${origin}it-security/view.html?lang=de`);
  const kinds = [];
  for (let step = 0; step < 10; step++) kinds.push(await doOne(page, page));
  assert.ok(kinds.includes('card') && kinds.includes('calculation'), kinds.join());
  const events = await stored(page, 10);
  assert.equal(events.length, 10);
  for (const { data, score } of events) {
    assert.ok(data.node && data.expected > 0 && data.ms >= 0 && score);
    if (data.options) assert.equal(score, data.given === data.answer ? 1 : -1);
  }
});

await check('it-security: a note on the site is kept and downloaded with the learning data', async page => {
  await page.goto(`${origin}de/it-security/`);
  const frame = page.frameLocator('#activity iframe');
  await frame.locator('#exercise button').first().waitFor();
  await frame.locator('#exercise .question').click();
  await doOne(page, frame);
  await frame.getByRole('button', { name: 'Notizen', exact: true }).click();
  await frame.locator('#note').fill('Zu leicht 1 2 3');
  await frame.getByRole('button', { name: 'Notiz speichern' }).click();
  assert.ok(!await frame.locator('#notes').isVisible(), 'saving closes the notes');
  await frame.getByRole('button', { name: 'Notizen', exact: true }).click();
  assert.equal(await frame.locator('#note').inputValue(), '');
  await frame.locator('#note').fill('Noch nicht gespeichert');
  assert.equal((await stored(page, 1)).length, 1, 'typing answers nothing');
  const [download] = await Promise.all([page.waitForEvent('download'), frame.locator('#download').click()]);
  assert.match(download.suggestedFilename(), /^it-security-\d{4}-\d\d-\d\d\.json$/u);
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.deepEqual(file.notes.map(({ text }) => text), ['Zu leicht 1 2 3', 'Noch nicht gespeichert']);
  assert.ok(file.notes[0].question && file.exercises.some(({ id }) => id === file.notes[0].node));
  assert.equal(file.events.length, 1);
  assert.ok(file.edges.length > 50);
  await revisit(page, `${origin}de/it-security/`);
  await frame.locator('#exercise button').first().waitFor();
  await frame.getByRole('button', { name: 'Notizen', exact: true }).click();
  const [again] = await Promise.all([page.waitForEvent('download'), frame.locator('#download').click()]);
  assert.equal(JSON.parse(await readFile(await again.path(), 'utf8')).notes.length, 2, 'notes outlast a visit');
});

await check('it-security: an explanation comes once before a kind of calculation, and stays at hand', async page => {
  await page.goto(`${origin}it-security/view.html?lang=en`);
  const explained = new Set();
  for (let step = 0; step < 25; step++) {
    await page.locator('#exercise button').first().waitFor();
    if (await page.locator('.lesson').count()) {
      const text = await page.locator('.lesson').innerText();
      assert.ok(!explained.has(text), 'explained twice');
      explained.add(text);
      await page.getByRole('button', { name: 'To the exercise' }).click();
      assert.ok(!await page.locator('.explanation p').first().isVisible());
      await page.locator('.explanation summary').click();
      assert.ok(await page.locator('.explanation p').first().isVisible());
    }
    await doOne(page, page);
  }
  assert.ok(explained.size > 1);
});

await check('it-security: a copied file works, and nothing overflows on a phone', async page => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(await copyOf('it-security'));
  for (let step = 0; step < 12; step++) {
    await doOne(page, page);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});
