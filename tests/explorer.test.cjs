const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(items, reducedInitially = false) {
  let clock = 1000, nextId = 0;
  const frames = new Map(), timers = new Map(), listeners = new Map(), observers = [];
  const animations = [];
  class Node {
    constructor(classes = '', tag = 'div') {
      this.className = classes; this.localName = tag; this.children = []; this.attrs = {};
      this.style = {}; this.text = ''; this.rect = { left: 0, top: 0, width: 300, height: 200 };
      this.classList = { contains: name => this.className.split(' ').includes(name) };
    }
    get isConnected() { return this === html || !!this.parent?.isConnected; }
    get clientHeight() { return this.rect.height; }
    get offsetHeight() { return parseFloat(this.style.height) || 22; }
    get textContent() { return this.text + this.children.map(node => node.textContent).join(''); }
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    getAttribute(key) { return this.attrs[key] ?? null; }
    hasAttribute(key) { return key in this.attrs; }
    removeAttribute(key) { delete this.attrs[key]; }
    matches(selector) {
      return selector.split(',').some(s => {
        s = s.trim();
        return s === '*' || (s.startsWith('.') ? s.slice(1).split('.').every(c => this.classList.contains(c)) : s === this.localName);
      });
    }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
    querySelectorAll(selector) { return this.children.flatMap(node => [node, ...node.querySelectorAll('*')]).filter(node => node.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    appendChild(node) { node.remove(); node.parent = this; this.children.push(node); return node; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; }
    getBoundingClientRect() { return this.rect; }
    // Treat saved markup as an opaque serialization, like the renderer does.
    serialize() { return { classes: this.className, tag: this.localName, text: this.text, attrs: this.attrs, children: this.children.map(node => node.serialize()) }; }
    get innerHTML() { return JSON.stringify(this.children.map(node => node.serialize())); }
    set innerHTML(value) {
      const restore = data => {
        const node = new Node(data.classes, data.tag); node.text = data.text; node.attrs = { ...data.attrs };
        for (const child of data.children) node.appendChild(restore(child));
        return node;
      };
      this.children.forEach(node => { node.parent = null; }); this.children = [];
      for (const data of JSON.parse(value)) this.appendChild(restore(data));
    }
    animate(keyframes, options) {
      const animation = { node: this, keyframes, options,
        cancel() { this.cancelled = true; }, finish() { this.onfinish?.(); } };
      animations.push(animation); return animation;
    }
  }
  const html = new Node(), body = html.appendChild(new Node('fx-explorer-motion fx-ui-polish'));
  const workbench = body.appendChild(new Node('monaco-workbench'));
  const root = workbench.appendChild(new Node('explorer-folders-view'));
  const rows = root.appendChild(new Node('monaco-list-rows'));
  function render(data, reuse = []) {
    rows.children.forEach(node => { node.parent = null; }); rows.children = [];
    return data.map((item, index) => {
      const row = reuse[index] || new Node(); row.children.forEach(node => { node.parent = null; }); row.children = [];
      row.attrs = {}; row.className = `monaco-list-row${item.focused ? ' focused selected' : ''}`;
      row.setAttribute('data-index', item.index ?? index); row.setAttribute('aria-level', item.level || 1);
      if (item.expanded !== undefined) row.setAttribute('aria-expanded', item.expanded);
      row.style.top = `${(item.index ?? index) * 22}px`; row.style.height = '22px';
      row.rect.left = item.left || 0;
      const label = row.appendChild(new Node('explorer-item monaco-icon-label'));
      const name = label.appendChild(new Node('label-name')); name.text = item.name;
      if (item.editing) label.appendChild(new Node('', 'input'));
      rows.appendChild(row); return row;
    });
  }
  let nodes = render(items);
  const media = { matches: reducedInitially, addEventListener: (_, fn) => { media.change = fn; } };
  const forced = { matches: false, addEventListener() {} };
  const sandbox = {
    window: {}, Element: Node, AbortController, performance: { now: () => clock },
    matchMedia: query => query.includes('reduced-motion') ? media : forced,
    getComputedStyle: () => ({ getPropertyValue: () => '220ms' }),
    MutationObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe(target) { this.target = target; } disconnect() { this.target = null; }
    },
    ResizeObserver: class { constructor(callback) { this.callback = callback; } observe() {} disconnect() {} },
    requestAnimationFrame: callback => { frames.set(++nextId, callback); return nextId; }, cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (callback, delay) => { timers.set(++nextId, { callback, due: clock + delay }); return nextId; }, clearTimeout: id => timers.delete(id),
    document: { body, documentElement: html, querySelectorAll: selector => html.querySelectorAll(selector), createElement: tag => new Node('', tag),
      addEventListener: (type, callback, options) => {
        if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(callback);
        options.signal.addEventListener('abort', () => listeners.get(type).delete(callback));
      } },
  };
  const run = () => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/animations/explorer.js'), 'utf8'), sandbox);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); };
  const notify = (target = rows) => {
    for (const observer of observers) if (observer.target?.contains(target)) observer.callback([{ target, type: 'attributes' }]);
  };
  const dispatch = (type, target = rows, extra = {}) => { for (const callback of listeners.get(type) || []) callback({ type, target, ...extra }); };
  run();
  return { root, rows, body, animations, dispatch, flush, run, sandbox,
    nodes: () => nodes, ghosts: () => root.querySelectorAll('.fx-explorer-ghost'),
    render(data, reuse) { nodes = render(data, reuse); notify(); flush(); },
    finish() { animations.filter(animation => !animation.cancelled).forEach(animation => animation.finish()); },
    tick(ms) { clock += ms; for (const [id, timer] of timers) if (timer.due <= clock) { timers.delete(id); timer.callback(); } flush(); },
    scroll(offset) { rows.rect.top = -offset; dispatch('scroll'); },
    nativeScroll(offset) { rows.rect.top = -offset; },
    reduce() { media.matches = true; media.change(); },
    action(classes) { const button = body.appendChild(new Node(`action-label ${classes}`)); dispatch('pointerdown', button); },
    dispose() { sandbox.window.__vscodeFXExplorer.dispose(); },
  };
}

const closed = [
  { name: 'project', expanded: true }, { name: 'src', level: 2, expanded: false }, { name: 'README.md', level: 2 },
];
const opened = [closed[0], { ...closed[1], expanded: true },
  { name: 'one.ts', level: 3 }, { name: 'two.ts', level: 3 }, closed[2]];

test('folder expansion reveals children and moves surviving rows; collapse finishes removed rows in inert exits', () => {
  const f = fixture(closed);
  f.dispatch('pointerdown', f.nodes()[1]); f.render(opened);
  assert.equal(f.animations.filter(animation => animation.keyframes[0].opacity === 0).length, 2);
  assert.ok(f.animations.some(animation => animation.keyframes[0].transform === 'translateY(-44px)'));
  f.finish();
  f.dispatch('pointerdown', f.nodes()[1]); f.render(closed);
  assert.equal(f.ghosts().length, 2);
  assert.ok(f.ghosts().every(node => node.inert && node.getAttribute('aria-hidden') === 'true'));
  f.finish(); assert.equal(f.ghosts().length, 0); f.dispose();
});

test('scrolling recycled DOM rows does not replay entrances, exits, or creation effects', () => {
  const f = fixture(opened);
  const recycled = f.nodes();
  f.scroll(440);
  f.render([{ name: 'twenty.ts', index: 20 }, { name: 'twenty-one.ts', index: 21 }], recycled);
  assert.equal(f.animations.length, 0); assert.equal(f.ghosts().length, 0);
  f.tick(180);
  assert.equal(f.animations.length, 0); f.dispose();
});

test('keyboard selection moves only the focus beam and keeps navigation fast', () => {
  const f = fixture([{ name: 'one', focused: true }, { name: 'two' }]);
  f.dispatch('keydown', f.rows, { key: 'ArrowDown' });
  f.render([{ name: 'one' }, { name: 'two', focused: true }], f.nodes());
  assert.equal(f.animations.length, 1);
  assert.ok(f.animations[0].node.classList.contains('fx-explorer-focus'));
  assert.ok(f.animations[0].options.duration <= 150); f.dispose();
});

test('custom scrollbar virtualization is detected even without a native DOM scroll event', () => {
  const f = fixture(opened);
  f.nativeScroll(440);
  f.render([{ name: 'twenty.ts', index: 20 }, { name: 'twenty-one.ts', index: 21 }], f.nodes());
  assert.equal(f.animations.length, 0);
  assert.equal(f.ghosts().length, 0);
  f.tick(180); assert.equal(f.animations.length, 0); f.dispose();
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
  assert.ok(f.animations.some(animation => animation.keyframes[0].filter === 'brightness(1.5)'));
  f.finish(); f.dispose();
  const cancelled = fixture([{ name: '', editing: true }]);
  cancelled.dispatch('keydown', cancelled.nodes()[0].querySelector('input'), { key: 'Escape' });
  cancelled.render([]);
  assert.equal(cancelled.animations.length, 0); cancelled.dispose();
});

test('Collapse All animates visible removals even when VS Code auto-scrolls back to the root', () => {
  const f = fixture(opened);
  f.action('codicon-collapse-all'); f.scroll(0); f.render(closed);
  assert.equal(f.ghosts().length, 2); f.dispose();
});

test('recycling cancels the previous item animation; reduced motion and reinjection clean up every layer', () => {
  const f = fixture(closed);
  f.render(opened); const oldAnimation = f.animations.find(animation => animation.node === f.nodes()[2]);
  const reused = f.nodes(); f.scroll(440); f.render([{ name: 'other.ts', index: 20 }], [reused[2]]);
  assert.equal(oldAnimation.cancelled, true);
  f.reduce(); f.render(opened); assert.equal(f.ghosts().length, 0);
  f.run(); assert.equal(f.root.querySelectorAll('.fx-explorer-layer').length, 1);
  f.dispose(); assert.equal(f.root.querySelectorAll('.fx-explorer-layer').length, 0);
  assert.equal(f.sandbox.window.__vscodeFXExplorer, undefined);
  const reduced = fixture(closed, true); reduced.render(opened);
  assert.equal(reduced.animations.length, 0); reduced.dispose();
});
