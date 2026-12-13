import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox, TerminalWrapperElement, XtermLike } from "../types";

type ActivityKind = "typing" | "output" | "paste" | "newline";

interface LightSlot {
  node: HTMLDivElement;
  animation?: Animation;
}

interface ActivityState {
  node: TerminalWrapperElement;
  raw?: XtermLike;
  layers: Map<ActivityKind, LightSlot>;
  subscriptions: FxDisposable[];
  frame?: number;
  pending: ActivityKind | "";
  lastTyping: number;
  lastOutput: number;
  inputUntil: number;
  enterUntil: number;
  pasteUntil: number;
}

interface TerminalGeometry {
  pane: RectBox;
  screen: RectBox;
  width: number;
  height: number;
  x: number;
  y: number;
}

/**
 * Readable terminal activity lights. Keeps the terminal canvas stationary:
 * transient, noninteractive lights acknowledge input and rate-limited output.
 */
export function mountTerminalActivity(runtime: WorkbenchRuntime): FxDisposable {
  const states = new Map<TerminalWrapperElement, ActivityState>();
  let workbench: HTMLElement | null = null;
  let discoveryFrame: number | undefined;
  let disposed = false;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-terminal-activity") &&
    runtime.isMotionAllowed(workbench);

  const speedScale = () => {
    // Reads from document.body so preset --fx-speed overrides apply here too.
    const raw = parseFloat(runtime.getCssVar("--fx-speed", "140")) || 140;
    return Math.max(0.6, Math.min(1.5, raw / 140));
  };

  function geometryOf(state: ActivityState): TerminalGeometry | null {
    if (
      !isEnabled() ||
      !state.node.isConnected ||
      state.raw?.buffer?.active?.type === "alternate" ||
      state.raw?.hasSelection?.()
    ) {
      return null;
    }
    const buffer = state.raw?.buffer?.active;
    // Pause activity while viewing scrollback, even if output continues.
    if (!buffer || buffer.viewportY !== buffer.baseY) return null;

    const screen = state.node.querySelector(".xterm-screen");
    const screenRect = runtime.getRect(screen);
    const paneRect = runtime.getRect(state.node);
    const cols = state.raw?.cols;
    const rows = state.raw?.rows;
    if (!screenRect || !paneRect || !cols || !rows) return null;

    return {
      pane: paneRect,
      screen: screenRect,
      width: screenRect.width / cols,
      height: screenRect.height / rows,
      x: Math.min(cols - 1, Math.max(0, buffer.cursorX)),
      y: Math.min(rows - 1, Math.max(0, buffer.cursorY)),
    };
  }

  function removeLight(state: ActivityState, kind: ActivityKind): void {
    const slot = state.layers.get(kind);
    if (!slot) return;
    slot.animation?.cancel();
    slot.node.remove();
    state.layers.delete(kind);
  }

  function clearState(state: ActivityState): void {
    for (const kind of Array.from(state.layers.keys())) removeLight(state, kind);
    if (state.frame !== undefined) {
      cancelAnimationFrame(state.frame);
      state.frame = undefined;
    }
    state.pending = "";
    state.enterUntil = 0;
    state.pasteUntil = 0;
  }

  function paint(state: ActivityState, kind: ActivityKind): void {
    const g = geometryOf(state);
    if (!g || !workbench) {
      clearState(state);
      return;
    }

    // Reuse one light element per channel instead of creating DOM per character.
    let slot = state.layers.get(kind);
    if (!slot) {
      const node = document.createElement("div");
      node.className = `${workbench.className} fx-terminal-activity-light fx-terminal-activity-${kind}`;
      node.inert = true;
      node.setAttribute("aria-hidden", "true");
      document.body.appendChild(node);
      slot = { node };
      state.layers.set(kind, slot);
    }

    slot.animation?.cancel();
    const { node } = slot;
    let frames: Keyframe[];
    let duration: number;

    if (kind === "typing") {
      Object.assign(node.style, {
        left: `${g.screen.left + g.x * g.width}px`,
        top: `${g.screen.top + (g.y + 1) * g.height - 1}px`,
        width: `${g.width}px`,
        height: "1px",
      });
      frames = [
        { opacity: 0.8, transform: "scaleX(.6)" },
        { opacity: 0, transform: "scaleX(1.5)" },
      ];
      duration = 140 * speedScale();
    } else if (kind === "output") {
      Object.assign(node.style, {
        left: `${g.pane.right - 2}px`,
        top: `${g.pane.top + 5}px`,
        width: "2px",
        height: `${Math.max(1, g.pane.height - 10)}px`,
      });
      frames = [
        { opacity: 0, backgroundPosition: "0 100%" },
        { opacity: 0.45, offset: 0.25 },
        { opacity: 0, backgroundPosition: "0 -100%" },
      ];
      duration = 650 * speedScale();
    } else {
      const isPaste = kind === "paste";
      Object.assign(node.style, {
        left: `${g.screen.left}px`,
        top: `${isPaste ? g.screen.bottom - 2 : g.screen.top + (g.y + 1) * g.height - 1}px`,
        width: `${Math.min(g.screen.width, isPaste ? 220 : 110)}px`,
        height: "1px",
      });
      frames = [
        { opacity: 0, transform: "scaleX(.2)" },
        { opacity: 0.85, transform: "scaleX(1)", offset: 0.3 },
        { opacity: 0, transform: "scaleX(1)" },
      ];
      duration = (isPaste ? 320 : 220) * speedScale();
    }

    const animation = node.animate(frames, {
      duration,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    slot.animation = animation;
    animation.onfinish = () => {
      if (state.layers.get(kind)?.animation === animation) {
        removeLight(state, kind);
      }
    };
  }

  function schedulePaint(state: ActivityState): void {
    if (state.frame !== undefined) return;
    state.frame = requestAnimationFrame(() => {
      state.frame = undefined;
      const pending = state.pending;
      state.pending = "";
      if (pending) paint(state, pending);
    });
  }

  function handleInput(state: ActivityState, data: string): void {
    if (!isEnabled()) return;
    state.inputUntil = runtime.now() + 220;
    // Inspect only control/length info; never retain or log command text.
    if (
      runtime.now() < state.pasteUntil ||
      data.startsWith("\x1b[200~") ||
      (data.length > 1 && !data.startsWith("\x1b"))
    ) {
      state.pending = "paste";
      state.pasteUntil = 0;
      state.enterUntil = 0;
    } else if (data === "\r" || data === "\n") {
      state.enterUntil = runtime.now() + 700;
      removeLight(state, "typing");
      return;
    } else if (data.length === 1 && (data >= " " || data === "\x7f" || data === "\b")) {
      if (runtime.now() - state.lastTyping < 65) return;
      state.lastTyping = runtime.now();
      state.pending = "typing";
    } else {
      return;
    }
    removeLight(state, "output");
    schedulePaint(state);
  }

  function handleWritten(state: ActivityState): void {
    if (!isEnabled()) return;
    if (state.enterUntil > runtime.now()) {
      state.enterUntil = 0;
      state.pending = "newline";
      schedulePaint(state);
      return;
    }
    if (
      state.pending ||
      runtime.now() < state.inputUntil ||
      runtime.now() - state.lastOutput < 1000
    ) {
      return;
    }
    state.lastOutput = runtime.now();
    state.pending = "output";
    schedulePaint(state);
  }

  function attachTerminal(state: ActivityState): void {
    const raw = state.node.xterm;
    if (!raw || raw === state.raw) return;
    for (const sub of state.subscriptions) sub.dispose();
    state.subscriptions = [];
    clearState(state);
    state.raw = raw;
    state.inputUntil = runtime.now() + 300; // Restored screen/initial prompt is quiet.
    state.lastOutput = runtime.now();

    if (typeof raw.onData === "function") {
      state.subscriptions.push(raw.onData((data) => handleInput(state, data)));
    }
    if (typeof raw.onWriteParsed === "function") {
      state.subscriptions.push(raw.onWriteParsed(() => handleWritten(state)));
    }
    if (typeof raw.onSelectionChange === "function") {
      state.subscriptions.push(
        raw.onSelectionChange(() => {
          if (raw.hasSelection?.()) clearState(state);
        })
      );
    }
    if (typeof raw.onScroll === "function") {
      state.subscriptions.push(
        raw.onScroll(() => {
          if (raw.buffer?.active?.viewportY !== raw.buffer?.active?.baseY) {
            clearState(state);
          }
        })
      );
    }
    if (typeof raw.buffer?.onBufferChange === "function") {
      state.subscriptions.push(raw.buffer.onBufferChange(() => clearState(state)));
    }
  }

  function discover(): void {
    discoveryFrame = undefined;
    if (disposed || !workbench?.isConnected) return;
    const nodes = Array.from(
      workbench.querySelectorAll(".terminal-wrapper")
    ) as TerminalWrapperElement[];

    for (const [node, state] of states) {
      if (!nodes.includes(node)) {
        clearState(state);
        for (const sub of state.subscriptions) sub.dispose();
        states.delete(node);
      }
    }

    for (const node of nodes) {
      let state = states.get(node);
      if (!state) {
        state = {
          node,
          layers: new Map(),
          subscriptions: [],
          pending: "",
          lastTyping: -Infinity,
          lastOutput: runtime.now(),
          inputUntil: 0,
          enterUntil: 0,
          pasteUntil: 0,
        };
        states.set(node, state);
      }
      attachTerminal(state);
      if (!geometryOf(state)) {
        clearState(state);
      } else {
        for (const kind of Array.from(state.layers.keys())) removeLight(state, kind);
      }
    }
  }

  function scheduleDiscovery(): void {
    if (discoveryFrame === undefined && !disposed) {
      discoveryFrame = requestAnimationFrame(discover);
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    discover();

    subs.push(
      runtime.onWorkbenchMutation((records) => {
        for (const record of records) {
          if (!(record.target instanceof Element) || record.target.closest(".xterm")) continue;
          if (
            Array.from(states.values()).some((state) => record.target.contains(state.node)) ||
            record.target.matches(".terminal-xterm-host")
          ) {
            scheduleDiscovery();
            break;
          }
          if (
            record.type === "childList" &&
            [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(
              (node) =>
                node instanceof Element &&
                (node.matches(".terminal-wrapper, .terminal-group") ||
                  Boolean(node.querySelector(".terminal-wrapper")))
            )
          ) {
            scheduleDiscovery();
            break;
          }
        }
      })
    );

    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isEnabled()) {
          for (const state of states.values()) clearState(state);
        }
      })
    );

    document.addEventListener(
      "paste",
      (event) => {
        const node =
          event.target instanceof Element
            ? (event.target.closest(".terminal-wrapper") as TerminalWrapperElement | null)
            : null;
        const state = node ? states.get(node) : undefined;
        if (state) state.pasteUntil = runtime.now() + 250;
      },
      { capture: true, signal: runtime.signal }
    );
  });

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      if (discoveryFrame !== undefined) {
        cancelAnimationFrame(discoveryFrame);
        discoveryFrame = undefined;
      }
      for (const state of states.values()) {
        clearState(state);
        for (const sub of state.subscriptions) sub.dispose();
      }
      states.clear();
    },
  };
}
