const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture({ reduced = false, enabled = true } = {}) {
  let clock = 1000, next = 0;
  const frames = new Map(), listeners = new Map(), observers = [], animations = [];
  class Node {
    constructor(classes = '', tag = 'div') {
      this.className = classes; this.localName = tag; this.children = []; this.attrs = {}; this.style = {};
      this.rect = { left: 100, top: 200, width: 800, height: 400 };
      this.classList = { contains: name => this.className.split(' ').includes(name) };
    }
    get isConnected() { return this === html || !!this.parent?.isConnected; }
    setAttribute(k, v) { this.attrs[k] = v; }
    matches(selector) { return selector.split(',').some(s => s.trim().slice(1).split('.').every(c => this.classList.contains(c))); }
    closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    querySelectorAll(selector) { return this.children.flatMap(node => [node, ...node.querySelectorAll('*')]).filter(n => selector === '*' || n.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    appendChild(node) { node.remove(); node.parent = this; this.children.push(node); return node; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); this.parent = null; }
    getBoundingClientRect() { return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height }; }
    animate(keyframes, options) {
      const animation = { node: this, keyframes, options, cancel() { this.cancelled = true; }, finish() { this.onfinish?.(); } };
      animations.push(animation); return animation;
    }
  }
  const html = new Node(), body = html.appendChild(new Node(enabled ? 'fx-terminal-activity' : ''));
  const workbench = body.appendChild(new Node('monaco-workbench'));
  function terminal() {
    const node = workbench.appendChild(new Node('terminal-wrapper'));
    const host = node.appendChild(new Node('terminal-xterm-host'));
    const xterm = host.appendChild(new Node('xterm'));
    const screen = xterm.appendChild(new Node('xterm-screen'));
    const input = xterm.appendChild(new Node('xterm-helper-textarea', 'textarea'));
    const callbacks = new Map(), subscriptions = [];
    const event = name => fn => {
      if (!callbacks.has(name)) callbacks.set(name, new Set()); callbacks.get(name).add(fn);
      const subscription = { dispose() { this.disposed = true; callbacks.get(name).delete(fn); } };
      subscriptions.push(subscription); return subscription;
    };
    const raw = node.xterm = { cols: 80, rows: 20, selected: false, hasSelection() { return this.selected; },
      buffer: { active: { type: 'normal', baseY: 0, viewportY: 0, cursorX: 5, cursorY: 2 }, onBufferChange: event('buffer') },
      onData: event('data'), onWriteParsed: event('write'), onSelectionChange: event('selection'), onScroll: event('scroll') };
    return { node, host, screen, input, raw, subscriptions, emit(name, data) { for (const fn of callbacks.get(name) || []) fn(data); } };
  }
  const initial = terminal();
  const motion = { matches: reduced, addEventListener(_, fn) { this.change = fn; } };
  const forced = { matches: false, addEventListener(_, fn) { this.change = fn; } };
  const sandbox = { window: {}, AbortController, Element: Node, performance: { now: () => clock },
    matchMedia: query => query.includes('reduced-motion') ? motion : forced,
    getComputedStyle: () => ({ getPropertyValue: () => '140ms' }),
    requestAnimationFrame: fn => { frames.set(++next, fn); return next; }, cancelAnimationFrame: id => frames.delete(id),
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe(target) { this.target = target; } disconnect() { this.target = null; } },
    document: { body, documentElement: html, querySelector: selector => body.querySelector(selector), createElement: tag => new Node('', tag),
      addEventListener(type, fn, options) { listeners.set(type, fn); options.signal.addEventListener('abort', () => listeners.delete(type)); } },
  };
  const run = () => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/animations/terminalActivity.js'), 'utf8'), sandbox);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  const notify = (target = workbench, type = 'childList', addedNodes = [], removedNodes = []) => {
    for (const observer of observers) if (observer.target?.contains(target)) observer.fn([{ target, type, addedNodes, removedNodes }]); flush();
  };
  run();
  return { initial, terminal, animations, body, workbench, sandbox, notify, flush, run,
    lights: kind => body.querySelectorAll(kind ? `.fx-terminal-activity-${kind}` : '.fx-terminal-activity-light'),
    paste(target = initial.input) { listeners.get('paste')({ target, get clipboardData() { throw Error('Clipboard contents must not be read'); } }); },
    tick(ms) { clock += ms; },
    finish() { animations.filter(a => !a.cancelled).forEach(a => a.finish()); },
    reduce() { motion.matches = true; motion.change(); },
    forceContrast() { forced.matches = true; forced.change(); },
    dispose() { sandbox.window.__vscodeFXTerminalActivity.dispose(); },
  };
}

