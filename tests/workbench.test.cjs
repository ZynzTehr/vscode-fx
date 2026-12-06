const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture({ reduced = false, terminalEnabled = true, workspaceEnabled = true } = {}) {
  let clock = 1000, next = 0;
  const frames = new Map(), timers = new Map(), listeners = new Map(), observers = [], animations = [], subscriptions = [];
  class Node {
    constructor(classes = '', tag = 'div') {
      this.className = classes; this.localName = tag; this.children = []; this.attrs = {}; this.text = '';
      this.style = { cssText: '', setProperty(key, value) { this[key] = value; } };
      this.rect = { left: 0, top: 0, width: 400, height: 240 };
      this.classList = { contains: name => this.className.split(' ').includes(name) };
    }
    get parentElement() { return this.parent; }
    get isConnected() { return this === html || !!this.parent?.isConnected; }
    get textContent() { return this.text + this.children.map(n => n.textContent).join(''); }
    get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    matches(selector) { return selector.split(',').some(s => { s = s.trim(); return s === '*' || (s.startsWith('.') ? s.slice(1).split('.').every(c => this.classList.contains(c)) : this.localName === s); }); }
    closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    querySelectorAll(selector) { return this.children.flatMap(child => [child, ...child.querySelectorAll('*')]).filter(n => n.matches(selector)); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    appendChild(node) { node.remove(); node.parent = this; this.children.push(node); return node; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); this.parent = null; }
    getBoundingClientRect() {
      for (let node = this; node; node = node.parent) if (node.style.display === 'none') return { left: 0, top: 0, width: 0, height: 0 };
      return this.rect;
    }
    compareDocumentPosition(other) { return workbench.querySelectorAll('*').indexOf(other) > workbench.querySelectorAll('*').indexOf(this) ? 4 : 2; }
    cloneNode(deep) { const clone = new Node(this.className, this.localName); clone.text = this.text; clone.attrs = { ...this.attrs }; clone.style.cssText = this.style.cssText;
      if (deep) for (const child of this.children) clone.appendChild(child.cloneNode(true)); return clone; }
    getContext() { return { drawImage: source => { this.pixels = source.pixels; } }; }
    animate(keyframes, options) {
      const animation = { node: this, keyframes, options, cancel() { this.cancelled = true; }, finish() { this.onfinish?.(); } };
      animations.push(animation); return animation;
    }
  }
  const html = new Node(), body = html.appendChild(new Node(`${terminalEnabled ? 'fx-terminal-motion' : ''} ${workspaceEnabled ? 'fx-workspace-motion' : ''}`));
  const workbench = body.appendChild(new Node('monaco-workbench'));
  const terminalRoot = workbench.appendChild(new Node('terminal-groups-container'));
  const tabs = workbench.appendChild(new Node('tabs-list'));
  const editorRoot = workbench.appendChild(new Node('part editor'));
  function terminal(group = null, name = 'shell') {
    group ||= terminalRoot.appendChild(new Node('terminal-group'));
    const pane = group.appendChild(new Node('terminal-split-pane'));
    const node = pane.appendChild(new Node('terminal-wrapper'));
    const canvas = node.appendChild(new Node('', 'canvas')); canvas.pixels = 'terminal contents';
    const handlers = new Map();
    node.xterm = { parser: { registerOscHandler(protocol, callback) {
      handlers.set(protocol, callback); const sub = { dispose() { this.disposed = true; handlers.delete(protocol); } }; subscriptions.push(sub); return sub;
    } } };
    const row = tabs.appendChild(new Node('monaco-list-row')); row.setAttribute('data-index', tabs.children.length - 1);
    const entry = row.appendChild(new Node('terminal-tabs-entry'));
    const label = entry.appendChild(new Node('label-name')); label.text = name;
    return { group, pane, node, canvas, entry, label, row, send: (data, protocol = 633) => handlers.get(protocol)?.(data) };
  }
  function editor() {
    const node = editorRoot.appendChild(new Node('editor-group-container'));
    const crumbs = node.appendChild(new Node('breadcrumbs-control'));
    const first = crumbs.appendChild(new Node('monaco-breadcrumb-item')); first.text = 'src';
    const last = crumbs.appendChild(new Node('monaco-breadcrumb-item')); last.text = 'one.ts';
    const monaco = node.appendChild(new Node('monaco-editor'));
    const overlays = monaco.appendChild(new Node('view-overlays'));
    const line = overlays.appendChild(new Node()); line.style.top = '20px';
    const match = line.appendChild(new Node('currentFindMatch')); Object.assign(match.style, { top: '0px', left: '10px', width: '40px', height: '20px' });
    return { node, crumbs, first, last, monaco, overlays, line, match };
  }
  const initialTerminal = terminal(), initialEditor = editor();
  const motion = { matches: reduced, addEventListener(_, callback) { this.change = callback; } };
  const contrast = { matches: false, addEventListener(_, callback) { this.change = callback; } };
  const sandbox = { window: {}, Element: Node, AbortController, performance: { now: () => clock },
    matchMedia: query => query.includes('reduced-motion') ? motion : contrast,
    getComputedStyle: () => ({ font: '12px monospace', color: '#fff', getPropertyValue: () => '260ms' }),
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe(target) { this.target = target; } disconnect() { this.target = null; } },
    requestAnimationFrame: fn => { frames.set(++next, fn); return next; }, cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (fn, delay) => { timers.set(++next, { fn, due: clock + delay }); return next; }, clearTimeout: id => timers.delete(id),
    document: { body, documentElement: html, querySelector: selector => body.querySelector(selector), createElement: tag => new Node('', tag),
      addEventListener(type, callback, options) {
        if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(callback);
        options.signal.addEventListener('abort', () => listeners.get(type).delete(callback));
      } },
  };
  const run = () => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/animations/workbenchMotion.js'), 'utf8'), sandbox);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  function notify(target, type = 'attributes', addedNodes = [], removedNodes = []) {
    for (const observer of observers) if (observer.target?.contains(target)) observer.fn([{ target, type, addedNodes, removedNodes }]); flush();
  }
  const dispatch = (type, target, extra = {}) => { for (const fn of listeners.get(type) || []) fn({ type, target, ...extra }); };
  run();
  return { Node, body, terminalRoot, tabs, editorRoot, initialTerminal, initialEditor, terminal, editor, animations, subscriptions, sandbox, notify, dispatch, run, flush,
    ghosts: () => body.querySelectorAll('.fx-motion-ghost'),
    signals: () => body.querySelectorAll('.fx-terminal-signal'),
    tick(ms) { clock += ms; for (const [id, timer] of timers) if (timer.due <= clock) { timers.delete(id); timer.fn(); } flush(); },
    finish() { animations.filter(a => !a.cancelled).forEach(a => a.finish()); },
    reduce() { motion.matches = true; motion.change(); },
    forceContrast() { contrast.matches = true; contrast.change(); },
    dispose() { sandbox.window.__vscodeFXWorkbench.dispose(); },
  };
}

