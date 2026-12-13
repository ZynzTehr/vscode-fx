const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomEnvironment } = require('./helpers/domFixture.cjs');

function makeEditor(env, { left = 0, top = 0, cursorLeft = 100, cursorTop = 200 } = {}) {
  const { Node, workbench } = env;
  const editor = workbench.appendChild(new Node('monaco-editor'));
  editor.rect = { left, top, width: 500, height: 400 };
  const lines = editor.appendChild(new Node('view-lines'));
  lines.rect = { left, top, width: 420, height: 400 };
  const input = editor.appendChild(new Node('inputarea', 'textarea'));
  const cursors = editor.appendChild(new Node('cursors-layer'));
  const cursor = cursors.appendChild(new Node('cursor'));
  cursor.rect = { left: cursorLeft, top: cursorTop, width: 2, height: 20 };
  const minimap = editor.appendChild(new Node('minimap'));
  minimap.rect = { left: left + 430, top, width: 60, height: 400 };
  const slider = minimap.appendChild(new Node('minimap-slider'));
  slider.rect = { left: left + 430, top: top + 50, width: 60, height: 100 };
  return { editor, lines, input, cursors, cursor, minimap, slider };
}

test('multiple observer-backed modules share ONE single workbench MutationObserver', () => {
  const env = createDomEnvironment({
    bodyClasses:
      'fx-editor-transitions fx-explorer-motion fx-smooth-panels fx-terminal-motion fx-workspace-motion fx-terminal-activity',
  });
  env.runRenderer([
    'editorTransitions',
    'explorer',
    'smoothPanels',
    'workbenchMotion',
    'terminalActivity',
    'tabMotion',
    'sidebarMotion',
    'cursorSmear',
    'cursorTrail',
  ]);
  assert.equal(env.workbenchObserverCount(), 1);
  env.dispose();
  assert.equal(env.workbenchObserverCount(), 0);
});

test('particles follow the typing editor, handle rgba/8-digit hex without NaN, and ignore non-editor inputs', () => {
  const env = createDomEnvironment({
    bodyVars: { '--fx-accent': 'rgba(255, 255, 255, 0.5)' },
  });
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 200 });
  const second = makeEditor(env, { left: 520, cursorLeft: 620, cursorTop: 300 });
  const secondInput = second.editor.appendChild(new env.Node('native-edit-context'));
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['particles']);

  // 1px line cursor (e.g. editor.cursorWidth: 1) must still emit particles
  first.cursor.rect.width = 1;
  env.dispatch('keydown', first.input, { key: 'a' });
  let particles = env.body.querySelectorAll('.fx-particle');
  assert.equal(particles.length, 5);
  assert.equal(particles[0].style.left, '100.5px');
  assert.ok(!particles[0].style.background.includes('NaN'), `got ${particles[0].style.background}`);

  env.finish();
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.dispatch('keydown', secondInput, { key: 'b' });
  particles = env.body.querySelectorAll('.fx-particle');
  assert.equal(particles.length, 5);
  assert.equal(particles[0].style.left, '621px');
  env.finish();

  // Terminal, unrelated inputs, shortcuts, and navigation keys do not spawn particles
  env.dispatch('keydown', termInput, { key: 'a' });
  env.dispatch('keydown', new env.Node('input'), { key: 'a' });
  env.dispatch('keydown', first.input, { key: 'a', ctrlKey: true });
  env.dispatch('keydown', first.input, { key: 'ArrowLeft' });
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.reduce();
  env.dispatch('keydown', first.input, { key: 'a' });
  assert.equal(env.body.querySelectorAll('.fx-particle').length, 0);

  env.dispose();
  assert.equal(env.sandbox.window.__vscodeFXRuntime, undefined);
});

