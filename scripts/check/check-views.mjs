import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateInteractionMarkup } from '../build/view-interactions.mjs';
import { activityProgram } from './activity-program.mjs';
import { bundleActivity } from '../build/activity-libraries.mjs';
import { Script } from 'node:vm';
import ts from 'typescript';
import { entries } from '../build/catalog.mjs';
import { buildGraph, renderMarkdown } from './signals-graph.mjs';

const diagnostics = [];
for (const entry of entries) {
  try {
    validateInteractionMarkup(entry, await readFile(new URL(`../../src/views/${entry.slug}/activity.html`, import.meta.url), 'utf8'));
  } catch (error) {
    console.error(`${entry.slug}: ${error.message}`);
    process.exitCode = 1;
  }
  const filename = fileURLToPath(new URL(`../../src/views/${entry.slug}/activity.js`, import.meta.url));
  const source = await readFile(filename, 'utf8');
  const program = activityProgram(filename, source, entry.libraries);
  if (program.getSyntacticDiagnostics().length === 0) {
    try {
      new Script(await bundleActivity({ filename, source, libraries: entry.libraries ?? [] }), { filename });
    } catch (error) {
      console.error(`${entry.slug} activity script could not be loaded. ${error.message}`);
      process.exitCode = 1;
    }
  }

  diagnostics.push(...ts.getPreEmitDiagnostics(program));
}

if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(ts.sortAndDeduplicateDiagnostics(diagnostics), {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => '\n',
  }));
  process.exitCode = 1;
}

// Signal declarations must match the code, and the signal graph doc must be current.
const { graph, problems } = await buildGraph();
const doc = await readFile(new URL('../../doc/signals-graph.md', import.meta.url), 'utf8').catch(() => '');
if (doc !== renderMarkdown(graph)) problems.push('doc/signals-graph.md is out of date: run npm run signals:graph');
for (const problem of problems) console.error(problem);
if (problems.length) process.exitCode = 1;

if (!process.exitCode) console.log(`Checked ${entries.length} view scripts and ${graph.namespaces.length} signal namespaces.`);
