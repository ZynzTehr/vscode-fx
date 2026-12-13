import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import {
  PatchResult,
  findWorkbenchHtmlPaths,
  installBuiltInPatch,
  isBuiltInPatchCurrent,
  uninstallBuiltInPatch,
} from "./workbenchPatcher";

/** Supported CSS/JS injection methods */
export enum InstallMethod {
  BuiltIn = "Built-in",
  CustomCSS = "Custom CSS and JS",
  ApcCustomize = "Apc Customize UI++",
}

interface HelperMethodConfig {
  extensionID: string;
  extensionName: string;
  importSetting: string;
  installCommand: string;
  uninstallCommand: string;
}

const HELPER_METHOD_MAP: Record<
  Exclude<InstallMethod, InstallMethod.BuiltIn>,
  HelperMethodConfig
> = {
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

const PERMISSION_ERROR_CODES = new Set(["EACCES", "EPERM", "EROFS"]);

/**
 * Convert an OS file path to a properly percent-encoded file:// URI.
 * Handles spaces, `#`, `%`, Unix paths, and Windows drive letters.
 */
export function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");

  if (/^[A-Za-z]:\//.test(normalized)) {
    const drive = normalized.slice(0, 2);
    const rest = normalized
      .slice(3)
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `file:///${drive}/${rest}`;
  }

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

  get currentMethod(): InstallMethod {
    return this.method;
  }

  private get helperConfig(): HelperMethodConfig {
    if (this.method === InstallMethod.BuiltIn) {
      throw new Error("Built-in install method does not use a helper extension config");
    }
    return HELPER_METHOD_MAP[this.method];
  }

  /** Check whether the helper's configured imports already point at the current files. */
  hasConfiguredImports(cssPath: string, jsPath: string): boolean {
    if (this.method === InstallMethod.BuiltIn) return true;
    const imports =
      vscode.workspace.getConfiguration().get<string[]>(this.helperConfig.importSetting) || [];
    return imports.includes(toFileUri(cssPath)) && imports.includes(toFileUri(jsPath));
  }

  /**
   * Inspect on-disk injection status.
   * `undefined` means this helper/layout cannot be inspected on disk.
   */
  areEffectsInstalled(cssPath: string, jsPath: string): boolean | undefined {
    if (this.method === InstallMethod.BuiltIn) {
      return isBuiltInPatchCurrent(vscode.env.appRoot, cssPath, jsPath);
    }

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

    const candidates = findWorkbenchHtmlPaths(vscode.env.appRoot);
    if (candidates.length === 0) return undefined;

    let unreadableCandidate = false;
    for (const htmlPath of candidates) {
      try {
        const html = fs.readFileSync(htmlPath, "utf-8");
        if (html.includes(cssSnippet) && html.includes(jsSnippet)) {
          return true;
        }
      } catch {
        unreadableCandidate = true;
      }
    }

    return unreadableCandidate ? undefined : false;
  }

  private async ensureHelperInstalled(skipCheck: boolean = false): Promise<boolean> {
    if (skipCheck) return true;

    const ext = vscode.extensions.getExtension(this.helperConfig.extensionID);
    if (ext) return true;

    const choice = await vscode.window.showWarningMessage(
      `VS Code FX requires "${this.helperConfig.extensionName}" to inject CSS/JS. Install it now?`,
      "Install",
      "Cancel"
    );

    if (choice === "Install") {
      await vscode.commands.executeCommand(
        "workbench.extensions.installExtension",
        this.helperConfig.extensionID
      );
      const reload = await vscode.window.showInformationMessage(
        `"${this.helperConfig.extensionName}" installed. Please reload VS Code to activate it.`,
        "Reload"
      );
      if (reload === "Reload") {
        await vscode.commands.executeCommand("workbench.action.reloadWindow");
      }
      return false;
    }

    return false;
  }

  private async reportBuiltInFailure(result: PatchResult): Promise<void> {
    const isPermissionError = Boolean(
      result.errorCode && PERMISSION_ERROR_CODES.has(result.errorCode)
    );
    const workbenchDir = result.workbenchPath
      ? path.dirname(result.workbenchPath)
      : vscode.env.appRoot;

    if (isPermissionError && process.platform !== "win32") {
      const fixCmd = `sudo chown -R "$(whoami)" "${workbenchDir}"`;
      const choice = await vscode.window.showErrorMessage(
        `VS Code FX needs write access to "${workbenchDir}" to apply effects directly.`,
        "Copy Fix Command",
        "Use Custom CSS Instead"
      );
      if (choice === "Copy Fix Command") {
        await vscode.env.clipboard?.writeText(fixCmd);
        void vscode.window.showInformationMessage(
          "Copied permission fix command. Run it in your terminal, then run 'VS Code FX: Install / Reload Effects'."
        );
      } else if (choice === "Use Custom CSS Instead") {
        await vscode.workspace
          .getConfiguration("vscodeFX")
          .update("installMethod", InstallMethod.CustomCSS, vscode.ConfigurationTarget.Global);
      }
      return;
    }

    const message = isPermissionError
      ? `VS Code FX needs permission to update "${workbenchDir}". Run VS Code once as Administrator and run "VS Code FX: Install / Reload Effects", or switch to Custom CSS.`
      : `VS Code FX could not patch workbench.html directly (${result.errorMessage || "unknown error"}).`;

    const choice = await vscode.window.showErrorMessage(message, "Use Custom CSS Instead");
    if (choice === "Use Custom CSS Instead") {
      await vscode.workspace
        .getConfiguration("vscodeFX")
        .update("installMethod", InstallMethod.CustomCSS, vscode.ConfigurationTarget.Global);
    }
  }

  /**
   * Install generated CSS/JS using the active install method.
   */
  async install(cssPath: string, jsPath: string, skipCheck: boolean = false): Promise<boolean> {
    if (this.method === InstallMethod.BuiltIn) {
      const result = installBuiltInPatch(vscode.env.appRoot, cssPath, jsPath);
      if (!result.ok) {
        await this.reportBuiltInFailure(result);
        return false;
      }
      return true;
    }

    const available = await this.ensureHelperInstalled(skipCheck);
    if (!available) return false;

    const cssUri = toFileUri(cssPath);
    const jsUri = toFileUri(jsPath);

    const vsConfig = vscode.workspace.getConfiguration();
    const currentImports: string[] =
      vsConfig.get<string[]>(this.helperConfig.importSetting) || [];

    const filtered = currentImports.filter(
      (uri) => !isManagedImportUri(uri, [cssUri, jsUri])
    );
    filtered.push(cssUri, jsUri);

    await vsConfig.update(
      this.helperConfig.importSetting,
      filtered,
      vscode.ConfigurationTarget.Global
    );

    try {
      await vscode.commands.executeCommand(this.helperConfig.installCommand);
    } catch (err) {
      vscode.window.showErrorMessage(
        `Failed to run "${this.helperConfig.installCommand}": ${err}`
      );
      return false;
    }

    if (this.areEffectsInstalled(cssPath, jsPath) === false) {
      vscode.window.showErrorMessage(
        "VS Code FX: The loader did not inject the current effects. Check the Custom CSS and JS Loader notifications and file permissions."
      );
      return false;
    }

    return true;
  }

  /**
   * Uninstall from the active install method.
   */
  async uninstall(managedPaths: readonly string[] = []): Promise<void> {
    if (this.method === InstallMethod.BuiltIn) {
      uninstallBuiltInPatch(vscode.env.appRoot);
      return;
    }

    const vsConfig = vscode.workspace.getConfiguration();
    const currentImports: string[] =
      vsConfig.get<string[]>(this.helperConfig.importSetting) || [];
    const managedUris = managedPaths.map((filePath) => toFileUri(filePath));

    const filtered = currentImports.filter(
      (uri) => !isManagedImportUri(uri, managedUris)
    );

    await vsConfig.update(
      this.helperConfig.importSetting,
      filtered,
      vscode.ConfigurationTarget.Global
    );

    // Keep other non-FX Custom CSS/APC imports active instead of disabling the helper.
    const command =
      filtered.length > 0
        ? this.helperConfig.installCommand
        : this.helperConfig.uninstallCommand;
    try {
      await vscode.commands.executeCommand(command);
    } catch {
      // Silent — helper extension might not be installed
    }
  }

  /**
   * Switch to a different install method. Uninstalls from the old method first.
   */
  async switchMethod(
    newMethod: InstallMethod,
    managedPaths: readonly string[] = []
  ): Promise<void> {
    await this.uninstall(managedPaths);
    this.method = newMethod;

    const reload = await vscode.window.showInformationMessage(
      `Switched to "${newMethod}". Reload VS Code and run "VS Code FX: Install / Reload Effects" to finish switching.`,
      "Reload"
    );
    if (reload === "Reload") {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  /**
   * Default first-time install method: Built-in direct patching (no helper needed).
   */
  static detectDefaultMethod(): InstallMethod {
    return InstallMethod.BuiltIn;
  }
}
