const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT_DIR = path.join(__dirname, '..');

function loadTsModule(relativePath, overrides = {}) {
  const cache = new Map();
  function load(relPath) {
    const abs = path.resolve(ROOT_DIR, relPath);
    if (cache.has(abs)) return cache.get(abs).exports;
    const source = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;
    const mod = { exports: {} };
    cache.set(abs, mod);
    vm.runInNewContext(source, {
      module: mod,
      exports: mod.exports,
      process,
      console,
      require: (name) => {
        if (name in overrides) return overrides[name];
        if (name.startsWith('./') || name.startsWith('../')) {
          const target = path.resolve(path.dirname(abs), name);
          if (fs.existsSync(`${target}.ts`)) return load(`${target}.ts`);
        }
        return require(name);
      },
    });
    return mod.exports;
  }
  return load(relativePath);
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

  const errors = [];
  const commands = [];
  let imports = [];
  const vscode = {
    env: { appRoot: root },
    workspace: {
      getConfiguration: () => ({
        get: () => imports,
        update: async (_, value) => {
          imports = value;
        },
      }),
    },
    ConfigurationTarget: { Global: 1 },
    commands: {
      executeCommand: async (command) => {
        commands.push(command);
      },
    },
    window: { showErrorMessage: (message) => errors.push(message) },
  };
  const { InstallationManager, InstallMethod, toFileUri, isManagedImportUri } = loadTsModule(
    'src/installManager.ts',
    { vscode }
  );
  imports = [toFileUri(css), toFileUri(js)];

  return {
    root,
    css,
    js,
    html,
    vscode,
    errors,
    commands,
    InstallMethod,
    InstallationManager,
    toFileUri,
    isManagedImportUri,
    manager: new InstallationManager(InstallMethod.CustomCSS),
    builtInManager: new InstallationManager(InstallMethod.BuiltIn),
    inject: (target = html) =>
      fs.writeFileSync(
        target,
        `<html><head><style>${fs.readFileSync(css)}</style><script>${fs.readFileSync(js)}</script></head></html>`
      ),
    getImports: () => imports,
    setImports: (value) => {
      imports = value;
    },
  };
}

test('all package.json settings have application scope, unique order, and active references in src/', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const props = pkg.contributes.configuration.properties;
  const srcText = ['src/extension.ts', 'src/effects.ts', 'src/cssGenerator.ts', 'src/installManager.ts']
    .map((file) => fs.readFileSync(path.join(ROOT_DIR, file), 'utf8'))
    .join('\n');

  const seenOrders = new Set();
  for (const [key, schema] of Object.entries(props)) {
    assert.equal(schema.scope, 'application', `${key} must be application-scoped`);
    assert.ok(!seenOrders.has(schema.order), `${key} has duplicate order ${schema.order}`);
    seenOrders.add(schema.order);
    const shortKey = key.replace(/^vscodeFX\./, '');
    assert.ok(srcText.includes(shortKey), `${key} is declared in package.json but unused in src/`);
  }
});

test('toFileUri percent-encodes spaces and special characters across Unix and Windows paths', () => {
  const { toFileUri } = loadTsModule('src/installManager.ts', { vscode: {} });
  assert.equal(
    toFileUri('/Users/John Doe/.vscode/fx.css'),
    'file:///Users/John%20Doe/.vscode/fx.css'
  );
  assert.equal(
    toFileUri('C:\\Users\\John Doe\\AppData\\#1%\\fx.js'),
    'file:///C:/Users/John%20Doe/AppData/%231%25/fx.js'
  );
});

test('managed import filtering cleans legacy FX paths without deleting unrelated user files', async (t) => {
  const f = installationFixture(t);
  f.setImports([
    'file:///Users/me/themes/my-sfx.css',
    'file:///Users/me/scripts/prefix.js',
    'file:///Users/me/.vscode/extensions/vscodefx.vscode-fx-1.5.0/dist/fx.css',
    'file:///Users/me/.vscode/extensions/vscodefx.vscode-fx-1.5.0/dist/fx.js',
  ]);
  f.vscode.commands.executeCommand = async () => f.inject();
  assert.equal(await f.manager.install(f.css, f.js, true), true);
  assert.deepEqual(f.getImports(), [
    'file:///Users/me/themes/my-sfx.css',
    'file:///Users/me/scripts/prefix.js',
    f.toFileUri(f.css),
    f.toFileUri(f.js),
  ]);

  // Uninstalling while other non-FX imports remain re-runs installCustomCSS instead of disabling the helper
  f.commands.length = 0;
  f.vscode.commands.executeCommand = async (cmd) => {
    f.commands.push(cmd);
  };
  await f.manager.uninstall([f.css, f.js]);
  assert.deepEqual(f.getImports(), [
    'file:///Users/me/themes/my-sfx.css',
    'file:///Users/me/scripts/prefix.js',
  ]);
  assert.deepEqual(f.commands, ['extension.installCustomCSS']);

  // Only runs uninstallCustomCSS when no other imports remain
  f.commands.length = 0;
  f.setImports([f.toFileUri(f.css), f.toFileUri(f.js)]);
  await f.manager.uninstall([f.css, f.js]);
  assert.deepEqual(f.getImports(), []);
  assert.deepEqual(f.commands, ['extension.uninstallCustomCSS']);
});

