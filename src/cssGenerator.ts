import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

import {
  CSS_EFFECTS,
  GlowIntensity,
  getBodyClassesFromSettings,
  getEnabledRendererModules,
  readSettings,
} from "./effects";

export interface GeneratedEffects {
  cssPath: string;
  jsPath: string;
  hash: string;
}

/**
 * Resolve the writable directory for generated fx.css / fx.js files.
 * Prefers VS Code's extension globalStorageUri (writable even when extensions
 * live on a read-only filesystem, and stable across extension version updates).
 */
export function getOutputDir(context: vscode.ExtensionContext): string {
  return context.globalStorageUri?.fsPath || path.join(context.extensionPath, "dist");
}

/**
 * Reads all vscodeFX.* settings and generates combined CSS + JS output files.
 */
export function generateCSS(context: vscode.ExtensionContext): GeneratedEffects {
  const config = vscode.workspace.getConfiguration("vscodeFX");
  const settings = readSettings(config);
  const animDir = path.join(context.extensionPath, "src", "animations");
  const rendererPath = path.join(context.extensionPath, "dist", "renderer.js");
  const outputDir = getOutputDir(context);

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const cssPath = path.join(outputDir, "fx.css");
  const jsPath = path.join(outputDir, "fx.js");

  // If master toggle is off, write empty files
  if (!settings.enabled) {
    writeOutputs(cssPath, jsPath, "", "");
    return { cssPath, jsPath, hash: hashOutputs("", "") };
  }

  // === Resolve colors (theme-aware) ===
  const accentColor = settings.uiPolish.accentColor || settings.glow.color || "";
  const glowColor = settings.glow.color || "var(--fx-accent)";
  const glowValues = getGlowValues(settings.glow.intensity);

  // CSS custom properties on both :root and .monaco-workbench so --vscode-*
  // theme variables (which VS Code defines on .monaco-workbench) resolve properly.
  let css = `:root, .monaco-workbench {\n`;
  if (accentColor) {
    css += `  --fx-accent: ${accentColor};\n`;
  } else {
    css += `  --fx-accent: var(--fx-accent-resolved, var(--vscode-focusBorder, #00bfff));\n`;
  }
  css += `  --fx-glow-color: ${glowColor};\n`;
  css += `  --fx-glow: color-mix(in srgb, var(--fx-accent) 24%, transparent);\n`;
  if (settings.ripples.color) {
    css += `  --fx-ripple-color: ${settings.ripples.color};\n`;
  }
  css += `  --fx-speed: ${settings.durations.uiPolish}ms;\n`;

  css += `  --fx-cursor-duration: ${settings.durations.cursor}ms;\n`;
  css += `  --fx-cursor-smear-length: ${settings.cursor.smearTrailLength};\n`;
  if (settings.cursor.smearColor) {
    css += `  --fx-cursor-smear-color: ${settings.cursor.smearColor};\n`;
  }
  css += `  --fx-scroll-duration: ${settings.durations.scrolling}ms;\n`;
  css += `  --fx-tab-duration: ${settings.durations.tabs}ms;\n`;
  css += `  --fx-palette-duration: ${settings.durations.commandPalette}ms;\n`;
  css += `  --fx-dim-duration: ${settings.durations.focusDimming}ms;\n`;
  css += `  --fx-explorer-duration: ${settings.explorer.duration}ms;\n`;
  css += `  --fx-workbench-duration: ${settings.workspaceMotion.duration}ms;\n`;
  css += `  --fx-editor-duration: ${settings.editorTransitions.duration}ms;\n`;
  css += `  --fx-smooth-mode-duration: ${settings.smoothMode.duration}ms;\n`;

  // Glow intensity — derived from --fx-glow-color so theme & glow.color work
  css += `  --fx-glow-spread: ${glowValues.spread};\n`;
  css += `  --fx-glow-inner: ${glowValues.inner};\n`;
  css += `  --fx-glow-outer-spread: ${glowValues.outerSpread};\n`;
  css += `  --fx-glow-outer: ${glowValues.outer};\n`;
  css += `  --fx-glow-border: ${glowValues.border};\n`;
  css += `  --fx-gradient-glow-radius: ${glowValues.gradientRadius};\n`;
  css += `  --fx-gradient-glow-alpha: ${glowValues.gradientAlpha};\n`;
  if (settings.gradientText.endColor) {
    css += `  --fx-gradient-end: ${settings.gradientText.endColor};\n`;
  }

  // Focus dimming amount (0 = no dimming -> opacity 1; 100 = fully dimmed -> opacity 0)
  css += `  --fx-dim-amount: ${1 - settings.focusDimming.amount / 100};\n`;

  // Terminal dimming
  css += `  --fx-terminal-dim-opacity: 0.85;\n`;
  css += `}\n\n`;

  // === Include enabled CSS files from the single effect registry ===
  for (const entry of CSS_EFFECTS) {
    if (entry.isEnabled(settings)) {
      css += readTextFile(path.join(animDir, entry.file), entry.file);
    }
  }

  // === Custom CSS (sanitized against </style> breakout) ===
  if (settings.customCSS) {
    css += `\n/* User Custom CSS */\n${settings.customCSS}\n`;
  }

  // === Renderer JS ===
  const bodyClasses = getBodyClassesFromSettings(settings);
  const enabledModules = getEnabledRendererModules(settings);
  let js = "";

  if (bodyClasses.length > 0 || enabledModules.length > 0) {
    const bootstrapConfig = JSON.stringify({
      classes: bodyClasses,
      modules: enabledModules,
    });
    js += `/** VS Code FX — Apply body classes and runtime configuration */\n`;
    js += `(() => {\n`;
    js += `  const cfg = ${bootstrapConfig};\n`;
    js += `  window.__vscodeFXConfig = cfg;\n`;
    js += `  function applyClasses() {\n`;
    js += `    if (document.body) {\n`;
    js += `      for (const name of Array.from(document.body.classList)) {\n`;
    js += `        if (name.startsWith("fx-")) document.body.classList.remove(name);\n`;
    js += `      }\n`;
    js += `      if (cfg.classes.length) document.body.classList.add(...cfg.classes);\n`;
    js += `    } else {\n`;
    js += `      requestAnimationFrame(applyClasses);\n`;
    js += `    }\n`;
    js += `  }\n`;
    js += `  applyClasses();\n`;
    js += `})();\n\n`;
  }

  if (enabledModules.length > 0) {
    const runtimeBundle = readRendererBundle(rendererPath);
    js += runtimeBundle;
  }

  writeOutputs(cssPath, jsPath, css, js);
  return { cssPath, jsPath, hash: hashOutputs(css, js) };
}

