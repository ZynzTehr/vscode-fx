import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

const START_PREFIX = "<!-- !! VSCODE-FX-START";
const END_MARKER = "<!-- !! VSCODE-FX-END !! -->";
const MARKER_REGEX =
  /[ \t]*<!-- !! VSCODE-FX-START(?: hash=([a-f0-9]+))? !! -->[\s\S]*?<!-- !! VSCODE-FX-END !! -->(?:\r?\n)?/g;

export const PATCH_CSS_FILENAME = "vscode-fx.css";
export const PATCH_JS_FILENAME = "vscode-fx.js";

const FAST_WORKBENCH_CANDIDATES: readonly string[] = [
  "out/vs/code/electron-browser/workbench/workbench.html",
  "out/vs/code/electron-browser/workbench/workbench.esm.html",
  "out/vs/code/electron-sandbox/workbench/workbench.html",
  "out/vs/code/electron-sandbox/workbench/workbench.esm.html",
  "out/vs/code/electron-browser/workbench.html",
  "out/vs/code/electron-sandbox/workbench.html",
];

const PREFERRED_HTML_NAMES = new Set(["workbench.html", "workbench.esm.html"]);

export interface PatchResult {
  ok: boolean;
  workbenchPath?: string;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * Locate VS Code's desktop workbench HTML file(s).
 * Checks known layout paths first, then falls back to a bounded recursive scan
 * under `out/vs` so future VS Code restructures or forks still resolve automatically.
 */
export function findWorkbenchHtmlPaths(appRoot: string): string[] {
  const found: string[] = [];
  for (const rel of FAST_WORKBENCH_CANDIDATES) {
    const full = path.join(appRoot, rel);
    if (fs.existsSync(full) && looksLikeWorkbenchHtml(full)) {
      found.push(full);
    }
  }
  if (found.length > 0) {
    return found;
  }

  // Dynamic fallback scan if a future VS Code version moves workbench.html
  const vsDir = path.join(appRoot, "out", "vs");
  if (!fs.existsSync(vsDir)) return [];

  const discovered: string[] = [];
  scanForWorkbenchHtml(vsDir, 0, 5, discovered);
  discovered.sort((a, b) => {
    const aPreferred = PREFERRED_HTML_NAMES.has(path.basename(a)) ? 0 : 1;
    const bPreferred = PREFERRED_HTML_NAMES.has(path.basename(b)) ? 0 : 1;
    if (aPreferred !== bPreferred) return aPreferred - bPreferred;
    return a.localeCompare(b);
  });
  return discovered;
}

function scanForWorkbenchHtml(
  dir: string,
  depth: number,
  maxDepth: number,
  results: string[]
): void {
  if (depth > maxDepth) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanForWorkbenchHtml(full, depth + 1, maxDepth, results);
    } else if (
      entry.isFile() &&
      /^workbench(?:\.esm)?\.html$/i.test(entry.name) &&
      looksLikeWorkbenchHtml(full)
    ) {
      results.push(full);
    }
  }
}

function looksLikeWorkbenchHtml(filePath: string): boolean {
  try {
    const text = fs.readFileSync(filePath, "utf-8");
    return text.includes("</head>") && text.includes("</html>");
  } catch {
    return false;
  }
}

export function computeBundleHash(css: string, js: string): string {
  return crypto
    .createHash("sha256")
    .update(css)
    .update("\0")
    .update(js)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Build a minimal, CSP-compliant injection block that loads local same-origin
 * assets (`./vscode-fx.css` and `./vscode-fx.js`) without weakening VS Code's
 * Content-Security-Policy or Trusted Types directives.
 */
export function buildInjectionBlock(
  hash: string,
  hasCss: boolean,
  hasJs: boolean,
  eol = "\n",
  indent = "\t"
): string {
  const lines = [`${indent}<!-- !! VSCODE-FX-START hash=${hash} !! -->`];
  if (hasCss) {
    lines.push(`${indent}<link rel="stylesheet" href="./${PATCH_CSS_FILENAME}?v=${hash}">`);
  }
  if (hasJs) {
    lines.push(`${indent}<script src="./${PATCH_JS_FILENAME}?v=${hash}" defer></script>`);
  }
  lines.push(`${indent}${END_MARKER}`);
  return lines.join(eol);
}

export function stripInjectionBlock(html: string): string {
  return html.replace(MARKER_REGEX, "");
}

export function applyPatchToHtml(
  html: string,
  hash: string,
  hasCss: boolean,
  hasJs: boolean
): string {
  const clean = stripInjectionBlock(html);
  if (!hasCss && !hasJs) {
    return clean;
  }
  const eol = clean.includes("\r\n") ? "\r\n" : "\n";
  const anchor = clean.indexOf("</head>") !== -1
    ? clean.indexOf("</head>")
    : clean.lastIndexOf("</html>");

  if (anchor !== -1) {
    let insertAt = anchor;
    while (insertAt > 0 && (clean[insertAt - 1] === " " || clean[insertAt - 1] === "\t")) {
      insertAt--;
    }
    const indent = clean.slice(insertAt, anchor);
    const block = buildInjectionBlock(hash, hasCss, hasJs, eol, indent);
    return `${clean.slice(0, insertAt)}${block}${eol}${clean.slice(insertAt)}`;
  }

  const block = buildInjectionBlock(hash, hasCss, hasJs, eol, "");
  return `${clean}${eol}${block}${eol}`;
}

function writeFileAtomic(filePath: string, content: string): void {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf-8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort temp cleanup
    }
    throw err;
  }
}

