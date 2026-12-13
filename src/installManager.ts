import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";

/** Supported CSS injection helper extensions */
export enum InstallMethod {
  CustomCSS = "Custom CSS and JS",
  ApcCustomize = "Apc Customize UI++",
}

interface MethodConfig {
  extensionID: string;
  extensionName: string;
  importSetting: string;
  installCommand: string;
  uninstallCommand: string;
}

const METHOD_MAP: Record<InstallMethod, MethodConfig> = {
  [InstallMethod.CustomCSS]: {
    extensionID: "be5invis.vscode-custom-css",
    extensionName: "Custom CSS and JS Loader",
    importSetting: "vscode_custom_css.imports",
    installCommand: "extension.installCustomCSS",
    uninstallCommand: "extension.uninstallCustomCSS",
  },
  [InstallMethod.ApcCustomize]: {
    extensionID: "drcika.apc-extension",
    extensionName: "Apc Customize UI++",
    importSetting: "apc.imports",
    installCommand: "apc.extension.enable",
    uninstallCommand: "apc.extension.disable",
  },
};

const WORKBENCH_DIRS = [
  "electron-browser/workbench",
  "electron-browser",
  "electron-sandbox/workbench",
  "electron-sandbox",
];

const WORKBENCH_FILES = [
  "workbench-dev.html",
  "workbench.esm.html",
  "workbench.html",
  "workbench-apc-extension.html",
];

/**
 * Convert an OS file path to a properly percent-encoded file:// URI.
 * Handles spaces, `#`, `%`, Unix paths, and Windows drive letters.
 */
export function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");

  // Windows drive letter: C:/Users/John Doe/fx.css -> file:///C:/Users/John%20Doe/fx.css
  if (/^[A-Za-z]:\//.test(normalized)) {
    const drive = normalized.slice(0, 2);
    const rest = normalized
      .slice(3)
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `file:///${drive}/${rest}`;
  }

  // Unix/macOS: /Users/John Doe/fx.css -> file:///Users/John%20Doe/fx.css
  if (normalized.startsWith("/")) {
    const rest = normalized
      .slice(1)
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `file:///${rest}`;
  }

  const encoded = normalized
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `file:///${encoded}`;
}

/**
 * Identify whether an import URI belongs to VS Code FX (current or legacy install),
 * without matching unrelated user files like `sfx.css` or `my-fx.js`.
 */
