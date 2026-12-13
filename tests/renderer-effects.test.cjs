const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function makeEditor(env, { left = 0, top = 0, cursorLeft = 100, cursorTop = 200 } = {}) {
  const { Node, workbench } = env;
  const editor = workbench.appendChild(new Node('monaco-editor'));
  editor.rect = { left, top, width: 500, height: 400 };
  const lines = editor.appendChild(new Node('view-lines'));
  lines.rect = { left, top, width: 420, height: 400 };
  const input = editor.appendChild(new Node('inputarea', 'textarea'));
  const cursors = editor.appendChild(new Node('cursors-layer'));
  const cursor = cursors.appendChild(new Node('cursor'));
  cursor.rect = { left: cursorLeft, top: cursorTop, width: 2, height: 20 };
  const minimap = editor.appendChild(new Node('minimap'));
  minimap.rect = { left: left + 430, top, width: 60, height: 400 };
  const slider = minimap.appendChild(new Node('minimap-slider'));
  slider.rect = { left: left + 430, top: top + 50, width: 60, height: 100 };
  return { editor, lines, input, cursors, cursor, minimap, slider };
}

test('multiple observer-backed modules share ONE single workbench MutationObserver', () => {
  const env = createDomEnvironment({
    bodyClasses:
      'fx-editor-transitions fx-explorer-motion fx-smooth-panels fx-terminal-motion fx-workspace-motion fx-terminal-activity',
  });
  env.runRenderer([
    'editorTransitions',
    'explorer',
    'smoothPanels',
    'workbenchMotion',
    'terminalActivity',
    'cursorTrail',
  ]);
  assert.equal(env.workbenchObserverCount(), 1);
  env.dispose();
  assert.equal(env.workbenchObserverCount(), 0);
});

test('particles follow the typing editor, handle rgba/8-digit hex without NaN, and ignore non-editor inputs', () => {
  const env = createDomEnvironment({
    bodyVars: { '--fx-accent': 'rgba(255, 255, 255, 0.5)' },
  });
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 200 });
  const second = makeEditor(env, { left: 520, cursorLeft: 620, cursorTop: 300 });
  const secondInput = second.editor.appendChild(new env.Node('native-edit-context'));
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['particles']);

  env.dispatch('keydown', first.input, { key: 'a' });
  let particles = env.body.querySelectorAll('.fx-particle');
  assert.equal(particles.length, 5);
  assert.equal(particles[0].style.left, '101px');
  assert.ok(!particles[0].style.background.includes('NaN'), `got ${particles[0].style.background}`);

  env.finish();
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.dispatch('keydown', secondInput, { key: 'b' });
  particles = env.body.querySelectorAll('.fx-particle');
  assert.equal(particles.length, 5);
  assert.equal(particles[0].style.left, '621px');
  env.finish();

  // Terminal, unrelated inputs, shortcuts, and navigation keys do not spawn particles
  env.dispatch('keydown', termInput, { key: 'a' });
  env.dispatch('keydown', new env.Node('input'), { key: 'a' });
  env.dispatch('keydown', first.input, { key: 'a', ctrlKey: true });
  env.dispatch('keydown', first.input, { key: 'ArrowLeft' });
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.reduce();
  env.dispatch('keydown', first.input, { key: 'a' });
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.dispose();
  assert.equal(env.sandbox.window.__vscodeFXRuntime, undefined);
});

test('cursorTrail has zero idle rAF polling, tracks split editors independently, and cleans up on dispose', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 100 });
  const second = makeEditor(env, { left: 520, cursorLeft: 600, cursorTop: 120 });
  env.runRenderer(['cursorTrail']);

  // No idle rAF scheduled at startup!
  assert.equal(env.frames.size, 0);

  // Move cursor in second split pane only
  env.dispatch('keydown', second.input, { key: 'a' });
  env.flush();
  assert.equal(env.body.querySelectorAll('.fx-cursor-trail-ghost').length, 0, 'first sample establishes baseline');
  assert.equal(env.frames.size, 0, 'no continuous polling after flush');

  second.cursor.rect.left = 612;
  env.dispatch('keydown', second.input, { key: 'b' });
  env.flush();
  const ghosts = env.body.querySelectorAll('.fx-cursor-trail-ghost');
  assert.equal(ghosts.length, 1);
  assert.equal(ghosts[0].style.left, '600px');

  // First editor never polluted second editor's baseline
  assert.equal(first.cursor.rect.left, 100);

  env.dispose();
  assert.equal(env.body.querySelectorAll('.fx-cursor-trail-ghost').length, 0);
});

