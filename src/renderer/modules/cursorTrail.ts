import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox } from "../types";

const MAX_GHOSTS = 6;

/**
 * Event-driven cursor trail.
 * Spawns fading ghost copies only when an editor cursor actually moves —
 * zero idle requestAnimationFrame polling, split-editor aware, and WAAPI-driven.
 */
export function mountCursorTrail(runtime: WorkbenchRuntime): FxDisposable {
  const lastRects = new WeakMap<Element, RectBox>();
  const ghosts = new Map<HTMLDivElement, Animation>();
  let pendingEditor: Element | null = null;
  let frame: number | undefined;
  let disposed = false;

  function removeGhost(ghost: HTMLDivElement): void {
    ghosts.get(ghost)?.cancel();
    ghosts.delete(ghost);
    ghost.remove();
  }

  function clear(): void {
    for (const ghost of Array.from(ghosts.keys())) removeGhost(ghost);
  }

  function spawnGhost(rect: RectBox, editor: Element): void {
    while (ghosts.size >= MAX_GHOSTS) {
      const oldest = ghosts.keys().next().value;
      if (oldest) removeGhost(oldest);
      else break;
    }

    const accent = runtime.getAccentColor(editor);
    const duration = runtime.getDuration("--fx-cursor-trail-duration", 350, 80, 1200);
    const ghost = document.createElement("div");
    ghost.className = "fx-ephemeral fx-cursor-trail-ghost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      background: accent,
      opacity: "0.5",
      pointerEvents: "none",
      zIndex: "2147483646",
      boxShadow: `0 0 6px ${accent}`,
      willChange: "opacity",
    });
    document.body.appendChild(ghost);

    const animation = ghost.animate([{ opacity: 0.5 }, { opacity: 0 }], {
      duration,
      easing: "ease-out",
    });
    ghosts.set(ghost, animation);
    animation.onfinish = () => {
      if (ghosts.get(ghost) === animation) removeGhost(ghost);
    };
  }

  function sampleCursor(editor: Element): void {
    if (!runtime.isMotionAllowed(editor) || !editor.isConnected) return;
    const cursor = editor.querySelector(".cursor");
    const rect = runtime.getRect(cursor);
    if (!rect) return;

    const previous = lastRects.get(editor);
    if (
      previous &&
      (Math.abs(rect.left - previous.left) > 1 || Math.abs(rect.top - previous.top) > 1)
    ) {
      spawnGhost(previous, editor);
    }
    lastRects.set(editor, rect);
  }

  function scheduleSample(editor: Element | null): void {
    if (disposed || !editor || !runtime.isMotionAllowed(editor)) return;
    pendingEditor = editor;
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const target = pendingEditor;
      pendingEditor = null;
      if (target && !disposed) sampleCursor(target);
    });
  }

  function resolveEditorFromEvent(event: Event): Element | null {
    if (!(event.target instanceof Element)) return null;
    return event.target.closest(".monaco-editor");
  }

  const options = { capture: true, passive: true, signal: runtime.signal };
  for (const type of ["keydown", "pointerdown", "pointerup"] as const) {
    document.addEventListener(
      type,
      (event) => {
        const editor = resolveEditorFromEvent(event);
        if (editor) scheduleSample(editor);
      },
      options
    );
  }

  const subs: FxDisposable[] = [];
  subs.push(
    runtime.onWorkbenchMutation((records) => {
      for (const record of records) {
        const target =
          record.target instanceof Element ? record.target : record.target.parentElement;
        if (!target) continue;
        if (target.matches(".cursor") || target.closest(".cursors-layer")) {
          const editor = target.closest(".monaco-editor");
          if (editor) {
            scheduleSample(editor);
            return;
          }
        }
      }
    })
  );
  subs.push(runtime.onAccessibilityChange(clear));

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      pendingEditor = null;
      clear();
    },
  };
}
