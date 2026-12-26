// Sources facts and word origins for brain regions with Claude Code (`claude -p`, subscription).
//
//   node scripts/data/brain-facts.mjs <facts|glosses|all> [--regions a,b,c] [--limit 25]
//
// No person checks the output before it ships, so every model step is gated by code or by a
// second, stronger model, and the papers themselves only ever come from bibliographic APIs:
//   facts:   Wikipedia references + Europe PMC (code) → minus rejected.yml and papers used elsewhere (code)
//            → triage (haiku) → pick (sonnet) → draft with verbatim quotes (sonnet)
//            → quote occurs in the abstract, numbers occur in the quote (code)
//            → support, scope, region and tier check (opus, a separate session)
//            → Crossref confirms the DOI and the title (code) → src/datasets/brain-lessons/facts.yml
//   glosses: key term (sonnet) → Wiktionary definitions (code) → verbatim meaning (sonnet)
//            → the meaning occurs in a definition (code) → src/datasets/brain-lessons/glosses.yml
// Every stage caches its result in .cache/brain-facts/<stage>/, so a stopped run resumes.
// See src/views/brain-atlas/README.md.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { buildLesson } from '../../src/views/brain-atlas/lesson.mjs';

const root = new URL('../../', import.meta.url);
const lessonDir = new URL('src/datasets/brain-lessons/', root);
const cacheDir = new URL('.cache/brain-facts/', root);
const AGENT = 'theadoc-brain-facts (educational atlas)';
/** A neutral working folder, so the CLIs pick up no project settings or hooks. */
let neutralDir;
const neutral = async () => (neutralDir ??= await mkdtemp(join(tmpdir(), 'brain-facts-')));

const log = (...args) => console.error(...args);
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function cached(stage, input, compute) {
  const dir = new URL(`${stage}/`, cacheDir);
  const file = new URL(`${sha(input)}.json`, dir);
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    const value = await compute();
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(value, null, 1));
    return value;
  }
}

async function getJson(url, tries = 5) {
  for (let i = 0; ; i++) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': AGENT, accept: 'application/json' } });
      if (response.status === 404) return null;
      if (response.status === 429 && i + 1 < tries) {
        // Rate limited: honour Retry-After, or back off.
        await sleep(1000 * (Number(response.headers.get('retry-after')) || 5 * (i + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return await response.json();
    } catch (error) {
      if (i + 1 >= tries) throw error;
      await sleep(1500 * (i + 1));
    }
  }
}

async function run(command, args, input) {
  const cwd = await neutral();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`${command} exited ${code}: ${err.slice(-400)}`))));
    child.stdin.end(input);
  });
}

/** claude -p with no tools and a JSON schema, in a fresh session; returns the structured output. */
async function claude(prompt, schema, model = 'sonnet') {
  const out = await run('claude', ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--output-format', 'json',
    '--json-schema', JSON.stringify(schema)], prompt);
  const result = JSON.parse(out);
  if (result.is_error || !result.structured_output) throw new Error(`claude: ${result.result ?? 'no structured output'}`);
  return result.structured_output;
}