test('shell completion observes C/D and passes every sequence through; status is never guessed', () => {
  const f = fixture(), t = f.initialTerminal;
  assert.equal(f.animations.length, 0, 'startup is a quiet baseline');
  assert.equal(t.send('D;1'), false); assert.equal(f.signals().length, 0, 'history/replayed completion is ignored');
  for (const [protocol, code, expected] of [[633, '0', 'successBackground'], [633, '23', 'errorBackground'], [133, '', '--fx-accent'], [633, 'oops', '--fx-accent']]) {
    assert.equal(t.send('C', protocol), false); assert.equal(t.send(`D;${code}`, protocol), false);
    assert.ok(f.signals().at(-1).style['--fx-signal'].includes(expected));
    f.finish(); assert.equal(f.ghosts().length, 0);
  }
  t.send('C'); t.group.style.display = 'none'; t.send('D;0'); assert.equal(f.signals().length, 0, 'hidden terminal cannot flash the active session');
  f.dispose(); assert.ok(f.subscriptions.every(s => s.disposed));
});

test('session switches crossfade current canvas pixels in both directions and rapid switches remove old copies', () => {
  const f = fixture(), first = f.initialTerminal, second = f.terminal();
  second.group.style.display = 'none'; f.notify(f.terminalRoot, 'childList', [second.group]); f.finish();
  first.canvas.pixels = 'fresh output'; f.dispatch('pointerdown', second.entry);
  first.group.style.display = 'none'; second.group.style.display = ''; f.notify(first.group);
  assert.ok(f.ghosts().some(g => g.querySelector('canvas')?.pixels === 'fresh output'));
  assert.equal(f.animations.findLast(a => a.node === second.node).keyframes[0].transform, 'translateX(14px)');
  const oldGhosts = f.ghosts();
  first.group.style.display = ''; second.group.style.display = 'none'; f.notify(second.group);
  assert.ok(oldGhosts.every(g => !g.isConnected));
  assert.equal(f.animations.findLast(a => a.node === first.node).keyframes[0].transform, 'translateX(-14px)');
  f.finish(); assert.equal(f.ghosts().length, 0); f.dispose();
});

