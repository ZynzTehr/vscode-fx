import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

/**
 * Sidebar viewlet switch & accordion pane motion.
 * Animates composite view switches (Explorer / Search / Git / Extensions) and
 * expanding `.pane-body` accordion sections without touching Monaco's split heights.
 */
export function mountSidebarMotion(runtime: WorkbenchRuntime): FxDisposable {
  const activeViewlets = new Map<Element, string>();
  const paneExpanded = new Map<Element, boolean>();
  const activeAnimations = new Map<Element, Animation>();
  let workbench: HTMLElement | null = null;
  let frame: number | undefined;
  let initialized = false;
  let disposed = false;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-sidebar-motion") &&
    runtime.isMotionAllowed(workbench);

  const getDuration = () => {
    const speed = parseFloat(runtime.getCssVar("--fx-speed", "140")) || 140;
    return Math.max(100, Math.min(420, Math.round((speed / 140) * 180)));
  };

  function cancel(node: Element): void {
    activeAnimations.get(node)?.cancel();
    activeAnimations.delete(node);
  }

  function clearAll(): void {
    for (const animation of activeAnimations.values()) animation.cancel();
    activeAnimations.clear();
  }

  function animate(node: Element, frames: Keyframe[]): void {
    cancel(node);
    const animation = node.animate(frames, {
      duration: getDuration(),
      easing: "cubic-bezier(.16, 1, .3, 1)",
    });
    activeAnimations.set(node, animation);
    animation.onfinish = () => {
      if (activeAnimations.get(node) === animation) {
        activeAnimations.delete(node);
      }
    };
  }

  function updateViewlets(): void {
    if (!workbench) return;
    const hosts = Array.from(
      workbench.querySelectorAll(".part.sidebar, .part.auxiliarybar")
    );
    for (const [host] of activeViewlets) {
      if (!hosts.includes(host)) activeViewlets.delete(host);
    }

    for (const host of hosts) {
      const viewlet = Array.from(host.querySelectorAll(".composite.viewlet")).find(
        (node) => Boolean(runtime.getRect(node))
      );
      const id = viewlet
        ? viewlet.getAttribute("id") || viewlet.className
        : "";
      const prev = activeViewlets.get(host);

      // Only animate direct viewlet-to-viewlet switches (e.g. Explorer -> Search).
      // Opening/closing the sidebar itself is owned by smoothPanels.
      if (initialized && isEnabled() && viewlet && id && prev && prev !== id) {
        animate(viewlet, [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "translateY(0)" },
        ]);
      }
      activeViewlets.set(host, id);
    }
  }

  function updatePanes(): void {
    if (!workbench) return;
    const panes = Array.from(
      workbench.querySelectorAll(".part.sidebar .pane, .part.auxiliarybar .pane")
    );
    for (const [pane] of paneExpanded) {
      if (!panes.includes(pane)) {
        cancel(pane);
        paneExpanded.delete(pane);
      }
    }

    for (const pane of panes) {
      const expanded = pane.classList.contains("expanded");
      const prev = paneExpanded.get(pane);
      if (initialized && isEnabled() && prev === false && expanded) {
        const body = pane.querySelector(".pane-body");
        if (body && runtime.getRect(body)) {
          animate(body, [
            { opacity: 0, transform: "translateY(-6px)" },
            { opacity: 1, transform: "translateY(0)" },
          ]);
        }
      }
      paneExpanded.set(pane, expanded);
    }
  }

  function update(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;
    updateViewlets();
    updatePanes();
    initialized = true;
  }

  function schedule(): void {
    if (frame === undefined && !disposed) {
      frame = requestAnimationFrame(update);
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    update();

    subs.push(
      runtime.onWorkbenchMutation((records) => {
        for (const record of records) {
          const target =
            record.target instanceof Element ? record.target : record.target.parentElement;
          if (!target) continue;
          if (!target.closest(".part.sidebar, .part.auxiliarybar")) continue;
          if (target.closest(".explorer-folders-view .monaco-list-rows")) continue;
          schedule();
          return;
        }
      })
    );

    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isEnabled()) clearAll();
      })
    );
  });

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
      clearAll();
      activeViewlets.clear();
      paneExpanded.clear();
    },
  };
}
