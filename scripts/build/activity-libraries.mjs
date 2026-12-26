import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));

// theadoc's own shared modules: `src/lib/<name>/`, exported by package.json
// as `theadoc/<name>` and bundled into each view that declares them. Each may
// import the runtime, files in its own folder and the packages it requires.
export const sharedLibraries = Object.fromEntries(Object.entries({
  callout: { requires: [] },
  daily: { requires: ['theadoc/i18n'] },
  globe: { requires: ['d3'] },
  i18n: { requires: ['messageformat'] },
  sketch: { requires: ['d3', 'theadoc/i18n'] },
  srs: { requires: ['ts-fsrs'] },
}).map(([name, entry]) => {
  const target = manifest.exports?.[`./${name}`];
  if (typeof target !== 'string') throw new Error(`package.json does not export theadoc/${name}`);
  return [`theadoc/${name}`, { ...entry, entry: fileURLToPath(new URL(target, root)) }];
}));

/** What a view may declare in `libraries`: npm packages, and the shared libraries. */
export const viewLibraries = ['d3', 'katex', 'three', ...Object.keys(sharedLibraries)];

/**
 * The styles a view's libraries bring along. KaTeX's come with the two fonts
 * that ordinary formulas need, inline, since a view is one file.
 * @param {string[]} libraries
 */
export async function libraryStyles(libraries = []) {
  if (!libraries.includes('katex')) return '';
  const dist = new URL('node_modules/katex/dist/', root);
  const css = await readFile(new URL('katex.min.css', dist), 'utf8');
  const fonts = await Promise.all([['KaTeX_Main', 'normal', 'KaTeX_Main-Regular'], ['KaTeX_Math', 'italic', 'KaTeX_Math-Italic']].map(async ([family, style, file]) =>
    `@font-face{font-family:${family};font-style:${style};font-weight:400;src:url(data:font/woff2;base64,${await readFile(new URL(`fonts/${file}.woff2`, dist), 'base64')}) format("woff2")}`));
  return fonts.join('') + css.replace(/@font-face\{[^}]*\}/gu, '');
}

/** The shared library a file belongs to, if any. @param {string} file */
export function sharedLibraryOf(file) {
  return Object.values(sharedLibraries).find(library => file.startsWith(dirname(library.entry) + sep));
}

/** The runtime every view may import as `theadoc`, bundled like a library. */
export const runtimeEntry = fileURLToPath(new URL('src/runtime/index.js', root));

export function allowsLibraryImport(allowed, name) {
  return allowed.includes(name)
    || (allowed.includes('three') && /^three\/examples\/jsm\/[\w/-]+\.js$/.test(name));
}

/** @param {unknown} names */
export function validateLibraries(names) {
  if (!Array.isArray(names) || new Set(names).size !== names.length || names.some(name => !viewLibraries.includes(name))) {
    throw new Error('Expected a list of unique view libraries: ' + viewLibraries.join(', '));
  }
}

/**
 * Bundles an activity into one script. It may import the `theadoc` runtime, its
 * declared libraries, and modules inside its own folder, nothing else. Shared
 * libraries follow the same rule within their own folder.
 * @param {{ filename: string, source: string, libraries?: string[] }} activity
 */
export async function bundleActivity({ filename, source, libraries = [] }) {
  validateLibraries(libraries);
  const resolveDir = fileURLToPath(root);
  const folder = dirname(filename) + sep;
  const { outputFiles } = await build({
    entryPoints: [filename], bundle: true, format: 'iife', platform: 'browser',
    write: false, minify: true, legalComments: 'inline', logLevel: 'silent',
    plugins: [{
      name: 'activity-libraries',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return { path: filename, namespace: 'activity-source' };
          if (args.pluginData === 'library') return;
          const shared = sharedLibraryOf(args.importer);
          const scope = args.namespace === 'activity-source' || args.importer.startsWith(folder)
            ? { folder, allowed: libraries, kind: 'view', shown: args.importer.startsWith(folder) ? relative(folder, args.importer) : 'The activity' }
            : shared ? { folder: dirname(shared.entry) + sep, allowed: shared.requires, kind: 'library', shown: relative(resolveDir, args.importer) }
            : undefined;
          if (!scope) return;
          if (args.path === 'theadoc') return { path: runtimeEntry };
          if (args.path.startsWith('.')) {
            if (!resolve(args.resolveDir, args.path).startsWith(scope.folder)) {
              return { errors: [{ text: `${scope.shown} imports "${args.path}" from outside its ${scope.kind} folder.` }] };
            }
            return;
          }
          if (args.kind !== 'import-statement' || !allowsLibraryImport(scope.allowed, args.path)) {
            return { errors: [{ text: scope.kind === 'view'
              ? `Activity import "${args.path}" is unavailable. Use a static import from a declared library.`
              : `${scope.shown} imports "${args.path}", which its library does not require.` }] };
          }
          if (Object.hasOwn(sharedLibraries, args.path)) return { path: sharedLibraries[args.path].entry };
          return builder.resolve(args.path, { kind: args.kind, resolveDir, pluginData: 'library' });
        });
        builder.onLoad({ filter: /.*/, namespace: 'activity-source' }, () => ({
          contents: source, loader: filename.endsWith('.ts') ? 'ts' : 'js', resolveDir: dirname(filename),
        }));
      },
    }],
  });
  return outputFiles[0].text;
}
