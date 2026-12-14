import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const LAYOUT_PROPS = new Set(["top", "left", "width", "height"]);

/**
 * Smooth Mode sash-drag & layout transition coordinator.
 * - Pauses layout transitions instantaneously while dragging a `.monaco-sash`
 *   divider so resizing stays 1:1 with the cursor.
 * - Synchronizes out-of-flow OverlayWebview containers (`[data-parent-flow-to-element-id]`,
 *   such as Markdown Preview and Antigravity Settings) frame-by-frame during
 *   `.split-view-view` / `.pane-body` transitions and once settled, because
 *   VS Code / Antigravity's `doLayoutWebviewOverElement()` measures
 *   `getBoundingClientRect()` synchronously before CSS transitions finish.
 * - Dispatches one debounced resize sync after split-view width/height glides
 *   finish so VS Code's CompositeBar and panels re-measure the final width.
 */
export function mountSmoothMode(runtime: WorkbenchRuntime): FxDisposable {
  let dragging = false;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let syncFrame: number | undefined;
  let syncUntil = 0;
  let lastResizeAt = -Infinity;
  const activeTransitions = new Map<Element, Set<string>>();

  function stopSyncLoop(): void {
    if (syncFrame !== undefined) {
      cancelAnimationFrame(syncFrame);
      syncFrame = undefined;
    }
    activeTransitions.clear();
  }

  function setDragging(active: boolean): void {
    if (dragging === active || !document.body) return;
    dragging = active;
    if (active) {
      stopSyncLoop();
      document.body.classList.add("fx-sash-dragging");
    } else {
      document.body.classList.remove("fx-sash-dragging");
    }
  }

  /**
   * Re-aligns every visible positioned OverlayWebview container over its anchor
   * element using the same rect + clip-path math as VS Code's
   * `doLayoutWebviewOverElement()`. Returns true if at least one overlay was synced.
   */
  function syncWebviewOverlays(): boolean {
    const overlays = Array.from(
      document.querySelectorAll("[data-parent-flow-to-element-id]")
    ) as HTMLElement[];
    if (overlays.length === 0) return false;

    let syncedAny = false;
    for (const container of overlays) {
      if (container.style.position !== "absolute") continue;
      if (
        container.style.visibility === "hidden" ||
        getComputedStyle(container).visibility === "hidden"
      ) {
        continue;
      }

      const anchorId = container.getAttribute("data-parent-flow-to-element-id");
      if (!anchorId) continue;
      const anchor = document.getElementById(anchorId);
      if (!anchor || !anchor.isConnected) continue;

      const editorPart = anchor.closest(".part.editor");
      let target: Element | null;
      if (editorPart) {
        target = anchor.parentElement;
      } else {
        const anchorRect = anchor.getBoundingClientRect();
        target =
          anchorRect.width > 1 && anchorRect.height > 1 ? anchor : anchor.parentElement;
      }
      const parent = container.parentElement;
      if (!target || !parent) continue;

      const r = target.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;

      const s = parent.getBoundingClientRect();
      const borderY = (s.height - parent.clientHeight) / 2;
      const borderX = (s.width - parent.clientWidth) / 2;

      container.style.top = `${r.top - s.top - borderY}px`;
      container.style.left = `${r.left - s.left - borderX}px`;
      container.style.width = `${r.width}px`;
      container.style.height = `${r.height}px`;

      const clipHost = editorPart || anchor.closest(".monaco-scrollable-element");
      if (clipHost) {
        const clip = clipHost.getBoundingClientRect();
        const top = Math.max(clip.top - r.top, 0);
        const right = Math.min(r.width, Math.max(r.width - (r.right - clip.right), 0));
        const bottom = Math.min(r.height, Math.max(r.height - (r.bottom - clip.bottom), 0));
        const left = Math.max(clip.left - r.left, 0);
        container.style.clipPath = `polygon(${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px)`;
      }
      syncedAny = true;
    }
    return syncedAny;
  }

  function stepWebviewSync(): void {
    syncFrame = undefined;
    if (dragging || runtime.isDisposed) {
      activeTransitions.clear();
      return;
    }
    const synced = syncWebviewOverlays();
    if (synced && activeTransitions.size > 0 && runtime.now() < syncUntil) {
      syncFrame = requestAnimationFrame(stepWebviewSync);
    } else if (runtime.now() >= syncUntil) {
      activeTransitions.clear();
    }
  }

  function scheduleWebviewSyncLoop(): void {
    if (dragging || runtime.isDisposed || syncFrame !== undefined) return;
    if (!document.querySelector("[data-parent-flow-to-element-id]")) return;
    syncFrame = requestAnimationFrame(stepWebviewSync);
  }

  function schedulePostTransitionSettle(dispatchResize: boolean): void {
    if (resizeTimer !== undefined) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = undefined;
      if (dragging || runtime.isDisposed) return;
      syncWebviewOverlays();
      if (
        dispatchResize &&
        runtime.now() - lastResizeAt >= 250 &&
        typeof Event === "function" &&
        typeof window.dispatchEvent === "function"
      ) {
        lastResizeAt = runtime.now();
        window.dispatchEvent(new Event("resize"));
      }
    }, 30);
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

  const onTransitionBegin = (event: Event) => {
    if (dragging) return;
    const propertyName = (event as TransitionEvent).propertyName;
    if (!LAYOUT_PROPS.has(propertyName)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches(".split-view-view, .pane-body")) {
      return;
    }
    let props = activeTransitions.get(target);
    if (!props) {
      props = new Set<string>();
      activeTransitions.set(target, props);
    }
    props.add(propertyName);
    const duration = runtime.getDuration("--fx-smooth-mode-duration", 200, 50, 1200);
    syncUntil = Math.max(syncUntil, runtime.now() + duration + 180);
    scheduleWebviewSyncLoop();
  };

  for (const type of ["transitionrun", "transitionstart"] as const) {
    document.addEventListener(type, onTransitionBegin, opts);
  }

  const onTransitionFinish = (event: Event) => {
    if (dragging) return;
    const propertyName = (event as TransitionEvent).propertyName;
    if (!LAYOUT_PROPS.has(propertyName)) return;
    const target = event.target;
    if (!(target instanceof Element) || !target.matches(".split-view-view, .pane-body")) {
      return;
    }
    const props = activeTransitions.get(target);
    if (props) {
      props.delete(propertyName);
      if (props.size === 0) activeTransitions.delete(target);
    }

    syncWebviewOverlays();
    if (activeTransitions.size === 0 && syncFrame !== undefined) {
      cancelAnimationFrame(syncFrame);
      syncFrame = undefined;
    }

    const isSplitResize =
      target.matches(".split-view-view") &&
      (propertyName === "width" || propertyName === "height");
    schedulePostTransitionSettle(isSplitResize);
  };

  for (const type of ["transitionend", "transitioncancel"] as const) {
    document.addEventListener(type, onTransitionFinish, opts);
  }

  return {
    dispose() {
      stopSyncLoop();
      if (resizeTimer !== undefined) {
        clearTimeout(resizeTimer);
        resizeTimer = undefined;
      }
      setDragging(false);
    },
  };
}
