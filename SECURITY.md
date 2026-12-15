# Security Policy

## Supported Versions

Security fixes are applied to the latest published release (`1.10.x`). Older versions are not backported.

## Security Model

VS Code FX runs entirely locally inside VS Code and compatible forks:

- **Zero runtime dependencies** (`package.json` ships no third-party runtime packages; all dependencies are build-time dev tools).
- **Zero network requests or telemetry** in extension or renderer code.
- **Local workbench patching only:** The built-in patcher writes `vscode-fx.css` and `vscode-fx.js` alongside VS Code's local `workbench.html`, leaves VS Code's Content Security Policy (`<meta http-equiv="Content-Security-Policy">`) untouched, and restores `workbench.html` cleanly via **VS Code FX: Disable All Effects** (or on uninstall).
- **Strict DOM sink hygiene:** The bundled renderer (`dist/renderer.js`) is audited in CI to block `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(`, and `new Function`, and strips embedded/interactive/executable nodes (`script`, `iframe`, `webview`, `input`, inline `on*` handlers, and custom elements) from temporary animation snapshots.

## Reporting a Vulnerability

Please report security issues privately through GitHub's Private Vulnerability Reporting rather than opening a public issue:

- https://github.com/ZynzTehr/vscode-fx/security/advisories/new

Include the VS Code / fork version, VS Code FX version, install method (`Built-in`, `Custom CSS and JS Loader`, or `APC Customize UI++`), and minimal steps to reproduce.
