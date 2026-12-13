const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function fixture(items, reducedInitially = false) {
  const env = createDomEnvironment({
    bodyClasses: 'fx-explorer-motion fx-ui-polish',
    reduced: reducedInitially,
  });
  const { Node, body, workbench } = env;
  const root = workbench.appendChild(new Node('explorer-folders-view'));
  root.rect = { left: 0, top: 0, width: 300, height: 200 };
  const rows = root.appendChild(new Node('monaco-list-rows'));
  rows.rect = { left: 0, top: 0, width: 300, height: 200 };

  function render(data, reuse = []) {
    rows.children.forEach((node) => {
      node.parent = null;
    });
    rows.children = [];
    return data.map((item, index) => {
      const row = reuse[index] || new Node();
      row.children.forEach((node) => {
        node.parent = null;
      });
      row.children = [];
      row.attrs = {};
      row.className = `monaco-list-row${item.focused ? ' focused selected' : ''}`;
      row.setAttribute('data-index', item.index ?? index);
      row.setAttribute('aria-level', item.level || 1);
      if (item.expanded !== undefined) row.setAttribute('aria-expanded', item.expanded);
      row.style.top = `${(item.index ?? index) * 22}px`;
      row.style.height = '22px';
      row.rect = { left: item.left || 0, top: (item.index ?? index) * 22, width: 300, height: 22 };
      const label = row.appendChild(new Node('explorer-item monaco-icon-label'));
      const name = label.appendChild(new Node('label-name'));
      name.text = item.name;
      if (item.editing) label.appendChild(new Node('', 'input'));
      rows.appendChild(row);
      return row;
    });
  }

  let nodes = render(items);
  const run = () => env.runRenderer(['explorer']);
  run();

  return {
    ...env,
    root,
    rows,
    run,
    nodes: () => nodes,
    ghosts: () => root.querySelectorAll('.fx-explorer-ghost'),
    render(data, reuse) {
      nodes = render(data, reuse);
      env.notify(rows, 'attributes', 'class');
    },
    scroll(offset) {
      rows.rect.top = -offset;
      env.dispatch('scroll', rows);
    },
    nativeScroll(offset) {
      rows.rect.top = -offset;
    },
    action(classes) {
      const button = body.appendChild(new Node(`action-label ${classes}`));
      env.dispatch('pointerdown', button);
    },
  };
}

const closed = [
  { name: 'project', expanded: true },
  { name: 'src', level: 2, expanded: false },
  { name: 'README.md', level: 2 },
];
const opened = [
  closed[0],
  { ...closed[1], expanded: true },
  { name: 'one.ts', level: 3 },
  { name: 'two.ts', level: 3 },
  closed[2],
];

test('folder expansion reveals children and moves surviving rows; collapse finishes removed rows in inert exits without innerHTML', () => {
  const f = fixture(closed);
  f.dispatch('pointerdown', f.nodes()[1]);
  f.render(opened);
  assert.equal(f.animations.filter((a) => a.keyframes[0].opacity === 0).length, 2);
  assert.ok(f.animations.some((a) => a.keyframes[0].transform === 'translateY(-44px)'));
  f.finish();
  f.dispatch('pointerdown', f.nodes()[1]);
  f.render(closed);
  assert.equal(f.ghosts().length, 2);
  assert.ok(f.ghosts().every((node) => node.inert && node.getAttribute('aria-hidden') === 'true'));
  assert.ok(f.ghosts().some((node) => node.textContent.includes('one.ts')));
  f.finish();
  assert.equal(f.ghosts().length, 0);
  f.dispose();
});

test('scrolling recycled DOM rows does not replay entrances, exits, or creation effects', () => {
  const f = fixture(opened);
  const recycled = f.nodes();
  f.scroll(440);
  f.render([{ name: 'twenty.ts', index: 20 }, { name: 'twenty-one.ts', index: 21 }], recycled);
  assert.equal(f.animations.length, 0);
  assert.equal(f.ghosts().length, 0);
  f.tick(180);
  assert.equal(f.animations.length, 0);
  f.dispose();
});

test('keyboard selection moves only the focus beam and keeps navigation fast', () => {
  const f = fixture([{ name: 'one', focused: true }, { name: 'two' }]);
  f.dispatch('keydown', f.rows, { key: 'ArrowDown' });
  f.render([{ name: 'one' }, { name: 'two', focused: true }], f.nodes());
  assert.equal(f.animations.length, 1);
  assert.ok(f.animations[0].node.classList.contains('fx-explorer-focus'));
  assert.ok(f.animations[0].options.duration <= 150);
  f.dispose();
});

test('custom scrollbar virtualization is detected even without a native DOM scroll event', () => {
  const f = fixture(opened);
  f.nativeScroll(440);
  f.render([{ name: 'twenty.ts', index: 20 }, { name: 'twenty-one.ts', index: 21 }], f.nodes());
  assert.equal(f.animations.length, 0);
  assert.equal(f.ghosts().length, 0);
  f.tick(180);
  assert.equal(f.animations.length, 0);
  f.dispose();
});

test('focus glow and removed-row exits align with padded Explorer rows', () => {
  const f = fixture([{ name: 'one', focused: true, left: 6 }, { name: 'two', left: 6 }]);
  assert.equal(f.root.querySelector('.fx-explorer-focus').style.left, '6px');
  f.render([{ name: 'two', focused: true, left: 6 }]);
  assert.equal(f.ghosts()[0].style.left, '6px');
  f.dispose();
});

test('committing a new file pulses its row, while cancellation never shows a deletion ghost', () => {
  const f = fixture([{ name: '', focused: true, editing: true }]);
  f.dispatch('keydown', f.nodes()[0].querySelector('input'), { key: 'Enter' });
  f.render([{ name: 'created.ts', focused: true }], f.nodes());
  assert.equal(f.ghosts().length, 0);
  assert.ok(f.animations.some((a) => a.keyframes[0].filter === 'brightness(1.5)'));
  f.finish();
  f.dispose();

  const cancelled = fixture([{ name: '', editing: true }]);
  cancelled.dispatch('keydown', cancelled.nodes()[0].querySelector('input'), { key: 'Escape' });
  cancelled.render([]);
  assert.equal(cancelled.animations.length, 0);
  cancelled.dispose();
});

test('Collapse All animates visible removals even when VS Code auto-scrolls back to the root', () => {
  const f = fixture(opened);
  f.action('codicon-collapse-all');
  f.scroll(0);
  f.render(closed);
  assert.equal(f.ghosts().length, 2);
  f.dispose();
});

test('recycling cancels the previous item animation; reduced motion and reinjection clean up every layer', () => {
  const f = fixture(closed);
  f.render(opened);
  const oldAnimation = f.animations.find((a) => a.node === f.nodes()[2]);
  const reused = f.nodes();
  f.scroll(440);
  f.render([{ name: 'other.ts', index: 20 }], [reused[2]]);
  assert.equal(oldAnimation.cancelled, true);
  f.reduce();
  f.render(opened);
  assert.equal(f.ghosts().length, 0);
  f.run();
  assert.equal(f.root.querySelectorAll('.fx-explorer-layer').length, 1);
  f.dispose();
  assert.equal(f.root.querySelectorAll('.fx-explorer-layer').length, 0);
  assert.equal(f.sandbox.window.__vscodeFXRuntime, undefined);

  const reduced = fixture(closed, true);
  reduced.render(opened);
  assert.equal(reduced.animations.length, 0);
  reduced.dispose();
});
