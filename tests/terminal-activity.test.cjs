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