const stripTags = text => String(text ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
/** For quote matching: unify quotes, dashes, spacing and case. */
export const normalize = text => stripTags(text).normalize('NFKC').replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"')
  .replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
/** A search name from an atlas label: "Insula (Subcentral gyrus …)" → "Insula". */
const searchName = label => label.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- facts

async function candidates(region) {
  return cached('candidates', { v: 3, label: region.label }, async () => {
    const name = searchName(region.label);
    const found = new Map();
    const add = (entry, origin) => {
      const abstract = stripTags(entry.abstractText);
      const key = (entry.doi ?? entry.pmid ?? entry.id)?.toLowerCase();
      if (!key || abstract.length < 200 || found.has(key)) return;
      found.set(key, {
        origin, doi: entry.doi ?? null, pmid: entry.pmid ?? null, title: stripTags(entry.title), year: Number(entry.pubYear) || null,
        journal: entry.journalInfo?.journal?.title ?? entry.journalTitle ?? '', authors: entry.authorString ?? '',
        cited: entry.citedByCount ?? 0, abstract,
      });
    };
    // DOIs cited by the region's Wikipedia article.
    const search = await getJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&srsearch=${encodeURIComponent(`${name} brain`)}`);
    const title = search?.query?.search?.[0]?.title;
    let wikipedia = null;
    if (title) {
      const page = await getJson(`https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext|revid&format=json&formatversion=2&page=${encodeURIComponent(title)}`);
      const text = page?.parse?.wikitext ?? '';
      wikipedia = { title, revid: page?.parse?.revid ?? null };
      const dois = [...new Set([...text.matchAll(/doi\s*=\s*(10\.\d{4,9}\/[^\s|}]+)/gi)].map(m => m[1].trim()))].slice(0, 40);
      for (let i = 0; i < dois.length; i += 10) {
        const query = dois.slice(i, i + 10).map(d => `DOI:"${d}"`).join(' OR ');
        const res = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=25&query=${encodeURIComponent(query)}`);
        for (const entry of res?.resultList?.result ?? []) add(entry, 'wikipedia');
      }
    }
    // The most cited papers on the region, plus the most cited about patients, lesions and
    // stimulation, where many classic findings live. A word stem also catches plurals.
    const words = name.split(' ');
    const stem = words.length === 1 && name.length > 6 ? `${name.slice(0, -2)}*` : `"${name}"`;
    for (const [extra, size] of [['', 25], [' AND (TITLE:patient* OR TITLE:lesion* OR TITLE:stimulation OR TITLE:damage OR TITLE:case)', 15]]) {
      const query = `TITLE:${stem}${extra} AND HAS_ABSTRACT:Y AND SRC:MED`;
      const res = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=${size}&sort=CITED%20desc&query=${encodeURIComponent(query)}`);
      for (const entry of res?.resultList?.result ?? []) add(entry, 'europepmc');
    }
    // Most cited first: classic findings tend to be well cited, and triage sees the best candidates.
    return { wikipedia, list: [...found.values()].sort((a, b) => b.cited - a.cited).slice(0, 30) };
  });
}

const SHORTLIST = 14;

async function triage(region, list) {
  if (list.length <= SHORTLIST) return list;
  return cached('triage', { v: 3, label: region.label, ids: list.map(c => c.doi ?? c.pmid) }, async () => {
    const numbered = list.map((c, i) => `${i}. ${c.title} (${c.year}) — ${c.abstract.slice(0, 280)}`).join('\n');
    try {
      const answer = await claude(`You select papers for a neuroanatomy course. Region: "${region.label}".\n`
        + `Keep at most ${SHORTLIST} papers whose abstract reports a concrete, memorable finding about this region in humans `
        + '(function, a classic case, a disease, a surprising result). Drop purely methodological papers '
        + 'and papers mainly about a neighbouring or larger structure. Answer with the indices to keep.\n\n' + numbered, TRIAGE, 'haiku');
      const keep = [...new Set(answer.keep ?? [])].filter(i => Number.isInteger(i) && list[i]).slice(0, SHORTLIST);
      return keep.length >= 5 ? keep.map(i => list[i]) : list.slice(0, SHORTLIST);
    } catch (error) {
      log(`  triage fell back (${error.message})`);
      return list.slice(0, SHORTLIST);
    }
  });
}

const TRIAGE = {
  type: 'object', additionalProperties: false, required: ['keep'],
  properties: { keep: { type: 'array', items: { type: 'integer' } } },
};
const PICK = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: { picks: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['index', 'reason'],
    properties: { index: { type: 'integer' }, reason: { type: 'string' } } } } },
};
const DRAFT = {
  type: 'object', additionalProperties: false, required: ['claims'],
  properties: { claims: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['index', 'statement', 'quote', 'tier'],
    properties: { index: { type: 'integer' }, statement: { type: 'string', maxLength: 100 }, quote: { type: 'string', maxLength: 380 },
      tier: { enum: ['established', 'single-study'] } } } } },
};
const CHECK = {
  type: 'object', additionalProperties: false, required: ['verdicts'],
  properties: { verdicts: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['index', 'supported', 'scope_ok', 'region_fit', 'tier', 'problem'],
    properties: { index: { type: 'integer' }, supported: { type: 'boolean' }, scope_ok: { type: 'boolean' }, region_fit: { type: 'boolean' },
      tier: { enum: ['established', 'single-study', 'contested'] }, problem: { type: 'string' } } } } },
};

/** Share of the shorter title's words (4+ letters) that the other title also has. */
export function titleOverlap(a, b) {
  const words = t => new Set(normalize(t).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(w => w.length > 3));
  const A = words(a), B = words(b);
  return [...A].filter(w => B.has(w)).length / Math.max(1, Math.min(A.size, B.size));
}

const paper = (c, i) => `[${i}] ${c.title} — ${c.authors} (${c.journal}, ${c.year}; cited ${c.cited} times)\nAbstract: ${c.abstract}`;

async function crossref(doi) {
  if (!doi) return null;
  return cached('crossref', { doi }, async () => {
    const data = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    const m = data?.message;
    if (!m) return null;
    return {
      title: stripTags(m.title?.[0]), journal: m['container-title']?.[0] ?? '',
      year: m.issued?.['date-parts']?.[0]?.[0] ?? null,
      authors: (m.author ?? []).map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean),
    };
  });
}

/** A source's key: its DOI, or its PubMed id for papers without one. */
export const sourceKey = ({ doi, pmid, artifact }) => {
  const id = doi ?? pmid ?? artifact?.urls?.europepmc?.match(/MED\/(\w+)$/)?.[1];
  return id ? String(id).toLowerCase() : null;
};

/**
 * Whether a candidate may back a new fact on a region: not rejected there by a person,
 * and not already the source of a kept fact (one source, one region).
 */
export function sourceFilter({ region, used, rejected }) {
  const blocked = new Set([
    ...used.map(sourceKey),
    ...rejected.filter(r => !r.region || r.region === region).map(sourceKey),
  ].filter(Boolean));
  return candidate => !blocked.has(sourceKey(candidate));
}

async function factsFor(region, allowed = () => true) {
  const list = (await candidates(region)).list.filter(allowed);
  if (!list.length) return [];
  const shortlist = await triage(region, list);
  const ids = shortlist.map(c => c.doi ?? c.pmid);
  const picks = await cached('pick', { v: 2, label: region.label, ids }, () => claude(
    `You help write a neuroanatomy course. Learners memorise where the ${region.label} is; a few sourced facts make it memorable.\n`
    + 'From the papers below, pick up to 3 whose abstracts state a concrete, surprising or classic finding about this region '
    + '(what it does, a famous patient or disease, a striking experiment). The finding must be stated in the abstract itself. '
    + 'Favour what a curious non-expert would find striking and remember, and classic, much-cited results; prefer human studies; '
    + 'skip method papers, reviews that only list topics, and findings that are mostly about other regions. '
    + 'Pick different kinds of findings rather than three on one theme.\n\n'
    + shortlist.map(paper).join('\n\n'), PICK));
  const chosen = picks.picks.filter(p => shortlist[p.index]).map(p => shortlist[p.index]);
  if (!chosen.length) return [];
  const drafts = await cached('draft', { v: 3, label: region.label, ids: chosen.map(c => c.doi ?? c.pmid) }, () => claude(
    `Write one learner-facing fact about the ${region.label} for each paper below.\n`
    + '- statement: one short plain sentence (max 100 characters), true as worded, no hype. State the finding directly '
    + '("London taxi drivers have a larger rear hippocampus"), without authors, years or study details: the source is shown separately. '
    + 'Generalise only what the abstract supports; say "in rats" etc. when not human.\n'
    + '- quote: copy one or two sentences VERBATIM from that abstract that support the statement (max 350 characters). Do not change a single character.\n'
    + '- tier: "established" only for textbook knowledge the abstract presents as such, otherwise "single-study".\n'
    + '- index: the paper number.\n\n' + chosen.map(paper).join('\n\n'), DRAFT));
  const verified = drafts.claims.filter(claim => {
    const source = chosen[claim.index];
    const ok = source && normalize(claim.quote).length > 40 && normalize(source.abstract).includes(normalize(claim.quote));
    if (!ok) log(`  dropped: quote not found verbatim (${region.id} #${claim.index})`);
    // A number in the statement must come from the quote, never from the model.
    const invented = (claim.statement.match(/\d+(?:[.,]\d+)?/g) ?? []).filter(n => !normalize(claim.quote).includes(n));
    if (ok && invented.length) log(`  dropped: numbers not in the quote (${region.id} #${claim.index}: ${invented.join(', ')})`);
    return ok && !invented.length;
  });
  if (!verified.length) return [];
  const check = await cached('check', { v: 3, label: region.label, claims: verified }, () => claude(
    'You are a strict scientific fact checker for a neuroanatomy course. Your verdict is final: no person reads these facts '
    + 'before learners see them, so reject whenever in doubt. For each numbered claim, decide from the abstract alone '
    + '(author names and year may come from the listed metadata), never from what you remember about the paper:\n'
    + '- supported: does the abstract support the statement exactly as worded, with nothing added?\n'
    + '- scope_ok: does the statement avoid overgeneralising (species, population, sample, correlation vs causation, '
    + 'hypothesis stated as finding, single study or case stated as general fact)?\n'
    + `- region_fit: is the finding specifically about the ${region.label}, rather than a neighbouring structure, `
    + 'a larger structure that contains it, or a whole system? A learner will read it as a fact about this region.\n'
    + '- tier: established (the abstract presents it as textbook knowledge), single-study (one study, cohort, case or series), '
    + 'or contested (the abstract itself signals controversy).\n'
    + '- problem: empty if fine, otherwise one sentence.\n'
    + 'Return one verdict per claim index.\n\n'
    + verified.map(claim => {
      const c = chosen[claim.index];
      return `Claim ${claim.index}: ${claim.statement}\nQuote: ${claim.quote}\nMetadata: ${c.authors} (${c.journal}, ${c.year})\nAbstract: ${c.abstract}`;
    }).join('\n\n'), CHECK, 'opus'));
  const out = [];
  for (const claim of verified) {
    const verdict = check.verdicts.find(v => v.index === claim.index);
    if (!verdict?.supported || !verdict.scope_ok || !verdict.region_fit || verdict.tier === 'contested') {
      log(`  dropped by check (${region.id} #${claim.index}): ${verdict?.problem || 'no verdict'}`);
      continue;
    }
    const source = chosen[claim.index];
    const meta = await crossref(source.doi);
    if (source.doi && !meta) {
      log(`  dropped (${region.id} #${claim.index}): DOI ${source.doi} not found in Crossref`);
      continue;
    }
    if (meta && titleOverlap(meta.title, source.title) < 0.6) {
      log(`  dropped (${region.id} #${claim.index}): Crossref title "${meta.title}" does not match "${source.title}"`);
      continue;
    }
    const authors = meta?.authors?.length ? meta.authors : source.authors.replace(/\.$/, '').split(/,\s*/).filter(Boolean);
    out.push({
      region: region.id, statement: claim.statement,
      tier: claim.tier === 'single-study' || verdict.tier === 'single-study' ? 'single-study' : 'established',
      year: meta?.year ?? source.year ?? undefined, doi: source.doi, authors: authors.slice(0, 3),
      artifact: {
        name: meta?.title || source.title,
        primaryUrl: source.doi ? `https://doi.org/${source.doi}` : `https://europepmc.org/article/MED/${source.pmid}`,
        ...(source.pmid ? { urls: { europepmc: `https://europepmc.org/article/MED/${source.pmid}` } } : {}),
      },
      quote: claim.quote,
      check: { by: 'claude-opus', problem: verdict.problem || undefined },
    });
  }
  return out;
}

