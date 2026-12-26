// Sentence reading and the other language views.
import assert from 'node:assert/strict';
import { check, origin, revisit } from './bench.mjs';

await check('sentence reading shows instructions in setup, stages the pair, and offers Resume', async page => {
  await page.goto(`${origin}tatoeba-reading/view.html`);
  const setup = page.locator('[data-theadoc-setup]');
  const target = id => setup.locator(`[data-theadoc-choices] label:has(input[value="${id}"])`);
  const gloss = setup.locator('#setup-gloss input:checked');
  await setup.waitFor();
  assert.match(await setup.textContent() ?? '', /Easy when you knew every word/);
  assert.deepEqual(await setup.locator('[data-theadoc-choices] .theadoc-choice-card').allTextContents(),
    ['Italian', 'Vietnamese', 'Egyptian Arabic']);
  for (const [id, translation] of [['tatoeba-ita', 'eng'], ['tatoeba-vie', 'eng'], ['tatoeba-arz', 'eng']]) {
    await target(id).click();
    assert.equal(await gloss.inputValue(), `tatoeba-gloss-${translation}`);
  }
  await setup.locator('form button').click();
  await page.locator('#sentence:not(:empty)').waitFor();
  const sentence = await page.locator('#sentence').textContent();
  await page.locator('[data-theadoc-open-setup]').click();
  await target('tatoeba-vie').click();
  await setup.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await page.locator('#sentence').textContent(), sentence);
  // The choice is in the link, so a reload continues; the bare page offers Resume.
  const linked = new URLSearchParams(new URL(page.url()).hash.slice(1));
  assert.deepEqual([linked.get('target'), linked.get('gloss')], ['tatoeba-arz', 'tatoeba-gloss-eng']);
  await page.reload();
  await page.locator('#sentence[lang="arz"]:not(:empty)').waitFor();
  assert.equal(await setup.getAttribute('open'), null);
  await revisit(page, `${origin}tatoeba-reading/view.html`);
  await setup.getByRole('button', { name: 'Resume Egyptian Arabic', exact: true }).click();
  await page.locator('#sentence[lang="arz"]:not(:empty)').waitFor();
});

await check('reading desk supports keyboard and narrow touch layouts', async page => {
  await page.goto(`${origin}tatoeba-reading/view.html#target=tatoeba-arz`);
  const sentence = page.locator('#sentence[dir="rtl"]');
  const reveal = page.locator('#reveal');
  const answer = page.locator('#answer');
  await reveal.waitFor();
  assert.ok((await answer.count()) && !(await answer.isVisible()));
  assert.equal(await page.locator('#card').evaluate(card => getComputedStyle(card).gridTemplateColumns.split(' ').length), 2);
  await reveal.focus();
  await page.keyboard.press('Space');
  await answer.waitFor();
  assert.ok(await sentence.evaluate(node => document.activeElement === node));
  assert.equal(await page.locator('#grades button').count(), 4);
  await page.keyboard.press('4');
  await reveal.waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'reading');

  await page.setViewportSize({ width: 320, height: 640 });
  await reveal.click();
  assert.equal(await page.locator('#card').evaluate(card => getComputedStyle(card).gridTemplateColumns.split(' ').length), 1);
  assert.ok((await sentence.boundingBox()).y < (await answer.boundingBox()).y);
  await page.locator('[data-grade="1"]').click();
  await reveal.waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

await check('language settings share an unfilled Vietnamese sketch', async page => {
  const drawing = id => page.locator(`[data-theadoc-setup][open] label:has(input[value="${id}"]) svg`);
  const strokes = id => drawing(id).locator('path').evaluateAll(paths => paths.map(path => {
    const style = getComputedStyle(path);
    return { path: path.getAttribute('d'), color: style.stroke, fill: style.fill, width: style.strokeWidth };
  }));
  await page.goto(`${origin}tatoeba-reading/view.html`);
  await drawing('tatoeba-vie').waitFor();
  const vietnamese = await strokes('tatoeba-vie');
  assert.equal(vietnamese.length, 2);
  assert.ok(vietnamese.every(({ fill, width }) => fill === 'none' && width === '2.4px'));
  assert.equal(new Set(vietnamese.map(({ color }) => color)).size, 2);
  await page.goto(`${origin}minimal-pairs-practice/view.html`);
  await drawing('vie-fpt-speech').waitFor();
  assert.deepEqual(await strokes('vie-fpt-speech'), vietnamese);
  assert.notDeepEqual(await strokes('cmn-aishell-speech'), vietnamese);
});