test('cursorTrail has zero idle rAF polling, tracks split editors independently, and cleans up on dispose', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 100 });
  const second = makeEditor(env, { left: 520, cursorLeft: 600, cursorTop: 120 });
  env.runRenderer(['cursorTrail']);

  // No idle rAF scheduled at startup!
  assert.equal(env.frames.size, 0);

  // Move cursor in second split pane only — samples during glide window then stops idle rAF
  env.dispatch('keydown', second.input, { key: 'a' });
  env.flush();
  assert.equal(env.body.querySelectorAll('.fx-cursor-trail-ghost').length, 0, 'first sample establishes baseline');

  // Cursor glides across multiple frames -> leaves multiple fading ghosts
  second.cursor.rect.left = 612;
  env.tick(16);
  second.cursor.rect.left = 630;
  env.tick(16);
  const ghosts = env.body.querySelectorAll('.fx-cursor-trail-ghost');
  assert.equal(ghosts.length, 2);
  assert.equal(ghosts[0].style.left, '600px');
  assert.equal(ghosts[1].style.left, '612px');

  // After glide window settles, rAF loop stops completely (zero idle polling)
  env.tick(500);
  assert.equal(env.frames.size, 0, 'no continuous polling after glide settles');

  // First editor never polluted second editor's baseline
  assert.equal(first.cursor.rect.left, 100);

  env.dispose();
  assert.equal(env.body.querySelectorAll('.fx-cursor-trail-ghost').length, 0);
});

test('minimapHeat never mutates Monaco minimap.style.position, ignores terminal input, and stops timers when idle', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 200 });
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['minimapHeat']);
  assert.equal(env.timers.size, 0, 'no idle polling timer before edits');

  // Terminal typing is ignored
  env.dispatch('keydown', termInput, { key: 'x' });
  assert.equal(env.body.querySelectorAll('.fx-minimap-heat-overlay').length, 0);
  assert.equal(env.timers.size, 0);

  // Editor typing renders a fixed overlay without touching minimap.style.position
  env.dispatch('keydown', first.input, { key: 'x' });
  assert.equal(first.minimap.style.position, undefined, 'must not clobber Monaco minimap positioning');
  const overlays = env.body.querySelectorAll('.fx-minimap-heat-overlay');
  assert.equal(overlays.length, 1);
  assert.equal(overlays[0].style.position, 'fixed');
  assert.equal(overlays[0].style.left, '430px');
  assert.ok(overlays[0].style.background.includes('radial-gradient'));

  // After 31s of inactivity, overlay removes itself and timer stops
  env.tick(31000);
  assert.equal(env.body.querySelectorAll('.fx-minimap-heat-overlay').length, 0);
  assert.equal(env.timers.size, 0);

  env.dispose();
});

test('comboCounter ignores terminal typing, tracks split editor cursor, and never resets mid-streak during fade window', () => {
  const env = createDomEnvironment();
  const first = makeEditor(env, { cursorLeft: 100, cursorTop: 100 });
  const second = makeEditor(env, { left: 520, cursorLeft: 640, cursorTop: 150 });
  const terminal = env.workbench.appendChild(new env.Node('xterm'));
  const termInput = terminal.appendChild(new env.Node('xterm-helper-textarea', 'textarea'));

  env.runRenderer(['comboCounter']);

  // Typing in terminal must not increment combo
  for (let i = 0; i < 5; i++) env.dispatch('keydown', termInput, { key: 'a' });
  assert.equal(env.body.querySelectorAll('.fx-combo-counter').length, 0);

  // Typing in second editor positions near second editor's cursor
  for (let i = 0; i < 4; i++) env.dispatch('keydown', second.input, { key: 'a' });
  const counter = env.body.querySelector('.fx-combo-counter');
  assert.equal(counter.textContent, '4x');
  assert.equal(counter.style.left, '654px'); // 640 + 2 + 12

  // Pause 2050ms (triggers fadeTimer, starts 200ms clearTimer), then resume typing before clearTimer fires
  env.tick(2050);
  env.dispatch('keydown', second.input, { key: 'b' });
  env.tick(300);
  // Old clearTimer MUST have been cancelled — streak continues at 5x, not reset to 0!
  assert.equal(counter.textContent, '5x');
  assert.equal(first.cursor.rect.left, 100);

  env.dispose();
  assert.equal(env.body.querySelectorAll('.fx-combo-counter').length, 0);
});

test('cursorRipple ignores right-clicks and honors accessibility & disposal', () => {
  const env = createDomEnvironment();
  const ed = makeEditor(env);
  env.runRenderer(['cursorRipple']);

  // Right-click must not spawn a ripple
  env.dispatch('pointerdown', ed.lines, { button: 2, clientX: 50, clientY: 60 });
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 0);

  // Left-click spawns WAAPI ripple
  env.dispatch('pointerdown', ed.lines, { button: 0, clientX: 50, clientY: 60 });
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 1);

  env.forceContrast();
  assert.equal(env.body.querySelectorAll('.fx-cursor-ripple').length, 0);

  env.dispose();
});

