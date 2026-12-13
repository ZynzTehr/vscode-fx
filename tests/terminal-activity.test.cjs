const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function fixture({ reduced = false, enabled = true, bodyVars = {} } = {}) {
  const env = createDomEnvironment({
    bodyClasses: enabled ? 'fx-terminal-activity' : '',
    reduced,
    bodyVars,
  });
  const { Node, body, workbench } = env;

  function terminal() {
    const node = workbench.appendChild(new Node('terminal-wrapper'));
    node.rect = { left: 100, top: 200, width: 800, height: 400 };
    const host = node.appendChild(new Node('terminal-xterm-host'));
    const xterm = host.appendChild(new Node('xterm'));
    const screen = xterm.appendChild(new Node('xterm-screen'));
    screen.rect = { left: 100, top: 200, width: 800, height: 400 };
    const input = xterm.appendChild(new Node('xterm-helper-textarea', 'textarea'));
    const callbacks = new Map();
    const subscriptions = [];
    const event = (name) => (fn) => {
      if (!callbacks.has(name)) callbacks.set(name, new Set());
      callbacks.get(name).add(fn);
      const subscription = {
        disposed: false,
        dispose() {
          this.disposed = true;
          callbacks.get(name).delete(fn);
        },
      };
      subscriptions.push(subscription);
      return subscription;
    };
    const raw = (node.xterm = {
      cols: 80,
      rows: 20,
      selected: false,
      hasSelection() {
        return this.selected;
      },
      buffer: {
        active: { type: 'normal', baseY: 0, viewportY: 0, cursorX: 5, cursorY: 2 },
        onBufferChange: event('buffer'),
      },
      onData: event('data'),
      onWriteParsed: event('write'),
      onSelectionChange: event('selection'),
      onScroll: event('scroll'),
    });
    return {
      node,
      host,
      screen,
      input,
      raw,
      subscriptions,
      emit(name, data) {
        for (const fn of callbacks.get(name) || []) fn(data);
      },
    };
  }

  const initial = terminal();
  const run = () => env.runRenderer(['terminalActivity']);
  run();

  return {
    ...env,
    initial,
    terminal,
    run,
    lights: (kind) =>
      body.querySelectorAll(
        kind ? `.fx-terminal-activity-${kind}` : '.fx-terminal-activity-light'
      ),
    paste(target = initial.input) {
      env.dispatch('paste', target, {
        get clipboardData() {
          throw new Error('Clipboard contents must not be read');
        },
      });
    },
  };
}

test('typing uses one thin caret light, coalesces rapid keys and never moves terminal text', () => {
  const f = fixture();
  const t = f.initial;
  const rect = { ...t.node.rect };
  t.emit('data', 'a');
  t.emit('data', 'b');
  f.flush();
  assert.equal(f.animations.length, 1);
  assert.equal(f.lights('typing').length, 1);
  assert.equal(f.lights('typing')[0].style.height, '1px');
  assert.equal(f.lights('typing')[0].style.left, '150px');
  assert.deepEqual(t.node.rect, rect);
  assert.equal(t.node.style.transform, undefined);

  const old = f.animations[0];
  const light = f.lights('typing')[0];
  f.tick(80);
  t.emit('data', 'c');
  f.flush();
  assert.equal(f.lights('typing')[0], light);
  assert.equal(old.cancelled, true);
  old.finish();
  assert.equal(f.lights('typing').length, 1, 'late completion cannot remove new paint');
  f.finish();
  assert.equal(f.lights().length, 0);
  f.dispose();
});

test('native bracketed paste and DOM paste glow below the content without reading the clipboard or treating pasted newlines as Enter', () => {
  const f = fixture();
  const t = f.initial;
  t.emit('data', '\x1b[200~a\nb\x1b[201~');
  f.flush();
  assert.equal(f.lights('paste').length, 1);
  assert.equal(f.lights('newline').length, 0);
  assert.equal(f.lights('paste')[0].style.top, '598px');
  assert.equal(f.lights('paste')[0].getAttribute('aria-hidden'), 'true');
  assert.equal(f.lights('paste')[0].inert, true);
  f.finish();
  f.paste();
  t.emit('data', 'x');
  f.flush();
  assert.equal(f.lights('paste').length, 1);
  assert.equal(f.lights('typing').length, 0);
  f.dispose();
});

test('Enter waits for the painted new line; local echo and arrow-key navigation do not look like application output', () => {
  const f = fixture();
  const t = f.initial;
  t.emit('data', '\r');
  f.flush();
  assert.equal(f.animations.length, 0);
  t.raw.buffer.active.cursorY = 3;
  t.emit('write');
  f.flush();
  assert.equal(f.lights('newline').length, 1);
  assert.equal(f.lights('newline')[0].style.top, '279px');
  f.finish();
  t.emit('data', '\x1b[D');
  t.emit('write');
  f.flush();
  assert.equal(f.animations.length, 1);
  f.tick(1100);
  t.emit('write');
  f.flush();
  assert.equal(f.lights('output').length, 1);
  f.dispose();
});