// ---------------------------------------------------------------- glosses

const TERMS = {
  type: 'object', additionalProperties: false, required: ['terms'],
  properties: { terms: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['region', 'term', 'language', 'skip'],
    properties: { region: { type: 'string' }, term: { type: 'string' }, language: { enum: ['Latin', 'Ancient Greek'] }, skip: { type: 'boolean' } } } } },
};
const MEANINGS = {
  type: 'object', additionalProperties: false, required: ['meanings'],
  properties: { meanings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['region', 'meaning'],
    properties: { region: { type: 'string' }, meaning: { type: 'string', maxLength: 80 } } } } },
};
const LANG = { Latin: 'la', 'Ancient Greek': 'grc' };

async function glossesFor(regions) {
  const terms = await cached('terms', { v: 1, ids: regions.map(r => r.id) }, () => claude(
    'For each brain region name, give the single Latin or Ancient Greek word whose literal meaning helps a learner remember it '
    + '(Putamen → putamen, Latin; Caudate nucleus → caudatus, Latin; Amygdala → amygdala, Latin; Thalamus → thalamus, Latin). '
    + 'Use the dictionary headword form. Set skip to true when no such word helps (plain English names, positional words only).\n\n'
    + regions.map(r => `${r.id}: ${r.label}`).join('\n'), TERMS));
  const found = [];
  for (const entry of terms.terms) {
    if (entry.skip || !regions.some(r => r.id === entry.region)) continue;
    const defs = await cached('wiktionary', { term: entry.term }, async () => (await sleep(1000), getJson(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(entry.term)}`)));
    const lang = LANG[entry.language];
    const definitions = (defs?.[lang] ?? []).flatMap(d => d.definitions.map(x => stripTags(x.definition))).filter(Boolean).slice(0, 6);
    if (definitions.length) found.push({ ...entry, definitions });
    else log(`  no Wiktionary ${entry.language} entry for ${entry.term}`);
  }
  if (!found.length) return [];
  const meanings = await cached('meanings', { v: 1, found }, () => claude(
    'For each word, choose the sense that explains the brain region\'s name and give a short meaning (max 60 characters) '
    + 'that is copied VERBATIM from one of the listed definitions (an excerpt such as "shell, husk" is fine).\n\n'
    + found.map(f => `${f.region} — ${f.language} "${f.term}":\n${f.definitions.map(d => `  - ${d}`).join('\n')}`).join('\n\n'), MEANINGS));
  const out = [];
  for (const m of meanings.meanings) {
    const f = found.find(x => x.region === m.region);
    const meaning = m.meaning.trim().replace(/[.;]$/, '');
    if (!f || meaning.length < 2 || !f.definitions.some(d => normalize(d).includes(normalize(meaning)))) {
      log(`  dropped gloss for ${m.region}: meaning not found in the definitions`);
      continue;
    }
    out.push({ region: f.region, term: f.term, language: f.language, meaning,
      source: { name: `Wiktionary: ${f.term}`, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(f.term)}#${f.language.replace(' ', '_')}` },
    });
  }
  return out;
}