test('new sessions animate their tab; split closing retains an inert, sanitized frozen pane', () => {
  const f = fixture(), first = f.initialTerminal;
  const second = f.terminal(first.group, 'split');
  f.notify(first.group, 'childList', [second.pane]);
  assert.ok(f.animations.some(a => a.node === second.entry && a.keyframes[0].filter === 'brightness(1.6)'));
  assert.ok(f.ghosts().some(g => g.classList.contains('fx-split-divider')));
  f.finish();
  second.node.appendChild(new f.Node('', 'iframe')); second.node.appendChild(new f.Node('', 'input'));
  f.dispatch('pointerdown', second.entry); second.pane.remove(); second.row.remove();
  f.notify(first.group, 'childList', [], [second.pane]);
  const frozen = f.ghosts().find(g => g.querySelector('canvas'));
  assert.equal(frozen.inert, true); assert.equal(frozen.getAttribute('aria-hidden'), 'true');
  assert.equal(frozen.querySelector('iframe, input'), null);
  assert.ok(f.animations.some(a => a.node === frozen && a.keyframes.at(-1).opacity === 0));
  f.finish(); assert.equal(f.ghosts().length, 0); f.dispose();
});

test('tab entrance survives asynchronous rendering before or after its terminal wrapper', () => {
  for (const order of ['tab-first', 'pane-first']) {
    const f = fixture(), second = f.terminal();
    if (order === 'tab-first') {
      f.notify(f.tabs, 'childList', [second.row]);
      f.notify(f.terminalRoot, 'childList', [second.group]);
    } else {
      second.row.remove(); f.notify(f.terminalRoot, 'childList', [second.group]);
      f.tabs.appendChild(second.row); f.notify(f.tabs, 'childList', [second.row]);
    }
    assert.equal(f.animations.filter(a => a.node === second.entry).length, 1, order);
    assert.equal(f.animations.filter(a => a.node === f.initialTerminal.entry).length, 0, 'existing tab stays steady');
    f.dispose();
  }
});

test('closing the first split retracts the divider at the shared boundary, not at the panel edge', () => {
  const f = fixture(), first = f.initialTerminal;
  first.group.rect.width = 800;
  const second = f.terminal(first.group);
  second.node.rect.left = 400;
  f.notify(first.group, 'childList', [second.pane]); f.finish();
  f.dispatch('pointerdown', first.entry); first.pane.remove(); first.row.remove();
  second.node.rect.left = 0; second.node.rect.width = 800;
  f.notify(second.group, 'childList', [], [first.pane]);
  const line = f.ghosts().find(g => g.classList.contains('fx-split-divider'));
  assert.equal(line.style.left, '400px');
  f.dispose();
});