test('built-in patcher preserves CSP, restores workbench.html byte-for-byte, discovers moved layouts, and cleans up when disabled', (t) => {
  const patcher = loadTsModule('src/workbenchPatcher.ts');
  for (const eol of ['\n', '\r\n']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-fx-builtin-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    // Simulate a future VS Code layout move outside the fast-path list
    const htmlPath = path.join(root, 'out/vs/code/electron-future/workbench/workbench.html');
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    const originalHtml = [
      '<!DOCTYPE html>',
      '<html>',
      '\t<head>',
      '\t\t<meta http-equiv="Content-Security-Policy" content="script-src \'self\'; style-src \'self\';"/>',
      '\t</head>',
      '\t<body></body>',
      '</html>',
    ].join(eol);
    fs.writeFileSync(htmlPath, originalHtml, 'utf8');

    const cssPath = path.join(root, 'fx.css');
    const jsPath = path.join(root, 'fx.js');
    fs.writeFileSync(cssPath, ':root { --fx-accent: #ff00aa; }', 'utf8');
    fs.writeFileSync(jsPath, 'window.__fxTest = 1;', 'utf8');

    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), false);
    const res = patcher.installBuiltInPatch(root, cssPath, jsPath);
    assert.equal(res.ok, true);
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), true);

    const patched = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(patched.includes('Content-Security-Policy'), 'CSP must remain intact');
    assert.ok(patched.includes('./vscode-fx.css?v='));
    assert.ok(patched.includes('./vscode-fx.js?v='));

    // Updating settings invalidates hash until re-patched
    fs.writeFileSync(cssPath, ':root { --fx-accent: #00ff88; }', 'utf8');
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), false);
    assert.equal(patcher.installBuiltInPatch(root, cssPath, jsPath).ok, true);
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), true);

    // Simulated VS Code update wiping workbench.html is detected immediately
    fs.writeFileSync(htmlPath, originalHtml, 'utf8');
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), false);
    assert.equal(patcher.installBuiltInPatch(root, cssPath, jsPath).ok, true);

    // Master toggle off cleanly strips the patch and restores byte-for-byte original
    fs.writeFileSync(cssPath, '', 'utf8');
    fs.writeFileSync(jsPath, '', 'utf8');
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), false);
    assert.equal(patcher.installBuiltInPatch(root, cssPath, jsPath).ok, true);
    assert.equal(fs.readFileSync(htmlPath, 'utf8'), originalHtml);
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), true);
  }
});

test('Built-in InstallationManager installs, verifies, uninstalls without helpers, and offers permission recovery on failure', async (t) => {
  const f = installationFixture(t);
  const originalHtml = '<html><head><meta http-equiv="Content-Security-Policy" content="script-src \'self\'; style-src \'self\';"></head><body></body></html>';
  fs.writeFileSync(f.html, originalHtml, 'utf8');

  assert.equal(f.builtInManager.areEffectsInstalled(f.css, f.js), false);
  assert.equal(await f.builtInManager.install(f.css, f.js), true);
  assert.equal(f.builtInManager.areEffectsInstalled(f.css, f.js), true);
  assert.equal(f.commands.length, 0, 'Built-in mode must not invoke any third-party helper command');

  await f.builtInManager.uninstall();
  assert.equal(fs.readFileSync(f.html, 'utf8'), originalHtml);

  // Missing workbench.html reports error and offers Custom CSS fallback
  fs.unlinkSync(f.html);
  assert.equal(await f.builtInManager.install(f.css, f.js), false);
  assert.equal(f.errors.length, 1);
});

test('configured paths do not count as an installed update when injected content is stale', (t) => {
  const f = installationFixture(t);
  fs.writeFileSync(f.html, '<html><head><style>.old-effects {}</style><script>/* old particles */</script></head></html>');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
  f.inject();
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), true);
  fs.writeFileSync(f.js, '/* newer particles */');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
});

test('areEffectsInstalled checks all candidate workbench HTML files rather than stopping at the first unpatched one', (t) => {
  const f = installationFixture(t);
  const esmHtml = path.join(path.dirname(f.html), 'workbench.esm.html');
  fs.writeFileSync(esmHtml, '<html><head></head><body>unused esm stub</body></html>');
  f.inject(f.html);
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), true);
});

