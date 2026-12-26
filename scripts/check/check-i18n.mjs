// Keeps the site's text behind i18n (doc/i18n.md). Run by `npm run check:views`.
//
// - Every message is valid MessageFormat 2. A translation defines only keys
//   that English has, and uses only the variables English uses.
// - Every key the code asks for exists, and every English key is asked for.
// - The site's scripts, the view runtime and the shared libraries put no
//   literal text on the page: what a learner reads there comes from `t()`.
// - No view's code writes a text out in several languages: that is content,
//   and content lives in a dataset.
//   Text in the build's HTML templates is caught in a browser instead, by
//   scripts/check/standalone/i18n.mjs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import ts from 'typescript';
import { MessageFormat } from 'messageformat';
import { readCatalogs, runtimeCatalogs, siteCatalogs } from '../build/i18n.mjs';
import { sourceLocale } from '../../src/lib/i18n/locales.mjs';

const root = new URL('../../', import.meta.url);
const shown = (/** @type {string} */ file) => relative(fileURLToPath(root), file);

/** Source files under a folder, or the file itself. @param {string} path @param {boolean} [deep] @returns {string[]} */
function sources(path, deep = true) {
  const url = new URL(path, root);
  if (!statSync(url, { throwIfNoEntry: false })) return [];
  if (statSync(url).isFile()) return [fileURLToPath(url)];
  return readdirSync(url, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? (deep ? sources(`${path}${entry.name}/`) : [])
      : /\.(mjs|js|ts)$/.test(entry.name) && !/\.test\.mjs$/.test(entry.name) ? [fileURLToPath(new URL(entry.name, url))] : []);
}

const parse = (/** @type {string} */ file) => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true,
  file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);

/** @param {ts.Node} node */
const isText = node => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

/**
 * What a `t(…)` call asks for: whole keys, and the literal starts of keys
 * built at run time, as in t(`name.${code}`). Null when the key cannot be
 * told from the source.
 * @param {ts.Expression} node @returns {{ keys: string[], prefixes: string[] } | null}
 */
function asked(node) {
  if (isText(node)) return { keys: [/** @type {ts.StringLiteral} */ (node).text], prefixes: [] };
  if (ts.isTemplateExpression(node)) return node.head.text ? { keys: [], prefixes: [node.head.text] } : null;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = asked(node.left);
    return left && left.keys.length === 1 && !left.prefixes.length ? { keys: [], prefixes: left.keys } : left;
  }
  if (ts.isConditionalExpression(node)) {
    const [yes, no] = [asked(node.whenTrue), asked(node.whenFalse)];
    return yes && no ? { keys: [...yes.keys, ...no.keys], prefixes: [...yes.prefixes, ...no.prefixes] } : null;
  }
  if (ts.isParenthesizedExpression(node)) return asked(node.expression);
  return null;
}

/** Whether a call is to the translator: `t(…)`, `site.t(…)`, `t.parts(…)`, `t.has(…)`. @param {ts.Expression} callee */
function isTranslator(callee) {
  if (ts.isIdentifier(callee)) return callee.text === 't';
  if (!ts.isPropertyAccessExpression(callee)) return false;
  if (callee.name.text === 't') return true;
  return ['parts', 'has'].includes(callee.name.text) && isTranslator(callee.expression);
}

/** @type {string[]} */
const problems = [];

/**
 * The keys a set of files asks for.
 * @param {string[]} files @param {string[]} [markup] HTML whose `data-i18n` attributes name keys
 */
function usage(files, markup = []) {
  const keys = new Set();
  const prefixes = new Set();
  for (const file of files) {
    const visit = (/** @type {ts.Node} */ node) => {
      if (ts.isCallExpression(node) && isTranslator(node.expression) && node.arguments.length) {
        const found = asked(node.arguments[0]);
        const { line } = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart());
        if (!found) problems.push(`${shown(file)}:${line + 1}: t() needs a key written out, or one that starts with literal text`);
        for (const key of found?.keys ?? []) keys.add(key);
        for (const prefix of found?.prefixes ?? []) prefixes.add(prefix);
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(file));
  }
  for (const file of markup) {
    const html = readFileSync(file, 'utf8');
    for (const [, key] of html.matchAll(/\sdata-i18n="([^"]+)"/g)) keys.add(key);
    for (const [, pairs] of html.matchAll(/\sdata-i18n-attr="([^"]+)"/g)) {
      for (const pair of pairs.trim().split(/\s+/)) keys.add(pair.split(':')[1]);
    }
  }
  return { keys, prefixes };
}

/** The variables a message uses. @param {string} source */
const variables = source => new Set([...source.matchAll(/\$([\p{L}_][\p{L}\p{N}_.-]*)/gu)].map(match => match[1]));

/**
 * @param {string} name what the catalogs are, for messages
 * @param {import('../../src/lib/i18n/core.mjs').Catalogs} catalogs
 * @param {{ keys: Set<string>, prefixes: Set<string> }} used
 * @param {(key: string) => boolean} [owns] which of the used keys belong to these catalogs
 */
