// The site's languages: every page exists in each, a visitor gets theirs, and
// no text of the site's own bypasses the messages. The last is checked on the
// pseudo language (a build with THEADOC_PSEUDO=1, as check-standalone makes),
// in which everything that came through a message is bracketed.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { check, origin } from './bench.mjs';

const pseudo = `${origin}en-xa/`;
const hasPseudo = existsSync(new URL('../../../dist/en-xa/index.html', import.meta.url));

/**
 * Text on the page that did not come through a message: text nodes and the
 * attributes a reader meets, outside the view's frame and the settings panel
 * the view puts into the menu, which are the view's own. The brand's name,
 * numbers and the language names of the switcher may stand as they are.
 */
const unmarked = page => page.evaluate(() => {
  const found = [];
  // Innermost brackets first: a message may hold another's text, as a label holding a heading.
  const plain = text => {
    let rest = text.replaceAll('samlearns.org', '');
    for (let before = ''; before !== rest;) { before = rest; rest = rest.replace(/⟦[^⟦⟧]*⟧/gu, ''); }
    return rest;
  };
  const report = (text, where) => { if (/\p{L}{2,}/u.test(plain(text))) found.push(`${where}: ${text.trim().slice(0, 80)}`); };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent.closest('script, style, template, [data-locale], #view-settings')) continue;
    // With scripts on, a noscript element holds its markup as text.
    report(parent.tagName === 'NOSCRIPT' ? node.data.replace(/<[^>]*>/g, '') : node.data, parent.tagName.toLowerCase());
  }
  for (const element of document.body.querySelectorAll('*')) {
    if (element.closest('#view-settings')) continue;
    for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
      if (element.hasAttribute(name)) report(element.getAttribute(name), `${element.tagName.toLowerCase()}[${name}]`);
    }
  }
  report(document.querySelector('meta[name="description"]')?.content ?? '', 'meta description');
  report(document.title, 'title');
  return found;
});

if (!hasPseudo) {
  await check('i18n: the pseudo language is built', async () => {
    assert.fail('dist/en-xa/ is missing: build with THEADOC_PSEUDO=1, or run check:standalone without --no-build');
  });
} else {
  await check('i18n: the front page, a tag page and search show no text of their own', async page => {
    await page.goto(pseudo);
    await page.locator('.home-arrow').first().waitFor({ state: 'attached' });
    assert.deepEqual(await unmarked(page), []);

    const input = page.getByRole('combobox');
    await input.fill('map');
    await page.locator('#site-search-list [role="option"]').first().waitFor();
    assert.deepEqual(await unmarked(page), []);
    await input.fill('zzzzzz');
    await page.locator('.site-search-note:not([hidden])').waitFor();
    assert.deepEqual(await unmarked(page), []);

    await page.goto(`${pseudo}tags/mathematics/`);
    assert.match(await page.getByRole('heading', { level: 1 }).textContent(), /^⟦Mathematics⟧$/);
    assert.deepEqual(await unmarked(page), []);

    await page.goto(`${pseudo}learn/?q=map`);
    await page.locator('#search-results a').first().waitFor();
    assert.match(await page.locator('#search-status').textContent(), /^⟦\d+ results?⟧$/);
    assert.deepEqual(await unmarked(page), []);
    await page.goto(`${pseudo}learn/?q=zzzzzz`);
    await page.locator('#search-status:not(:empty)').waitFor();
    assert.deepEqual(await unmarked(page), []);
  });

  await check('i18n: a failing search says so through a message', async page => {
    await page.route('**/search-index.json', route => route.abort());
    await page.goto(`${pseudo}learn/?q=map`);
    await page.locator('#search-status:not(:empty)').waitFor();
    assert.deepEqual(await unmarked(page), []);
  }, { expectedErrors: /Failed to load resource/ });

  await check('i18n: a view page, its menu and its notices show no text of their own', async page => {
    await page.goto(`${pseudo}history-map/`);
    const frame = page.locator('#activity iframe');
    assert.match(await frame.getAttribute('src'), /\/history-map\/view\.html\?lang=en-XA$/);
    await page.locator('#menu-open').click();
    await page.locator('#view-menu').waitFor();
    assert.deepEqual(await unmarked(page), []);
    // The view reports storage trouble to the page, which says it in its own words.
    const view = page.frames().find(child => child.url().includes('/history-map/view.html'));
    for (const problem of ['save', 'load']) {
      await view.evaluate(name => parent.postMessage({ type: 'storage', problem: name }, '*'), problem);
      await page.waitForFunction(() => document.querySelector('#save-status').textContent !== '');
      assert.deepEqual(await unmarked(page), []);
      await view.evaluate(() => parent.postMessage({ type: 'storage', problem: null }, '*'));
      await page.waitForFunction(() => document.querySelector('#save-status').textContent === '');
    }
  });
}

