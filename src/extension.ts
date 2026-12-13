import * as vscode from "vscode";
import * as path from "path";
import { generateCSS, getOutputDir } from "./cssGenerator";
import { InstallMethod, InstallationManager } from "./installManager";
import { maybeShowRatingNudge } from "./ratingNudge";

const KEY_FIRST_TIME = "vscodeFX.firstTime";
const KEY_LAST_INSTALLED_HASH = "vscodeFX.lastInstalledHash";
const KEY_CORRUPT_NOTICE_SHOWN = "vscodeFX.corruptNoticeShown";

function parseInstallMethod(value: string | undefined): InstallMethod {
  if (value === InstallMethod.CustomCSS) return InstallMethod.CustomCSS;
  if (value === InstallMethod.ApcCustomize) return InstallMethod.ApcCustomize;
  return InstallMethod.BuiltIn;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const getConfig = () => vscode.workspace.getConfiguration("vscodeFX");

  // === Determine install method ===
  const isFirstTime = !context.globalState.get<boolean>(KEY_FIRST_TIME);
  const configuredMethod = getConfig().get<string>("installMethod");
  const method = configuredMethod
    ? parseInstallMethod(configuredMethod)
    : InstallationManager.detectDefaultMethod();

  if (isFirstTime) {
    await context.globalState.update(KEY_FIRST_TIME, true);
  }

  const installManager = new InstallationManager(method);

  // === Status bar ===
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  const refreshStatusBar = () => {
    const isEnabled = getConfig().get<boolean>("enabled") ?? true;
    statusBar.text = isEnabled ? "$(sparkle) FX" : "$(circle-slash) FX";
    statusBar.tooltip = `VS Code FX v${context.extension.packageJSON.version} — Click to toggle`;
    statusBar.command = isEnabled ? "vscodeFX.disable" : "vscodeFX.enable";
  };
  refreshStatusBar();
  statusBar.show();
  context.subscriptions.push(statusBar);

  // Serialize writes and patch operations so rapid toggles cannot race.
  let operationQueue: Promise<void> = Promise.resolve();
  let suppressConfigEvents = 0;

  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = operationQueue.then(task, task);
    operationQueue = next.catch(() => undefined);
    return next;
  };

  const promptReload = async (message: string, blocking: boolean): Promise<void> => {
    const prompt = vscode.window.showInformationMessage(message, "Reload").then((choice) => {
      if (choice === "Reload") {
        return vscode.commands.executeCommand("workbench.action.reloadWindow");
      }
      return undefined;
    });
    if (blocking) {
      await prompt;
    }
  };

  const formatInstallMessage = async (baseMessage: string): Promise<string> => {
    const alreadyWarned = context.globalState.get<boolean>(KEY_CORRUPT_NOTICE_SHOWN);
    if (!alreadyWarned) {
      await context.globalState.update(KEY_CORRUPT_NOTICE_SHOWN, true);
      return `${baseMessage} (If VS Code shows a "corrupt installation" banner after reload, click its gear icon → Don't Show Again.)`;
    }
    return baseMessage;
  };

  const applyEffects = async (options: {
    skipHelperCheck?: boolean;
    reloadMessage?: string;
    blockingPrompt?: boolean;
  }): Promise<boolean> => {
    let generated;
    try {
      generated = generateCSS(context);
    } catch (err) {
      vscode.window.showErrorMessage(`VS Code FX: Failed to generate effects: ${err}`);
      return false;
    }

    const success = await installManager.install(
      generated.cssPath,
      generated.jsPath,
      options.skipHelperCheck ?? false
    );

    if (success) {
      await context.globalState.update(KEY_LAST_INSTALLED_HASH, generated.hash);
      if (options.reloadMessage) {
        const message = await formatInstallMessage(options.reloadMessage);
        await promptReload(message, options.blockingPrompt ?? true);
      }
    }

    return success;
  };

  // === Generate CSS/JS from current settings and auto-install if stale ===
  let initial;
  try {
    initial = generateCSS(context);
  } catch (err) {
    vscode.window.showErrorMessage(`VS Code FX: Failed to generate effects: ${err}`);
  }

  let effectsActive = false;
  if (initial) {
    const isMasterEnabled = getConfig().get<boolean>("enabled") ?? true;
    const installed = installManager.areEffectsInstalled(initial.cssPath, initial.jsPath);
    const lastHash = context.globalState.get<string>(KEY_LAST_INSTALLED_HASH);

    effectsActive =
      isMasterEnabled &&
      (installed === true ||
        (installed === undefined &&
          installManager.hasConfiguredImports(initial.cssPath, initial.jsPath) &&
          lastHash === initial.hash));

    if (getConfig().get<boolean>("autoInstall") ?? true) {
      const needsInstall =
        installed === false ||
        (installed === undefined &&
          (!installManager.hasConfiguredImports(initial.cssPath, initial.jsPath) ||
            lastHash !== initial.hash));

      if (needsInstall) {
        const success = await installManager.install(
          initial.cssPath,
          initial.jsPath,
          !isFirstTime
        );
        if (success) {
          await context.globalState.update(KEY_LAST_INSTALLED_HASH, initial.hash);
          if (installed === false || (installed === undefined && !isFirstTime)) {
            const baseMsg = isFirstTime
              ? "VS Code FX is installed! Reload this window to activate effects."
              : "VS Code FX: Updated effects are installed. Reload this window to load them.";
            const msg = await formatInstallMessage(baseMsg);
            // Injection happens after this window loaded. Do not block activation on this toast.
            void promptReload(msg, false);
          }
        }
      }
    }
  }

  // === Listen for configuration changes ===
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration("vscodeFX")) {
        return;
      }

      refreshStatusBar();

      if (suppressConfigEvents > 0) {
        return;
      }

      void enqueue(async () => {
        const updatedConfig = getConfig();

        if (e.affectsConfiguration("vscodeFX.installMethod")) {
          const newMethod = parseInstallMethod(updatedConfig.get<string>("installMethod"));
          const outputDir = getOutputDir(context);
          await context.globalState.update(KEY_LAST_INSTALLED_HASH, undefined);
          await installManager.switchMethod(newMethod, [
            path.join(outputDir, "fx.css"),
            path.join(outputDir, "fx.js"),
          ]);
          return;
        }

        if (updatedConfig.get<boolean>("autoInstall") ?? true) {
          await applyEffects({
            reloadMessage: "VS Code FX: Effects updated. Reload to apply changes?",
            blockingPrompt: true,
          });
        } else {
          try {
            generateCSS(context);
          } catch (err) {
            vscode.window.showErrorMessage(`VS Code FX: Failed to generate effects: ${err}`);
          }
        }
      });
    })
  );

  // === Register commands ===
  const setMasterEnabled = async (enabled: boolean, message: string): Promise<void> => {
    await enqueue(async () => {
      suppressConfigEvents++;
      try {
        await getConfig().update("enabled", enabled, vscode.ConfigurationTarget.Global);
      } finally {
        suppressConfigEvents--;
      }
      refreshStatusBar();
      await applyEffects({
        reloadMessage: message,
        blockingPrompt: true,
      });
    });
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("vscodeFX.enable", () =>
      setMasterEnabled(true, "VS Code FX: All effects enabled! Reload to apply.")
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("vscodeFX.disable", () =>
      setMasterEnabled(false, "VS Code FX: All effects disabled. Reload to apply.")
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("vscodeFX.install", () =>
      enqueue(async () => {
        await applyEffects({
          reloadMessage: "VS Code FX: Effects installed! Reload to apply.",
          blockingPrompt: true,
        });
      })
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("vscodeFX.changeInstallMethod", async () => {
      const picked = await vscode.window.showQuickPick(
        [
          {
            label: InstallMethod.BuiltIn,
            description: "Direct CSP-safe injection — no helper extension needed (Recommended)",
          },
          {
            label: InstallMethod.CustomCSS,
            description: "Use Custom CSS and JS Loader extension",
          },
          {
            label: InstallMethod.ApcCustomize,
            description: "Legacy — Apc Customize UI++ extension",
          },
        ],
        { placeHolder: "Select CSS/JS injection method" }
      );
      if (picked) {
        await getConfig().update("installMethod", picked.label, vscode.ConfigurationTarget.Global);
      }
    })
  );

  // === Rating nudge (non-blocking, only when effects are confirmed active) ===
  void maybeShowRatingNudge(context, effectsActive);

  console.log(`VS Code FX v${context.extension.packageJSON.version} activated`);
}

export function deactivate(): void {
  // Cleanup handled by disposables
}