test('installation-log bursts coalesce into a rate-limited edge light instead of animating individual lines', () => {
  const f = fixture();
  const t = f.initial;
  f.tick(1100);
  for (let i = 0; i < 10000; i++) t.emit('write');
  f.flush();
  assert.equal(f.animations.length, 1);
  assert.equal(f.lights('output').length, 1);
  for (let i = 0; i < 10000; i++) t.emit('write');
  f.flush();
  assert.equal(f.animations.length, 1);
  f.finish();
  assert.equal(f.lights().length, 0);
  f.tick(1100);
  t.emit('write');
  f.flush();
  assert.equal(f.animations.length, 2);
  assert.equal(t.node.style.transform, undefined);
  f.dispose();
});

test('scrollback, selections, alternate-screen apps and hidden panes suppress paint and retire existing lights', () => {
  for (const mode of ['scrollback', 'selection', 'alternate', 'hidden']) {
    const f = fixture();
    const t = f.initial;
    t.emit('data', 'a');
    f.flush();
    assert.equal(f.lights().length, 1);
    if (mode === 'scrollback') {
      t.raw.buffer.active.baseY = 50;
      t.emit('scroll');
    }
    if (mode === 'selection') {
      t.raw.selected = true;
      t.emit('selection');
    }
    if (mode === 'alternate') {
      t.raw.buffer.active.type = 'alternate';
      t.emit('buffer');
    }
    if (mode === 'hidden') {
      t.node.rect.width = 0;
      f.notify(t.node, 'attributes');
    }
    assert.equal(f.lights().length, 0, mode);
    f.tick(1200);
    t.emit('write');
    f.flush();
    assert.equal(f.lights().length, 0, mode);
    f.dispose();
  }
});

test('closed terminals, reinjection, reduced motion and disposal release every light and xterm subscription', () => {
  const f = fixture();
  const t = f.initial;
  const other = f.terminal();
  f.notify(f.workbench, 'childList', '', [other.node]);
  other.emit('data', 'a');
  f.flush();
  assert.equal(f.lights().length, 1);
  other.node.remove();
  f.notify(f.workbench, 'childList', '', [], [other.node]);
  assert.equal(f.lights().length, 0);
  assert.ok(other.subscriptions.every((s) => s.disposed));

  t.emit('data', 'a');
  f.flush();
  f.reduce();
  assert.equal(f.lights().length, 0);

  f.run();
  assert.ok(t.subscriptions.slice(0, 5).every((s) => s.disposed));
  f.forceContrast();
  f.dispose();
  assert.ok(t.subscriptions.every((s) => s.disposed));
  assert.equal(f.sandbox.window.__vscodeFXRuntime, undefined);
  f.flush();
  assert.equal(f.lights().length, 0);
});

test('disabled effects, initial prompt, high contrast and reduced motion never add activity', () => {
  for (const config of [{ enabled: false }, { reduced: true }]) {
    const f = fixture(config);
    f.initial.emit('data', 'a');
    f.tick(1500);
    f.initial.emit('write');
    f.flush();
    assert.equal(f.animations.length, 0);
    f.dispose();
  }
  const f = fixture();
  f.initial.emit('write');
  f.flush();
  assert.equal(f.animations.length, 0);
  f.workbench.className += ' hc-black';
  f.initial.emit('data', 'a');
  f.flush();
  assert.equal(f.animations.length, 0);
  f.dispose();
});

