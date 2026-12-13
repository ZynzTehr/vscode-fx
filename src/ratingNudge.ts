import * as vscode from "vscode";

const MARKETPLACE_REVIEW_URL =
  "https://marketplace.visualstudio.com/items?itemName=VSCodeFX.vscode-fx&ssr=false#review-details";

const KEY_INSTALL_DATE = "vscodeFX.installDate";
const KEY_ACTIVATION_COUNT = "vscodeFX.activationCount";
const KEY_NUDGE_DISMISSED = "vscodeFX.nudgeDismissed";

// Show the nudge after 3 days AND 3 confirmed working sessions.
const MIN_DAYS = 3;
const MIN_ACTIVATIONS = 3;

/**
 * Checks whether it's time to show a gentle rating nudge.
 * Only counts sessions where effects are actually installed and active so
 * users whose setup failed are never prompted.
 */
export async function maybeShowRatingNudge(
  context: vscode.ExtensionContext,
  effectsActive: boolean
): Promise<void> {
  if (!effectsActive) {
    return;
  }

  const state = context.globalState;

  if (state.get<boolean>(KEY_NUDGE_DISMISSED)) {
    return;
  }

  let installDate = state.get<number>(KEY_INSTALL_DATE);
  if (!installDate) {
    installDate = Date.now();
    await state.update(KEY_INSTALL_DATE, installDate);
  }

  const count = (state.get<number>(KEY_ACTIVATION_COUNT) || 0) + 1;
  await state.update(KEY_ACTIVATION_COUNT, count);

  const daysSinceInstall = (Date.now() - installDate) / (1000 * 60 * 60 * 24);
  if (daysSinceInstall < MIN_DAYS || count < MIN_ACTIVATIONS) {
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    "Enjoying VS Code FX? A quick rating on the Marketplace helps others discover it.",
    "Rate It",
    "Remind Me Later",
    "Don't Ask Again"
  );

  if (choice === "Rate It") {
    await vscode.env.openExternal(vscode.Uri.parse(MARKETPLACE_REVIEW_URL));
    await state.update(KEY_NUDGE_DISMISSED, true);
  } else if (choice === "Don't Ask Again") {
    await state.update(KEY_NUDGE_DISMISSED, true);
  } else {
    await state.update(KEY_ACTIVATION_COUNT, 0);
  }
}
