const interactionModes = {
  setup: ['none', 'screen'],
  settings: ['none', 'inline', 'sidebar'],
};

export function validateInteractions(view) {
  for (const [field, values] of Object.entries(interactionModes)) {
    if (!values.includes(view[field])) throw new Error(`Expected explicit ${field}: ${values.join(', ')}`);
  }
}

export function validateInteractionMarkup(view, markup) {
  validateInteractions(view);
  markup = markup.replace(/<!--[\s\S]*?-->/g, '');
  const tags = markup.match(/<[a-z][\w-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi) ?? [];
  const withMarker = name => tags.filter(tag => new RegExp(`\\sdata-theadoc-${name}(?=[\\s=>])`).test(tag));
  const dialogs = withMarker('setup');
  const triggers = withMarker('open-setup');
  if (view.setup === 'screen') {
    if (dialogs.length !== 1 || !dialogs[0].startsWith('<dialog ') || !triggers.length) {
      throw new Error('setup: expected one dialog and at least one trigger');
    }
    const id = /\sid="([^"]+)"/.exec(dialogs[0])?.[1];
    if (!id || triggers.some(tag => !tag.includes(`aria-controls="${id}"`))) {
      throw new Error('setup: triggers must identify their dialog with aria-controls');
    }
    const body = markup.slice(markup.indexOf(dialogs[0]) + dialogs[0].length).split('</dialog>')[0];
    if (!/<button\b[^>]*\btype="submit"/.test(body)) throw new Error('setup: expected a submit action in the setup dialog');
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
