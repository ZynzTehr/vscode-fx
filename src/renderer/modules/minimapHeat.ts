import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

interface EditPoint {
  pct: number;
  timestamp: number;
}

const MAX_EDITS = 40;
const FADE_MS = 30000;
const TICK_MS = 1000;

/**
 * Minimap Heat Glow.
 * Renders a fixed, inert overlay aligned to the active editor's minimap without
 * mutating Monaco's `.minimap` inline layout or polling while idle.
 */
export function mountMinimapHeat(runtime: WorkbenchRuntime): FxDisposable {
  const editsByEditor = new Map<Element, EditPoint[]>();
  let activeEditor: Element | null = null;
  let overlay: HTMLDivElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function removeOverlay(): void {
    overlay?.remove();
    overlay = null;
  }

  function stopTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function clear(): void {
    stopTimer();
    removeOverlay();
    editsByEditor.clear();
    activeEditor = null;
  }

  function ensureOverlay(): HTMLDivElement {
    if (overlay && overlay.isConnected) return overlay;
    overlay = document.createElement("div");
    overlay.className = "fx-ephemeral fx-minimap-heat-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.inert = true;
    Object.assign(overlay.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: "1000",
      mixBlendMode: "screen",
      opacity: "0.4",
      transition: "background 400ms ease",
    });
    document.body.appendChild(overlay);
    return overlay;
  }

  function scheduleTick(): void {
    if (disposed || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      render();
    }, TICK_MS);
  }

  function render(): void {
    if (disposed || !activeEditor || !activeEditor.isConnected) {
      removeOverlay();
      stopTimer();
      return;
    }
    if (!runtime.isMotionAllowed(activeEditor)) {
      removeOverlay();
      stopTimer();
      return;
    }

    const edits = editsByEditor.get(activeEditor);
    if (!edits || edits.length === 0) {
      removeOverlay();
      stopTimer();
      return;
    }

    const now = runtime.now();
    while (edits.length > 0 && now - edits[0].timestamp > FADE_MS) {
      edits.shift();
    }
    if (edits.length === 0) {
      editsByEditor.delete(activeEditor);
      removeOverlay();
      stopTimer();
      return;
    }

    const minimap = activeEditor.querySelector(".minimap");
    const minimapRect = runtime.getRect(minimap);
    if (!minimapRect) {
      removeOverlay();
      scheduleTick();
      return;
    }

    const el = ensureOverlay();
    Object.assign(el.style, {
      left: `${minimapRect.left}px`,
      top: `${minimapRect.top}px`,
      width: `${minimapRect.width}px`,
      height: `${minimapRect.height}px`,
    });

    // Bucket into 5% bands so gradients stay bounded and smooth.
    const buckets = new Map<number, number>();
    for (const edit of edits) {
      const age = (now - edit.timestamp) / FADE_MS;
      const intensity = Math.max(0, 1 - age) * 0.6;
      const band = Math.round(edit.pct / 5) * 5;
      buckets.set(band, Math.max(buckets.get(band) || 0, intensity));
    }

    const accent = runtime.getAccentColor(activeEditor);
    const gradients = Array.from(buckets.entries()).map(
      ([band, intensity]) =>
        `radial-gradient(circle at 50% ${band}%, color-mix(in srgb, ${accent} ${Math.round(
          intensity * 100
        )}%, transparent) 0%, transparent 30%)`
    );
    el.style.background = gradients.join(", ") || "transparent";
    scheduleTick();
  }

  function computeMinimapPct(editor: Element, cursorRect: DOMRect): number | null {
    const viewLines = editor.querySelector(".view-lines");
    const viewRect = viewLines ? runtime.getRect(viewLines) : null;
    if (!viewRect) return null;

    const viewportRatio = Math.max(
      0,
      Math.min(1, (cursorRect.top - viewRect.top) / viewRect.height)
    );

    const minimap = editor.querySelector(".minimap");
    const minimapRect = runtime.getRect(minimap);
    const slider = minimap?.querySelector(".minimap-slider");
    const sliderRect = runtime.getRect(slider);

    if (minimapRect && sliderRect) {
      const yInMinimap = sliderRect.top - minimapRect.top + viewportRatio * sliderRect.height;
      return Math.max(0, Math.min(100, (yInMinimap / minimapRect.height) * 100));
    }

    return viewportRatio * 100;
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

      const cursor = editor.querySelector(".cursor");
      if (!cursor) return;
      const cursorRect = cursor.getBoundingClientRect();
      if (cursorRect.width <= 0 || cursorRect.height <= 0) return;

      const pct = computeMinimapPct(editor, cursorRect);
      if (pct === null) return;

      let edits = editsByEditor.get(editor);
      if (!edits) {
        edits = [];
        editsByEditor.set(editor, edits);
      }
      edits.push({ pct, timestamp: runtime.now() });
      if (edits.length > MAX_EDITS) edits.shift();

      activeEditor = editor;
      render();
    },
    { capture: true, signal: runtime.signal }
  );

  window.addEventListener("resize", render, { signal: runtime.signal });
  const a11ySub = runtime.onAccessibilityChange(() => {
    if (!runtime.isMotionAllowed(activeEditor)) clear();
  });

  return {
    dispose() {
      disposed = true;
      a11ySub.dispose();
      clear();
    },
  };
}
