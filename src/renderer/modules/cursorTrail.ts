import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox } from "../types";

const MAX_GHOSTS = 6;

/**
 * Event-driven cursor trail (DOM ghost afterimages).
 * Samples across a bounded glide window after cursor activity so gliding CSS
 * transitions leave a smooth streak of fading ghosts, then stops rAF completely
 * once settled (zero idle polling).
 */
export function mountCursorTrail(runtime: WorkbenchRuntime): FxDisposable {
  const lastRects = new WeakMap<Element, RectBox>();
  const ghosts = new Map<HTMLDivElement, Animation>();
  let activeEditor: Element | null = null;
  let watchUntil = 0;
  let frame: number | undefined;
  let disposed = false;

  function removeGhost(ghost: HTMLDivElement): void {
    ghosts.get(ghost)?.cancel();
    ghosts.delete(ghost);
    ghost.remove();
  }

  function clear(): void {
    watchUntil = 0;
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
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
      width: `${Math.max(rect.width, 2)}px`,
      height: `${rect.height}px`,
      background: accent,
      opacity: "0.55",
      pointerEvents: "none",
      zIndex: "2147483646",
      boxShadow: `0 0 6px ${accent}`,
      willChange: "opacity",
    });
    document.body.appendChild(ghost);

    const animation = ghost.animate([{ opacity: 0.55 }, { opacity: 0 }], {
      duration,
      easing: "ease-out",
    });
    ghosts.set(ghost, animation);
    animation.onfinish = () => {
      if (ghosts.get(ghost) === animation) removeGhost(ghost);
    };
  }

  function sampleCursor(editor: Element): boolean {
    if (!runtime.isMotionAllowed(editor) || !editor.isConnected) return false;
    const cursor = editor.querySelector(".cursor");
    const rect = runtime.getRect(cursor, 0);
    if (!rect) return false;

    const previous = lastRects.get(editor);
    let moved = false;
    if (
      previous &&
      (Math.abs(rect.left - previous.left) > 2 || Math.abs(rect.top - previous.top) > 2)
    ) {
      spawnGhost(previous, editor);
      moved = true;
    }
    lastRects.set(editor, rect);
    return moved;
  }

  function tick(): void {
    frame = undefined;
    if (disposed || !activeEditor?.isConnected) {
      watchUntil = 0;
      return;
    }
    sampleCursor(activeEditor);
    if (runtime.now() < watchUntil) {
      frame = requestAnimationFrame(tick);
    }
  }

  function armWatch(editor: Element | null): void {
    if (disposed || !editor || !runtime.isMotionAllowed(editor)) return;
    activeEditor = editor;
    const duration = runtime.getDuration("--fx-cursor-trail-duration", 350, 80, 1200);
    watchUntil = Math.max(watchUntil, runtime.now() + duration + 40);
    if (frame === undefined) {
      frame = requestAnimationFrame(tick);
    }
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
        if (editor) armWatch(editor);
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
            armWatch(editor);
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
      activeEditor = null;
      clear();
    },
  };
}
