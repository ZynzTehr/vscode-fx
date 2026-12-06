const { test } = require('node:test');
const assert = require('node:assert/strict');
const fixture = require('./helpers/editorFixture.cjs');

test('opening a file slides and fades only its code viewport, plus a separate faint sweep', () => {
  const f = fixture(), e = f.initial;
  assert.equal(f.animations.length, 0, 'restored editors do not animate on startup');
  f.dispatch('pointerdown', f.explorer);
  f.change(e, 'file:///two.ts'); // Monaco reuses the editor and preview tab.
  const incoming = f.active().find(a => a.node === e.view);
  assert.equal(incoming.keyframes[0].transform, 'translateY(7px)');
  assert.equal(incoming.options.duration, 200);
  assert.ok(!f.animations.some(a => a.node === e.group || a.node === e.tab));
  const old = f.layers().find(n => !n.classList.contains('fx-editor-accent-sweep'));
  assert.equal(old.inert, true);
  assert.equal(old.getAttribute('aria-hidden'), 'true');
  assert.equal(old.querySelector('textarea'), null);
  assert.match(old.textContent, /one.ts/);
  const sweep = f.active().find(a => a.node.classList.contains('fx-editor-accent-sweep'));
  assert.equal(sweep.keyframes[1].opacity, .35);
  assert.equal(sweep.options.duration, incoming.options.duration);
  f.finish(); assert.equal(f.layers().length, 0); f.dispose();
});

test('existing tabs crossfade both ways, including a delayed model attachment', () => {
  const f = fixture(), e = f.initial;
  const second = f.tab(e);
  f.notify(e.tabs, 'childList', '', [second]);
  f.dispatch('pointerdown', second);
  f.select(e, second); f.notify(second, 'attributes', 'class');
  assert.equal(f.animations.length, 0, 'selection does not animate outgoing code');
  f.change(e, 'file:///two.ts');
  assert.ok(!f.active().some(a => a.node === e.view), 'incoming code stays fully visible behind the outgoing fade');
  const outgoing = f.active().find(a => a.node.querySelector('.overflow-guard'));
  assert.equal(outgoing.keyframes[0].opacity, 1);
  assert.equal(outgoing.keyframes.at(-1).opacity, 0);
  assert.ok(outgoing.node.querySelector('.monaco-editor'), 'outgoing code keeps Monaco styling');
  assert.ok(f.layers().some(n => n.textContent.includes('one.ts')));
  f.finish();
  f.dispatch('keydown', e.input, { ctrlKey: true, key: 'Tab' });
  f.select(e, e.tab); f.change(e, 'file:///one.ts');
  assert.ok(f.layers().some(n => n.textContent.includes('two.ts')));
  assert.ok(!f.active().some(a => a.node === e.view));
  f.dispose();
});

test('new tabs and recycled preview tabs use the opening style, not the tab crossfade', () => {
  const f = fixture({ style: 'zoom' }), e = f.initial;
  f.dispatch('pointerdown', f.explorer);
  const second = f.tab(e, true); f.select(e, second);
  f.notify(second, 'attributes', 'class'); // Tab arrives before its editor.
  f.change(e, 'file:///two.ts');
  assert.equal(f.active().find(a => a.node === e.view).keyframes[0].transform, 'scale(.988)');
  f.finish();
  f.dispatch('pointerdown', f.explorer); f.change(e, 'file:///three.ts');
  assert.equal(f.active().find(a => a.node === e.view).keyframes[0].transform, 'scale(.988)');
  f.dispose();
});

test('asynchronous file loading keeps the outgoing snapshot through a detached viewport', () => {
  const f = fixture(), e = f.initial, second = f.tab(e);
  f.notify(e.tabs, 'childList', '', [second]);
  f.dispatch('pointerdown', second); f.select(e, second);
  e.view.remove(); f.notify(e.monaco, 'childList', '', [], [e.view]);
  assert.equal(f.animations.length, 0);
  e.resource.setAttribute('data-uri', 'file:///two.ts'); e.lines.text = 'two.ts';
  f.notify(e.resource, 'attributes', 'data-uri');
  assert.equal(f.animations.length, 0, 'wait for a paintable viewport after the URI updates');
  e.monaco.appendChild(e.view); f.notify(e.monaco, 'childList', '', [e.view]);
  assert.ok(f.layers().some(n => n.textContent.includes('one.ts')));
  assert.ok(!f.active().some(a => a.node === e.view), 'existing tab still crossfades');
  f.dispose();
});

test('file identity works on both the live Monaco root and older internal-view layouts', () => {
  for (const uriOnRoot of [true, false]) {
    const f = fixture({ uriOnRoot }), e = f.initial;
    f.dispatch('pointerdown', f.explorer); f.change(e, 'file:///two.ts');
    assert.ok(f.active().some(a => a.node === e.view), `URI on root: ${uriOnRoot}`);
    assert.ok(f.layers().some(n => n.textContent.includes('one.ts')));
    f.dispose();
  }
});