test('minimapHeat never mutates Monaco minimap.style.position, ignores terminal input, and stops timers when idle', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 200 });
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['minimapHeat']);
  assert.equal(env.timers.size, 0, 'no idle polling timer before edits');

  // Terminal typing is ignored
  env.dispatch('keydown', termInput, { key: 'x' });
  assert.equal(env.body.querySelectorAll('.fx-minimap-heat-overlay').length, 0);
  assert.equal(env.timers.size, 0);

  // Editor typing renders a fixed overlay without touching minimap.style.position
  env.dispatch('keydown', first.input, { key: 'x' });
  assert.equal(first.minimap.style.position, undefined, 'must not clobber Monaco minimap positioning');
  const overlays = env.body.querySelectorAll('.fx-minimap-heat-overlay');
  assert.equal(overlays.length, 1);
  assert.equal(overlays[0].style.position, 'fixed');
  assert.equal(overlays[0].style.left, '430px');
  assert.ok(overlays[0].style.background.includes('radial-gradient'));

  // After 31s of inactivity, overlay removes itself and timer stops
  env.tick(31000);
  assert.equal(env.body.querySelectorAll('.fx-minimap-heat-overlay').length, 0);
  assert.equal(env.timers.size, 0);

  env.dispose();
});

test('comboCounter ignores terminal typing, tracks split editor cursor, and never resets mid-streak during fade window', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 100 });
  const second = makeEditor(env, { left: 520, cursorLeft: 640, cursorTop: 150 });
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['comboCounter']);

  // Typing in terminal must not increment combo
  for (let i = 0; i < 5; i++) env.dispatch('keydown', termInput, { key: 'a' });
  assert.equal(env.body.querySelectorAll('.fx-combo-counter').length, 0);

  // Typing in second editor positions near second editor's cursor
  for (let i = 0; i < 4; i++) env.dispatch('keydown', second.input, { key: 'a' });
  const counter = env.body.querySelector('.fx-combo-counter');
  assert.equal(counter.textContent, '4x');
  assert.equal(counter.style.left, '654px'); // 640 + 2 + 12

  // Pause 2050ms (triggers fadeTimer, starts 200ms clearTimer), then resume typing before clearTimer fires
  env.tick(2050);
  env.dispatch('keydown', second.input, { key: 'b' });
  env.tick(300);
  // Old clearTimer MUST have been cancelled — streak continues at 5x, not reset to 0!
  assert.equal(counter.textContent, '5x');
  assert.equal(first.cursor.rect.left, 100);

  env.dispose();
  assert.equal(env.body.querySelectorAll('.fx-combo-counter').length, 0);
});

test('cursorRipple ignores right-clicks and honors accessibility & disposal', () => {
  const env = createDomEnvironment();
  const ed = makeEditor(env);
  env.runRenderer(['cursorRipple']);

  // Right-click must not spawn a ripple
  env.dispatch('pointerdown', ed.lines, { button: 2, clientX: 50, clientY: 60 });
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 0);

  // Left-click spawns WAAPI ripple
  env.dispatch('pointerdown', ed.lines, { button: 0, clientX: 50, clientY: 60 });
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 1);

  env.forceContrast();
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 0);

  env.dispose();
});

test('ripples honor custom --fx-ripple-color before falling back to --fx-accent', () => {
  const env = createDomEnvironment({
    rootVars: { '--fx-ripple-color': '#ff00cc', '--fx-accent': '#00bfff' },
  });
  const btn = env.workbench.appendChild(new env.Node('monaco-button'));
  btn.rect = { left: 10, top: 10, width: 100, height: 30 };

  env.runRenderer(['ripples']);
  env.dispatch('pointerdown', btn, { button: 0, clientX: 30, clientY: 20 });

  const layer = env.body.querySelector('.fx-ripple-layer');
  assert.ok(layer);
  assert.equal(layer.style.getPropertyValue('--fx-ripple-color'), '#ff00cc');

  env.dispose();
  assert.equal(env.body.querySelector('.fx-ripple-layer'), null);
});
