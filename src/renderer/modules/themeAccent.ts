import { parseCssColorToRgba } from "../color";
import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const THEME_ACCENT_FALLBACKS = [
  "--vscode-textLink-foreground",
  "--vscode-activityBarBadge-background",
  "--vscode-button-background",
  "--vscode-editorCursor-foreground",
] as const;

/**
 * Prevents transparent theme `--vscode-focusBorder` values (e.g. `#00bfff00` or
 * `#00000000`, commonly used by dark themes to hide VS Code's focus outline)
 * from turning `--fx-accent` and all glows invisible.
 */
export function mountThemeAccent(runtime: WorkbenchRuntime): FxDisposable {
  let workbench: HTMLElement | null = null;
  let headObserver: MutationObserver | null = null;
  let appliedColor = "";
  let frame: number | undefined;
  let disposed = false;

  function clearOverride(): void {
    if (!appliedColor) return;
    document.documentElement?.style.removeProperty?.("--fx-accent-resolved");
    appliedColor = "";
  }

  function resolveVisibleAccent(wb: HTMLElement): string | null {
    const styles = getComputedStyle(wb);
    const focusRaw = styles.getPropertyValue("--vscode-focusBorder").trim();
    if (!focusRaw) return null;

    const focusColor = parseCssColorToRgba(focusRaw);
    if (!focusColor) return null;
    if (focusColor.a >= 0.25) return null; // Theme focusBorder is already visible.

    // Theme zeroed alpha on a real accent hue (e.g. rgba(0, 191, 255, 0)): promote to opaque.
    if (focusColor.r + focusColor.g + focusColor.b > 30) {
      return `rgb(${focusColor.r}, ${focusColor.g}, ${focusColor.b})`;
    }

    // Fully transparent black (#00000000 / transparent): pick first visible theme accent.
    for (const token of THEME_ACCENT_FALLBACKS) {
      const raw = styles.getPropertyValue(token).trim();
      if (!raw) continue;
      const parsed = parseCssColorToRgba(raw);
      if (parsed && parsed.a >= 0.25) {
        return `rgb(${parsed.r}, ${parsed.g}, ${parsed.b})`;
      }
    }

    return "#00bfff";
  }

  function sync(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;
    if (!runtime.hasBodyClass("fx-auto-accent")) {
      clearOverride();
      return;
    }

    const resolved = resolveVisibleAccent(workbench);
    if (!resolved) {
      clearOverride();
      return;
    }
    if (resolved !== appliedColor) {
      // Set on <html> (:root) so VS Code's AuxiliaryWindow (Process Explorer &
      // floating windows) automatically mirrors it onto aux.documentElement too.
      document.documentElement?.style.setProperty("--fx-accent-resolved", resolved);
      appliedColor = resolved;
    }
  }

  function schedule(): void {
    if (frame === undefined && !disposed) {
      frame = requestAnimationFrame(sync);
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    sync();

    // VS Code injects and updates color themes via <style class="contributedColorTheme">
    // in document.head after workbench startup, not as inline style on .monaco-workbench.
    if (document.head && typeof MutationObserver === "function") {
      headObserver = new MutationObserver(() => {
        if (!disposed) schedule();
      });
      headObserver.observe(document.head, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    window.addEventListener("load", () => schedule(), {
      once: true,
      signal: runtime.signal,
    });

    subs.push(
      runtime.onWorkbenchMutation((records) => {
        for (const record of records) {
          if (
            record.target === workbench &&
            record.type === "attributes" &&
            (record.attributeName === "style" || record.attributeName === "class")
          ) {
            schedule();
            return;
          }
        }
      })
    );
    subs.push(runtime.onBodyClassChange(schedule));
  });

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      headObserver?.disconnect();
      headObserver = null;
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      clearOverride();
    },
  };
}