test('missing imports require repair even when old content remains injected', (t) => {
  const f = installationFixture(t);
  f.inject();
  f.setImports([]);
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
});

test('a helper command that silently fails must not report installation success', async (t) => {
  const f = installationFixture(t);
  fs.writeFileSync(f.html, '<html><head></head></html>');
  assert.equal(await f.manager.install(f.css, f.js, true), false);
  assert.equal(f.errors.length, 1);
  f.vscode.commands.executeCommand = async () => f.inject();
  assert.equal(await f.manager.install(f.css, f.js, true), true);
});

test('unrecognized layouts and APC remain supported without false verification claims', (t) => {
  const f = installationFixture(t);
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), undefined);
  const apc = new f.InstallationManager(f.InstallMethod.ApcCustomize);
  assert.equal(apc.areEffectsInstalled(f.css, f.js), undefined);
});

test('extension activation skips current injections, avoids APC startup reinstall loop, prevents double-install, updates status bar, and skips reload prompt on failure', async () => {
  async function boot(opts = {}) {
    const installed = 'installed' in opts ? opts.installed : true;
    const {
      hasConfiguredImports = true,
      succeeds = true,
      initialHash = undefined,
      hash = 'hash-v1',
      enabled = true,
    } = opts;
    const events = { installs: 0, messages: [], errors: [], commands: [] };
    const state = new Map([['vscodeFX.firstTime', true]]);
    if (initialHash !== undefined) state.set('vscodeFX.lastInstalledHash', initialHash);

    const settings = { autoInstall: true, enabled };
    const configListeners = [];
    const registeredCommands = new Map();
    const statusBar = { text: '', tooltip: '', command: '', show() {} };

    const vscode = {
      ConfigurationTarget: { Global: 1 },
      StatusBarAlignment: { Right: 2 },
      workspace: {
        getConfiguration: () => ({
          get: (key) => settings[key],
          update: async (key, value) => {
            settings[key] = value;
            for (const fn of configListeners) {
              fn({ affectsConfiguration: (section) => section === 'vscodeFX' || section === `vscodeFX.${key}` });
            }
          },
        }),
        onDidChangeConfiguration: (fn) => {
          configListeners.push(fn);
          return { dispose() {} };
        },
      },
      window: {
        showInformationMessage: async (message) => {
          events.messages.push(message);
          return 'Reload';
        },
        showErrorMessage: (message) => events.errors.push(message),
        createStatusBarItem: () => statusBar,
      },
      commands: {
        registerCommand: (id, handler) => {
          registeredCommands.set(id, handler);
          return { dispose() {} };
        },
        executeCommand: async (command) => {
          events.commands.push(command);
        },
      },
    };

    class Manager {
      areEffectsInstalled() {
        return installed;
      }
      hasConfiguredImports() {
        return hasConfiguredImports;
      }
      async install() {
        events.installs++;
        return succeeds;
      }
    }

    const nudgeCalls = [];
    const ext = loadTsModule('src/extension.ts', {
      vscode,
      './cssGenerator': {
        generateCSS: () => ({ cssPath: '/tmp/fx.css', jsPath: '/tmp/fx.js', hash }),
        getOutputDir: () => '/tmp',
      },
      './installManager': {
        InstallationManager: Object.assign(Manager, {
          detectDefaultMethod: () => 'Built-in',
        }),
        InstallMethod: {
          BuiltIn: 'Built-in',
          CustomCSS: 'Custom CSS and JS',
          ApcCustomize: 'Apc Customize UI++',
        },
      },
      './ratingNudge': {
        maybeShowRatingNudge(_ctx, active) {
          nudgeCalls.push(active);
        },
      },
    });

    await ext.activate({
      subscriptions: [],
      globalState: {
        get: (k) => state.get(k),
        update: async (k, v) => state.set(k, v),
      },
      extension: { packageJSON: { version: 'test' } },
    });

    return { events, state, statusBar, registeredCommands, configListeners, settings, nudgeCalls };
  }

  // 1. Current injection is skipped and marks effectsActive=true for ratingNudge
  const current = await boot({ installed: true });
  assert.equal(current.events.installs, 0);
  assert.equal(current.events.messages.length, 0);
  assert.deepEqual(current.nudgeCalls, [true]);

  // 2. Stale injection installs once, includes one-time corrupt banner tip, and passes effectsActive=false to ratingNudge
  const stale = await boot({ installed: false });
  assert.equal(stale.events.installs, 1);
  assert.equal(stale.events.messages.length, 1);
  assert.match(stale.events.messages[0], /Reload this window/);
  assert.match(stale.events.messages[0], /corrupt installation/);
  assert.deepEqual(stale.events.commands, ['workbench.action.reloadWindow']);
  assert.deepEqual(stale.nudgeCalls, [false]);

  // 3. Failed install does NOT prompt reload
  const failed = await boot({ installed: false, succeeds: false });
  assert.equal(failed.events.messages.length, 0);
  assert.equal(failed.events.commands.length, 0);

  // 4. APC / unrecognized layout (`installed === undefined`) skips reinstall once hash + imports match
  const apcSteady = await boot({
    installed: undefined,
    hasConfiguredImports: true,
    initialHash: 'hash-v1',
    hash: 'hash-v1',
  });
  assert.equal(apcSteady.events.installs, 0);

  const apcUpdated = await boot({
    installed: undefined,
    hasConfiguredImports: true,
    initialHash: 'hash-old',
    hash: 'hash-v2',
  });
  assert.equal(apcUpdated.events.installs, 1);
  assert.equal(apcUpdated.state.get('vscodeFX.lastInstalledHash'), 'hash-v2');

  // 5. Running disable command installs ONCE (not twice!) and updates status bar immediately
  await current.registeredCommands.get('vscodeFX.disable')();
  assert.equal(current.events.installs, 1);
  assert.equal(current.events.messages.length, 1);
  assert.equal(current.statusBar.command, 'vscodeFX.enable');
  assert.match(current.statusBar.text, /circle-slash/);

  // 6. Failed install on command does not prompt reload
  const cmdFail = await boot({ installed: true, succeeds: false });
  await cmdFail.registeredCommands.get('vscodeFX.disable')();
  assert.equal(cmdFail.events.installs, 1);
  assert.equal(cmdFail.events.messages.length, 0);
});

