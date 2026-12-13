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
    inject: (target = html) =>
      fs.writeFileSync(
        target,
        `<head><style>${fs.readFileSync(css)}</style><script>${fs.readFileSync(js)}</script></head>`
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
});

test('configured paths do not count as an installed update when injected content is stale', (t) => {
  const f = installationFixture(t);
  fs.writeFileSync(f.html, '<style>.old-effects {}</style><script>/* old particles */</script>');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
  f.inject();
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), true);
  fs.writeFileSync(f.js, '/* newer particles */');
  assert.equal(f.manager.areEffectsInstalled(f.css, f.js), false);
});

test('areEffectsInstalled checks all candidate workbench HTML files rather than stopping at the first unpatched one', (t) => {
  const f = installationFixture(t);
  const esmHtml = path.join(path.dirname(f.html), 'workbench.esm.html');
  fs.writeFileSync(esmHtml, '<html><body>unused esm stub</body></html>');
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
  fs.writeFileSync(f.html, '<head></head>');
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

    const ext = loadTsModule('src/extension.ts', {
      vscode,
      './cssGenerator': {
        generateCSS: () => ({ cssPath: '/tmp/fx.css', jsPath: '/tmp/fx.js', hash }),
        getOutputDir: () => '/tmp',
      },
      './installManager': {
        InstallationManager: Manager,
        InstallMethod: { CustomCSS: 'Custom CSS and JS', ApcCustomize: 'Apc Customize UI++' },
      },
      './ratingNudge': { maybeShowRatingNudge() {} },
    });

    await ext.activate({
      subscriptions: [],
      globalState: {
        get: (k) => state.get(k),
        update: async (k, v) => state.set(k, v),
      },
      extension: { packageJSON: { version: 'test' } },
    });

    return { events, state, statusBar, registeredCommands, configListeners, settings };
  }

  // 1. Current injection is skipped
  const current = await boot({ installed: true });
  assert.equal(current.events.installs, 0);
  assert.equal(current.events.messages.length, 0);

  // 2. Stale injection installs once and prompts reload
  const stale = await boot({ installed: false });
  assert.equal(stale.events.installs, 1);
  assert.equal(stale.events.messages.length, 1);
  assert.match(stale.events.messages[0], /Reload this window/);
  assert.deepEqual(stale.events.commands, ['workbench.action.reloadWindow']);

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
  assert.match(full.css, /--fx-workbench-duration: 390ms/);
  assert.match(full.css, /--fx-editor-duration: 300ms/);
  assert.match(full.css, /--fx-speed: 210ms/);
  assert.ok(!/<\/script/i.test(full.js), 'fx.js must never contain a raw </script tag');
  new vm.Script(full.js);
  assert.ok(full.js.includes('"workbenchMotion"'));
  assert.ok(full.js.includes('"editorTransitions"'));
  assert.ok(full.js.includes('"fx-terminal-panel-glow"'));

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
  assert.match(injected.css, /--fx-accent: var\(--vscode-focusBorder, #00bfff\);/);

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

  const masterOff = generate({ enabled: false });
  assert.equal(masterOff.css, '');
  assert.equal(masterOff.js, '');
});

test('ratingNudge respects day/activation thresholds, Remind Me Later reset, and permanent dismissal', async () => {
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

  // First activation sets installDate, count=1 -> below threshold
  await maybeShowRatingNudge(ctx);
  assert.equal(shown, 0);

  // Backdate installDate by 4 days and trigger 4 more activations -> triggers on 5th
  state.set('vscodeFX.installDate', Date.now() - 4 * 86400 * 1000);
  for (let i = 0; i < 4; i++) await maybeShowRatingNudge(ctx);
  assert.equal(shown, 1);
  assert.equal(state.get('vscodeFX.activationCount'), 0, 'Remind Me Later resets activation count');

  // Another 5 activations with Rate It opens external URL and permanently dismisses
  nextChoice = 'Rate It';
  for (let i = 0; i < 5; i++) await maybeShowRatingNudge(ctx);
  assert.equal(shown, 2);
  assert.equal(openedUrls.length, 1);
  assert.equal(state.get('vscodeFX.nudgeDismissed'), true);

  // Never shows again once dismissed
  for (let i = 0; i < 6; i++) await maybeShowRatingNudge(ctx);
  assert.equal(shown, 2);
});
