// Checks in a browser that views are standalone: each published view.html works
// with no host, a copied view.html works offline with its inline data, and a
// view keeps its progress with and without the site around it.
//
//   node scripts/check/check-standalone.mjs [--no-build] [name…]
//
// The checks are in scripts/check/standalone/; names such as `tprboard` run only those.
import { execFileSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { entries } from '../build/catalog.mjs';

const args = process.argv.slice(2);
const wanted = args.filter(arg => !arg.startsWith('-'));
if (!args.includes('--no-build')) {
  // With the pseudo language, whose pages scripts/check/standalone/i18n.mjs walks.
  execFileSync('npm', ['run', 'build'], { cwd: new URL('../../', import.meta.url), stdio: 'inherit', env: { ...process.env, THEADOC_PSEUDO: '1' } });
}
const suites = (await readdir(new URL('standalone/', import.meta.url))).filter(name => name !== 'bench.mjs')
  .map(name => name.replace('.mjs', ''));
for (const name of wanted) if (!suites.includes(name)) throw new Error(`Unknown checks ${name}; there are ${suites.join(', ')}`);

const { check, close, failed, origin } = await import('./standalone/bench.mjs');
try {
  // Every view runs as a top-level page, with no host listening.
  if (!wanted.length) for (const { slug, previewReady, previewHash } of entries) {
    await check(`${slug}: view.html runs without a host`, async page => {
      await page.goto(`${origin}${slug}/view.html${previewHash ?? ''}`);
      await page.locator(previewReady ?? 'body').first().waitFor({ timeout: 10_000 });
    });
  }
  for (const name of wanted.length ? wanted : suites) await import(`./standalone/${name}.mjs`);
} finally {
  await close();
}

if (failed()) process.exitCode = 1;
