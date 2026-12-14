import { WorkbenchRuntime } from "../runtime";
import {
  ElementSnapshot,
  captureSnapshot,
  createInertOverlay,
  restoreScrolls,
} from "../snapshot";
import { FxDisposable, RectBox } from "../types";

type PanelKind = "sidebar" | "auxiliarybar" | "panel";
type PanelEdge = "left" | "right" | "top" | "bottom";

interface PanelSnapshot extends ElementSnapshot {
  edge: PanelEdge;
}

interface PanelState {
  kind: PanelKind;
  element: HTMLElement;
  visible: boolean;
  animation: Animation | null;
  exit: HTMLDivElement | null;
  snapshot: PanelSnapshot | null;
}

const PANEL_TOGGLE_CONTROLS = [
  ".part.activitybar",
  ".command-center",
  ".layout-control",
  ".part.titlebar .action-label",
  ".part.panel .composite.title .action-label",
  ".part.sidebar .title-actions .action-label",
  ".part.auxiliarybar .title-actions .action-label",
].join(", ");

/**
 * Sidebar and panel entrance/exit motion.
 * Native commands, focus, and grid layout stay synchronous; only paint is animated.
 */
export function mountSmoothPanels(runtime: WorkbenchRuntime): FxDisposable {
  const states = new Map<PanelKind, PanelState>();
  let workbench: HTMLElement | null = null;
  let frame: number | undefined;
  let disposed = false;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-smooth-panels") &&
    runtime.isMotionAllowed(workbench);

  function rectOf(element: HTMLElement): RectBox | null {
    const rect = runtime.getRect(element);
    if (!rect) return null;
    return getComputedStyle(element).visibility !== "hidden" ? rect : null;
  }

  function edgeOf(state: PanelState, rect: RectBox): PanelEdge {
    const area = workbench!.getBoundingClientRect();
    if (
      state.kind !== "panel" ||
      (rect.height > area.height * 0.65 && rect.width < area.width * 0.45)
    ) {
      return rect.left + rect.width / 2 < area.left + area.width / 2 ? "left" : "right";
    }
    return rect.top + rect.height / 2 < area.top + area.height / 2 ? "top" : "bottom";
  }

  function keyframesFor(edge: PanelEdge): Keyframe[] {
    const horizontal = edge === "left" || edge === "right";
    const direction = edge === "left" || edge === "top" ? -1 : 1;
    return [
      {
        opacity: 0,
        transform: horizontal
          ? `translateX(${direction * 28}px)`
          : `translateY(${direction * 22}px)`,
      },
      { opacity: 1, transform: "translate(0, 0)" },
    ];
  }

  function getDuration(): number {
    // Reads from document.body first so preset --fx-speed overrides work in JS.
    const speed = parseFloat(runtime.getCssVar("--fx-speed", "140")) || 140;
    return Math.max(120, Math.min(700, (speed / 140) * 360));
  }

  function clearMotion(state: PanelState): void {
    state.animation?.cancel();
    state.animation = null;
    state.exit?.remove();
    state.exit = null;
  }

  function takeSnapshot(state: PanelState): void {
    const rect = rectOf(state.element);
    if (!rect) return;
    const base = captureSnapshot(state.element, rect);
    if (!base) return;
    state.snapshot = { ...base, edge: edgeOf(state, rect) };
  }

  function closePanel(state: PanelState): void {
    const saved = state.snapshot;
    state.snapshot = null;
    if (!saved || !workbench) return;

    const exit = createInertOverlay(workbench, "fx-panel-exit", saved.rect, "10000");
    for (const [prop, value] of Object.entries({
      position: "fixed",
      left: `${saved.rect.left}px`,
      top: `${saved.rect.top}px`,
      width: `${saved.rect.width}px`,
      height: `${saved.rect.height}px`,
      margin: "0",
      "z-index": "10000",
    })) {
      exit.style.setProperty(prop, value, "important");
    }
    saved.clone.style.cssText +=
      ";position:absolute!important;inset:0!important;width:100%!important;height:100%!important;";
    exit.appendChild(saved.clone);
    document.body.appendChild(exit);
    restoreScrolls(saved.scrolls);
    state.exit = exit;

    const animation = exit.animate(keyframesFor(saved.edge).reverse(), {
      duration: getDuration() * 0.85,
      easing: "cubic-bezier(.4, 0, .8, .2)",
    });
    state.animation = animation;
    animation.onfinish = () => {
      if (state.animation === animation) clearMotion(state);
    };
  }

  function update(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;

    for (const state of states.values()) {
      const rect = rectOf(state.element);
      const visible = Boolean(rect);
      if (visible !== state.visible) {
        clearMotion(state);
        if (isEnabled()) {
          if (visible && rect) {
            if (runtime.hasBodyClass("fx-smooth-mode")) {
              // Smooth Mode already transitions `.split-view-view` width/height
              // from 0 -> target; stacking a delayed translateX/Y slide snaps
              // the panel backward once the split transition finishes.
              takeSnapshot(state);
            } else {
              const animation = state.element.animate(keyframesFor(edgeOf(state, rect)), {
                duration: getDuration(),
                easing: "cubic-bezier(.16, 1, .3, 1)",
              });
              state.animation = animation;
              animation.onfinish = () => {
                if (state.animation === animation) {
                  state.animation = null;
                  takeSnapshot(state);
                }
              };
            }
          } else {
            closePanel(state);
          }
        }
        state.visible = visible;
      }
    }
  }

  function schedule(): void {
    if (frame === undefined && !disposed) {
      frame = requestAnimationFrame(update);
    }
  }

  function capture(event: Event): void {
    if (!isEnabled()) return;
    if (event.type === "keydown") {
      const keyEvent = event as KeyboardEvent;
      if (
        !(keyEvent.metaKey || keyEvent.ctrlKey) ||
        !["b", "j", "`", "w"].includes(keyEvent.key.toLowerCase())
      ) {
        return;
      }
    } else if (
      !(event.target instanceof Element) ||
      !event.target.closest(PANEL_TOGGLE_CONTROLS)
    ) {
      return;
    }

    for (const state of states.values()) {
      if (state.visible) takeSnapshot(state);
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    for (const kind of ["sidebar", "auxiliarybar", "panel"] as const) {
      const element = workbench.querySelector(`.part.${kind}`) as HTMLElement | null;
      if (element) {
        states.set(kind, {
          kind,
          element,
          visible: Boolean(rectOf(element)),
          animation: null,
          exit: null,
          snapshot: null,
        });
      }
    }

    subs.push(
      runtime.onWorkbenchMutation((records) => {
        const relevant = records.some(
          (record) =>
            record.target === workbench ||
            Array.from(states.values()).some(
              (state) =>
                record.target === state.element || record.target.contains(state.element)
            )
        );
        if (relevant) schedule();
      })
    );

    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isEnabled()) {
          for (const state of states.values()) clearMotion(state);
        }
      })
    );

    const options = { capture: true, signal: runtime.signal };
    document.addEventListener("pointerdown", capture, options);
    document.addEventListener("keydown", capture, options);

    // Baseline fallback for non-pointer panel commands.
    for (const state of states.values()) {
      if (state.visible && isEnabled()) takeSnapshot(state);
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
      for (const state of states.values()) clearMotion(state);
      states.clear();
    },
  };
}
