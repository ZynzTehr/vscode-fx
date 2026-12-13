const { createDomEnvironment } = require('./domFixture.cjs');

module.exports = function fixture({
  reduced = false,
  style = 'slide',
  crossfade = true,
  sweep = true,
  enabled = true,
  uriOnRoot = true,
} = {}) {
  const bodyClasses = [
    enabled ? 'fx-editor-transitions' : '',
    `fx-editor-open-${style}`,
    crossfade ? 'fx-editor-crossfade' : '',
    sweep ? 'fx-editor-sweep' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const env = createDomEnvironment({ bodyClasses, reduced });
  const { Node, body, workbench } = env;
  const part = workbench.appendChild(new Node('part editor'));
  const explorer = workbench.appendChild(new Node('explorer-folders-view'));

  function editor(uri = 'file:///one.ts') {
    const group = part.appendChild(new Node('editor-group-container'));
    const tabs = group.appendChild(new Node('tabs-container'));
    const tab = tabs.appendChild(new Node('tab active'));
    const instance = group.appendChild(new Node('editor-instance'));
    const monaco = instance.appendChild(new Node('monaco-editor'));
    const view = monaco.appendChild(new Node('overflow-guard'));
    const resource = uriOnRoot ? monaco : view;
    resource.setAttribute('data-uri', uri);
    const lines = view.appendChild(new Node('view-lines'));
    lines.text = uri;
    const input = view.appendChild(new Node('', 'textarea'));
    input.setAttribute('id', 'editor-input');
    return { group, tabs, tab, instance, monaco, view, lines, input, resource };
  }

  const initial = editor();
  const run = () => env.runRenderer(['editorTransitions']);
  run();

  return {
    ...env,
    part,
    explorer,
    initial,
    editor,
    run,
    tab: (e, active = false) => e.tabs.appendChild(new Node(`tab${active ? ' active' : ''}`)),
    select: (e, target) => {
      for (const t of e.tabs.children) t.className = t === target ? 'tab active' : 'tab';
    },
    change: (e, uri) => {
      e.resource.setAttribute('data-uri', uri);
      e.lines.text = uri;
      env.notify(e.resource, 'attributes', 'data-uri');
    },
    layers: () => body.querySelectorAll('.fx-editor-transition-layer'),
  };
};