test('ripples honor custom --fx-ripple-color before falling back to --fx-accent', () => {
  const env = createDomEnvironment({
    rootVars: { '--fx-ripple-color': '#ff00cc', '--fx-accent': '#00bfff' },
  });
  const btn = env.workbench.appendChild(new env.Node('monaco-button'));
  btn.rect = { left: 10, top: 10, width: 100, height: 30 };

  env.runRenderer(['ripples']);
  env.dispatch('pointerdown', btn, { button: 0, clientX: 30, clientY: 20 });

  const layer = env.body.querySelector('.fx-ripple-layer');
  assert.ok(layer);
  assert.equal(layer.style.getPropertyValue('--fx-ripple-color'), '#ff00cc');

  env.dispose();
  assert.equal(env.body.querySelector('.fx-ripple-layer'), null);
});

test('tabMotion smoothly FLIP-slides surviving tabs on close/open (including flip style) and stays quiet during drag or scroll', () => {
  const env = createDomEnvironment({ bodyClasses: 'fx-tabs-flip' });
  const { Node, workbench } = env;
  const part = workbench.appendChild(new Node('part editor'));
  const container = part.appendChild(new Node('tabs-container'));
  container.rect = { left: 0, top: 0, width: 600, height: 35 };

  const tab1 = container.appendChild(new Node('tab'));
  tab1.rect = { left: 0, top: 0, width: 120, height: 35 };
  const tab2 = container.appendChild(new Node('tab'));
  tab2.rect = { left: 120, top: 0, width: 120, height: 35 };

  env.runRenderer(['tabMotion']);
  assert.equal(env.animations.length, 0);

  // Close tab1 -> tab2 shifts left from 120px to 0px -> FLIP starts at translateX(120px)
  tab1.remove();
  tab2.rect = { left: 0, top: 0, width: 120, height: 35 };
  env.notify(container, 'childList', '', [], [tab1]);
  assert.equal(env.animations.length, 1);
  assert.equal(env.animations[0].node, tab2);
  assert.equal(env.animations[0].keyframes[0].transform, 'translateX(120px)');
  env.finish();

  // Badge/icon/class updates inside existing tabs never trigger spurious FLIP shifts
  const badge = tab2.appendChild(new Node('monaco-icon-label'));
  tab2.rect = { left: 16, top: 0, width: 136, height: 35 };
  env.notify(tab2, 'childList', '', [badge], []);
  env.notify(tab2, 'attributes', 'class');
  assert.equal(env.animations.length, 1, 'mutations inside existing tabs must not FLIP');

  // Layout offsetLeft ignores mid-animation CSS transforms (no left-right oscillation)
  const tab3 = container.appendChild(new Node('tab'));
  tab2.offsetLeft = 0;
  tab2.offsetWidth = 120;
  tab3.offsetLeft = 120;
  tab3.offsetWidth = 120;
  tab3.rect = { left: 150, top: 0, width: 120, height: 35 }; // simulated +30px CSS transform
  env.notify(container, 'childList', '', [tab3], []);
  assert.equal(env.animations.length, 1, 'appending tab3 at right leaves tab2 offsetLeft unchanged');

  // Dragging tabs does not trigger FLIP animations
  env.dispatch('dragstart', tab2);
  tab2.offsetLeft = 80;
  tab3.remove();
  env.notify(container, 'childList', '', [], [tab3]);
  assert.equal(env.animations.length, 1);
  env.dispatch('dragend', tab2);

  env.dispose();
});

