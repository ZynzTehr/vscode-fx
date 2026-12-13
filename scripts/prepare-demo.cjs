#!/usr/bin/env node
/* Prepare a separate capture profile. Never read or copy the user's settings,
   terminal history, workspace storage, credentials, or project files. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const captureRoot = path.join(os.tmpdir(), 'vscode-fx-showcase');
const profile = path.join(captureRoot, 'profile');
const extensions = path.join(captureRoot, 'extensions');
const fixture = path.join(project, 'demo', 'motion-lab');
const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
const fx = path.join(extensions, `${pkg.publisher.toLowerCase()}.${pkg.name}-${pkg.version}`);
const settings = JSON.parse(fs.readFileSync(path.join(project, 'demo', 'capture-settings.json'), 'utf8'));
if (!fs.existsSync(path.join(project, 'dist', 'extension.js')) ||
    !fs.existsSync(path.join(project, 'dist', 'renderer.js'))) {
  throw new Error('Build the extension first with npm run package.');
}
fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
fs.mkdirSync(fx, { recursive: true });
for (const file of ['package.json', 'README.md', 'LICENSE', 'static/logo.png', 'dist/extension.js', 'dist/renderer.js']) {
  const target = path.join(fx, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(project, file), target);
}
fs.cpSync(path.join(project, 'src', 'animations'), path.join(fx, 'src', 'animations'), { recursive: true });

const installed = path.join(os.homedir(), '.vscode', 'extensions');
const selected = ['ddh4r4m.night-hacker-dark-theme', 'catppuccin.catppuccin-vsc-icons', 'miguelsolorio.fluent-icons', 'be5invis.vscode-custom-css'];
const entries = fs.existsSync(installed) ? fs.readdirSync(installed) : [];
for (const id of selected) {
  const candidates = entries.filter(name => name.startsWith(`${id}-`)).filter(name => {
    try { const manifest = JSON.parse(fs.readFileSync(path.join(installed, name, 'package.json'), 'utf8')); return `${manifest.publisher}.${manifest.name}`.toLowerCase() === id; }
    catch { return false; }
  }).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const name = candidates[0];
  if (!name) { console.warn(`Optional capture dependency missing: ${id}`); continue; }
  const target = path.join(extensions, name);
  if (!fs.existsSync(target)) fs.symlinkSync(path.join(installed, name), target, process.platform === 'win32' ? 'junction' : 'dir');
}
// Prevent this profile from replacing the effects already injected in the main
// application. Confirm a current FX injection before recording (see the guide).
settings['vscodeFX.autoInstall'] = false;
fs.writeFileSync(path.join(profile, 'User', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
const cli = process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code' : 'code';
const args = ['--new-window', '--user-data-dir', profile, '--extensions-dir', extensions, '--sync', 'off', fixture,
  path.join(fixture, 'src', 'app.ts'), path.join(fixture, 'src', 'theme.ts'), path.join(fixture, 'styles', 'workspace.css')];
console.log(`Demo workspace: ${fixture}`);
console.log(`Isolated profile: ${profile}`);
console.log('Only mock files and selected public extension assets are included.');
if (process.argv.includes('--launch')) {
  const child = spawn(cli, args, { detached: true, stdio: 'ignore', shell: false });
  child.once('error', error => { console.error(`Could not launch VS Code: ${error.message}`); process.exitCode = 1; });
  child.unref();
} else {
  console.log('Add --launch to open the demo window.');
}