function removeFileIfExists(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore cleanup errors for absent/locked sidecar files
  }
}

function extractErrorInfo(err: unknown): { errorCode?: string; errorMessage: string } {
  if (err && typeof err === "object") {
    const code = "code" in err && typeof err.code === "string" ? err.code : undefined;
    const message =
      "message" in err && typeof err.message === "string" ? err.message : String(err);
    return { errorCode: code, errorMessage: message };
  }
  return { errorMessage: String(err) };
}

/**
 * Inspect whether the built-in patch is currently installed and up to date
 * in VS Code's workbench directory.
 * Returns `undefined` if no desktop workbench HTML file can be located.
 */
export function isBuiltInPatchCurrent(
  appRoot: string,
  cssPath: string,
  jsPath: string
): boolean | undefined {
  const candidates = findWorkbenchHtmlPaths(appRoot);
  if (candidates.length === 0) return undefined;

  let css: string;
  let js: string;
  try {
    css = fs.readFileSync(cssPath, "utf-8");
    js = fs.readFileSync(jsPath, "utf-8");
  } catch {
    return undefined;
  }

  const isDisabled = css.length === 0 && js.length === 0;
  const expectedHash = computeBundleHash(css, js);
  const expectedMarker = `${START_PREFIX} hash=${expectedHash} !! -->`;

  for (const htmlPath of candidates) {
    let html: string;
    try {
      html = fs.readFileSync(htmlPath, "utf-8");
    } catch {
      continue;
    }

    if (isDisabled) {
      if (html.includes(START_PREFIX)) return false;
      continue;
    }

    if (!html.includes(expectedMarker)) continue;

    const dir = path.dirname(htmlPath);
    try {
      const cssOk =
        css.length === 0 ||
        fs.readFileSync(path.join(dir, PATCH_CSS_FILENAME), "utf-8") === css;
      const jsOk =
        js.length === 0 ||
        fs.readFileSync(path.join(dir, PATCH_JS_FILENAME), "utf-8") === js;
      if (cssOk && jsOk) return true;
    } catch {
      continue;
    }
  }

  return isDisabled ? true : false;
}

/**
 * Apply (or cleanly remove when disabled) the built-in CSP-safe patch
 * directly in VS Code's workbench directory.
 */
export function installBuiltInPatch(
  appRoot: string,
  cssPath: string,
  jsPath: string
): PatchResult {
  const candidates = findWorkbenchHtmlPaths(appRoot);
  if (candidates.length === 0) {
    return {
      ok: false,
      errorCode: "ENOENT",
      errorMessage: `Could not locate VS Code workbench.html under ${appRoot}`,
    };
  }

  const targetHtml = candidates[0];
  const workbenchDir = path.dirname(targetHtml);
  const targetCss = path.join(workbenchDir, PATCH_CSS_FILENAME);
  const targetJs = path.join(workbenchDir, PATCH_JS_FILENAME);

  try {
    const css = fs.readFileSync(cssPath, "utf-8");
    const js = fs.readFileSync(jsPath, "utf-8");
    const html = fs.readFileSync(targetHtml, "utf-8");

    if (css.length === 0 && js.length === 0) {
      const restored = stripInjectionBlock(html);
      if (restored !== html) {
        writeFileAtomic(targetHtml, restored);
      }
      removeFileIfExists(targetCss);
      removeFileIfExists(targetJs);
      return { ok: true, workbenchPath: targetHtml };
    }

    const hash = computeBundleHash(css, js);
    if (css.length > 0) writeFileAtomic(targetCss, css);
    else removeFileIfExists(targetCss);

    if (js.length > 0) writeFileAtomic(targetJs, js);
    else removeFileIfExists(targetJs);

    const patched = applyPatchToHtml(html, hash, css.length > 0, js.length > 0);
    if (patched !== html) {
      writeFileAtomic(targetHtml, patched);
    }

    return { ok: true, workbenchPath: targetHtml };
  } catch (err) {
    return {
      ok: false,
      workbenchPath: targetHtml,
      ...extractErrorInfo(err),
    };
  }
}

/**
 * Remove the built-in marker block and sidecar files, restoring workbench.html
 * byte-for-byte to its pre-patch state.
 */
export function uninstallBuiltInPatch(appRoot: string): PatchResult {
  const candidates = findWorkbenchHtmlPaths(appRoot);
  if (candidates.length === 0) {
    return { ok: true };
  }

  for (const htmlPath of candidates) {
    const dir = path.dirname(htmlPath);
    try {
      const html = fs.readFileSync(htmlPath, "utf-8");
      const restored = stripInjectionBlock(html);
      if (restored !== html) {
        writeFileAtomic(htmlPath, restored);
      }
      removeFileIfExists(path.join(dir, PATCH_CSS_FILENAME));
      removeFileIfExists(path.join(dir, PATCH_JS_FILENAME));
    } catch (err) {
      return {
        ok: false,
        workbenchPath: htmlPath,
        ...extractErrorInfo(err),
      };
    }
  }

  return { ok: true, workbenchPath: candidates[0] };
}