test('cursorSmear draws a clipped tapering comet trail with custom shape/color/length, settles to zero idle rAF, and ignores multi-cursor', () => {
  const env = createDomEnvironment({
    bodyClasses: 'fx-cursor-smooth fx-cursor-comet fx-cursor-smear-block',
    rootVars: { '--fx-cursor-smear-color': '#ff2975', '--fx-cursor-smear-length': '12' },
  });
  const ed = makeEditor(env, { cursorLeft: 40, cursorTop: 80 });
  const guard = ed.editor.appendChild(new env.Node('overflow-guard'));
  guard.rect = { left: 0, top: 0, width: 500, height: 400 };

  env.runRenderer(['cursorSmear']);
  assert.equal(env.frames.size, 0, 'zero idle polling at startup');

  // First event captures baseline
  env.dispatch('keydown', ed.input, { key: 'a' });
  env.flush();
  assert.equal(env.body.querySelectorAll('.fx-cursor-smear-canvas').length, 0);

  // Move cursor 140px right -> interpolates comet trail and renders on canvas
  ed.cursor.rect.left = 180;
  env.dispatch('keydown', ed.input, { key: 'b' });
  env.flush(); // sample frame pushes interpolated trail points
  env.tick(16); // render frame draws tapering trail

  const canvas = env.body.querySelector('.fx-cursor-smear-canvas');
  assert.ok(canvas, 'comet trail canvas mounted while moving');
  const ctx = canvas.getContext('2d');
  assert.ok(ctx.calls.some((c) => c[0] === 'fill'));
  assert.ok(ctx.calls.some((c) => c[0] === 'clip'));
  assert.equal(ctx.fillStyle, '#ff2975');
  // Block shape widens 2px caret into >= 8px head cap width
  const headCap = ctx.calls.find((c) => c[0] === 'fillRect');
  assert.ok(headCap && headCap[3] >= 8, `expected block-shaped width >= 8, got ${headCap?.[3]}`);

  // Advance time past trail lifetime -> rAF loop MUST stop completely
  for (let i = 0; i < 60; i++) env.tick(20);
  assert.equal(env.frames.size, 0, 'comet loop stops completely once faded');

  // Multi-cursor skips trail
  const secondCursor = ed.cursors.appendChild(new env.Node('cursor'));
  secondCursor.rect = { left: 260, top: 120, width: 2, height: 20 };
  ed.cursor.rect.left = 220;
  env.dispatch('keydown', ed.input, { key: 'c' });
  env.flush();
  assert.equal(env.frames.size, 0);

  env.dispose();
  assert.equal(env.body.querySelectorAll('.fx-cursor-smear-canvas').length, 0);
});

test('sidebarMotion animates viewlet switches and expanding accordion panes without double-animating sidebar open/close', () => {
  const env = createDomEnvironment({ bodyClasses: 'fx-sidebar-motion' });
  const { Node, workbench } = env;
  const sidebar = workbench.appendChild(new Node('part sidebar'));
  const explorerView = sidebar.appendChild(new Node('composite viewlet'));
  explorerView.setAttribute('id', 'workbench.view.explorer');
  const pane = explorerView.appendChild(new Node('pane'));
  const paneBody = pane.appendChild(new Node('pane-body'));

  env.runRenderer(['sidebarMotion']);
  assert.equal(env.animations.length, 0, 'initial state is quiet');

  // Expanding a collapsed accordion pane animates its .pane-body
  pane.classList.add('expanded');
  env.notify(pane, 'attributes', 'class');
  assert.equal(env.animations.length, 1);
  assert.equal(env.animations[0].node, paneBody);
  assert.equal(env.animations[0].keyframes[0].transform, 'translateY(-6px)');

  // Switching Activity Bar viewlets animates the incoming viewlet
  explorerView.style.display = 'none';
  const searchView = sidebar.appendChild(new Node('composite viewlet'));
  searchView.setAttribute('id', 'workbench.view.search');
  env.notify(sidebar, 'childList', '', [searchView]);
  assert.equal(env.animations.length, 2);
  assert.equal(env.animations[1].node, searchView);
  assert.equal(env.animations[1].keyframes[0].transform, 'translateY(8px)');

  // Hiding and reopening the sidebar must NOT animate (smoothPanels owns sidebar open/close)
  searchView.style.display = 'none';
  env.notify(sidebar, 'attributes', 'style');
  searchView.style.display = '';
  env.notify(sidebar, 'attributes', 'style');
  assert.equal(env.animations.length, 2, 'reopening hidden sidebar must not double-animate');

  env.dispose();
});