test('typing uses one thin caret light, coalesces rapid keys and never moves terminal text', () => {
  const f = fixture(), t = f.initial;
  const rect = { ...t.node.rect };
  t.emit('data', 'a'); t.emit('data', 'b'); f.flush();
  assert.equal(f.animations.length, 1); assert.equal(f.lights('typing').length, 1);
  assert.equal(f.lights('typing')[0].style.height, '1px');
  assert.equal(f.lights('typing')[0].style.left, '150px');
  assert.deepEqual(t.node.rect, rect); assert.equal(t.node.style.transform, undefined);
  const old = f.animations[0], light = f.lights('typing')[0];
  f.tick(80); t.emit('data', 'c'); f.flush();
  assert.equal(f.lights('typing')[0], light); assert.equal(old.cancelled, true);
  old.finish(); assert.equal(f.lights('typing').length, 1, 'late completion cannot remove new paint');
  f.finish(); assert.equal(f.lights().length, 0); f.dispose();
});

test('native bracketed paste and DOM paste glow below the content without reading the clipboard or treating pasted newlines as Enter', () => {
  const f = fixture(), t = f.initial;
  t.emit('data', '\x1b[200~a\nb\x1b[201~'); f.flush();
  assert.equal(f.lights('paste').length, 1); assert.equal(f.lights('newline').length, 0);
  assert.equal(f.lights('paste')[0].style.top, '598px');
  assert.equal(f.lights('paste')[0].attrs['aria-hidden'], 'true'); assert.equal(f.lights('paste')[0].inert, true);
  f.finish(); f.paste(); t.emit('data', 'x'); f.flush(); assert.equal(f.lights('paste').length, 1);
  assert.equal(f.lights('typing').length, 0); f.dispose();
});

test('Enter waits for the painted new line; local echo and arrow-key navigation do not look like application output', () => {
  const f = fixture(), t = f.initial;
  t.emit('data', '\r'); f.flush(); assert.equal(f.animations.length, 0);
  t.raw.buffer.active.cursorY = 3; t.emit('write'); f.flush();
  assert.equal(f.lights('newline').length, 1); assert.equal(f.lights('newline')[0].style.top, '279px');
  f.finish(); t.emit('data', '\x1b[D'); t.emit('write'); f.flush(); assert.equal(f.animations.length, 1);
  f.tick(1100); t.emit('write'); f.flush(); assert.equal(f.lights('output').length, 1); f.dispose();
});

test('installation-log bursts coalesce into a rate-limited edge light instead of animating individual lines', () => {
  const f = fixture(), t = f.initial;
  f.tick(1100); for (let i = 0; i < 10000; i++) t.emit('write'); f.flush();
  assert.equal(f.animations.length, 1); assert.equal(f.lights('output').length, 1);
  for (let i = 0; i < 10000; i++) t.emit('write'); f.flush(); assert.equal(f.animations.length, 1);
  f.finish(); assert.equal(f.lights().length, 0);
  f.tick(1100); t.emit('write'); f.flush(); assert.equal(f.animations.length, 2);
  assert.equal(t.node.style.transform, undefined); f.dispose();
});

test('scrollback, selections, alternate-screen apps and hidden panes suppress paint and retire existing lights', () => {
  for (const mode of ['scrollback', 'selection', 'alternate', 'hidden']) {
    const f = fixture(), t = f.initial;
    t.emit('data', 'a'); f.flush(); assert.equal(f.lights().length, 1);
    if (mode === 'scrollback') { t.raw.buffer.active.baseY = 50; t.emit('scroll'); }
    if (mode === 'selection') { t.raw.selected = true; t.emit('selection'); }
    if (mode === 'alternate') { t.raw.buffer.active.type = 'alternate'; t.emit('buffer'); }
    if (mode === 'hidden') { t.node.rect.width = 0; f.notify(t.node, 'attributes'); }
    assert.equal(f.lights().length, 0, mode);
    f.tick(1200); t.emit('write'); f.flush(); assert.equal(f.lights().length, 0, mode); f.dispose();
  }
});

test('closed terminals, reinjection, reduced motion and disposal release every light and xterm subscription', () => {
  const f = fixture(), t = f.initial;
  const other = f.terminal(); f.notify(f.workbench, 'childList', [other.node]);
  other.emit('data', 'a'); f.flush(); assert.equal(f.lights().length, 1);
  other.node.remove(); f.notify(f.workbench, 'childList', [], [other.node]);
  assert.equal(f.lights().length, 0); assert.ok(other.subscriptions.every(s => s.disposed));
  t.emit('data', 'a'); f.flush(); f.reduce(); assert.equal(f.lights().length, 0);
  f.run(); assert.ok(t.subscriptions.slice(0, 5).every(s => s.disposed));
  f.forceContrast(); f.dispose(); assert.ok(t.subscriptions.every(s => s.disposed));
  assert.equal(f.sandbox.window.__vscodeFXTerminalActivity, undefined); f.flush(); assert.equal(f.lights().length, 0);
});

test('disabled effects, initial prompt, high contrast and reduced motion never add activity', () => {
  for (const config of [{ enabled: false }, { reduced: true }]) {
    const f = fixture(config); f.initial.emit('data', 'a'); f.tick(1500); f.initial.emit('write'); f.flush();
    assert.equal(f.animations.length, 0); f.dispose();
  }
  const f = fixture(); f.initial.emit('write'); f.flush(); assert.equal(f.animations.length, 0);
  f.workbench.className += ' hc-black'; f.initial.emit('data', 'a'); f.flush(); assert.equal(f.animations.length, 0); f.dispose();
});
