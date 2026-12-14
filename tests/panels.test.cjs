const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function fixture({ reduced = false, bodyVars = {}, bodyClasses = 'fx-smooth-panels' } = {}) {
  const env = createDomEnvironment({
    bodyClasses,
    reduced,
    bodyVars,
  });
  const { Node, body, workbench } = env;
  const parts = {};
  for (const [kind, rect] of Object.entries({
    sidebar: { left: 50, top: 40, width: 240, height: 820 },
    auxiliarybar: { left: 1100, top: 40, width: 300, height: 820 },
    panel: { left: 290, top: 600, width: 810, height: 260 },
  })) {
    const part = (parts[kind] = workbench.appendChild(new Node(`part ${kind}`)));
    part.rect = rect;
    part.saved = rect;
  }
  const canvas = parts.panel.appendChild(new Node('', 'canvas'));
  canvas.pixels = 'latest terminal output';
  parts.auxiliarybar.appendChild(new Node('', 'iframe'));

  env.runRenderer(['smoothPanels']);

  return {
    ...env,
    parts,
    canvas,
    exits: () => body.querySelectorAll('.fx-panel-exit'),
    visibility(kind, visible) {
      parts[kind].rect = visible
        ? parts[kind].saved
        : { left: 0, top: 0, width: 0, height: 0 };
      env.notify(workbench, 'attributes', 'class');
    },
  };
}

test('terminal close keeps a frozen, inert exit surface until its animation finishes', () => {
  const f = fixture();
  f.canvas.pixels = 'newly typed terminal output';
  f.dispatch('keydown', f.workbench, { ctrlKey: true, key: 'j' });
  f.visibility('panel', false);
  const [exit] = f.exits();
  assert.equal(exit.inert, true);
  assert.equal(exit.getAttribute('aria-hidden'), 'true');
  assert.equal(exit.querySelector('canvas').pixels, 'newly typed terminal output');
  assert.equal(f.animations[0].frames[0].opacity, 1);
  assert.equal(f.animations[0].frames[1].opacity, 0);
  f.animations[0].finish();
  assert.equal(f.exits().length, 0);
  f.dispose();
});

test('both sidebars enter from their own edge and rapid reopening cancels old exits', () => {
  const f = fixture();
  for (const [kind, direction] of [
    ['sidebar', '-28px'],
    ['auxiliarybar', '28px'],
  ]) {
    f.visibility(kind, false);
    const closing = f.animations.at(-1);
    assert.equal(f.exits().length, 1);
    assert.equal(f.exits()[0].querySelector('iframe'), null);
    f.visibility(kind, true);
    assert.equal(closing.cancelled, true);
    assert.equal(f.exits().length, 0);
    assert.equal(f.animations.at(-1).frames[0].transform, `translateX(${direction})`);
    closing.finish(); // A late callback must not cancel the new entrance.
    assert.notEqual(f.animations.at(-1).cancelled, true);
    f.animations.at(-1).finish();
  }
  f.dispose();
});

test('typing and unrelated action buttons do not clone panels; reduced motion, forced colors, and disposal clean up', () => {
  const f = fixture();
  const count = f.clones();
  f.dispatch('keydown', f.workbench, { key: 'a' });
  const unrelatedAction = f.workbench.appendChild(new f.Node('action-label'));
  f.dispatch('pointerdown', unrelatedAction);
  assert.equal(f.clones(), count);

  f.visibility('panel', false);
  f.reduce();
  assert.equal(f.exits().length, 0);
  f.visibility('panel', true);
  assert.equal(f.animations.length, 1);

  f.dispose();
  assert.equal(f.sandbox.window.__vscodeFXRuntime, undefined);

  const reduced = fixture({ reduced: true });
  assert.equal(reduced.clones(), 0);
  reduced.visibility('panel', false);
  assert.equal(reduced.animations.length, 0);
  reduced.dispose();
});

test('panel duration honors body-level preset --fx-speed overrides instead of only :root', () => {
  const f = fixture({ bodyVars: { '--fx-speed': '210ms' } });
  f.visibility('sidebar', false);
  f.visibility('sidebar', true);
  // 210 / 140 * 360 = 540ms (vs 360ms if it read :root's 140ms)
  assert.equal(Math.round(f.animations.at(-1).options.duration), 540);
  f.dispose();
});

test('smoothPanels skips translateX/Y entrance slide when fx-smooth-mode owns the split-view width glide', () => {
  const f = fixture({ bodyClasses: 'fx-smooth-panels fx-smooth-mode' });
  // Close sidebar (still gets smooth exit overlay)
  f.visibility('sidebar', false);
  assert.equal(f.exits().length, 1);
  const closeCount = f.animations.length;

  // Simulate Smooth Mode opening sidebar: width starts at 1px (ignored by getRect),
  // then settles at 220px and triggers a post-transition layout mutation.
  f.parts.sidebar.rect = { left: 42, top: 40, width: 1, height: 820 };
  f.notify(f.workbench, 'attributes', 'class');
  f.parts.sidebar.rect = { left: 42, top: 40, width: 220, height: 820 };
  f.notify(f.workbench, 'attributes', 'class');

  assert.equal(f.exits().length, 0, 'opening cancels any lingering close exit');
  assert.equal(
    f.animations.length,
    closeCount,
    'must not fire a delayed translateX(-28px) snap-back once smoothMode already glided the sidebar open'
  );
  f.dispose();
});
