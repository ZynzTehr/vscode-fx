import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const MAX_RIPPLES = 8;
const RIPPLE_SIZE = 60;
const EDITOR_CLICK_AREA = [
  ".monaco-editor .view-lines",
  ".monaco-editor .margin-view-overlays",
  ".monaco-editor .lines-content",
].join(", ");

/**
 * Cursor Click Ripple.
 * Blooms outward on primary left-clicks in editor code areas using WAAPI
 * with full reduced-motion, forced-colors, high-contrast, and dispose cleanup.
 */
export function mountCursorRipple(runtime: WorkbenchRuntime): FxDisposable {
  const active = new Map<HTMLDivElement, Animation>();

  function removeRipple(node: HTMLDivElement): void {
    active.get(node)?.cancel();
    active.delete(node);
    node.remove();
  }

  function clear(): void {
    for (const node of Array.from(active.keys())) removeRipple(node);
  }

  function spawnRipple(x: number, y: number, editor: Element): void {
    while (active.size >= MAX_RIPPLES) {
      const oldest = active.keys().next().value;
      if (oldest) removeRipple(oldest);
      else break;
    }

    const accent = runtime.getAccentColor(editor);
    const ripple = document.createElement("div");
    ripple.className = "fx-ephemeral fx-cursor-ripple";
    ripple.setAttribute("aria-hidden", "true");
    ripple.inert = true;
    Object.assign(ripple.style, {
      position: "fixed",
      left: `${x - RIPPLE_SIZE / 2}px`,
      top: `${y - RIPPLE_SIZE / 2}px`,
      width: `${RIPPLE_SIZE}px`,
      height: `${RIPPLE_SIZE}px`,
      borderRadius: "50%",
      border: `2px solid ${accent}`,
      boxShadow: `0 0 12px ${accent}, inset 0 0 8px ${accent}`,
      pointerEvents: "none",
      zIndex: "2147483646",
      willChange: "transform, opacity",
    });
    document.body.appendChild(ripple);

    const animation = ripple.animate(
      [
        { transform: "scale(0.1)", opacity: 0.7 },
        { transform: "scale(1)", opacity: 0 },
      ],
      { duration: 450, easing: "cubic-bezier(.22, 1, .36, 1)" }
    );
    active.set(ripple, animation);
    animation.onfinish = () => {
      if (active.get(ripple) === animation) removeRipple(ripple);
    };
  }

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      if (!(e.target instanceof Element)) return;
      const area = e.target.closest(EDITOR_CLICK_AREA);
      const editor = area?.closest(".monaco-editor");
      if (!editor || !runtime.isMotionAllowed(editor)) return;
      spawnRipple(e.clientX, e.clientY, editor);
    },
    { capture: true, passive: true, signal: runtime.signal }
  );

  const a11ySub = runtime.onAccessibilityChange(clear);

  return {
    dispose() {
      a11ySub.dispose();
      clear();
    },
  };
}