test('a new inactive tab arriving before selection and code still uses the opening style', () => {
  const f = fixture(), e = f.initial;
  f.dispatch('pointerdown', f.explorer);
  const second = f.tab(e);
  f.notify(e.tabs, 'childList', '', [second]);
  f.select(e, second); f.notify(second, 'attributes', 'class');
  f.change(e, 'file:///two.ts');
  assert.equal(f.active().find(a => a.node === e.view).keyframes[0].transform, 'translateY(7px)');
  f.dispose();
});

test('rapid switches discard old visual copies; typing, pointer input, and scrolling restore live paint immediately', () => {
  const f = fixture(), e = f.initial;
  f.dispatch('pointerdown', f.explorer); f.change(e, 'file:///two.ts');
  const first = [...f.active()];
  f.dispatch('pointerdown', f.explorer); f.change(e, 'file:///three.ts');
  assert.ok(first.every(a => a.cancelled));
  assert.equal(f.layers().length, 2, 'one outgoing viewport and one sweep at most');
  assert.ok(f.layers().some(n => n.textContent.includes('two.ts')));
  f.dispatch('keydown', e.input, { key: 'a' });
  assert.equal(f.layers().length, 0); assert.equal(f.active().length, 0);
  const count = f.animations.length, clones = f.clones();
  for (let i = 0; i < 20; i++) f.notify(e.lines, 'childList');
  f.notify(e.tab, 'attributes', 'class');
  assert.equal(f.animations.length, count, 'syntax updates and dirty tabs do not animate');
  assert.equal(f.clones(), clones, 'typing does not clone code');
  for (const type of ['pointerdown', 'wheel', 'scroll', 'input']) {
    f.dispatch('pointerdown', f.explorer); f.change(e, `file:///${type}.ts`);
    f.dispatch(type, e.view);
    assert.equal(f.active().length, 0, type);
    assert.equal(f.layers().length, 0, type);
  }
  f.dispose();
});

test('opening style, tab crossfade, and accent sweep can be disabled independently', () => {
  for (const style of ['slide', 'fade', 'zoom', 'none']) {
    const f = fixture({ style, sweep: false }), e = f.initial;
    f.dispatch('pointerdown', f.explorer); f.change(e, 'file:///two.ts');
    assert.equal(f.active().some(a => a.node === e.view), ['slide', 'zoom'].includes(style), style);
    assert.equal(f.layers().length, style === 'none' ? 0 : 1, style);
    assert.ok(!f.layers().some(n => n.classList.contains('fx-editor-accent-sweep')));
    f.dispose();
  }
  const f = fixture({ style: 'none', crossfade: false }), e = f.initial, second = f.tab(e);
  f.notify(e.tabs, 'childList', '', [second]);
  f.dispatch('pointerdown', second); f.select(e, second); f.change(e, 'file:///two.ts');
  assert.equal(f.active().length, 1, 'sweep alone remains available');
  assert.ok(f.active()[0].node.classList.contains('fx-editor-accent-sweep')); f.dispose();
});

test('reduced motion, contrast, master toggle, reinjection, and disposal cancel and remove every effect', () => {
  for (const options of [{ reduced: true }, { enabled: false }]) {
    const f = fixture(options);
    f.dispatch('pointerdown', f.explorer); f.change(f.initial, 'file:///two.ts');
    assert.equal(f.active().length, 0); assert.equal(f.clones(), 0); f.dispose();
  }
  for (const stop of ['reduce', 'forceContrast', 'dispose', 'run']) {
    const f = fixture(); f.dispatch('pointerdown', f.explorer); f.change(f.initial, 'file:///two.ts');
    f[stop](); assert.equal(f.layers().length, 0); assert.equal(f.active().length, 0);
    if (stop !== 'dispose') f.dispose();
  }
  const f = fixture(); f.dispatch('pointerdown', f.explorer); f.change(f.initial, 'file:///two.ts');
  f.body.className = ''; f.notify(f.body, 'attributes', 'class');
  assert.equal(f.active().length, 0); assert.equal(f.layers().length, 0); f.dispose();
});

test('editor splits and embedded/diff editors do not stack a file transition', () => {
  const f = fixture(), e = f.initial;
  f.dispatch('pointerdown', f.explorer);
  const second = f.editor('file:///two.ts'); f.notify(f.part, 'childList', '', [second.group]);
  assert.equal(f.animations.length, 0, 'split animation owns structural changes');
  e.instance.className += ' monaco-diff-editor'; f.change(e, 'file:///diff.ts');
  assert.equal(f.animations.length, 0);
  e.monaco.remove(); f.notify(e.instance, 'childList', '', [], [e.monaco]);
  assert.equal(f.layers().length, 0); f.dispose();
});
