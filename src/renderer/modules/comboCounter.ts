import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const RESET_DELAY_MS = 2000;
const FADE_CLEAR_MS = 200;
const MIN_DISPLAY = 3;

/**
 * Typing Combo Counter.
 * Strictly scoped to Monaco editor typing (ignores terminal/search/command inputs),
 * tracks active split editor cursor, and cancels both fade and reset timers properly.
 */
export function mountComboCounter(runtime: WorkbenchRuntime): FxDisposable {
  let combo = 0;
  let fadeTimer: ReturnType<typeof setTimeout> | undefined;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  let counterEl: HTMLDivElement | null = null;

  function cancelTimers(): void {
    if (fadeTimer !== undefined) {
      clearTimeout(fadeTimer);
      fadeTimer = undefined;
    }
    if (clearTimer !== undefined) {
      clearTimeout(clearTimer);
      clearTimer = undefined;
    }
  }

  function removeCounter(): void {
    counterEl?.remove();
    counterEl = null;
  }

  function reset(): void {
    cancelTimers();
    removeCounter();
    combo = 0;
  }

  function ensureCounter(): HTMLDivElement {
    if (counterEl && counterEl.isConnected) return counterEl;
    counterEl = document.createElement("div");
    counterEl.className = "fx-ephemeral fx-combo-counter";
    counterEl.setAttribute("aria-hidden", "true");
    counterEl.inert = true;
    Object.assign(counterEl.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: "2147483647",
      fontFamily: "JetBrains Mono, Menlo, Consolas, monospace",
      fontWeight: "700",
      fontSize: "14px",
      opacity: "0",
      transition: "opacity 150ms ease, transform 150ms ease",
      textShadow: "0 0 8px currentColor",
      whiteSpace: "nowrap",
    });
    document.body.appendChild(counterEl);
    return counterEl;
  }

  function updateDisplay(editor: Element): void {
    const cursor = editor.querySelector(".cursor");
    const rect = runtime.getRect(cursor, 0);
    if (!rect) return;

    const el = ensureCounter();
    if (combo < MIN_DISPLAY) {
      el.style.opacity = "0";
      return;
    }

    const accent = runtime.getAccentColor(editor);
    const tier = combo < 10 ? 0 : combo < 25 ? 1 : combo < 50 ? 2 : 3;
    const colors = [accent, "#ffa500", "#ff4500", "#ff0040"];
    const labels = ["", "Nice!", "On Fire!", "UNSTOPPABLE!"];
    const scales = [1, 1.1, 1.2, 1.4];

    el.style.color = colors[tier];
    el.textContent = labels[tier] ? `${combo}x ${labels[tier]}` : `${combo}x`;
    el.style.transform = `scale(${scales[tier]})`;
    el.style.left = `${rect.right + 12}px`;
    el.style.top = `${rect.top - 4}px`;
    el.style.opacity = "0.85";
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length > 1 && !["Backspace", "Delete", "Enter", "Tab"].includes(e.key)) return;
      if (!(e.target instanceof Element)) return;

      const input = e.target.closest(".inputarea, .native-edit-context");
      const editor = input?.closest(".monaco-editor");
      if (!editor || !runtime.isMotionAllowed(editor)) return;

      combo++;
      cancelTimers();
      fadeTimer = setTimeout(() => {
        fadeTimer = undefined;
        if (counterEl) {
          counterEl.style.opacity = "0";
          counterEl.style.transform = "scale(0.8)";
        }
        clearTimer = setTimeout(() => {
          clearTimer = undefined;
          combo = 0;
        }, FADE_CLEAR_MS);
      }, RESET_DELAY_MS);

      updateDisplay(editor);
    },
    { capture: true, signal: runtime.signal }
  );

  const a11ySub = runtime.onAccessibilityChange(() => {
    if (!runtime.isMotionAllowed()) reset();
  });

  return {
    dispose() {
      a11ySub.dispose();
      reset();
    },
  };
}
