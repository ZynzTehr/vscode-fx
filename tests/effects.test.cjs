const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadManager(vscode) {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/installManager.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(source, { module, exports: module.exports, require: name => name === 'vscode' ? vscode : require(name) });
  return module.exports;
}

function installationFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-fx-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const css = path.join(root, 'fx.css');
  const js = path.join(root, 'fx.js');
  const html = path.join(root, 'out/vs/code/electron-browser/workbench/workbench.html');
  fs.mkdirSync(path.dirname(html), { recursive: true });
  fs.writeFileSync(css, '.new-effects {}');
  fs.writeFileSync(js, '/* new particles */');
  let imports = [`file://${css}`, `file://${js}`];
  const errors = [];
  const commands = [];
  const vscode = {
    env: { appRoot: root },
    workspace: { getConfiguration: () => ({ get: () => imports, update: async (_, value) => { imports = value; } }) },
    ConfigurationTarget: { Global: 1 },
    commands: { executeCommand: async command => { commands.push(command); } },
    window: { showErrorMessage: message => errors.push(message) },
  };
  const { InstallationManager, InstallMethod } = loadManager(vscode);
  return {
    css, js, html, vscode, errors, commands, InstallMethod, InstallationManager,
    manager: new InstallationManager(InstallMethod.CustomCSS),
    inject: () => fs.writeFileSync(html, `<head><style>${fs.readFileSync(css)}</style><script>${fs.readFileSync(js)}</script></head>`),
    setImports: value => { imports = value; },
  };
}

test('configured paths do not count as an installed update when injected content is stale', t => {
  const f = installationFixture(t);
  fs.writeFileSync(f.html, '<style>.old-effects {}</style><script>/* old particles */</script>');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
  f.inject();
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), true);
  fs.writeFileSync(f.js, '/* newer particles */');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
});

test('missing imports require repair even when old content remains injected', t => {
  const f = installationFixture(t);
  f.inject();
  f.setImports([]);
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
});

test('a helper command that silently fails must not report installation success', async t => {
  const f = installationFixture(t);
  fs.writeFileSync(f.html, '<head></head>');
  assert.equal(await f.manager.install(f.css, f.js, true), false);
  assert.equal(f.errors.length, 1);
  f.vscode.commands.executeCommand = async () => f.inject();
  assert.equal(await f.manager.install(f.css, f.js, true), true);
});

test('unrecognized layouts and APC remain supported without false verification claims', t => {
  const f = installationFixture(t);
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), undefined);
  const apc = new f.InstallationManager(f.InstallMethod.ApcCustomize);
  assert.equal(apc.areEffectsInstalled(f.css, f.js), undefined);
});

test('startup skips a current injection and offers reload only after a successful update', async () => {
  async function activateWith(installed, succeeds = true) {
    const events = { installs: 0, messages: [], commands: [] };
    const config = { get: key => ({ autoInstall: true, enabled: true })[key] };
    const vscode = {
      workspace: { getConfiguration: () => config, onDidChangeConfiguration: () => ({}) },
      window: {
        showInformationMessage: async message => { events.messages.push(message); return 'Reload'; },
        createStatusBarItem: () => ({ show() {} }),
      },
      StatusBarAlignment: { Right: 2 },
      commands: {
        registerCommand: () => ({}),
        executeCommand: async command => { events.commands.push(command); },
      },
    };
    class Manager {
      areEffectsInstalled() { return installed; }
      async install() { events.installs++; return succeeds; }
    }
    const module = { exports: {} };
    const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/extension.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const dependencies = {
      vscode,
      './cssGenerator': { generateCSS: () => ({ cssPath: 'fx.css', jsPath: 'fx.js' }) },
      './installManager': { InstallationManager: Manager, InstallMethod: { CustomCSS: 'Custom CSS and JS' } },
      './ratingNudge': { maybeShowRatingNudge() {} },
    };
    vm.runInNewContext(source, { module, exports: module.exports, require: name => dependencies[name] || require(name) });
    await module.exports.activate({
      subscriptions: [], globalState: { get: () => true },
      extension: { packageJSON: { version: 'test' } },
    });
    return events;
  }
  const current = await activateWith(true);
  assert.equal(current.installs, 0);
  assert.equal(current.messages.length, 0);
  const stale = await activateWith(false);
  assert.equal(stale.installs, 1);
  assert.equal(stale.messages.length, 1);
  assert.match(stale.messages[0], /Reload this window/);
  assert.deepEqual(stale.commands, ['workbench.action.reloadWindow']);
  const failed = await activateWith(false, false);
  assert.equal(failed.messages.length, 0);
  assert.equal(failed.commands.length, 0);
});

