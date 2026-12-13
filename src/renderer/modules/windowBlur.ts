import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

/**
 * OS window-blur focus dimming bridge.
 * Toggles `fx-window-blurred` on `document.body` when the VS Code window loses
 * or regains OS focus, only mounted when focusDimming trigger includes windowBlur.
 */
export function mountWindowBlur(runtime: WorkbenchRuntime): FxDisposable {
  function setBlurred(blurred: boolean): void {
    if (runtime.isDisposed || !document.body) return;
    if (blurred) document.body.classList.add("fx-window-blurred");
    else document.body.classList.remove("fx-window-blurred");
  }

  const opts = { signal: runtime.signal };
  window.addEventListener("blur", () => setBlurred(true), opts);
  window.addEventListener("focus", () => setBlurred(false), opts);

  return {
    dispose() {
      document.body?.classList.remove("fx-window-blurred");
    },
  };
}
