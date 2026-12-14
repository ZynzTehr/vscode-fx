const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RENDERER_BUNDLE_PATH = path.join(__dirname, '../../dist/renderer.js');

function matchSimple(node, token) {
  if (!token || token === '*') return true;
  // Split compound selector like `div.foo.bar[attr="val"]`
  let rest = token;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (node.localName !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!node.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/);
      if (!m) return false;
      const [, attr, expected] = m;
      if (expected !== undefined) {
        if (node.getAttribute(attr) !== expected) return false;
      } else if (!node.hasAttribute(attr)) {
        return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchSingleSelector(node, selector) {
  // Parse descendant (` `) and direct-child (`>`) combinators right-to-left.
  const parts = selector
    .trim()
    .replace(/\s*>\s*/g, ' > ')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return false;

  let index = parts.length - 1;
  if (!matchSimple(node, parts[index])) return false;
  index--;

  let current = node;
  while (index >= 0) {
    if (parts[index] === '>') {
      index--;
      current = current.parent;
      if (!current || !matchSimple(current, parts[index])) return false;
      index--;
    } else {
      let ancestor = current.parent;
      let matched = null;
      while (ancestor) {
        if (matchSimple(ancestor, parts[index])) {
          matched = ancestor;
          break;
        }
        ancestor = ancestor.parent;
      }
      if (!matched) return false;
      current = matched;
      index--;
    }
  }
  return true;
}

function createDomEnvironment({
  bodyClasses = '',
  reduced = false,
  forced = false,
  rootVars = {},
  bodyVars = {},
} = {}) {
  let clock = 1000;
  let nextId = 0;
  let clones = 0;
  const frames = new Map();
  const timers = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const observers = [];
  const animations = [];

  class Node {
    constructor(classes = '', tag = 'div') {
      this.className = classes;
      this.localName = tag.toLowerCase();
      this.children = [];
      this.attrs = {};
      this.text = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.parent = null;
      this.rect = { left: 0, top: 0, width: 400, height: 240 };
      this.cssVars = {};
      const self = this;
      this.style = {
        cssText: '',
        setProperty(key, value) {
          this[key] = value;
          if (key.startsWith('--')) self.cssVars[key] = value;
        },
        getPropertyValue(key) {
          return this[key] || self.cssVars[key] || '';
        },
        removeProperty(key) {
          delete this[key];
          if (key.startsWith('--')) delete self.cssVars[key];
        },
      };
      this.classList = {
        contains: (name) => this.className.split(/\s+/).filter(Boolean).includes(name),
        add: (...names) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) set.add(n);
          this.className = Array.from(set).join(' ');
        },
        remove: (...names) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) set.delete(n);
          this.className = Array.from(set).join(' ');
        },
        [Symbol.iterator]: () => this.className.split(/\s+/).filter(Boolean)[Symbol.iterator](),
      };
    }

    get parentElement() {
      return this.parent;
    }
    get isConnected() {
      return this === html || Boolean(this.parent?.isConnected);
    }
    get clientHeight() {
      return this.rect.height;
    }
    get clientWidth() {
      return this.rect.width;
    }
    get offsetHeight() {
      return parseFloat(this.style.height) || 22;
    }
    get textContent() {
      return this.text + this.children.map((n) => n.textContent).join('');
    }
    set textContent(value) {
      this.children.forEach((n) => {
        n.parent = null;
      });
      this.children = [];
      this.text = String(value);
    }
    get attributes() {
      return Object.entries(this.attrs).map(([name, value]) => ({ name, value }));
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null;
    }
    hasAttribute(k) {
      return k in this.attrs;
    }
    removeAttribute(k) {
      delete this.attrs[k];
    }
    matches(selector) {
      return selector.split(',').some((s) => matchSingleSelector(this, s));
    }
    closest(selector) {
      for (let node = this; node; node = node.parent) {
        if (node.matches(selector)) return node;
      }
      return null;
    }
    contains(node) {
      return this === node || this.children.some((child) => child.contains(node));
    }
    querySelectorAll(selector) {
      return this.children
        .flatMap((child) => [child, ...child.querySelectorAll('*')])
        .filter((n) => n.matches(selector));
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    appendChild(node) {
      node.remove();
      node.parent = this;
      this.children.push(node);
      return node;
    }
    remove() {
      if (this.parent) {
        this.parent.children = this.parent.children.filter((n) => n !== this);
      }
      this.parent = null;
    }
    getBoundingClientRect() {
      for (let node = this; node; node = node.parent) {
        if (node.style.display === 'none') {
          return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
        }
      }
      return {
        ...this.rect,
        right: this.rect.left + this.rect.width,
        bottom: this.rect.top + this.rect.height,
      };
    }
    compareDocumentPosition(other) {
      const all = html.querySelectorAll('*');
      return all.indexOf(other) > all.indexOf(this) ? 4 : 2;
    }
    cloneNode(deep) {
      clones++;
      const clone = new Node(this.className, this.localName);
      clone.text = this.text;
      clone.attrs = { ...this.attrs };
      clone.rect = { ...this.rect };
      clone.style.cssText = this.style.cssText;
      clone.cssVars = { ...this.cssVars };
      clone.pixels = this.pixels;
      if (deep) {
        for (const child of this.children) clone.appendChild(child.cloneNode(true));
      }
      return clone;
    }
    getContext() {
      if (!this._ctx) {
        const self = this;
        const calls = [];
        this._ctx = {
          calls,
          drawImage: (source) => {
            self.pixels = source.pixels;
          },
          setTransform: (...args) => calls.push(['setTransform', ...args]),
          clearRect: (...args) => calls.push(['clearRect', ...args]),
          save: () => calls.push(['save']),
          restore: () => calls.push(['restore']),
          scale: (...args) => calls.push(['scale', ...args]),
          beginPath: () => calls.push(['beginPath']),
          rect: (...args) => calls.push(['rect', ...args]),
          clip: () => calls.push(['clip']),
          moveTo: (...args) => calls.push(['moveTo', ...args]),
          lineTo: (...args) => calls.push(['lineTo', ...args]),
          closePath: () => calls.push(['closePath']),
          fill: () => calls.push(['fill']),
          fillRect: (...args) => calls.push(['fillRect', ...args]),
        };
      }
      return this._ctx;
    }
    addEventListener(type, fn, options) {
      this._listeners = this._listeners || new Map();
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      const wrapped = options?.once
        ? (...args) => {
            this._listeners.get(type)?.delete(wrapped);
            return fn(...args);
          }
        : fn;
      this._listeners.get(type).add(wrapped);
    }
    dispatchEvent(type, payload = {}) {
      for (const fn of this._listeners?.get(type) || []) fn(payload);
    }
    animate(keyframes, options) {
      const animation = {
        node: this,
        keyframes,
        frames: keyframes,
        options,
        cancelled: false,
        finished: false,
        cancel() {
          this.cancelled = true;
        },
        finish() {
          this.finished = true;
          this.onfinish?.();
        },
      };
      animations.push(animation);
      return animation;
    }
  }

  const html = new Node('', 'html');
  Object.assign(html.cssVars, {
    '--fx-speed': '140ms',
    '--fx-editor-duration': '200ms',
    '--fx-explorer-duration': '220ms',
    '--fx-workbench-duration': '260ms',
    '--fx-cursor-trail-duration': '350ms',
    '--fx-accent': '#00bfff',
    ...rootVars,
  });

  const head = html.appendChild(new Node('', 'head'));
  const body = html.appendChild(new Node(bodyClasses, 'body'));
  Object.assign(body.cssVars, bodyVars);

  const workbench = body.appendChild(new Node('monaco-workbench'));
  workbench.rect = { left: 0, top: 0, width: 1400, height: 900 };

  function makeMedia(initial) {
    const callbacks = new Set();
    return {
      matches: initial,
      addEventListener(_type, fn, options) {
        callbacks.add(fn);
        options?.signal?.addEventListener('abort', () => callbacks.delete(fn));
      },
      trigger(next) {
        this.matches = next;
        for (const fn of Array.from(callbacks)) fn();
      },
    };
  }

  const motionMedia = makeMedia(reduced);
  const contrastMedia = makeMedia(forced);

  function addListener(map, type, cb, options) {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(cb);
    options?.signal?.addEventListener('abort', () => map.get(type)?.delete(cb));
  }

  function computedStyleOf(el) {
    return {
      visibility: el?.style?.visibility || 'visible',
      font: el?.style?.font || '12px monospace',
      color: el?.style?.color || '#ffffff',
      borderRadius: el?.style?.borderRadius || '0px',
      getPropertyValue(prop) {
        for (let cur = el; cur; cur = cur.parent) {
          if (cur.cssVars && prop in cur.cssVars) return String(cur.cssVars[prop]);
          if (cur.style && prop in cur.style && cur.style[prop]) return String(cur.style[prop]);
        }
        return '';
      },
    };
  }

  const win = {
    innerWidth: 1400,
    innerHeight: 900,
    devicePixelRatio: 1,
    addEventListener: (type, cb, options) => addListener(winListeners, type, cb, options),
  };

  const sandbox = {
    window: win,
    Element: Node,
    Node,
    HTMLElement: Node,
    AbortController,
    performance: { now: () => clock },
    matchMedia: (query) => (query.includes('reduced-motion') ? motionMedia : contrastMedia),
    getComputedStyle: computedStyleOf,
    MutationObserver: class {
      constructor(fn) {
        this.fn = fn;
        this.targets = [];
        this.disconnected = false;
        observers.push(this);
      }
      observe(target, options = {}) {
        this.targets.push({ target, options });
      }
      disconnect() {
        this.targets = [];
        this.disconnected = true;
      }
    },
    ResizeObserver: class {
      constructor(fn) {
        this.fn = fn;
      }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (fn) => {
      frames.set(++nextId, fn);
      return nextId;
    },
    cancelAnimationFrame: (id) => {
      frames.delete(id);
    },
    setTimeout: (fn, delay = 0) => {
      timers.set(++nextId, { fn, due: clock + delay });
      return nextId;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    document: {
      head,
      body,
      documentElement: html,
      querySelector: (selector) => html.querySelector(selector),
      querySelectorAll: (selector) => html.querySelectorAll(selector),
      getElementById: (id) => html.querySelectorAll('*').find((n) => n.getAttribute('id') === id) || null,
      createElement: (tag) => new Node('', tag),
      addEventListener: (type, cb, options) => addListener(docListeners, type, cb, options),
    },
    console,
  };

  let bundleCache = null;
  function runRenderer(modules) {
    if (!bundleCache) {
      bundleCache = fs.readFileSync(RENDERER_BUNDLE_PATH, 'utf8');
    }
    sandbox.window.__vscodeFXConfig = {
      classes: body.className.split(/\s+/).filter(Boolean),
      modules,
    };
    vm.runInNewContext(bundleCache, sandbox);
  }

  function flush() {
    const pending = [...frames.values()];
    frames.clear();
    for (const fn of pending) fn();
  }

  function tick(ms) {
    clock += ms;
    for (const [id, timer] of Array.from(timers.entries())) {
      if (timer.due <= clock) {
        timers.delete(id);
        timer.fn();
      }
    }
    flush();
  }

  function notify(target, type = 'attributes', attributeName = 'class', addedNodes = [], removedNodes = []) {
    for (const obs of observers) {
      const matched = obs.targets.some(({ target: root, options }) => {
        if (options.subtree) return root.contains(target);
        return root === target;
      });
      if (matched) {
        obs.fn([{ target, type, attributeName, addedNodes, removedNodes }]);
      }
    }
    flush();
  }

  function dispatch(type, target, extra = {}) {
    const event = {
      type,
      target,
      key: '',
      button: 0,
      isPrimary: true,
      clientX: 0,
      clientY: 0,
    };
    Object.defineProperties(event, Object.getOwnPropertyDescriptors(extra));
    for (const fn of Array.from(docListeners.get(type) || [])) fn(event);
  }

  function dispatchWindow(type, extra = {}) {
    for (const fn of Array.from(winListeners.get(type) || [])) fn({ type, ...extra });
  }

  return {
    Node,
    html,
    head,
    body,
    workbench,
    sandbox,
    animations,
    frames,
    timers,
    observers,
    docListeners,
    winListeners,
    runRenderer,
    flush,
    tick,
    notify,
    dispatch,
    dispatchWindow,
    clones: () => clones,
    active: () => animations.filter((a) => !a.cancelled && !a.finished),
    finish: () => {
      for (const a of animations) {
        if (!a.cancelled && !a.finished) a.finish();
      }
    },
    reduce: (value = true) => motionMedia.trigger(value),
    forceContrast: (value = true) => contrastMedia.trigger(value),
    workbenchObserverCount: () =>
      observers.filter(
        (obs) => !obs.disconnected && obs.targets.some((entry) => entry.target === workbench)
      ).length,
    dispose: () => sandbox.window.__vscodeFXRuntime?.dispose(),
  };
}

module.exports = { createDomEnvironment };