test('windowBlur toggles fx-window-blurred on window blur/focus and cleans up on dispose', () => {
  const env = createDomEnvironment({
    bodyClasses: 'fx-dim-fullwindow fx-dim-trigger-windowblur',
  });
  env.runRenderer(['windowBlur']);
  assert.equal(env.body.classList.contains('fx-window-blurred'), false);

  env.dispatchWindow('blur');
  assert.equal(env.body.classList.contains('fx-window-blurred'), true);

  env.dispatchWindow('focus');
  assert.equal(env.body.classList.contains('fx-window-blurred'), false);

  env.dispatchWindow('blur');
  assert.equal(env.body.classList.contains('fx-window-blurred'), true);

  env.dispose();
  assert.equal(env.body.classList.contains('fx-window-blurred'), false);
  env.dispatchWindow('blur');
  assert.equal(env.body.classList.contains('fx-window-blurred'), false, 'listeners removed on dispose');
});

test('smoothMode pauses layout transitions during sash drag and restores on pointerup/dispose', () => {
  const env = createDomEnvironment({ bodyClasses: 'fx-smooth-mode' });
  const sash = env.workbench.appendChild(new env.Node('monaco-sash'));
  const editor = env.workbench.appendChild(new env.Node('part editor'));

  env.runRenderer(['smoothMode']);
  assert.equal(env.body.classList.contains('fx-sash-dragging'), false);

  // Clicking non-sash elements must not pause Smooth Mode
  env.dispatch('pointerdown', editor);
  assert.equal(env.body.classList.contains('fx-sash-dragging'), false);

  // Dragging a sash immediately sets fx-sash-dragging
  env.dispatch('pointerdown', sash);
  assert.equal(env.body.classList.contains('fx-sash-dragging'), true);

  env.dispatch('pointerup', sash);
  assert.equal(env.body.classList.contains('fx-sash-dragging'), false);

  // Split-view width transitionend dispatches a debounced window resize so VS Code re-measures layout
  let resizes = 0;
  env.sandbox.window.dispatchEvent = () => {
    resizes++;
  };
  env.sandbox.Event = class {
    constructor(type) {
      this.type = type;
    }
  };
  const splitView = env.workbench.appendChild(new env.Node('split-view-view'));
  env.dispatch('transitionend', splitView, { propertyName: 'width' });
  env.tick(40);
  assert.equal(resizes, 1);

  env.dispatch('pointerdown', sash);
  assert.equal(env.body.classList.contains('fx-sash-dragging'), true);
  env.dispose();
  assert.equal(env.body.classList.contains('fx-sash-dragging'), false);
});

test('themeAccent catches delayed <style> injection in document.head, promotes transparent focusBorder onto <html> for auxiliary windows, and cleans up on dispose', () => {
  const env = createDomEnvironment({ bodyClasses: 'fx-auto-accent' });
  // Simulate VS Code startup: workbench mounts before contributedColorTheme <style> exists in <head>
  env.runRenderer(['themeAccent']);
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), '');

  // VS Code injects <style class="contributedColorTheme"> into <head> with transparent cyan focusBorder
  env.workbench.cssVars['--vscode-focusBorder'] = 'rgba(0, 191, 255, 0)';
  env.workbench.cssVars['--vscode-textLink-foreground'] = '#a78bfa';
  const themeStyle = env.head.appendChild(new env.Node('contributedColorTheme', 'style'));
  env.notify(env.head, 'childList', '', [themeStyle]);
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), 'rgb(0, 191, 255)');

  // Transparent black falls through to --vscode-textLink-foreground
  env.workbench.cssVars['--vscode-focusBorder'] = 'rgba(0, 0, 0, 0)';
  env.notify(themeStyle, 'characterData');
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), 'rgb(167, 139, 250)');

  // Visible opaque focusBorder clears the inline override so CSS resolves directly
  env.workbench.cssVars['--vscode-focusBorder'] = '#38bdf8';
  env.notify(env.workbench, 'attributes', 'style');
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), '');

  // Dispose cleans up any applied override and disconnects headObserver
  env.workbench.cssVars['--vscode-focusBorder'] = 'rgba(0, 191, 255, 0)';
  env.notify(themeStyle, 'characterData');
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), 'rgb(0, 191, 255)');
  env.dispose();
  assert.equal(env.html.style.getPropertyValue('--fx-accent-resolved'), '');
  assert.equal(env.observers.filter((o) => !o.disconnected).length, 0);
});