// ---------------------------------------------------------------- main

function args() {
  const argv = process.argv.slice(2);
  const stage = argv[0];
  if (!['facts', 'glosses', 'all'].includes(stage)) {
    console.error('Usage: node scripts/data/brain-facts.mjs <facts|glosses|all> [--regions a,b] [--limit 25]');
    process.exit(2);
  }
  const value = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  return { stage, regions: value('--regions')?.split(',').filter(Boolean), limit: Number(value('--limit') ?? 25) };
}

async function main() {
  const { stage, regions: only, limit } = args();
  const atlas = JSON.parse(await readFile(new URL('src/datasets/brain-atlas/files/regions.json', root), 'utf8'));
  const read = async name => parse(await readFile(new URL(name, lessonDir), 'utf8'));
  const [curriculum, glossesFile, factsFile, rejectedFile] = await Promise.all(
    [read('curriculum.yml'), read('glosses.yml'), read('facts.yml'), read('rejected.yml')]);
  const lesson = buildLesson({ curriculum, glosses: glossesFile, facts: factsFile, regions: atlas.regions });
  const byId = new Map(atlas.regions.map(r => [r.id, r]));
  const order = lesson.groups.flatMap(g => g.regions);
  const targets = (only ?? order.slice(0, limit)).map(id => {
    if (!byId.has(id)) throw new Error(`Unknown region ${id}`);
    return byId.get(id);
  });
  log(`${targets.length} regions: ${targets.map(r => r.id).join(', ')}`);

  if (stage === 'facts' || stage === 'all') {
    const existing = factsFile.facts ?? [];
    // Re-running a region replaces its facts; the cache keeps unchanged stages free.
    const keep = existing.filter(f => !targets.some(r => r.id === f.region));
    const entityIds = new Map(existing.flatMap(f => (f.attributedTo ?? []).map(a => [a.name, a.id])));
    const prior = new Map(existing.map(f => [`${f.region}|${f.doi}`, f]));
    const fresh = [];
    for (const region of targets) {
      log(`facts: ${region.id}`);
      try {
        const allowed = sourceFilter({ region: region.id, used: [...keep, ...fresh], rejected: rejectedFile.rejected ?? [] });
        for (const fact of await factsFor(region, allowed)) {
          const before = prior.get(`${fact.region}|${fact.doi}`);
          fresh.push({
            id: before?.id ?? randomUUID(), region: fact.region, statement: fact.statement, tier: fact.tier,
            year: fact.year, doi: fact.doi,
            attributedTo: fact.authors.map(name => {
              if (!entityIds.has(name)) entityIds.set(name, randomUUID());
              return { id: entityIds.get(name), name };
            }),
            artifact: fact.artifact,
            annotation: { id: before?.annotation?.id ?? randomUUID(), text: fact.quote, locator: 'Abstract' },
            check: fact.check,
          });
        }
      } catch (error) {
        log(`  failed: ${error.message}`);
      }
      await writeFacts([...keep, ...fresh]);
    }
    log(`facts: ${fresh.length} new drafts for ${new Set(fresh.map(f => f.region)).size} regions`);
  }

  if (stage === 'glosses' || stage === 'all') {
    const existing = glossesFile.glosses ?? [];
    // Existing word origins stay; only regions without one get a new draft.
    const todo = targets.filter(r => !existing.some(g => g.region === r.id));
    const fresh = todo.length ? await glossesFor(todo) : [];
    await writeFile(new URL('glosses.yml', lessonDir), '# Word origins per region, written by scripts/data/brain-facts.mjs (glosses stage).\n'
      + stringify({ glosses: [...existing, ...fresh] }, { lineWidth: 0 }));
    log(`glosses: ${fresh.length} new drafts`);
  }
}

async function writeFacts(facts) {
  const clean = JSON.parse(JSON.stringify(facts)); // drops undefined fields
  await writeFile(new URL('facts.yml', lessonDir), '# Sourced facts per region, written by scripts/data/brain-facts.mjs. Remove a wrong one\n'
    + '# and list its source in rejected.yml, so a re-run does not bring it back.\n' + stringify({ facts: clean }, { lineWidth: 0 }));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