function checkCatalogs(name, catalogs, used, owns = () => true) {
  const english = catalogs[sourceLocale] ?? {};
  for (const [locale, messages] of Object.entries(catalogs)) {
    for (const [key, source] of Object.entries(messages)) {
      try {
        new MessageFormat(locale, source);
      } catch (error) {
        problems.push(`${name} (${locale}): ${key} is not valid MessageFormat 2: ${/** @type {Error} */ (error).message}`);
      }
      if (locale === sourceLocale) continue;
      if (!Object.hasOwn(english, key)) problems.push(`${name} (${locale}): ${key} has no English message`);
      else for (const variable of variables(source)) {
        if (!variables(english[key]).has(variable)) problems.push(`${name} (${locale}): ${key} uses $${variable}, which the English message does not`);
      }
    }
  }
  for (const key of used.keys) {
    if (owns(key) && !Object.hasOwn(english, key)) problems.push(`${name}: the code asks for ${key}, which has no English message`);
  }
  for (const prefix of used.prefixes) {
    if (owns(prefix) && !Object.keys(english).some(key => key.startsWith(prefix))) problems.push(`${name}: the code asks for ${prefix}…, and no English message starts so`);
  }
  for (const key of Object.keys(english)) {
    if (!used.keys.has(key) && ![...used.prefixes].some(prefix => key.startsWith(prefix))) problems.push(`${name}: ${key} is never used`);
  }
}

// Which files speak for which messages.
const siteFiles = [...['scripts/build/', 'scripts/check/', 'scripts/dev/'].flatMap(folder => sources(folder, false))
  .filter(file => !/check-i18n\.mjs$/.test(file)), ...sources('src/shared/')];
// src/lib/i18n is the translator itself: its `localize` takes keys from markup.
const runtimeFiles = [...sources('src/runtime/'), ...sources('src/lib/')].filter(file => !file.includes('/src/lib/i18n/'));
const isRuntimeKey = (/** @type {string} */ key) => /^(runtime|daily)\./.test(key);
checkCatalogs('site messages', siteCatalogs, usage(siteFiles));
checkCatalogs('runtime messages', runtimeCatalogs, usage(runtimeFiles), isRuntimeKey);

const views = readdirSync(new URL('src/views/', root), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
for (const slug of views) {
  const catalogs = readCatalogs(new URL(`src/views/${slug}/messages/`, root));
  if (!Object.keys(catalogs).length) continue;
  const used = usage(sources(`src/views/${slug}/`), [fileURLToPath(new URL(`src/views/${slug}/activity.html`, root))]);
  checkCatalogs(`${slug} messages`, catalogs, used, key => !isRuntimeKey(key));
  for (const key of used.keys) {
    if (isRuntimeKey(key) && !Object.hasOwn(runtimeCatalogs[sourceLocale], key)) problems.push(`${slug}: the code asks for ${key}, which the runtime does not have`);
  }
}

// Literal text on the page. A literal counts as text when it holds a word.
const wordy = /\p{L}{2,}/u;
const textProperties = new Set(['textContent', 'innerText', 'title', 'placeholder', 'alt', 'ariaLabel']);
const textAttributes = new Set(['aria-label', 'aria-description', 'title', 'placeholder', 'alt']);
const insertions = new Set(['append', 'prepend', 'replaceChildren', 'before', 'after']);

/** Whether an expression puts literal text together itself. Calls are not looked into: `t()` is one. @param {ts.Node} node @returns {boolean} */
function literalText(node) {
  if (isText(node)) return wordy.test(/** @type {ts.StringLiteral} */ (node).text);
  if (ts.isTemplateExpression(node)) return wordy.test(node.head.text) || node.templateSpans.some(span => wordy.test(span.literal.text) || literalText(span.expression));
  if (ts.isBinaryExpression(node)) return literalText(node.left) || literalText(node.right);
  if (ts.isConditionalExpression(node)) return literalText(node.whenTrue) || literalText(node.whenFalse);
  if (ts.isParenthesizedExpression(node)) return literalText(node.expression);
  return false;
}

for (const file of [...sources('src/shared/'), ...runtimeFiles]) {
  const source = parse(file);
  const report = (/** @type {ts.Node} */ node, /** @type {string} */ where) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart());
    problems.push(`${shown(file)}:${line + 1}: literal text in ${where}; take it from t() and a message file`);
  };
  const visit = (/** @type {ts.Node} */ node) => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left) && textProperties.has(node.left.name.text) && literalText(node.right)) {
      report(node, node.left.name.text);
    }
    if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      && textProperties.has(node.name.text) && literalText(node.initializer)) {
      report(node, node.name.text);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const [first, second] = node.arguments;
      if (method === 'setAttribute' && first && isText(first) && textAttributes.has(/** @type {ts.StringLiteral} */ (first).text) && second && literalText(second)) {
        report(node, /** @type {ts.StringLiteral} */ (first).text);
      }
      if (insertions.has(method)) for (const argument of node.arguments) if (literalText(argument)) report(argument, `${method}()`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

// Content is data: what a learner studies lives in a dataset, not in a view's
// code. A sign of content in code is one text written out in two languages.
const locales = new Set(['en', 'de']);
for (const slug of views) {
  for (const file of sources(`src/views/${slug}/`)) {
    const source = parse(file);
    const visit = (/** @type {ts.Node} */ node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const written = node.properties.filter(property => ts.isPropertyAssignment(property)
          && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && locales.has(property.name.text)
          && literalText(property.initializer));
        if (written.length > 1) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart());
          problems.push(`${shown(file)}:${line + 1}: a text written out in several languages; content belongs in a dataset under src/datasets/, the view's own wording in its messages`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

for (const problem of problems) console.error(problem);
if (problems.length) process.exitCode = 1;
else console.log(`Checked the messages of the site, the runtime and ${views.filter(slug => statSync(new URL(`src/views/${slug}/messages/`, root), { throwIfNoEntry: false })).length} localized views.`);
