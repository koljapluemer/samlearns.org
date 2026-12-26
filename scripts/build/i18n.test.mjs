import assert from 'node:assert/strict';
import test from 'node:test';
import { negotiate, preferredOf, translator } from '../../src/lib/i18n/core.mjs';
import { fromIso3, localePath, toIso3 } from '../../src/lib/i18n/locales.mjs';
import { localized, siteTranslator, tagHeadings, viewI18n } from './i18n.mjs';

test('the first preferred language that is available wins, by exact tag or primary language', () => {
  assert.equal(negotiate(['fr', 'de-AT', 'en'], ['en', 'de']), 'de');
  assert.equal(negotiate(['de'], ['en', 'de-CH']), 'de-CH');
  assert.equal(negotiate(['EN-us'], ['en', 'de']), 'en');
  assert.equal(negotiate(['fr', null, undefined, ''], ['en', 'de']), 'en');
  assert.equal(negotiate(['fr'], ['it'], 'it'), 'it');
  assert.equal(preferredOf(['fr'], ['en', 'de']), undefined);
});

test('a message missing in a language comes from English', () => {
  const catalogs = { en: { hello: 'Hello {$name}', only: 'English only' }, de: { hello: 'Hallo {$name}' } };
  const t = translator('de-AT', catalogs);
  assert.equal(t('hello', { name: 'Ada' }), 'Hallo Ada');
  assert.equal(t('only'), 'English only');
  assert.equal(t.has('only'), true);
  assert.equal(t.has('nothing'), false);
  assert.equal(t('nothing'), 'nothing');
  assert.throws(() => translator('de', catalogs, { strict: true })('nothing'), /No message nothing/);
  assert.throws(() => translator('de', catalogs, { strict: true })('hello'), /name/);
  assert.equal(translator('fr', catalogs)('hello', { name: 'Ada' }), 'Hello Ada');
});

test('plurals follow each language, and numbers its format', () => {
  const [en, de] = ['en', 'de'].map(siteTranslator);
  assert.equal(en('learn.results', { count: 1 }), '1 result');
  assert.equal(en('learn.results', { count: 2 }), '2 results');
  assert.equal(de('learn.results', { count: 1 }), '1 Ergebnis');
  assert.equal(de('learn.results', { count: 1200 }), '1.200 Ergebnisse');
});

test('markup in a message comes out as parts', () => {
  const t = translator('en', { en: { link: 'Read {#a}the guide{/a} first' } });
  assert.deepEqual(t.parts('link').map(part => part.type === 'markup' ? `${part.kind}:${part.name}` : part.value),
    ['Read ', 'open:a', 'the guide', 'close:a', ' first']);
});

test('the pseudo language brackets everything that went through a message', () => {
  const t = siteTranslator('en-XA');
  assert.equal(t('view.menu'), '⟦Menu⟧');
  assert.equal(tagHeadings('en-XA')('geography'), '⟦Geography⟧');
  assert.equal(localized({ title: 'A', description: 'B' }, 'en-XA').title, '⟦A⟧');
});

test('views and tags fall back to English field by field', () => {
  const entry = { title: 'World Map', description: 'Find countries.', source: 'Natural Earth', translations: { de: { title: 'Weltkarte' } } };
  assert.deepEqual(localized(entry, 'de'), { ...entry, title: 'Weltkarte' });
  assert.deepEqual(localized(entry, 'en'), entry);
  assert.equal(tagHeadings('de')('geography'), 'Geografie');
  assert.equal(tagHeadings('de')('fMRI'), 'fMRI');
});

test('languages have their folders and their dataset codes', () => {
  assert.deepEqual(['en', 'de'].map(localePath), ['', 'de/']);
  assert.equal(toIso3('de-AT'), 'deu');
  assert.equal(fromIso3('deu'), 'de');
  assert.equal(fromIso3('arz'), 'arz');
});

test('a view without messages is English and still carries the runtime text', () => {
  const { locales, messages } = viewI18n('rounding');
  assert.deepEqual(locales, ['en']);
  assert.equal(messages.en['runtime.retry'], 'Retry');
});