test('renames crossfade labels but list row recycling and scrolling do not impersonate a rename', () => {
  const f = fixture(), t = f.initialTerminal;
  t.label.text = 'renamed'; f.notify(t.label, 'characterData');
  assert.ok(f.animations.some(a => a.node === t.label && a.keyframes[0].opacity === 0));
  assert.ok(f.ghosts().some(g => g.textContent === 'shell'));
  f.finish(); const count = f.animations.length;
  t.row.setAttribute('data-index', '19'); t.label.text = 'different session'; f.notify(t.label);
  assert.equal(f.animations.length, count);
  f.dispatch('scroll', f.tabs); t.label.text = 'recycled again'; f.notify(t.label);
  assert.equal(f.animations.length, count); f.dispose();
});

test('terminal focus sweeps once on entering a pane; output and typing do not create motion', () => {
  const f = fixture(), t = f.initialTerminal;
  f.dispatch('focusin', t.node); f.dispatch('focusin', t.node);
  assert.equal(f.signals().length, 1); assert.ok(f.signals()[0].classList.contains('fx-terminal-sweep'));
  f.finish(); const count = f.animations.length;
  const xterm = t.node.appendChild(new f.Node('xterm'));
  f.notify(xterm, 'childList', [new f.Node('line')]); f.dispatch('keydown', t.node, { key: 'a' });
  assert.equal(f.animations.length, count); f.dispose();
});

test('editor splits crossfade their old layout, reverse on close, and breadcrumb changes animate only the changed suffix', () => {
  const f = fixture(), first = f.initialEditor;
  const second = f.editor(); f.notify(f.editorRoot, 'childList', [second.node]);
  assert.ok(f.animations.some(a => a.node === second.node && a.keyframes[0].opacity === 0));
  assert.ok(f.ghosts().some(g => g.querySelector('.editor-group-container') || g.querySelector('.breadcrumbs-control')));
  f.finish();
  first.last.text = 'two.ts'; f.notify(first.last, 'characterData');
  assert.ok(f.animations.some(a => a.node === first.last));
  assert.equal(f.animations.filter(a => a.node === first.first).length, 0);
  first.last.remove(); f.notify(first.crumbs, 'childList', [], [first.last]);
  assert.equal(f.animations.filter(a => a.node === first.first).length, 1, 'shorter path animates its remaining final crumb');
  f.finish(); second.node.remove(); f.notify(f.editorRoot, 'childList', [], [second.node]);
  assert.ok(f.ghosts().length); f.finish(); assert.equal(f.ghosts().length, 0); f.dispose();
});

test('Find pulses a new selected location, ignores scrolling, and still pulses explicit next-match navigation', () => {
  const f = fixture(), e = f.initialEditor;
  e.match.style.left = '60px'; f.notify(e.match);
  assert.equal(f.animations.filter(a => a.node === e.match).length, 1);
  e.line.style.top = '60px'; f.notify(e.line);
  assert.equal(f.animations.filter(a => a.node === e.match).length, 2, 'same-column match on another line');
  f.dispatch('wheel', e.monaco); e.line.style.top = '-40px'; f.notify(e.line);
  assert.equal(f.animations.filter(a => a.node === e.match).length, 2);
  f.dispatch('keydown', e.monaco, { key: 'F3' }); e.line.style.top = '80px'; f.notify(e.overlays);
  assert.equal(f.animations.filter(a => a.node === e.match).length, 3); f.dispose();
});

test('feature toggles, reduced motion, contrast, reinjection and disposal leave no layers or parser handlers behind', () => {
  for (const options of [{ reduced: true }, { terminalEnabled: false, workspaceEnabled: false }]) {
    const f = fixture(options); f.initialTerminal.send('C'); f.initialTerminal.send('D;1');
    f.initialEditor.last.text = 'other'; f.notify(f.initialEditor.last);
    assert.equal(f.animations.length, 0); f.dispose();
  }
  const f = fixture(); f.dispatch('focusin', f.initialTerminal.node); f.reduce(); assert.equal(f.ghosts().length, 0);
  f.run(); assert.ok(f.subscriptions.slice(0, 2).every(s => s.disposed));
  f.forceContrast(); assert.equal(f.ghosts().length, 0);
  f.dispose(); assert.equal(f.sandbox.window.__vscodeFXWorkbench, undefined);
  assert.ok(f.subscriptions.every(s => s.disposed));
  f.tick(5000); assert.equal(f.ghosts().length, 0);
});
