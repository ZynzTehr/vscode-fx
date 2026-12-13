import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

interface ContainerSnapshot {
  order: Element[];
  positions: Map<Element, number>;
  scrollLeft: number;
}

/**
 * Tab strip FLIP motion.
 * Smoothly slides surviving neighboring tabs horizontally ONLY when tabs are
 * actually added, removed, or reordered inside `.tabs-container`. Uses layout
 * `offsetLeft` (immune to CSS `transform`, reload slide-in animations, in-flight
 * FLIP glides, and horizontal `scrollLeft`) so async icon/git/error badges and
 * reload settling never cause left-right tab jitter.
 */
export function mountTabMotion(runtime: WorkbenchRuntime): FxDisposable {
  const containerSnapshots = new Map<Element, ContainerSnapshot>();
  const activeAnimations = new Map<Element, Animation>();
  let workbench: HTMLElement | null = null;
  let frame: number | undefined;
  let dragging = false;
  let scrollUntil = 0;
  let disposed = false;

  const isEnabled = () =>
    !disposed &&
    runtime.isMotionAllowed(workbench) &&
    (runtime.hasBodyClass("fx-tabs-slide") ||
      runtime.hasBodyClass("fx-tabs-fade") ||
      runtime.hasBodyClass("fx-tabs-scale") ||
      runtime.hasBodyClass("fx-tabs-flip"));

  const getDuration = () => runtime.getDuration("--fx-tab-duration", 240, 80, 750);

  function cancelTab(tab: Element): void {
    activeAnimations.get(tab)?.cancel();
    activeAnimations.delete(tab);
  }

  function clearAll(): void {
    for (const animation of activeAnimations.values()) animation.cancel();
    activeAnimations.clear();
  }

  function sameTabOrder(prev: Element[], next: Element[]): boolean {
    if (prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i++) {
      if (prev[i] !== next[i]) return false;
    }
    return true;
  }

  function measureTabLeft(tab: Element, container: Element): number | null {
    const htmlTab = tab as HTMLElement;
    if (
      typeof htmlTab.offsetWidth === "number" &&
      htmlTab.offsetWidth > 0 &&
      typeof htmlTab.offsetLeft === "number"
    ) {
      const htmlContainer = container as HTMLElement;
      const base =
        htmlTab.offsetParent === htmlContainer.offsetParent &&
        typeof htmlContainer.offsetLeft === "number"
          ? htmlContainer.offsetLeft
          : 0;
      return htmlTab.offsetLeft - base;
    }
    const rect = runtime.getRect(tab);
    const containerRect = runtime.getRect(container);
    if (!rect || !containerRect) return null;
    const scrollLeft = (container as HTMLElement).scrollLeft || 0;
    return rect.left - containerRect.left + scrollLeft;
  }

  function snapshotContainer(container: Element): ContainerSnapshot {
    const order = Array.from(container.querySelectorAll(".tab"));
    const positions = new Map<Element, number>();
    for (const tab of order) {
      const left = measureTabLeft(tab, container);
      if (left !== null) positions.set(tab, left);
    }
    const scrollLeft = (container as HTMLElement).scrollLeft || 0;
    return { order, positions, scrollLeft };
  }

  function update(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;

    const containers = Array.from(
      workbench.querySelectorAll(".part.editor .tabs-container")
    );
    for (const [container] of containerSnapshots) {
      if (!containers.includes(container)) containerSnapshots.delete(container);
    }

    const canAnimate = isEnabled() && !dragging && runtime.now() >= scrollUntil;

    for (const container of containers) {
      const prev = containerSnapshots.get(container);
      const containerRect = runtime.getRect(container);
      const next = snapshotContainer(container);

      const listChanged = prev ? !sameTabOrder(prev.order, next.order) : false;
      const scrolled = prev ? Math.abs(next.scrollLeft - prev.scrollLeft) > 1 : false;

      if (prev && prev.order.length > 0 && listChanged && !scrolled && canAnimate && containerRect) {
        for (const [tab, currLeft] of next.positions) {
          const oldLeft = prev.positions.get(tab);
          if (oldLeft === undefined) continue;
          const deltaX = oldLeft - currLeft;
          if (Math.abs(deltaX) > 1 && Math.abs(deltaX) < containerRect.width) {
            cancelTab(tab);
            const animation = tab.animate(
              [{ transform: `translateX(${deltaX}px)` }, { transform: "translateX(0)" }],
              { duration: getDuration(), easing: "cubic-bezier(.2, .8, .2, 1)" }
            );
            activeAnimations.set(tab, animation);
            animation.onfinish = () => {
              if (activeAnimations.get(tab) === animation) {
                activeAnimations.delete(tab);
              }
            };
          }
        }
      }

      containerSnapshots.set(container, next);
    }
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
          if (record.type !== "childList") continue;
          const target = record.target instanceof Element ? record.target : null;
          if (!target) continue;
          if (
            target.matches(".tabs-container") ||
            [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(
              (node) =>
                node instanceof Element &&
                (node.matches(".tabs-container") || Boolean(node.querySelector(".tabs-container")))
            )
          ) {
            schedule();
            return;
          }
        }
      })
    );

    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isEnabled()) clearAll();
      })
    );

    const opts = { capture: true, passive: true, signal: runtime.signal };
    document.addEventListener(
      "dragstart",
      (e) => {
        if (e.target instanceof Element && e.target.closest(".tabs-container")) {
          dragging = true;
          clearAll();
        }
      },
      opts
    );
    for (const endType of ["dragend", "drop"] as const) {
      document.addEventListener(
        endType,
        () => {
          if (dragging) {
            dragging = false;
            schedule();
          }
        },
        opts
      );
    }
    for (const scrollType of ["scroll", "wheel"] as const) {
      document.addEventListener(
        scrollType,
        (e) => {
          if (e.target instanceof Element && e.target.closest(".tabs-container")) {
            scrollUntil = runtime.now() + 250;
            clearAll();
          }
        },
        opts
      );
    }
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
      containerSnapshots.clear();
    },
  };
}
