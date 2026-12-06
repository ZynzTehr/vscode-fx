const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
module.exports = function fixture({ reduced = false, style = 'slide', crossfade = true, sweep = true, enabled = true, uriOnRoot = true } = {}) {
  let next = 0, clones = 0;
  const frames = new Map(), listeners = new Map(), observers = [], animations = [];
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
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) { delete this.attrs[k]; }
    matches(selector) { return selector.split(',').some(s => { s = s.trim(); return s === '*' || (s.startsWith('[') ? this.hasAttribute(s.slice(1, -1)) : s.startsWith('.') ? s.slice(1).split('.').every(c => this.classList.contains(c)) : this.localName === s); }); }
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

  const html = new Node(), body = html.appendChild(new Node(`${enabled ? 'fx-editor-transitions' : ''} fx-editor-open-${style} ${crossfade ? 'fx-editor-crossfade' : ''} ${sweep ? 'fx-editor-sweep' : ''}`));
  const workbench = body.appendChild(new Node('monaco-workbench'));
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
    const lines = view.appendChild(new Node('view-lines')); lines.text = uri;
    const input = view.appendChild(new Node('', 'textarea')); input.setAttribute('id', 'editor-input');
    return { group, tabs, tab, instance, monaco, view, lines, input, resource };
  }
  const initial = editor();
  const originalClone = Node.prototype.cloneNode;
  Node.prototype.cloneNode = function(deep) { clones++; return originalClone.call(this, deep); };
  const motion = { matches: reduced, addEventListener(_, fn, options) { this.change = fn; options.signal.addEventListener('abort', () => { this.change = null; }); } };
  const contrast = { ...motion, matches: false };
  const sandbox = { window: {}, Element: Node, AbortController,
    matchMedia: query => query.includes('reduced-motion') ? motion : contrast,
    getComputedStyle: () => ({ getPropertyValue: () => '200ms' }),
    MutationObserver: class { constructor(fn) { this.fn = fn; this.targets = []; observers.push(this); } observe(target) { this.targets.push(target); } disconnect() { this.targets = []; } },
    requestAnimationFrame: fn => { frames.set(++next, fn); return next; }, cancelAnimationFrame: id => frames.delete(id),
    document: { body, documentElement: html, querySelector: selector => body.querySelector(selector), createElement: tag => new Node('', tag),
      addEventListener(type, callback, options) {
        if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(callback);
        options.signal.addEventListener('abort', () => listeners.get(type).delete(callback));
      } },
  };
  const run = () => vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../src/animations/editorTransitions.js'), 'utf8'), sandbox);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  function notify(target, type = 'attributes', attributeName = 'data-uri', addedNodes = [], removedNodes = []) {
    for (const observer of observers) if (observer.targets.some(node => node.contains(target))) observer.fn([{ target, type, attributeName, addedNodes, removedNodes }]); flush();
  }
  const dispatch = (type, target, extra = {}) => { for (const fn of listeners.get(type) || []) fn({ type, target, key: '', ...extra }); };
  function tab(e, active = false) { return e.tabs.appendChild(new Node(`tab${active ? ' active' : ''}`)); }
  function select(e, target) { for (const t of e.tabs.children) t.className = t === target ? 'tab active' : 'tab'; }
  function change(e, uri) { e.resource.setAttribute('data-uri', uri); e.lines.text = uri; notify(e.resource); }
  run();
  return { Node, body, workbench, part, explorer, initial, editor, tab, select, change, notify, dispatch, flush, run, animations, sandbox, frames,
    clones: () => clones,
    active: () => animations.filter(a => !a.cancelled && !a.finished),
    layers: () => body.querySelectorAll('.fx-editor-transition-layer'),
    finish() { for (const a of animations) if (!a.cancelled && !a.finished) { a.finished = true; a.finish(); } },
    reduce() { motion.matches = true; motion.change?.(); },
    forceContrast() { contrast.matches = true; contrast.change?.(); },
    dispose() { sandbox.window.__vscodeFXEditorTransitions.dispose(); },
  };
};