export function isManagedImportUri(uri: string, managedUris: readonly string[] = []): boolean {
  if (managedUris.includes(uri)) return true;

  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    // Keep original URI if malformed percent encoding
  }
  const clean = decoded.split(/[?#]/)[0].replace(/\\/g, "/").toLowerCase();

  if (!/\/fx\.(?:css|js)$/.test(clean)) {
    return false;
  }

  return (
    clean.includes("vscodefx.vscode-fx") ||
    clean.includes("vscode-fx") ||
    clean.includes("vscode-animations") ||
    /\/dist\/fx\.(?:css|js)$/.test(clean)
  );
}

export class InstallationManager {
  private method: InstallMethod;

  constructor(method: InstallMethod) {
    this.method = method;
  }

  /** Get the current method config */
  private get config(): MethodConfig {
    return METHOD_MAP[this.method];
  }

  /** Check whether the helper's configured imports already point at the current files. */
  hasConfiguredImports(cssPath: string, jsPath: string): boolean {
    const imports =
      vscode.workspace.getConfiguration().get<string[]>(this.config.importSetting) || [];
    return imports.includes(toFileUri(cssPath)) && imports.includes(toFileUri(jsPath));
  }

  /**
   * Inspect the helper's on-disk injection across all candidate workbench HTML files,
   * not just its configured import paths.
   * `undefined` means this helper/layout cannot be inspected on disk.
   */
  areEffectsInstalled(cssPath: string, jsPath: string): boolean | undefined {
    if (this.method !== InstallMethod.CustomCSS) return undefined;
    if (!this.hasConfiguredImports(cssPath, jsPath)) return false;

    let cssSnippet: string;
    let jsSnippet: string;
    try {
      cssSnippet = `<style>${fs.readFileSync(cssPath, "utf-8")}</style>`;
      jsSnippet = `<script>${fs.readFileSync(jsPath, "utf-8")}</script>`;
    } catch {
      return undefined;
    }

    const basePath = path.join(vscode.env.appRoot, "out", "vs", "code");
    let foundAnyCandidate = false;
    let unreadableCandidate = false;

    for (const dir of WORKBENCH_DIRS) {
      for (const file of WORKBENCH_FILES) {
        const htmlPath = path.join(basePath, dir, file);
        if (!fs.existsSync(htmlPath)) continue;
        foundAnyCandidate = true;
        try {
          const html = fs.readFileSync(htmlPath, "utf-8");
          if (html.includes(cssSnippet) && html.includes(jsSnippet)) {
            return true;
          }
        } catch {
          unreadableCandidate = true;
        }
      }
    }

    if (!foundAnyCandidate || unreadableCandidate) return undefined;
    return false;
  }

  /**
   * Check if the helper extension is installed.
   * If not, prompt the user to install it.
   * Returns true if the helper is available (or skipCheck is true).
   */
  private async ensureHelperInstalled(skipCheck: boolean = false): Promise<boolean> {
    if (skipCheck) {
      return true;
    }

    const ext = vscode.extensions.getExtension(this.config.extensionID);
    if (ext) {
      return true;
    }

    const choice = await vscode.window.showWarningMessage(
      `VS Code FX requires "${this.config.extensionName}" to inject CSS/JS. Install it now?`,
      "Install",
      "Cancel"
    );

    if (choice === "Install") {
      await vscode.commands.executeCommand(
        "workbench.extensions.installExtension",
        this.config.extensionID
      );
      const reload = await vscode.window.showInformationMessage(
        `"${this.config.extensionName}" installed. Please reload VS Code to activate it.`,
        "Reload"
      );
      if (reload === "Reload") {
        await vscode.commands.executeCommand("workbench.action.reloadWindow");
      }
      return false;
    }

    return false;
  }

  /**
   * Install generated CSS/JS into VS Code via the helper extension.
   * Pass skipCheck=true to bypass the helper extension detection prompt.
   */
  async install(cssPath: string, jsPath: string, skipCheck: boolean = false): Promise<boolean> {
    const available = await this.ensureHelperInstalled(skipCheck);
    if (!available) {
      return false;
    }

    const cssUri = toFileUri(cssPath);
    const jsUri = toFileUri(jsPath);

    const vsConfig = vscode.workspace.getConfiguration();
    const currentImports: string[] = vsConfig.get<string[]>(this.config.importSetting) || [];

    // Remove only VS Code FX's own entries, preserving all other user imports
    const filtered = currentImports.filter(
      (uri) => !isManagedImportUri(uri, [cssUri, jsUri])
    );

    filtered.push(cssUri, jsUri);

    await vsConfig.update(this.config.importSetting, filtered, vscode.ConfigurationTarget.Global);

    try {
      await vscode.commands.executeCommand(this.config.installCommand);
    } catch (err) {
      vscode.window.showErrorMessage(
        `Failed to run "${this.config.installCommand}": ${err}`
      );
      return false;
    }

    // The helper can swallow write/read errors and resolve its command anyway.
    if (this.areEffectsInstalled(cssPath, jsPath) === false) {
      vscode.window.showErrorMessage(
        "VS Code FX: The loader did not inject the current effects. Check the Custom CSS and JS Loader notifications and file permissions."
      );
      return false;
    }

    return true;
  }

  /**
   * Uninstall: remove fx entries and execute the helper's uninstall command.
   */
  async uninstall(managedPaths: readonly string[] = []): Promise<void> {
    const vsConfig = vscode.workspace.getConfiguration();
    const currentImports: string[] = vsConfig.get<string[]>(this.config.importSetting) || [];
    const managedUris = managedPaths.map((filePath) => toFileUri(filePath));

    const filtered = currentImports.filter(
      (uri) => !isManagedImportUri(uri, managedUris)
    );

    await vsConfig.update(this.config.importSetting, filtered, vscode.ConfigurationTarget.Global);

    try {
      await vscode.commands.executeCommand(this.config.uninstallCommand);
    } catch {
      // Silent — the extension might not be installed
    }
  }

  /**
   * Switch to a different install method. Uninstalls from the old method first.
   */
  async switchMethod(newMethod: InstallMethod, managedPaths: readonly string[] = []): Promise<void> {
    await this.uninstall(managedPaths);

    this.method = newMethod;

    const reload = await vscode.window.showInformationMessage(
      `Switched to "${newMethod}". Please reload VS Code and run "VS Code FX: Install / Reload Effects".`,
      "Reload"
    );

    if (reload === "Reload") {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  /**
   * Auto-detect which helper extension is installed and set the method accordingly.
   * If neither is installed, prompt the user to pick one.
   * Returns the detected/chosen method, or null if user cancelled.
   */
  static async detectMethod(): Promise<InstallMethod | null> {
    const customCss = vscode.extensions.getExtension(
      METHOD_MAP[InstallMethod.CustomCSS].extensionID
    );
    if (customCss) {
      return InstallMethod.CustomCSS;
    }

    const apc = vscode.extensions.getExtension(
      METHOD_MAP[InstallMethod.ApcCustomize].extensionID
    );
    if (apc) {
      return InstallMethod.ApcCustomize;
    }

    const choice = await vscode.window.showInformationMessage(
      "VS Code FX needs a CSS injection helper. Which would you like to use?",
      InstallMethod.CustomCSS,
      InstallMethod.ApcCustomize
    );

    if (!choice) {
      return null;
    }

    return choice as InstallMethod;
  }
}
