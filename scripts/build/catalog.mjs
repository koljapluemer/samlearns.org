import { tagKey } from '../../src/shared/tags.mjs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { parse } from 'yaml';
import { validateInteractions } from './view-interactions.mjs';
import { connectOrigins, embedOrigins } from './activity-frame.mjs';
import { validateLibraries } from './activity-libraries.mjs';
import { datasets } from './datasets.mjs';
import { validateSignals } from './signal-manifest.mjs';
import { locales, pseudoLocale, sourceLocale } from '../../src/lib/i18n/locales.mjs';

const fields = 'order title description tags sizing source libraries previewReady previewHash media modelTextures images embeds connect datasets setup settings signals translations'.split(' ');
const segment = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function exactFields(value, allowed, what) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Expected a ${what} mapping`);
  for (const field of Object.keys(value)) {
    if (!allowed.includes(field)) throw new Error(`Unknown ${what} field ${field}`);
  }
}

export function validateTags(tags) {
  if (!Array.isArray(tags) || tags.length > 32 || tags.some(tag =>
    typeof tag !== 'string' || !tag.trim() || tag.length > 160)) throw new Error('Expected flat text tags');
  // One tag is one identity: a second spelling of it adds nothing.
  const seen = new Map();
  for (const tag of tags) {
    const first = seen.get(tagKey(tag));
    if (first !== undefined) throw new Error(`The tags ${first} and ${tag} are the same tag`);
    seen.set(tagKey(tag), tag);
  }
}

// A view's title, description and source in other languages; English is in the manifest itself.
function validateTranslations(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a translations mapping');
  for (const [locale, texts] of Object.entries(value)) {
    if (locale === sourceLocale || !locales.includes(locale)) throw new Error(`Unknown translation language ${locale}`);
    exactFields(texts, ['title', 'description', 'source'], 'translation');
    for (const [field, text] of Object.entries(texts)) {
      if (typeof text !== 'string' || !text.trim()) throw new Error(`Expected a nonempty ${field} in ${locale}`);
    }
  }
}

// A slot names the datasets a view can show; the first option is the default.
function datasetSlots(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a datasets mapping');
  return Object.fromEntries(Object.entries(value).map(([name, slot]) => {
    if (!segment.test(name)) throw new Error(`Invalid dataset slot name ${name}`);
    exactFields(slot, ['kind', 'label', 'options', 'inline'], 'dataset slot');
    if (slot.inline !== undefined && slot.inline !== false) throw new Error(`Expected inline: false, or no inline, for dataset slot ${name}`);
    if (typeof slot.label !== 'string' || !slot.label.trim()) throw new Error(`Expected a label for dataset slot ${name}`);
    if (!Array.isArray(slot.options) || !slot.options.length || new Set(slot.options).size !== slot.options.length) {
      throw new Error(`Expected unique options for dataset slot ${name}`);
    }
    for (const id of slot.options) {
      const dataset = datasets.get(id);
      if (!dataset) throw new Error(`Unknown dataset ${id} in slot ${name}`);
      if (dataset.kind !== slot.kind) throw new Error(`Dataset ${id} is a ${dataset.kind}, not a ${slot.kind}`);
    }
    return [name, { kind: slot.kind, label: slot.label, options: slot.options, inline: slot.inline !== false }];
  }));
}

export async function loadCatalog(root = new URL('../../src/views/', import.meta.url)) {
  const loaded = await Promise.all(readdirSync(root, { withFileTypes: true }).filter(item => item.isDirectory()).map(async ({ name: slug }) => {
    const folder = new URL(slug + '/', root);
    const manifest = new URL('view.yml', folder);
    function requirePath(path, directory = false, base = folder) {
      const url = new URL(path, base);
      const info = statSync(url, { throwIfNoEntry: false });
      if (!(directory ? info?.isDirectory() : info?.isFile())) throw new Error(`Missing ${url.pathname}`);
    }
    try {
      if (!segment.test(slug)) throw new Error('Invalid view folder name');
      const data = parse(readFileSync(manifest, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a mapping');
      for (const field of Object.keys(data)) {
        if (!fields.includes(field)) throw new Error(`Unknown manifest field ${field}`);
      }
      for (const field of ['title', 'description']) {
        if (typeof data[field] !== 'string' || !data[field].trim()) throw new Error(`Expected a nonempty ${field}`);
      }
      if ([...locales, pseudoLocale].some(locale => locale.toLowerCase() === slug)) throw new Error('The folder name is a language code, which names that language\'s pages');
      if ('translations' in data) validateTranslations(data.translations);
      validateInteractions(data);
      if ('tags' in data) validateTags(data.tags);
      if ('signals' in data) validateSignals(data.signals);
      if ('sizing' in data && data.sizing !== 'viewport') throw new Error('Expected sizing: viewport');
      for (const file of ['activity.html', 'activity.css', 'activity.js']) requirePath(file);
      for (const field of ['media', 'modelTextures', 'images']) {
        if (field in data && typeof data[field] !== 'boolean') throw new Error(`Expected a boolean ${field}`);
      }
      if ('embeds' in data && (!Array.isArray(data.embeds) || !data.embeds.length || new Set(data.embeds).size !== data.embeds.length
        || data.embeds.some(name => !Object.hasOwn(embedOrigins, name)))) {
        throw new Error(`Expected embeds from ${Object.keys(embedOrigins).join(', ')}`);
      }
      if ('connect' in data && (!Array.isArray(data.connect) || !data.connect.length || new Set(data.connect).size !== data.connect.length
        || data.connect.some(name => !Object.hasOwn(connectOrigins, name)))) {
        throw new Error(`Expected connect from ${Object.keys(connectOrigins).join(', ')}`);
      }
      if ('libraries' in data) validateLibraries(data.libraries);
      const slots = 'datasets' in data ? datasetSlots(data.datasets) : {};
      const { order, datasets: _, ...entry } = data;
      if (order !== undefined && !Number.isFinite(order)) throw new Error('Invalid order');
      const isFile = name => statSync(new URL(name, folder), { throwIfNoEntry: false })?.isFile() ?? false;
      const preview = isFile('preview.png');
      const og = isFile('og.png');
      return { order: order ?? Infinity, entry: { slug, ...entry, datasets: slots, preview, og } };
    } catch (error) {
      throw new Error(`${manifest.pathname}: ${error.message}`, { cause: error });
    }
  }));
  return loaded.sort((a, b) => a.order - b.order || a.entry.slug.localeCompare(b.entry.slug))
    .map(({ entry }) => entry);
}

export const entries = await loadCatalog();
