#!/usr/bin/env node
/* Verify VS Code FX's built-in patcher against upstream microsoft/vscode@main workbench.html. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const UPSTREAM_URLS = [
  'https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/code/electron-browser/workbench/workbench.html',
  'https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/code/electron-sandbox/workbench/workbench.html',
];

function loadPatcher() {
  const file = path.join(__dirname, '..', 'src', 'workbenchPatcher.ts');
  const transpiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, { module: mod, exports: mod.exports, require, process, console });
  return mod.exports;
}

async function fetchUpstreamHtml() {
  for (const url of UPSTREAM_URLS) {
    const res = await fetch(url);
    if (res.ok) {
      return { url, html: await res.text() };
    }
  }
  throw new Error(`Could not fetch upstream workbench.html from any known URL:\n${UPSTREAM_URLS.join('\n')}`);
}

async function main() {
  const { url, html } = await fetchUpstreamHtml();
  console.log(`Fetched upstream workbench HTML: ${url} (${html.length} bytes)`);

  // 1. Verify expected structural anchors and CSP directives remain compatible
  assert.ok(html.includes('</head>'), 'Upstream workbench.html missing </head>');
  assert.ok(html.includes('</html>'), 'Upstream workbench.html missing </html>');
  assert.match(html, /style-src[\s\S]*?'self'/, 'Upstream CSP style-src no longer allows self');
  assert.match(html, /script-src[\s\S]*?'self'/, 'Upstream CSP script-src no longer allows self');

  // 2. Verify built-in patch -> verify -> uninstall round-trip is byte-for-byte lossless
  const patcher = loadPatcher();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-fx-upstream-'));
  try {
    const rel = url.includes('electron-sandbox')
      ? 'out/vs/code/electron-sandbox/workbench/workbench.html'
      : 'out/vs/code/electron-browser/workbench/workbench.html';
    const htmlPath = path.join(root, rel);
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    fs.writeFileSync(htmlPath, html, 'utf8');

    const cssPath = path.join(root, 'fx.css');
    const jsPath = path.join(root, 'fx.js');
    fs.writeFileSync(cssPath, ':root { --fx-accent: #00bfff; }\n', 'utf8');
    fs.writeFileSync(jsPath, 'console.log("fx");\n', 'utf8');

    const installed = patcher.installBuiltInPatch(root, cssPath, jsPath);
    assert.equal(installed.ok, true, `installBuiltInPatch failed: ${installed.errorMessage}`);
    assert.equal(patcher.isBuiltInPatchCurrent(root, cssPath, jsPath), true);

    const patchedHtml = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(
      patchedHtml.includes('http-equiv="Content-Security-Policy"'),
      'Built-in patch must preserve Content-Security-Policy intact'
    );

    const uninstalled = patcher.uninstallBuiltInPatch(root);
    assert.equal(uninstalled.ok, true, `uninstallBuiltInPatch failed: ${uninstalled.errorMessage}`);
    assert.equal(
      fs.readFileSync(htmlPath, 'utf8'),
      html,
      'Uninstalling built-in patch must restore upstream workbench.html byte-for-byte'
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  // 3. Verify compiled renderer bundle contains zero Trusted Types sinks
  const rendererPath = path.join(__dirname, '..', 'dist', 'renderer.js');
  if (fs.existsSync(rendererPath)) {
    const bundle = fs.readFileSync(rendererPath, 'utf8');
    assert.ok(
      !/\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\s*\(|new\s+Function)\b/.test(
        bundle
      ),
      'dist/renderer.js must not contain Trusted Types / eval sinks'
    );
  }

  console.log('Upstream VS Code workbench compatibility check passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