test('cssGenerator wires all settings, validates colors & customCSS, writes to globalStorageUri, and emits valid JS without </script', (t) => {
  const defaults = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'))
    .contributes.configuration.properties;

  function generate(overrides = {}) {
    const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-fx-storage-'));
    t.after(() => fs.rmSync(storageDir, { recursive: true, force: true }));
    const mod = loadTsModule('src/cssGenerator.ts', {
      vscode: {
        workspace: {
          getConfiguration: () => ({
            get: (key) => (key in overrides ? overrides[key] : defaults[`vscodeFX.${key}`]?.default),
          }),
        },
      },
    });
    const out = mod.generateCSS({
      extensionPath: ROOT_DIR,
      globalStorageUri: { fsPath: storageDir },
    });
    assert.equal(path.dirname(out.cssPath), storageDir);
    return {
      ...out,
      css: fs.readFileSync(out.cssPath, 'utf8'),
      js: fs.readFileSync(out.jsPath, 'utf8'),
    };
  }

  // Defaults + slow speed
  const full = generate({ animationSpeed: 'slow' });
  assert.match(full.css, /^:root, \.monaco-workbench \{/);
  assert.match(full.css, /--fx-workbench-duration: 390ms/);
  assert.match(full.css, /--fx-editor-duration: 300ms/);
  assert.match(full.css, /--fx-speed: 210ms/);
  assert.ok(!/<\/script/i.test(full.js), 'fx.js must never contain a raw </script tag');
  new vm.Script(full.js);
  assert.ok(full.js.includes('"workbenchMotion"'));
  assert.ok(full.js.includes('"editorTransitions"'));
  assert.ok(full.js.includes('"tabMotion"'));
  assert.ok(full.js.includes('"sidebarMotion"'));
  assert.ok(full.js.includes('"smoothMode"'));
  assert.ok(full.js.includes('"themeAccent"'));
  assert.ok(full.js.includes('"terminalTextMotion"'));
  assert.ok(full.js.includes('"editorLineMotion"'));
  assert.ok(full.js.includes('"bracketGuideMotion"'));
  assert.ok(full.css.includes('.core-guide.bracket-indent-guide.indent-active'));
  assert.ok(full.css.includes('oklch(from var(--fx-guide-start)'));
  assert.ok(!full.css.includes('.bracket-indent-guide.active {'), 'must use Monaco .indent-active class');
  assert.ok(full.js.includes('"fx-editor-line-scroll-scale"'));
  assert.ok(full.js.includes('"fx-editor-sticky-motion"'));
  assert.ok(full.js.includes('"fx-editor-paste-reveal"'));
  assert.ok(full.js.includes('"cursorSmear"'), 'default cursor.trail mounts the glowing comet trail alongside smooth cursor');
  assert.ok(!full.js.includes('"windowBlur"'), 'windowBlur only mounts when focusDimming trigger uses it');
  assert.ok(full.js.includes('"fx-cursor-smooth"'));
  assert.ok(full.js.includes('"fx-cursor-comet"'));
  assert.ok(full.js.includes('"fx-auto-accent"'));
  assert.ok(full.js.includes('"fx-smooth-mode"'));
  assert.ok(full.js.includes('"fx-list-scroll-scale"'));
  assert.ok(!full.js.includes('"fx-list-scroll-no-explorer"'), 'Explorer included in listScrolling by default');
  assert.ok(full.js.includes('"fx-active-list-scale"'));
  assert.ok(full.js.includes('"fx-popups"'));
  assert.ok(full.js.includes('"fx-sidebar-motion"'));
  assert.ok(full.js.includes('"fx-terminal-panel-glow"'));
  assert.ok(full.js.includes('"fx-terminal-text-motion"'));
  assert.ok(full.js.includes('"fx-terminal-text-glow"'));
  assert.ok(full.js.includes('"fx-terminal-cursor-trail"'));
  assert.match(full.css, /--fx-smooth-mode-duration: 300ms;/);
  assert.ok(full.css.includes('.fx-popups .monaco-editor .suggest-widget'));
  assert.ok(!full.css.includes('.suggest-widget .monaco-list-row.focused'), 'popups must not duplicate uiPolish row focus');
  assert.ok(full.css.includes('.fx-list-scroll-scale'));
  assert.ok(full.css.includes('.fx-active-list-scale'));
  assert.ok(full.css.includes('.fx-smooth-mode:not(.fx-sash-dragging)'));
  assert.ok(full.css.includes('.fx-cursor-smooth .monaco-editor .cursor {\n    transition: all '));
  assert.ok(full.css.includes('.fx-ui-polish.fx-pane-border-focus .monaco-workbench.floating-panels :is(.part.panel, .part.editor:not(.modal-editor-part)):focus-within'));
  assert.ok(full.css.includes('.fx-ui-polish.fx-pane-border-always .monaco-workbench:not(.floating-panels):not(.hc-black):not(.hc-light) :is(.part.panel, .part.editor .editor-group-container)'));
  assert.ok(full.css.includes('.fx-terminal-panel-glow:not(.fx-pane-border-ambient) .monaco-workbench:not(.floating-panels):not(.hc-black):not(.hc-light) .part.panel:has(.terminal-wrapper):focus-within'));
  assert.ok(full.js.includes('"fx-pane-border-focus"'));
  assert.ok(full.css.includes('--modern-ui-connected-tab-border: transparent !important;'));
  assert.ok(full.css.includes('inset 0 0 0 1px var(--fx-accent), 0 3px 12px var(--fx-glow)'));
  assert.ok(full.css.includes('.notification-list-item-buttons-container'));
  assert.ok(full.css.includes('.tab:not(.active):not(.selected):hover > .tab-fill'));
  assert.ok(full.css.includes('.process-explorer .monaco-list-row:is(:hover, .focused)'));
  assert.ok(full.css.includes('.composite-bar-container {\n    min-width: 0;\n    overflow: hidden;'));
  assert.ok(full.css.includes('.fx-terminal-line-reveal'));
  assert.ok(full.css.includes('.fx-terminal-text-glow .monaco-workbench:not(.hc-black):not(.hc-light) .xterm-rows span'));

  // Disabling cursor.trail keeps smooth cursor without mounting cursorSmear
  const noTrail = generate({ 'cursor.trail': false });
  const noTrailCfg = JSON.parse(noTrail.js.match(/const cfg = (\{[^\n]+\});/)[1]);
  assert.ok(noTrailCfg.classes.includes('fx-cursor-smooth'));
  assert.ok(!noTrailCfg.classes.includes('fx-cursor-comet'));
  assert.ok(!noTrailCfg.modules.includes('cursorSmear'));

  // Opt-in cursor smear options, 3D tab flip, Explorer list-scroll opt-out, and OS window-blur focus dimming
  const customized = generate({
    'cursor.style': 'smear',
    'cursor.smearShape': 'block',
    'cursor.smearColor': '#ff00aa',
    'cursor.smearTrailLength': 14,
    'tabs.style': 'flip',
    'listScrolling.includeExplorer': false,
    'uiPolish.accentColor': '#a78bfa',
    'focusDimming.enabled': true,
    'focusDimming.mode': 'Everything But Editor',
    'focusDimming.trigger': 'windowBlur',
  });
  assert.ok(customized.js.includes('"cursorSmear"'));
  assert.ok(customized.js.includes('"fx-cursor-smear-block"'));
  assert.ok(customized.js.includes('"fx-tabs-flip"'));
  assert.ok(customized.js.includes('"fx-list-scroll-no-explorer"'));
  const customCfg = JSON.parse(customized.js.match(/const cfg = (\{[^\n]+\});/)[1]);
  assert.ok(!customCfg.modules.includes('themeAccent'), 'explicit accent color skips auto themeAccent');
  assert.ok(!customCfg.classes.includes('fx-auto-accent'), 'explicit accent color skips fx-auto-accent class');
  assert.ok(customized.js.includes('"windowBlur"'));
  assert.ok(customized.js.includes('"fx-dim-everythingbuteditor"'));
  assert.ok(customized.js.includes('"fx-dim-trigger-windowblur"'));
  assert.ok(!customized.js.includes('"fx-dim-panel-active"'), 'windowBlur alone does not suppress pane terminal dimming');
  assert.match(customized.css, /--fx-cursor-smear-color: #ff00aa;/);
  assert.match(customized.css, /--fx-cursor-smear-length: 14;/);
  assert.ok(customized.css.includes('fx-tab-flip-in'));

  // Pane-triggered panel focus dimming emits fx-dim-panel-active to prevent terminal double-dimming
  const paneDim = generate({
    'focusDimming.enabled': true,
    'focusDimming.mode': 'Full Window',
    'focusDimming.trigger': 'pane',
  });
  assert.ok(paneDim.js.includes('"fx-dim-panel-active"'));
  assert.ok(!paneDim.js.includes('"windowBlur"'));

  // Previously dead / broken settings now wired properly:
  const wired = generate({
    'glow.color': '#ff00aa',
    'ripples.color': '#00ff88',
    'durations.uiPolish': 250,
    'focusDimming.enabled': true,
    'focusDimming.amount': 0,
    'terminal.panelGlow': false,
  });
  assert.match(wired.css, /--fx-glow-color: #ff00aa;/);
  assert.match(wired.css, /--fx-glow-inner: color-mix\(in srgb, var\(--fx-glow-color\) 40%, transparent\);/);
  assert.match(wired.css, /--fx-ripple-color: #00ff88;/);
  assert.match(wired.css, /--fx-speed: 250ms;/);
  assert.match(wired.css, /--fx-dim-amount: 1;/);
  assert.ok(!wired.js.includes('"fx-terminal-panel-glow"'));

  // Malicious color / customCSS injection is neutralized
  const injected = generate({
    'uiPolish.accentColor': 'red;}</style><script>alert(1)</script>',
    customCSS: '.ok { color: red; }</style><script>alert(1)</script>',
  });
  assert.ok(!injected.css.includes('alert(1)</script>') || !/<\/\s*style/i.test(injected.css));
  assert.ok(!/<\/\s*style/i.test(injected.css), 'closing </style> tag must be neutralized');
  assert.match(injected.css, /--fx-accent: var\(--fx-accent-resolved, var\(--vscode-focusBorder, #00bfff\)\);/);

  // Feature toggles
  const disabled = generate({
    'terminal.motion': false,
    'terminal.activity': false,
    'workspaceMotion.enabled': false,
  });
  assert.ok(!disabled.js.includes('"workbenchMotion"'));
  assert.ok(!disabled.css.includes('.fx-motion-ghost'));

  const activityOnly = generate({
    'terminal.motion': false,
    'workspaceMotion.enabled': false,
  });
  assert.ok(activityOnly.js.includes('"terminalActivity"'));
  assert.ok(!activityOnly.js.includes('"workbenchMotion"'));
  assert.ok(activityOnly.css.includes('.fx-terminal-activity-light'));

  // Active-line glow can be disabled independently of syntax token glow, and Output panel lines inherit listScrolling
  const syntaxOnlyGlow = generate({ 'glow.activeLine': false });
  assert.ok(!syntaxOnlyGlow.js.includes('"fx-active-line-glow"'));
  assert.ok(syntaxOnlyGlow.js.includes('"fx-syntax-glow"'));
  assert.ok(syntaxOnlyGlow.css.includes('.pane-body.output-view .monaco-editor .view-lines > .view-line'));

  // Editor line motion toggles work independently and omit the module when all sub-features are off
  const noEditorLines = generate({
    'editorLineMotion.scrollStyle': 'none',
    'editorLineMotion.stickyScroll': false,
    'editorLineMotion.pasteReveal': false,
  });
  const noEditorLinesCfg = JSON.parse(noEditorLines.js.match(/const cfg = (\{.*?\});/)[1]);
  assert.ok(!noEditorLinesCfg.modules.includes('editorLineMotion'));
  assert.ok(!noEditorLinesCfg.classes.some((c) => c.startsWith('fx-editor-line-scroll-')));
  assert.ok(!noEditorLinesCfg.classes.includes('fx-editor-sticky-motion'));
  assert.ok(!noEditorLinesCfg.classes.includes('fx-editor-paste-reveal'));

  const masterOff = generate({ enabled: false });
  assert.equal(masterOff.css, '');
  assert.equal(masterOff.js, '');

  // Gradient text is opt-in by default
  const gradDefault = generate({});
  assert.ok(!gradDefault.css.includes('--fx-gradient-highlight'));
  assert.ok(!gradDefault.js.includes('"fx-gradient-text-editor"'));

  // Gradient text enabled: emits classes, variables, and safety guards
  const gradOn = generate({
    'gradientText.enabled': true,
    'gradientText.endColor': '#e08aff',
    'glow.intensity': 'intense',
  });
  const gradCfg = JSON.parse(gradOn.js.match(/const cfg = (\{.*?\});/)[1]);
  assert.ok(gradCfg.classes.includes('fx-gradient-text-editor'));
  assert.ok(gradCfg.classes.includes('fx-gradient-text-workbench'));
  assert.ok(gradCfg.classes.includes('fx-gradient-text-terminal'));
  assert.ok(gradCfg.classes.includes('fx-gradient-text-glow'));
  assert.match(gradOn.css, /--fx-gradient-end: #e08aff;/);
  assert.match(gradOn.css, /--fx-gradient-glow-radius: 3\.5px;/);
  assert.match(gradOn.css, /--fx-gradient-glow-alpha: 70%;/);
  assert.ok(gradOn.css.includes('.settings-editor .setting-item-markdown code'));
  assert.ok(gradOn.css.includes('.monaco-workbench.vs:not(.hc-black):not(.hc-light)'));
  assert.ok(gradOn.css.includes('@media (forced-colors: none)'));

  // Gradient text individual toggles & injection sanitization
  const gradEditorFlat = generate({
    'gradientText.enabled': true,
    'gradientText.workbench': false,
    'gradientText.terminal': false,
    'gradientText.glow': false,
    'gradientText.endColor': 'red;}</style><script>alert(1)</script>',
  });
  const gradFlatCfg = JSON.parse(gradEditorFlat.js.match(/const cfg = (\{.*?\});/)[1]);
  assert.ok(gradFlatCfg.classes.includes('fx-gradient-text-editor'));
  assert.ok(!gradFlatCfg.classes.includes('fx-gradient-text-workbench'));
  assert.ok(!gradFlatCfg.classes.includes('fx-gradient-text-terminal'));
  assert.ok(!gradFlatCfg.classes.includes('fx-gradient-text-glow'));
  assert.ok(!gradEditorFlat.css.includes('--fx-gradient-end:'));

  // Disabling all three targets omits gradientText.css and glow class cleanly
  const gradNoTargets = generate({
    'gradientText.enabled': true,
    'gradientText.editor': false,
    'gradientText.workbench': false,
    'gradientText.terminal': false,
  });
  const gradNoTargetsCfg = JSON.parse(gradNoTargets.js.match(/const cfg = (\{.*?\});/)[1]);
  assert.ok(!gradNoTargets.css.includes('--fx-gradient-highlight'));
  assert.ok(!gradNoTargetsCfg.classes.includes('fx-gradient-text-glow'));

  // Pane border modes (focus, ambient, always), tabGlow, tabShimmer, and tabLinePosition emit distinct body classes
  const paneAmbient = generate({ 'uiPolish.paneBorder': 'ambient', 'uiPolish.tabLinePosition': 'bottom' });
  const paneAlways = generate({ 'uiPolish.paneBorder': 'always', 'uiPolish.tabGlow': false, 'uiPolish.tabShimmer': false, 'uiPolish.tabLinePosition': 'none' });
  assert.ok(full.js.includes('"fx-tab-glow"'));
  assert.ok(full.js.includes('"fx-tab-shimmer"'));
  assert.ok(full.js.includes('"fx-tab-line-top"'));
  assert.ok(full.css.includes('.fx-ui-polish.fx-tab-line-bottom .monaco-workbench .part.editor .tabs-container .tab::after'));
  assert.ok(full.css.includes('@keyframes fx-tab-shimmer'));
  assert.ok(full.css.includes('.fx-ui-polish.fx-tab-shimmer .monaco-workbench:not(.hc-black):not(.hc-light) .part.editor .tabs-container .tab:hover::before'));
  assert.ok(paneAmbient.js.includes('"fx-pane-border-ambient"'));
  assert.ok(paneAmbient.js.includes('"fx-tab-line-bottom"'));
  assert.ok(!paneAmbient.js.includes('"fx-pane-border-focus"'));
  assert.ok(paneAlways.js.includes('"fx-pane-border-always"'));
  assert.ok(paneAlways.js.includes('"fx-tab-line-none"'));
  assert.ok(!paneAlways.js.includes('"fx-pane-border-focus"'));
  assert.ok(!paneAlways.js.includes('"fx-tab-glow"'));
  assert.ok(!paneAlways.js.includes('"fx-tab-shimmer"'));
});

test('gradientText.css never applies background-clip: text to display: flex workbench labels', () => {
  const css = fs.readFileSync(path.join(ROOT_DIR, 'src/animations/gradientText.css'), 'utf8');
  const blocks = css.split('}');
  for (const block of blocks) {
    if (!/background-clip:\s*text/i.test(block)) continue;
    const selector = block.split('{')[0] || '';
    assert.ok(!selector.includes('.action-label'), `flex .action-label must not use background-clip: text: ${selector}`);
    assert.ok(!selector.includes('.statusbar-item-label'), `flex .statusbar-item-label must not use background-clip: text: ${selector}`);
    assert.ok(!selector.includes('.search-label'), `flex .search-label must not use background-clip: text: ${selector}`);
  }
});

test('extract-release-notes validates tags against package.json and extracts CHANGELOG sections', () => {
  const { extractReleaseNotes, resolveReleaseVersion } = require(path.join(
    ROOT_DIR,
    'scripts/extract-release-notes.cjs'
  ));

  const pkgPath = path.join(ROOT_DIR, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const changelog = fs.readFileSync(path.join(ROOT_DIR, 'CHANGELOG.md'), 'utf8');

  assert.equal(resolveReleaseVersion(pkgPath, '', `v${pkg.version}`), pkg.version);
  assert.equal(resolveReleaseVersion(pkgPath, '', `refs/tags/v${pkg.version}`), pkg.version);
  assert.throws(() => resolveReleaseVersion(pkgPath, '', 'v0.0.1'), /does not match/);

  const notes = extractReleaseNotes(changelog, pkg.version);
  assert.ok(notes.trim().length > 20, 'current package.json version must have non-empty CHANGELOG notes');
  assert.ok(!notes.includes('## 1.9.0'), 'extracted notes must stop before the next heading');

  assert.throws(() => extractReleaseNotes(changelog, '99.99.99'), /does not contain/);
  assert.throws(() => extractReleaseNotes('## 2.0.0 - 2026-12-13\n\n## 1.0.0\n- x\n', '2.0.0'), /empty/);
});

test('release.yml uses SHA-pinned actions, least-privilege permissions, and Open VSX Trusted Publishing', () => {
  const workflow = fs.readFileSync(path.join(ROOT_DIR, '.github/workflows/release.yml'), 'utf8');
  const usesLines = workflow.match(/^\s*uses:\s*.+$/gm) || [];
  assert.ok(usesLines.length >= 4, 'expected pinned GitHub Actions in release.yml');
  for (const line of usesLines) {
    assert.match(line, /@[0-9a-f]{40}\b/, `action must be pinned to a full 40-char commit SHA: ${line}`);
  }
  assert.match(workflow, /--trusted-publishing/);
  assert.match(workflow, /--skip-duplicate/);
  assert.match(workflow, /id-token:\s*write/);
  assert.match(workflow, /environment:\s*release/);
});

test('ratingNudge ignores inactive sessions, respects 3-day/3-session thresholds, Remind Me Later reset, and permanent dismissal', async () => {
  const state = new Map();
  let nextChoice = 'Remind Me Later';
  const openedUrls = [];
  let shown = 0;

  const vscode = {
    Uri: { parse: (u) => u },
    env: { openExternal: async (u) => openedUrls.push(u) },
    window: {
      showInformationMessage: async () => {
        shown++;
        return nextChoice;
      },
    },
  };
  const { maybeShowRatingNudge } = loadTsModule('src/ratingNudge.ts', { vscode });
  const ctx = {
    globalState: {
      get: (k) => state.get(k),
      update: async (k, v) => state.set(k, v),
    },
  };

  // Inactive sessions must NEVER count or prompt
  for (let i = 0; i < 5; i++) await maybeShowRatingNudge(ctx, false);
  assert.equal(shown, 0);
  assert.equal(state.get('vscodeFX.activationCount'), undefined);

  // First active session sets installDate, count=1 -> below threshold
  await maybeShowRatingNudge(ctx, true);
  assert.equal(shown, 0);

  // Backdate installDate by 4 days and trigger 2 more active sessions -> triggers on 3rd
  state.set('vscodeFX.installDate', Date.now() - 4 * 86400 * 1000);
  for (let i = 0; i < 2; i++) await maybeShowRatingNudge(ctx, true);
  assert.equal(shown, 1);
  assert.equal(state.get('vscodeFX.activationCount'), 0, 'Remind Me Later resets activation count');

  // Another 3 active sessions with Rate It opens external URL and permanently dismisses
  nextChoice = 'Rate It';
  for (let i = 0; i < 3; i++) await maybeShowRatingNudge(ctx, true);
  assert.equal(shown, 2);
  assert.equal(openedUrls.length, 1);
  assert.equal(state.get('vscodeFX.nudgeDismissed'), true);

  // Never shows again once dismissed
  for (let i = 0; i < 4; i++) await maybeShowRatingNudge(ctx, true);
  assert.equal(shown, 2);
});
