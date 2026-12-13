import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

/**
 * Smooth Mode sash-drag & post-transition layout coordinator.
 * - Pauses layout transitions instantaneously while dragging a `.monaco-sash`
 *   divider so resizing stays 1:1 with the cursor.
 * - Dispatches one debounced resize sync after split-view width/height glides
 *   finish so VS Code's CompositeBar and panels re-measure the final width
 *   instead of leaving header tabs overlapping title actions.
 */
export function mountSmoothMode(runtime: WorkbenchRuntime): FxDisposable {
  let dragging = false;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let lastResizeAt = -Infinity;

  function setDragging(active: boolean): void {
    if (dragging === active || !document.body) return;
    dragging = active;
    if (active) document.body.classList.add("fx-sash-dragging");
    else document.body.classList.remove("fx-sash-dragging");
  }

  const opts = { capture: true, passive: true, signal: runtime.signal };
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target instanceof Element && event.target.closest(".monaco-sash")) {
        setDragging(true);
      }
    },
    opts
  );

  for (const type of ["pointerup", "pointercancel"] as const) {
    document.addEventListener(type, () => setDragging(false), opts);
  }
  window.addEventListener("blur", () => setDragging(false), { signal: runtime.signal });

  document.addEventListener(
    "transitionend",
    (event) => {
      if (dragging) return;
      const propertyName = (event as TransitionEvent).propertyName;
      if (propertyName !== "width" && propertyName !== "height") return;
      if (!(event.target instanceof Element) || !event.target.matches(".split-view-view")) {
        return;
      }
      if (runtime.now() - lastResizeAt < 250) return;
      if (resizeTimer !== undefined) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = undefined;
        if (
          !dragging &&
          !runtime.isDisposed &&
          typeof Event === "function" &&
          typeof window.dispatchEvent === "function"
        ) {
          lastResizeAt = runtime.now();
          window.dispatchEvent(new Event("resize"));
        }
      }, 30);
    },
    opts
  );

  return {
    dispose() {
      if (resizeTimer !== undefined) {
        clearTimeout(resizeTimer);
        resizeTimer = undefined;
      }
      setDragging(false);
    },
  };
}
