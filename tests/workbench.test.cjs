const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function fixture({
  reduced = false,
  terminalEnabled = true,
  workspaceEnabled = true,
  smoothMode = false,
} = {}) {
  const bodyClasses = [
    terminalEnabled ? 'fx-terminal-motion' : '',
    workspaceEnabled ? 'fx-workspace-motion' : '',
    smoothMode ? 'fx-smooth-mode' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const env = createDomEnvironment({ bodyClasses, reduced });
  const { Node, body, workbench } = env;
  const subscriptions = [];
  const terminalRoot = workbench.appendChild(new Node('terminal-groups-container'));
  const tabs = workbench.appendChild(new Node('tabs-list'));
  const editorRoot = workbench.appendChild(new Node('part editor'));
  const editorContent = editorRoot.appendChild(new Node('content'));

  function terminal(group = null, name = 'shell') {
    group ||= terminalRoot.appendChild(new Node('terminal-group'));
    const pane = group.appendChild(new Node('terminal-split-pane'));
    const node = pane.appendChild(new Node('terminal-wrapper'));
    const canvas = node.appendChild(new Node('', 'canvas'));
    canvas.pixels = 'terminal contents';
    const handlers = new Map();
    node.xterm = {
      parser: {
        registerOscHandler(protocol, callback) {
          handlers.set(protocol, callback);
          const sub = {
            disposed: false,
            dispose() {
              this.disposed = true;
              handlers.delete(protocol);
            },
          };
          subscriptions.push(sub);
          return sub;
        },
      },
    };
    const row = tabs.appendChild(new Node('monaco-list-row'));
    row.setAttribute('data-index', tabs.children.length - 1);
    const entry = row.appendChild(new Node('terminal-tabs-entry'));
    const label = entry.appendChild(new Node('label-name'));
    label.text = name;
    return {
      group,
      pane,
      node,
      canvas,
      entry,
      label,
      row,
      send: (data, protocol = 633) => handlers.get(protocol)?.(data),
    };
  }

  function editor() {
    const node = editorContent.appendChild(new Node('editor-group-container'));
    const tab = node.appendChild(new Node('tab active'));
    const crumbs = node.appendChild(new Node('breadcrumbs-control'));
    const first = crumbs.appendChild(new Node('monaco-breadcrumb-item'));
    first.text = 'src';
    const last = crumbs.appendChild(new Node('monaco-breadcrumb-item'));
    last.text = 'one.ts';
    const monaco = node.appendChild(new Node('monaco-editor'));
    const overlays = monaco.appendChild(new Node('view-overlays'));
    const line = overlays.appendChild(new Node());
    line.style.top = '20px';
    const match = line.appendChild(new Node('currentFindMatch'));
    Object.assign(match.style, { top: '0px', left: '10px', width: '40px', height: '20px' });
    return { node, tab, crumbs, first, last, monaco, overlays, line, match };
  }

  const initialTerminal = terminal();
  const initialEditor = editor();
  const run = () => env.runRenderer(['workbenchMotion']);
  run();

  return {
    ...env,
    terminalRoot,
    tabs,
    editorRoot,
    editorContent,
    initialTerminal,
    initialEditor,
    terminal,
    editor,
    subscriptions,
    run,
    ghosts: () => body.querySelectorAll('.fx-motion-ghost'),
    signals: () => body.querySelectorAll('.fx-terminal-signal'),
    notify: (target, type = 'attributes', addedNodes = [], removedNodes = []) =>
      env.notify(target, type, 'class', addedNodes, removedNodes),
  };
}

test('shell completion observes C/D and passes every sequence through; status is never guessed', () => {
  const f = fixture();
  const t = f.initialTerminal;
  assert.equal(f.animations.length, 0, 'startup is a quiet baseline');
  assert.equal(t.send('D;1'), false);
  assert.equal(f.signals().length, 0, 'history/replayed completion is ignored');
  for (const [protocol, code, expected] of [
    [633, '0', 'successBackground'],
    [633, '23', 'errorBackground'],
    [133, '', '--fx-accent'],
    [633, 'oops', '--fx-accent'],
  ]) {
    assert.equal(t.send('C', protocol), false);
    assert.equal(t.send(`D;${code}`, protocol), false);
    assert.ok(f.signals().at(-1).style['--fx-signal'].includes(expected));
    f.finish();
    assert.equal(f.ghosts().length, 0);
  }
  t.send('C');
  t.group.style.display = 'none';
  t.send('D;0');
  assert.equal(f.signals().length, 0, 'hidden terminal cannot flash the active session');
  f.dispose();
  assert.ok(f.subscriptions.every((s) => s.disposed));
});

test('session switches crossfade current canvas pixels in both directions and rapid switches remove old copies', () => {
  const f = fixture();
  const first = f.initialTerminal;
  const second = f.terminal();
  second.group.style.display = 'none';
  f.notify(f.terminalRoot, 'childList', [second.group]);
  f.finish();
  first.canvas.pixels = 'fresh output';
  f.dispatch('pointerdown', second.entry);
  first.group.style.display = 'none';
  second.group.style.display = '';
  f.notify(first.group);
  assert.ok(f.ghosts().some((g) => g.querySelector('canvas')?.pixels === 'fresh output'));
  assert.equal(
    f.animations.findLast((a) => a.node === second.node).keyframes[0].transform,
    'translateX(14px)'
  );
  const oldGhosts = f.ghosts();
  first.group.style.display = '';
  second.group.style.display = 'none';
  f.notify(second.group);
  assert.ok(oldGhosts.every((g) => !g.isConnected));
  assert.equal(
    f.animations.findLast((a) => a.node === first.node).keyframes[0].transform,
    'translateX(-14px)'
  );
  f.finish();
  assert.equal(f.ghosts().length, 0);
  f.dispose();
});

test('new sessions animate their tab; split closing retains an inert, sanitized frozen pane', () => {
  const f = fixture();
  const first = f.initialTerminal;
  const second = f.terminal(first.group, 'split');
  f.notify(first.group, 'childList', [second.pane]);
  assert.ok(
    f.animations.some(
      (a) => a.node === second.entry && a.keyframes[0].filter === 'brightness(1.6)'
    )
  );
  assert.ok(f.ghosts().some((g) => g.classList.contains('fx-split-divider')));
  f.finish();
  second.node.appendChild(new f.Node('', 'iframe'));
  second.node.appendChild(new f.Node('', 'input'));
  f.dispatch('pointerdown', second.entry);
  second.pane.remove();
  second.row.remove();
  f.notify(first.group, 'childList', [], [second.pane]);
  const frozen = f.ghosts().find((g) => g.querySelector('canvas'));
  assert.equal(frozen.inert, true);
  assert.equal(frozen.getAttribute('aria-hidden'), 'true');
  assert.equal(frozen.querySelector('iframe, input'), null);
  assert.ok(f.animations.some((a) => a.node === frozen && a.keyframes.at(-1).opacity === 0));
  f.finish();
  assert.equal(f.ghosts().length, 0);
  f.dispose();
});

test('tab entrance survives asynchronous rendering before or after its terminal wrapper', () => {
  for (const order of ['tab-first', 'pane-first']) {
    const f = fixture();
    const second = f.terminal();
    if (order === 'tab-first') {
      f.notify(f.tabs, 'childList', [second.row]);
      f.notify(f.terminalRoot, 'childList', [second.group]);
    } else {
      second.row.remove();
      f.notify(f.terminalRoot, 'childList', [second.group]);
      f.tabs.appendChild(second.row);
      f.notify(f.tabs, 'childList', [second.row]);
    }
    assert.equal(f.animations.filter((a) => a.node === second.entry).length, 1, order);
    assert.equal(
      f.animations.filter((a) => a.node === f.initialTerminal.entry).length,
      0,
      'existing tab stays steady'
    );
    f.dispose();
  }
});

test('closing the first split retracts the divider at the shared boundary, not at the panel edge', () => {
  const f = fixture();
  const first = f.initialTerminal;
  first.group.rect.width = 800;
  const second = f.terminal(first.group);
  second.node.rect.left = 400;
  f.notify(first.group, 'childList', [second.pane]);
  f.finish();
  f.dispatch('pointerdown', first.entry);
  first.pane.remove();
  first.row.remove();
  second.node.rect.left = 0;
  second.node.rect.width = 800;
  f.notify(second.group, 'childList', [], [first.pane]);
  const line = f.ghosts().find((g) => g.classList.contains('fx-split-divider'));
  assert.equal(line.style.left, '400px');
  f.dispose();
});

test('renames crossfade labels but list row recycling and scrolling do not impersonate a rename', () => {
  const f = fixture();
  const t = f.initialTerminal;
  t.label.text = 'renamed';
  f.notify(t.label, 'characterData');
  assert.ok(f.animations.some((a) => a.node === t.label && a.keyframes[0].opacity === 0));
  assert.ok(f.ghosts().some((g) => g.textContent === 'shell'));
  f.finish();
  const count = f.animations.length;
  t.row.setAttribute('data-index', '19');
  t.label.text = 'different session';
  f.notify(t.label);
  assert.equal(f.animations.length, count);
  f.dispatch('scroll', f.tabs);
  t.label.text = 'recycled again';
  f.notify(t.label);
  assert.equal(f.animations.length, count);
  f.dispose();
});

test('terminal focus sweeps once on entering a pane; output and typing do not create motion', () => {
  const f = fixture();
  const t = f.initialTerminal;
  f.dispatch('focusin', t.node);
  f.dispatch('focusin', t.node);
  assert.equal(f.signals().length, 1);
  assert.ok(f.signals()[0].classList.contains('fx-terminal-sweep'));
  f.finish();
  const count = f.animations.length;
  const xterm = t.node.appendChild(new f.Node('xterm'));
  f.notify(xterm, 'childList', [new f.Node('line')]);
  f.dispatch('keydown', t.node, { key: 'a' });
  assert.equal(f.animations.length, count);
  f.dispose();
});

test('editor splits crossfade their old layout, reverse on close, and breadcrumb changes animate only the changed suffix', () => {
  const f = fixture();
  const first = f.initialEditor;
  const second = f.editor();
  f.notify(f.editorRoot, 'childList', [second.node]);
  assert.ok(f.animations.some((a) => a.node === second.node && a.keyframes[0].opacity === 0));
  assert.ok(
    f
      .ghosts()
      .some((g) => g.querySelector('.editor-group-container') || g.querySelector('.breadcrumbs-control'))
  );
  f.finish();
  first.last.text = 'two.ts';
  f.notify(first.last, 'characterData');
  assert.ok(f.animations.some((a) => a.node === first.last));
  assert.equal(f.animations.filter((a) => a.node === first.first).length, 0);
  first.last.remove();
  f.notify(first.crumbs, 'childList', [], [first.last]);
  assert.equal(
    f.animations.filter((a) => a.node === first.first).length,
    1,
    'shorter path animates its remaining final crumb'
  );
  f.finish();
  second.node.remove();
  f.notify(f.editorRoot, 'childList', [], [second.node]);
  assert.ok(f.ghosts().length);
  f.finish();
  assert.equal(f.ghosts().length, 0);
  f.dispose();
});

test('Find pulses a new selected location, ignores scrolling, and still pulses explicit next-match navigation', () => {
  const f = fixture();
  const e = f.initialEditor;
  e.match.style.left = '60px';
  f.notify(e.match);
  assert.equal(f.animations.filter((a) => a.node === e.match).length, 1);
  e.line.style.top = '60px';
  f.notify(e.line);
  assert.equal(f.animations.filter((a) => a.node === e.match).length, 2);
  f.dispatch('wheel', e.monaco);
  e.line.style.top = '-40px';
  f.notify(e.line);
  assert.equal(f.animations.filter((a) => a.node === e.match).length, 2);
  f.dispatch('keydown', e.monaco, { key: 'F3' });
  e.line.style.top = '80px';
  f.notify(e.overlays);
  assert.equal(f.animations.filter((a) => a.node === e.match).length, 3);
  f.dispose();
});

test('feature toggles, reduced motion, contrast, reinjection and disposal leave no layers or parser handlers behind', () => {
  for (const options of [
    { reduced: true },
    { terminalEnabled: false, workspaceEnabled: false },
  ]) {
    const f = fixture(options);
    f.initialTerminal.send('C');
    f.initialTerminal.send('D;1');
    f.initialEditor.last.text = 'other';
    f.notify(f.initialEditor.last);
    assert.equal(f.animations.length, 0);
    f.dispose();
  }
  const f = fixture();
  f.dispatch('focusin', f.initialTerminal.node);
  f.reduce();
  assert.equal(f.ghosts().length, 0);
  f.run();
  assert.ok(f.subscriptions.slice(0, 2).every((s) => s.disposed));
  f.forceContrast();
  f.dispose();
  assert.equal(f.sandbox.window.__vscodeFXRuntime, undefined);
  assert.ok(f.subscriptions.every((s) => s.disposed));
  f.tick(5000);
  assert.equal(f.ghosts().length, 0);
});

test('editor split ghosts preserve .part.editor > .content ancestry and strip hidden welcome/watermark overlays', () => {
  const f = fixture();
  const first = f.initialEditor;
  const welcome = first.node.appendChild(new f.Node('antigravity-welcome-container'));
  welcome.appendChild(new f.Node('jetski-logo'));
  first.node.appendChild(new f.Node('editor-group-watermark'));
  first.node.appendChild(new f.Node('editor-group-watermark-wrapper'));
  first.node.appendChild(new f.Node('editor-group-container-toolbar'));

  // Refresh snapshot via pointerdown on tab before splitting.
  f.dispatch('pointerdown', first.tab);
  const second = f.editor();
  second.node.appendChild(new f.Node('antigravity-welcome-container'));
  f.notify(f.editorContent, 'childList', [second.node]);

  const openGhost = f.ghosts().find((g) => g.querySelector('.editor-group-container'));
  assert.ok(openGhost, 'surviving split ghost should mount when Smooth Mode is off');
  assert.ok(
    openGhost.querySelector('.part.editor > .content .editor-group-container'),
    'ghost must preserve .part.editor > .content ancestry so IDE editor-group rules match'
  );
  assert.equal(
    openGhost.querySelector(
      '.antigravity-welcome-container, .editor-group-watermark, .editor-group-watermark-wrapper, .editor-group-container-toolbar'
    ),
    null,
    'non-empty editor group ghost must not contain hidden welcome or watermark overlays'
  );
  f.finish();

  // Close the second split and verify the exiting group ghost is also wrapped and watermark-free.
  f.dispatch('pointerdown', second.tab);
  second.node.remove();
  f.notify(f.editorContent, 'childList', [], [second.node]);
  const closeGhosts = f.ghosts().filter((g) => g.querySelector('.editor-group-container'));
  assert.equal(closeGhosts.length, 2);
  for (const ghost of closeGhosts) {
    assert.ok(ghost.querySelector('.part.editor > .content .editor-group-container'));
    assert.equal(ghost.querySelector('.antigravity-welcome-container'), null);
  }
  f.finish();

  // CSS defense-in-depth in workbenchMotion.css
  const css = fs.readFileSync(
    path.join(__dirname, '../src/animations/workbenchMotion.css'),
    'utf8'
  );
  assert.match(css, /\.fx-motion-ghost\s*>\s*\.part\b/);
  assert.match(css, /\.antigravity-welcome-container/);
  assert.match(css, /\.editor-group-watermark/);
  f.dispose();
});

test('editor split capture uses fresh live rects and refreshes stale .empty startup snapshots', () => {
  const f = fixture();
  const first = f.initialEditor;

  // Simulate an editor group that was initially .empty (e.g., before opening a file).
  first.node.classList.add('empty');
  const welcome = first.node.appendChild(new f.Node('antigravity-welcome-container'));
  f.dispatch('pointerdown', first.tab);
  assert.ok(first.node.classList.contains('empty'));

  // File opens: .empty is removed without clicking a split control.
  first.node.classList.remove('empty');
  f.notify(first.node, 'attributes');

  // Split via Command Palette (no pointerdown capture on split button).
  const second = f.editor();
  second.node.rect = { left: 542, top: 35, width: 500, height: 600 };
  f.notify(f.editorContent, 'childList', [second.node]);

  const openGhost = f.ghosts().find((g) => g.querySelector('.editor-group-container'));
  assert.ok(openGhost);
  assert.equal(openGhost.querySelector('.editor-group-container.empty'), null);
  assert.equal(openGhost.querySelector('.antigravity-welcome-container'), null);
  f.finish();

  // Resize second split after transition settles, then close via tab click.
  second.node.rect = { left: 500, top: 35, width: 540, height: 600 };
  f.dispatch('pointerdown', second.tab);
  second.node.remove();
  f.notify(f.editorContent, 'childList', [], [second.node]);

  const removedGhost = f
    .ghosts()
    .find((g) => g.querySelector('.editor-group-container') && g.style.left === '500px');
  assert.ok(removedGhost, 'exit ghost must use fresh live rect captured at pointerdown');
  assert.equal(removedGhost.style.width, '540px');
  assert.ok(welcome.isConnected, 'live DOM welcome element must never be mutated');
  f.dispose();
});

test('editor splits exclude inner .part.editor from smoothMode, fade closed splits in place, and enter vertical splits vertically', () => {
  const smoothCss = fs.readFileSync(
    path.join(__dirname, '../src/animations/smoothMode.css'),
    'utf8'
  );
  assert.match(
    smoothCss,
    /:not\(\.part\.panel \*,\s*\.part\.editor \*\)/,
    'smoothMode.css must exclude inner .part.editor splits so closing a right/bottom split never clips the canvas to half size'
  );

  const motionCss = fs.readFileSync(
    path.join(__dirname, '../src/animations/workbenchMotion.css'),
    'utf8'
  );
  assert.match(
    motionCss,
    /background:\s*transparent\s*!important/,
    'ghost .part/.content wrapper shells must stay transparent'
  );

  // Opening a vertical Split Down enters along Y instead of sideways, and closing fades cleanly in place.
  const f = fixture({ smoothMode: true });
  f.editorRoot.rect = { left: 262, top: 35, width: 1100, height: 992 };
  const top = f.initialEditor;
  top.node.rect = { left: 262, top: 35, width: 1100, height: 496 };
  top.node.appendChild(new f.Node('antigravity-welcome-container'));

  const bottom = f.editor();
  bottom.node.rect = { left: 262, top: 531, width: 1100, height: 496 };
  bottom.node.appendChild(new f.Node('antigravity-welcome-container'));
  f.notify(f.editorContent, 'childList', [bottom.node]);

  const enterAnim = f.animations.findLast((a) => a.node === bottom.node);
  assert.ok(enterAnim, 'entering vertical split should animate');
  assert.equal(
    enterAnim.keyframes[0].transform,
    'translateY(14px)',
    'vertical Split Down should enter vertically rather than sideways'
  );
  f.finish();

  f.dispatch('pointerdown', bottom.tab);
  bottom.node.remove();
  top.node.rect = { left: 262, top: 35, width: 1100, height: 992 };
  f.notify(f.editorContent, 'childList', [], [bottom.node]);

  const removedGhost = f
    .ghosts()
    .find((g) => g.querySelector('.editor-group-container') && g.style.top === '531px');
  assert.ok(removedGhost, 'closed bottom split should spawn a fade-out ghost');
  assert.ok(removedGhost.querySelector('.part.editor > .content .editor-group-container'));
  assert.equal(removedGhost.querySelector('.antigravity-welcome-container'), null);
  const exitAnim = f.animations.findLast((a) => a.node === removedGhost);
  assert.equal(exitAnim.keyframes.at(-1).opacity, 0);
  assert.equal(
    exitAnim.keyframes.at(-1).transform,
    undefined,
    'closed editor split must fade in place instead of shifting sideways'
  );
  assert.equal(
    exitAnim.keyframes.at(-1).clipPath,
    undefined,
    'closed editor split must not clip its right/left edges inward'
  );
  f.finish();
  assert.equal(f.ghosts().length, 0);
  f.dispose();
});
