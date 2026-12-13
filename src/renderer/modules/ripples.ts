import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const RIPPLE_CONTROLS = [
  ".part.editor .tabs-container .tab",
  ".monaco-button",
  ".action-item > .action-label",
  ".monaco-breadcrumb-item",
  ".statusbar-item-label",
  ".monaco-menu .action-item",
  ".pane-header",
  ".part.panel .terminal-tabs-entry",
  ".part.panel > .composite.title .action-item",
].join(",");

/**
 * Material Design click ripples on workbench controls.
 * Honors custom `--fx-ripple-color`, falling back to `--fx-accent` / theme focus border.
 */
export function mountRipples(runtime: WorkbenchRuntime): FxDisposable {
  const layers = new Map<HTMLDivElement, ReturnType<typeof setTimeout>>();

  function removeLayer(layer: HTMLDivElement): void {
    const timer = layers.get(layer);
    if (timer !== undefined) clearTimeout(timer);
    layers.delete(layer);
    layer.remove();
  }

  function clear(): void {
    for (const layer of Array.from(layers.keys())) removeLayer(layer);
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        !(event.target instanceof Element) ||
        !runtime.isMotionAllowed(event.target)
      ) {
        return;
      }
      if (event.target.closest('input, textarea, [contenteditable="true"]')) return;

      const target = event.target.closest(RIPPLE_CONTROLS);
      const workbench = target?.closest(".monaco-workbench");
      if (
        !target ||
        !workbench ||
        workbench.matches(".hc-black, .hc-light") ||
        target.closest('.disabled, [disabled], [aria-disabled="true"]')
      ) {
        return;
      }

      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      if (layers.size >= 8) {
        const oldest = layers.keys().next().value;
        if (oldest) removeLayer(oldest);
      }

      const layer = document.createElement("div");
      layer.className = "fx-ripple-layer";
      layer.setAttribute("aria-hidden", "true");
      Object.assign(layer.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        borderRadius: getComputedStyle(target).borderRadius || "0px",
      });

      const rippleColor =
        runtime.getCssVar("--fx-ripple-color", "", workbench) ||
        runtime.getAccentColor(workbench);
      layer.style.setProperty("--fx-ripple-color", rippleColor);

      const ripple = document.createElement("span");
      ripple.className = "fx-ripple";
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const size = 2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
      Object.assign(ripple.style, {
        width: `${size}px`,
        height: `${size}px`,
        left: `${x - size / 2}px`,
        top: `${y - size / 2}px`,
      });

      layer.appendChild(ripple);
      document.body.appendChild(layer);
      layers.set(
        layer,
        setTimeout(() => removeLayer(layer), 650)
      );
      ripple.addEventListener("animationend", () => removeLayer(layer), { once: true });
    },
    { capture: true, passive: true, signal: runtime.signal }
  );

  for (const type of ["scroll", "dragstart"] as const) {
    document.addEventListener(type, clear, {
      capture: true,
      passive: true,
      signal: runtime.signal,
    });
  }
  for (const type of ["resize", "blur"] as const) {
    window.addEventListener(type, clear, { signal: runtime.signal });
  }
  const a11ySub = runtime.onAccessibilityChange(clear);

  return {
    dispose() {
      a11ySub.dispose();
      clear();
    },
  };
}