test('terminalTextMotion handles WebGL scroll glide, WebGL row reveal sweeps, DOM per-line animations, and terminal cursor trail', () => {
  const env = createDomEnvironment({
    bodyClasses: 'fx-terminal fx-terminal-text-motion fx-terminal-cursor-trail fx-list-scroll-scale',
  });
  const { Node, body, workbench } = env;

  function makeTerm(withDomRows = false) {
    const node = workbench.appendChild(new Node('terminal-wrapper'));
    node.rect = { left: 100, top: 200, width: 800, height: 400 };
    const host = node.appendChild(new Node('terminal-xterm-host'));
    const xterm = host.appendChild(new Node('xterm'));
    const screen = xterm.appendChild(new Node('xterm-screen'));
    screen.rect = { left: 100, top: 200, width: 800, height: 400 };
    const domRows = [];
    if (withDomRows) {
      const rowsEl = screen.appendChild(new Node('xterm-rows'));
      for (let i = 0; i < 6; i++) domRows.push(rowsEl.appendChild(new Node('')));
    }
    const callbacks = new Map();
    const event = (name) => (fn) => {
      if (!callbacks.has(name)) callbacks.set(name, new Set());
      callbacks.get(name).add(fn);
      return { dispose() { callbacks.get(name).delete(fn); } };
    };
    const raw = (node.xterm = {
      cols: 80,
      rows: 20,
      selected: false,
      hasSelection() { return this.selected; },
      buffer: {
        active: { type: 'normal', baseY: 0, viewportY: 0, cursorX: 2, cursorY: 1 },
        onBufferChange: event('buffer'),
      },
      onData: event('data'),
      onWriteParsed: event('write'),
      onSelectionChange: event('selection'),
      onScroll: event('scroll'),
    });
    return {
      node,
      screen,
      domRows,
      raw,
      emit(name, data) {
        for (const fn of callbacks.get(name) || []) fn(data);
      },
    };
  }

  // 1. WebGL mode (no .xterm-rows): onScroll glides viewport (coalesced) + new output sweeps row reveal + cursor trail draws & settles
  const webgl = makeTerm(false);
  const domTerm = makeTerm(true);
  env.runRenderer(['terminalTextMotion']);

  webgl.raw.buffer.active.baseY = 20;
  webgl.raw.buffer.active.viewportY = 4;
  webgl.emit('scroll');
  assert.equal(env.animations.length, 2, 'WebGL scroll glides viewport and sweeps entering edge rows');
  assert.equal(env.animations[0].node, webgl.screen);
  assert.match(env.animations[0].keyframes[0].transform, /^translateY\([0-9.]+px\) scale\(0\.985\)$/);
  assert.ok(env.animations[1].node.className.includes('fx-terminal-line-reveal'));

  // Rapid trackpad scroll ticks within 75ms coalesce instead of cancelling/jittering
  webgl.raw.buffer.active.viewportY = 6;
  webgl.emit('scroll');
  assert.equal(env.animations.length, 2);

  // Alternate screen and selection suppress scroll glide
  env.tick(100);
  webgl.raw.buffer.active.type = 'alternate';
  webgl.raw.buffer.active.viewportY = 2;
  webgl.emit('scroll');
  assert.equal(env.animations.length, 2);
  webgl.raw.buffer.active.type = 'normal';
  webgl.raw.selected = true;
  webgl.raw.buffer.active.viewportY = 8;
  webgl.emit('scroll');
  assert.equal(env.animations.length, 2);
  webgl.raw.selected = false;

  // Return to live prompt bottom before testing write reveal & cursor trail
  webgl.raw.buffer.active.viewportY = 20;
  webgl.emit('data', 'a'); // establishes cursor baseline at (2, 1)
  webgl.raw.buffer.active.cursorX = 18;
  webgl.raw.buffer.active.cursorY = 3;
  webgl.emit('write');
  assert.equal(body.querySelectorAll('.fx-terminal-line-reveal').length, 1);
  const revealAnim = env.animations.find((a) => a.node.className.includes('fx-terminal-line-reveal'));
  assert.ok(revealAnim && revealAnim.keyframes[0].transform === 'scaleX(0.06)');
  env.tick(16);
  const trailCanvas = body.querySelector('.fx-terminal-cursor-canvas');
  assert.ok(trailCanvas, 'terminal cursor trail canvas mounted');
  assert.ok(trailCanvas.getContext('2d').calls.some((c) => c[0] === 'fill'));

  // Trail rAF loop stops completely once faded
  for (let i = 0; i < 40; i++) env.tick(20);
  assert.equal(env.frames.size, 0, 'terminal cursor trail stops when idle');

  // 2. DOM mode (.xterm-rows present): scrolling & new output animate individual row divs via WAAPI
  const animsBeforeDom = env.animations.length;
  domTerm.raw.buffer.active.baseY = 10;
  domTerm.raw.buffer.active.viewportY = 2;
  domTerm.emit('scroll');
  const scrollRowAnims = env.animations.slice(animsBeforeDom);
  assert.equal(scrollRowAnims.length, 2, 'scrolling down 2 lines animates bottom 2 DOM rows');
  assert.equal(scrollRowAnims[0].node, domTerm.domRows[4]);
  assert.equal(scrollRowAnims[1].node, domTerm.domRows[5]);

  // New printed lines in DOM mode animate the newly written rows directly
  env.tick(200);
  const animsBeforeWrite = env.animations.length;
  domTerm.raw.buffer.active.viewportY = 10;
  domTerm.raw.buffer.active.cursorY = 4;
  domTerm.emit('write');
  const writeRowAnims = env.animations.slice(animsBeforeWrite);
  assert.ok(writeRowAnims.length >= 1, 'new DOM output animates newly printed row divs');
  assert.ok(writeRowAnims.some((a) => a.node === domTerm.domRows[4]));

  env.dispose();
  assert.equal(body.querySelectorAll('.fx-terminal-cursor-canvas').length, 0);
  assert.equal(body.querySelectorAll('.fx-terminal-line-reveal').length, 0);
});
