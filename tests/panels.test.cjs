const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture(reduced = false) {
  const animations = [];
  const queue = new Map();
  const handlers = {};
  let mutation, motionChange, nextFrame = 0, clones = 0;
  class Node {
    constructor(classes = '', tag = 'div') {
      this.className = classes; this.localName = tag; this.children = [];
      this.style = { cssText: '', setProperty: (key, value) => { this.style[key] = value; } };
      this.attrs = {}; this.scrollTop = 0; this.scrollLeft = 0;
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      this.isConnected = true;
      this.classList = { contains: name => this.className.split(' ').includes(name) };
    }
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
    setAttribute(key, value) { this.attrs[key] = value; }
    removeAttribute(key) { delete this.attrs[key]; }
    appendChild(node) { this.children.push(node); node.parent = this; return node; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
    contains(node) { return this === node || this.children.some(n => n.contains(node)); }
    matches(selector) { return selector.startsWith('.') ? selector.slice(1).split('.').every(c => this.classList.contains(c)) : this.localName === selector; }
    querySelectorAll(selector) {
      const selectors = selector.split(',').map(s => s.trim());
      return this.children.flatMap(child => [child, ...child.querySelectorAll('*')])
        .filter(child => selectors.some(s => s === '*' || child.matches(s)));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) { return selector.split(',').some(s => this.matches(s.trim())) ? this : this.parent?.closest(selector); }
    getBoundingClientRect() { return this.rect; }
    getContext() { return { drawImage: original => { this.pixels = original.pixels; } }; }
    cloneNode(deep) {
      clones++;
      const copy = new Node(this.className, this.localName);
      copy.rect = this.rect; copy.attrs = { ...this.attrs };
      if (deep) for (const child of this.children) copy.appendChild(child.cloneNode(true));
      return copy;
    }
    animate(frames, options) {
      const animation = { node: this, frames, options, cancel() { this.cancelled = true; }, finish() { this.onfinish?.(); } };
      animations.push(animation); return animation;
    }
  }
  const body = new Node('fx-smooth-panels');
  const workbench = body.appendChild(new Node('monaco-workbench'));
  workbench.rect = { left: 0, top: 0, width: 1400, height: 900 };
  const parts = {};
  for (const [kind, rect] of Object.entries({
    sidebar: { left: 50, top: 40, width: 240, height: 820 },
    auxiliarybar: { left: 1100, top: 40, width: 300, height: 820 },
    panel: { left: 290, top: 600, width: 810, height: 260 },
  })) {
    const part = parts[kind] = workbench.appendChild(new Node(`part ${kind}`));
    part.rect = rect;
  }
  const canvas = parts.panel.appendChild(new Node('', 'canvas'));
  canvas.pixels = 'latest terminal output';
  parts.auxiliarybar.appendChild(new Node('', 'iframe'));
  const motion = { matches: reduced, addEventListener: (_, fn) => { motionChange = fn; } };
  const sandbox = {
    window: {}, AbortController, Element: Node,
    matchMedia: () => motion,
    getComputedStyle: () => ({ visibility: 'visible', getPropertyValue: () => '140ms' }),
    MutationObserver: class { constructor(fn) { mutation = fn; } observe() {} disconnect() { this.disconnected = true; } },
    requestAnimationFrame: fn => { queue.set(++nextFrame, fn); return nextFrame; },
    cancelAnimationFrame: id => queue.delete(id),
    document: { body, documentElement: new Node(), querySelector: selector => body.querySelector(selector),
      createElement: tag => new Node('', tag), addEventListener: (name, fn, options) => {
        handlers[name] = fn;
        options.signal.addEventListener('abort', () => delete handlers[name]);
      } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/animations/smoothPanels.js'), 'utf8'), sandbox);
  const flush = () => { const callbacks = [...queue.values()]; queue.clear(); callbacks.forEach(fn => fn()); };
  function visibility(kind, visible) {
    parts[kind].rect = visible ? parts[kind].saved : { left: 0, top: 0, width: 0, height: 0 };
    mutation([{ target: workbench }]); flush();
  }
  Object.values(parts).forEach(part => { part.saved = part.rect; });
  return { body, parts, canvas, animations, sandbox, visibility, handlers, flush,
    exits: () => body.querySelectorAll('.fx-panel-exit'),
    cloneCount: () => clones,
    reduce: () => { motion.matches = true; motionChange(); },
    dispose: () => sandbox.window.__vscodeFXPanels.dispose(),
  };
}

test('terminal close keeps a frozen, inert exit surface until its animation finishes', () => {
  const f = fixture();
  f.canvas.pixels = 'newly typed terminal output';
  f.handlers.keydown({ type: 'keydown', ctrlKey: true, key: 'j' });
  f.visibility('panel', false);
  const [exit] = f.exits();
  assert.equal(exit.inert, true);
  assert.equal(exit.attrs['aria-hidden'], 'true');
  assert.equal(exit.querySelector('canvas').pixels, 'newly typed terminal output');
  assert.equal(f.animations[0].frames[0].opacity, 1);
  assert.equal(f.animations[0].frames[1].opacity, 0);
  f.animations[0].finish();
  assert.equal(f.exits().length, 0);
  f.dispose();
});

test('both sidebars enter from their own edge and rapid reopening cancels old exits', () => {
  const f = fixture();
  for (const [kind, direction] of [['sidebar', '-28px'], ['auxiliarybar', '28px']]) {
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

test('typing does not clone panels; reduced motion and disposal remove every exit', () => {
  const f = fixture();
  const count = f.cloneCount();
  f.handlers.keydown({ type: 'keydown', key: 'a' });
  assert.equal(f.cloneCount(), count);
  f.visibility('panel', false);
  f.reduce();
  assert.equal(f.exits().length, 0);
  f.visibility('panel', true);
  assert.equal(f.animations.length, 1);
  f.dispose();
  assert.equal(f.sandbox.window.__vscodeFXPanels, undefined);
  assert.equal(Object.keys(f.handlers).length, 0);
  const reduced = fixture(true);
  assert.equal(reduced.cloneCount(), 0);
  reduced.visibility('panel', false);
  assert.equal(reduced.animations.length, 0);
  reduced.dispose();
});
