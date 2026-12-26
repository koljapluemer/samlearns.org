// How a view lets the learner set it up and change its settings: declared in
// its manifest, and marked in its markup with `data-theadoc-*` attributes.
// The build and the checks hold the two against each other.
import { parseFragment } from 'parse5';

const interactionModes = {
  setup: ['none', 'screen'],
  settings: ['none', 'inline', 'sidebar'],
};

export function validateInteractions(view) {
  for (const [field, values] of Object.entries(interactionModes)) {
    if (!values.includes(view[field])) throw new Error(`Expected explicit ${field}: ${values.join(', ')}`);
  }
}

/**
 * Every element of a fragment, in document order; a template's content included.
 * @param {any} node @returns {any[]}
 */
function elements(node) {
  const children = [...node.childNodes ?? [], ...node.content?.childNodes ?? []];
  return children.flatMap(child => (child.tagName ? [child, ...elements(child)] : elements(child)));
}

/** @param {any} element @param {string} name @returns {string | undefined} */
const attribute = (element, name) => element.attrs.find(attr => attr.name === name)?.value;

export function validateInteractionMarkup(view, markup) {
  validateInteractions(view);
  const all = elements(parseFragment(markup));
  const withMarker = name => all.filter(element => attribute(element, `data-theadoc-${name}`) !== undefined);
  const dialogs = withMarker('setup');
  const triggers = withMarker('open-setup');
  if (view.setup === 'screen') {
    if (dialogs.length !== 1 || dialogs[0].tagName !== 'dialog' || !triggers.length) {
      throw new Error('setup: expected one dialog and at least one trigger');
    }
    const id = attribute(dialogs[0], 'id');
    if (!id || triggers.some(trigger => attribute(trigger, 'aria-controls') !== id)) {
      throw new Error('setup: triggers must identify their dialog with aria-controls');
    }
    if (!elements(dialogs[0]).some(element => element.tagName === 'button' && attribute(element, 'type') === 'submit')) {
      throw new Error('setup: expected a submit action in the setup dialog');
    }
  } else if (dialogs.length || triggers.length) {
    throw new Error('setup: markup must match the declared none mode');
  }
  for (const mode of ['inline', 'sidebar']) {
    if ((view.settings === mode) !== Boolean(withMarker(`settings-${mode}`).length)) {
      throw new Error(`settings: markup must match the declared ${view.settings} mode`);
    }
  }
  if (withMarker('settings-sidebar').length > 1) throw new Error('settings: expected one sidebar panel');
}