/**
 * Generates the list of CSS class names to apply to the body element based on settings.
 */
export function getBodyClasses(config: vscode.WorkspaceConfiguration): string[] {
  return getBodyClassesFromSettings(readSettings(config));
}

function readTextFile(filePath: string, label: string): string {
  try {
    return fs.readFileSync(filePath, "utf-8") + "\n\n";
  } catch {
    return `/* Warning: Could not read ${label} */\n`;
  }
}

function readRendererBundle(bundlePath: string): string {
  const source = fs.readFileSync(bundlePath, "utf-8");
  // Prevent any accidental </script> sequence from terminating an inline <script> tag.
  return source.replace(/<\/script/gi, "<\\/script") + "\n";
}

function writeAtomic(filePath: string, content: string): void {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf-8");
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup
    }
    fs.writeFileSync(filePath, content, "utf-8");
  }
}

function writeOutputs(cssPath: string, jsPath: string, css: string, js: string): void {
  writeAtomic(cssPath, css);
  writeAtomic(jsPath, js);
}

function hashOutputs(css: string, js: string): string {
  return crypto.createHash("sha256").update(css).update("\0").update(js).digest("hex");
}

function getGlowValues(intensity: GlowIntensity): {
  spread: string;
  inner: string;
  outerSpread: string;
  outer: string;
  border: string;
  gradientRadius: string;
  gradientAlpha: string;
} {
  switch (intensity) {
    case "subtle":
      return {
        spread: "4px",
        inner: "color-mix(in srgb, var(--fx-glow-color) 20%, transparent)",
        outerSpread: "6px",
        outer: "color-mix(in srgb, var(--fx-glow-color) 10%, transparent)",
        border: "color-mix(in srgb, var(--fx-glow-color) 30%, transparent)",
        gradientRadius: "1.5px",
        gradientAlpha: "36%",
      };
    case "intense":
      return {
        spread: "14px",
        inner: "color-mix(in srgb, var(--fx-glow-color) 60%, transparent)",
        outerSpread: "20px",
        outer: "color-mix(in srgb, var(--fx-glow-color) 35%, transparent)",
        border: "color-mix(in srgb, var(--fx-glow-color) 80%, transparent)",
        gradientRadius: "3.5px",
        gradientAlpha: "70%",
      };
    default: // normal
      return {
        spread: "8px",
        inner: "color-mix(in srgb, var(--fx-glow-color) 40%, transparent)",
        outerSpread: "12px",
        outer: "color-mix(in srgb, var(--fx-glow-color) 20%, transparent)",
        border: "color-mix(in srgb, var(--fx-glow-color) 60%, transparent)",
        gradientRadius: "2.5px",
        gradientAlpha: "54%",
      };
  }
}