test('generated motion is included once by default, honors feature toggles and scales its duration', () => {
  const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/cssGenerator.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const defaults = require('../package.json').contributes.configuration.properties;
  function generate(overrides = {}) {
    const outputs = {};
    const module = { exports: {} };
    vm.runInNewContext(source, { module, exports: module.exports, require: name => name === 'vscode' ? {
      workspace: { getConfiguration: () => ({ get: key => key in overrides ? overrides[key] : defaults[`vscodeFX.${key}`]?.default }) },
    } : name === 'fs' ? { existsSync: () => true, readFileSync: fs.readFileSync, writeFileSync: (file, content) => { outputs[path.basename(file)] = content; } } : require(name) });
    module.exports.generateCSS({ extensionPath: path.join(__dirname, '..') });
    return outputs;
  }
  const full = generate({ animationSpeed: 'slow' });
  assert.equal(full['fx.js'].split('VS Code FX — terminal sessions, split panes').length - 1, 1);
  assert.ok(full['fx.js'].includes('"fx-terminal-motion"'));
  assert.ok(full['fx.js'].includes('"fx-workspace-motion"'));
  assert.match(full['fx.css'], /--fx-workbench-duration: 390ms/);
  assert.match(full['fx.css'], /--fx-editor-duration: 300ms/);
  assert.equal(full['fx.js'].split('VS Code FX — file opening and open-tab crossfades.').length - 1, 1);
  assert.ok(full['fx.js'].includes('"fx-editor-open-slide"'));
  assert.ok(full['fx.js'].includes('"fx-editor-crossfade"'));
  assert.ok(full['fx.js'].includes('"fx-editor-sweep"'));
  new vm.Script(full['fx.js']); // Catch concatenation/parsing errors in the actual generated payload.
  const disabled = generate({ 'terminal.motion': false, 'terminal.activity': false, 'workspaceMotion.enabled': false });
  assert.ok(!disabled['fx.js'].includes('__vscodeFXWorkbench'));
  assert.ok(!disabled['fx.css'].includes('.fx-motion-ghost'));
  const activity = generate({ 'terminal.motion': false, 'workspaceMotion.enabled': false });
  assert.ok(activity['fx.js'].includes('__vscodeFXTerminalActivity'));
  assert.ok(!activity['fx.js'].includes('__vscodeFXWorkbench'));
  assert.ok(activity['fx.css'].includes('.fx-terminal-activity-light'));
  assert.deepEqual(generate({ enabled: false }), { 'fx.css': '', 'fx.js': '' });
  const noEditors = generate({ 'editorTransitions.enabled': false });
  assert.ok(!noEditors['fx.js'].includes('__vscodeFXEditorTransitions'));
  assert.ok(!noEditors['fx.css'].includes('.fx-editor-transition-layer'));
  const editorOptions = generate({ 'editorTransitions.openStyle': 'zoom', 'editorTransitions.tabCrossfade': false, 'editorTransitions.accentSweep': false, 'editorTransitions.duration': 180 });
  assert.ok(editorOptions['fx.js'].includes('"fx-editor-open-zoom"'));
  assert.ok(!editorOptions['fx.js'].includes('"fx-editor-crossfade"'));
  assert.ok(!editorOptions['fx.js'].includes('"fx-editor-sweep"'));
  assert.match(editorOptions['fx.css'], /--fx-editor-duration: 180ms/);
});

class Element {
  constructor(classes = [], parent = null, rect = null) {
    Object.assign(this, { classes, parent, rect, style: {} });
  }
  closest(selector) {
    const classes = selector.split(',').map(s => s.trim().slice(1));
    for (let node = this; node; node = node.parent) {
      if (node.classes.some(c => classes.includes(c))) return node;
    }
    return null;
  }
  querySelector() { return this.cursor; }
  getBoundingClientRect() { return this.rect; }
  setAttribute() {}
  remove() {}
}

test('particles follow the typing editor and ignore terminal, search, and command inputs', () => {
  let onKey;
  const spawned = [];
  const editor = new Element(['monaco-editor']);
  editor.cursor = new Element([], null, { left: 100, top: 200, width: 2, height: 20 });
  const otherEditor = new Element(['monaco-editor']);
  otherEditor.cursor = new Element([], null, { left: 400, top: 500, width: 2, height: 20 });
  const reducedMotion = { matches: false };
  const sandbox = {
    window: {}, Element, AbortController,
    matchMedia: query => query.includes('reduced-motion') ? reducedMotion : { matches: false },
    document: {
      addEventListener: (_, handler) => { onKey = handler; },
      // Reproduce a visible but unfocused first editor cursor.
      querySelector: selector => selector === '.monaco-editor .cursor' ? editor.cursor : null,
      createElement: () => new Element(),
      body: { appendChild: p => spawned.push(p) },
    },
    requestAnimationFrame() {}, performance: { now: () => 0 },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/animations/particles.js'), 'utf8'), sandbox);
  function type(target, count, extra = {}) {
    spawned.length = 0;
    onKey({ key: 'a', target, ...extra });
    assert.equal(spawned.length, count);
  }
  type(new Element(['inputarea'], editor), 5);
  assert.equal(spawned[0].style.left, '101px');
  type(new Element(['native-edit-context'], otherEditor), 5);
  assert.equal(spawned[0].style.left, '401px');
  type(new Element(['xterm-helper-textarea'], new Element(['xterm'])), 0);
  type(new Element(['input'], editor), 0);
  type(new Element(['input']), 0);
  type(new Element(['inputarea'], editor), 0, { ctrlKey: true });
  type(new Element(['inputarea'], editor), 0, { key: 'ArrowLeft' });
  type(new Element(['inputarea'], editor), 5, { key: 'Backspace' });
  reducedMotion.matches = true;
  type(new Element(['inputarea'], editor), 0);
  sandbox.window.__vscodeFXParticles.dispose();
  assert.equal(sandbox.window.__vscodeFXParticles, undefined);
});