await check('i18n: German pages surround a view, which is told the page language', async page => {
  await page.goto(`${origin}de/world-map/`);
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'de');
  assert.match(await page.locator('#activity iframe').getAttribute('src'), /\/world-map\/view\.html\?lang=de$/);
  await page.frameLocator('#activity iframe').locator('#prompt').waitFor();
  await page.locator('#menu-open').click();
  const menu = page.locator('#view-menu');
  assert.equal(await menu.locator('h2').textContent(), 'Weltkarte');
  await menu.getByRole('link', { name: 'Alle Aktivitäten' }).waitFor();
  // Tags link within the language, to a page headed in it.
  await menu.getByRole('link', { name: 'Geografie' }).click();
  await page.getByRole('heading', { level: 1, name: 'Geografie' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/de/tags/geography/');
  await page.locator('.tag-grid').first().getByRole('link', { name: 'Weltkarte' }).click();
  assert.equal(new URL(page.url()).pathname, '/de/world-map/');
});

await check('i18n: German search finds German titles and tags', async page => {
  await page.goto(`${origin}de/learn/?q=weltkarte`);
  const result = page.locator('#search-results a').first();
  await result.waitFor();
  assert.equal(await result.textContent(), 'Weltkarte');
  assert.equal(await result.getAttribute('href'), '../world-map/');
  assert.equal(await page.locator('#search-status').textContent(), '1 Ergebnis');
  await page.goto(`${origin}de/learn/?q=geografie`);
  await page.locator('#search-results a').first().waitFor();
  assert.ok(await page.locator('#search-results img').first().evaluate(image => image.complete && image.naturalWidth > 0 || new Promise(done => { image.onload = () => done(true); image.onerror = () => done(false); })));
});

await check('i18n: a visitor gets their language, and the switcher\'s choice sticks', async page => {
  const context = await page.context().browser().newContext({ locale: 'de-DE' });
  try {
    const visitor = await context.newPage();
    await visitor.goto(`${origin}rounding/#x=1`);
    await visitor.waitForURL(`${origin}de/rounding/#x=1`);
    // Following a link within the site never redirects.
    await visitor.locator('#menu-open').click();
    await visitor.locator('#view-menu a[data-locale="en"]').click();
    await visitor.waitForURL(`${origin}rounding/#x=1`);
    assert.equal(await visitor.evaluate(() => document.documentElement.lang), 'en');
    // English was chosen: arriving afresh now stays English.
    await visitor.goto('about:blank');
    await visitor.goto(origin);
    await visitor.locator('header').waitFor();
    assert.equal(new URL(visitor.url()).pathname, '/');
    await visitor.locator('header a[data-locale="de"]').click();
    await visitor.waitForURL(`${origin}de/`);
    await visitor.goto('about:blank');
    await visitor.goto(`${origin}learn/?q=map`);
    await visitor.waitForURL(`${origin}de/learn/?q=map`);
  } finally {
    await context.close();
  }
  // An English browser gets English, and still the German page it asks for by address.
  await page.goto(origin);
  assert.equal(new URL(page.url()).pathname, '/');
  await page.goto(`${origin}de/learn/`);
  await page.locator('header').waitFor();
  assert.equal(new URL(page.url()).pathname, '/de/learn/');
});

await check('i18n: Sentence reading offers translations in the site language first', async page => {
  await page.goto(`${origin}de/tatoeba-reading/`);
  const frame = page.frameLocator('#activity iframe');
  await frame.locator('[data-theadoc-setup]').waitFor();
  await frame.locator('[data-theadoc-choices] input[value="tatoeba-ita"]').check();
  await frame.locator('#setup-gloss input:checked').waitFor();
  assert.equal(await frame.locator('#setup-gloss input:checked').getAttribute('value'), 'tatoeba-gloss-deu');
  await page.goto(`${origin}tatoeba-reading/`);
  await frame.locator('[data-theadoc-choices] input[value="tatoeba-ita"]').check();
  await frame.locator('#setup-gloss input:checked').waitFor();
  assert.equal(await frame.locator('#setup-gloss input:checked').getAttribute('value'), 'tatoeba-gloss-eng');
});
