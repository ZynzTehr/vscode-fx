import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox, TerminalWrapperElement, XtermLike } from "../types";

interface TrailPoint {
  cx: number;
  cy: number;
  width: number;
  height: number;
  born: number;
}

interface TerminalMotionState {
  node: TerminalWrapperElement;
  raw?: XtermLike;
  subscriptions: FxDisposable[];
  lastViewportY: number;
  lastAbsoluteLine: number;
  lastWriteAnimAt: number;
  lastScrollAnimAt: number;
  lastCursor?: RectBox;
  scrollAnim?: Animation;
  revealNode?: HTMLDivElement;
  revealAnim?: Animation;
  rowAnims: Map<Element, Animation>;
}

/**
 * Auto-detecting terminal console text animations & terminal cursor trail.
 * - DOM renderer (`terminal.integrated.gpuAcceleration: "off"`): animates
 *   individual `.xterm-rows > div` rows with WAAPI on scroll and newly printed
 *   output (working around xterm.js row recycling).
 * - WebGL/Canvas renderer (VS Code default): provides smooth viewport scroll
 *   glide on `.xterm-screen` and a lightweight row-reveal shimmer band over
 *   newly printed lines using xterm buffer geometry.
 * - Both renderers: renders an event-driven glowing comet cursor trail inside
 *   the active terminal, stopping its rAF loop the instant the trail fades.
 */
export function mountTerminalTextMotion(runtime: WorkbenchRuntime): FxDisposable {
  const states = new Map<TerminalWrapperElement, TerminalMotionState>();
  const trailPoints: TrailPoint[] = [];
  let workbench: HTMLElement | null = null;
  let discoveryFrame: number | undefined;
  let trailFrame: number | undefined;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let activeTrailClip: RectBox | null = null;
  let trailColor = "#00bfff";
  let trailLifeMs = 240;
  let disposed = false;

  const isTextMotionEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-terminal-text-motion") &&
    runtime.isMotionAllowed(workbench);

  const isCursorTrailEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-terminal-cursor-trail") &&
    runtime.isMotionAllowed(workbench);

  function getListStyle(): "scale" | "slide" | "fade" {
    if (runtime.hasBodyClass("fx-list-scroll-slide")) return "slide";
    if (runtime.hasBodyClass("fx-list-scroll-fade")) return "fade";
    return "scale";
  }

  function rowKeyframes(style: "scale" | "slide" | "fade"): Keyframe[] {
    if (style === "slide") {
      return [
        { opacity: 0, transform: "translateX(-16px)" },
        { opacity: 1, transform: "translateX(0)" },
      ];
    }
    if (style === "fade") {
      return [{ opacity: 0 }, { opacity: 1 }];
    }
    return [
      { opacity: 0, transform: "scale(0.9)" },
      { opacity: 1, transform: "scale(1)" },
    ];
  }

  function webglScrollKeyframes(style: "scale" | "slide" | "fade", offset: number): Keyframe[] {
    const dy = `${offset.toFixed(1)}px`;
    if (style === "slide") {
      return [
        { opacity: 0.78, transform: `translate(-12px, ${dy})` },
        { opacity: 1, transform: "translate(0, 0)" },
      ];
    }
    if (style === "fade") {
      return [
        { opacity: 0.65, transform: `translateY(${dy})` },
        { opacity: 1, transform: "translateY(0)" },
      ];
    }
    return [
      { opacity: 0.78, transform: `translateY(${dy}) scale(0.985)` },
      { opacity: 1, transform: "translateY(0) scale(1)" },
    ];
  }

  function getDomRows(node: Element): HTMLElement[] {
    const rowsEl = node.querySelector(".xterm-rows");
    if (!rowsEl || rowsEl.children.length === 0) return [];
    const style = getComputedStyle(rowsEl);
    if (style.visibility === "hidden") return [];
    return Array.from(rowsEl.children) as HTMLElement[];
  }

  function getCellGeometry(state: TerminalMotionState): {
    screen: Element;
    rect: RectBox;
    cellW: number;
    cellH: number;
    cursorX: number;
    cursorY: number;
    baseY: number;
    viewportY: number;
    rows: number;
  } | null {
    const raw = state.raw;
    const buffer = raw?.buffer?.active;
    if (!raw || !buffer || !state.node.isConnected) return null;
    if (buffer.type === "alternate" || raw.hasSelection?.()) return null;
    const cols = raw.cols;
    const rows = raw.rows;
    if (!cols || !rows) return null;
    const screen = state.node.querySelector(".xterm-screen");
    const rect = runtime.getRect(screen);
    if (!screen || !rect) return null;
    return {
      screen,
      rect,
      cellW: rect.width / cols,
      cellH: rect.height / rows,
      cursorX: Math.min(cols - 1, Math.max(0, buffer.cursorX)),
      cursorY: Math.min(rows - 1, Math.max(0, buffer.cursorY)),
      baseY: buffer.baseY,
      viewportY: buffer.viewportY,
      rows,
    };
  }

  // === Trail canvas helpers (event-driven, zero idle CPU) ===

  function ensureCanvas(): CanvasRenderingContext2D | null {
    if (!canvas || !canvas.isConnected) {
      canvas = document.createElement("canvas");
      canvas.className = "fx-ephemeral fx-terminal-cursor-canvas";
      canvas.setAttribute("aria-hidden", "true");
      canvas.inert = true;
      Object.assign(canvas.style, {
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: "10002",
      });
      document.body.appendChild(canvas);
      ctx = canvas.getContext("2d");
    }
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round((window.innerWidth || 1400) * dpr));
    const height = Math.max(1, Math.round((window.innerHeight || 900) * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return ctx;
  }

  function stopTrail(): void {
    if (trailFrame !== undefined) {
      cancelAnimationFrame(trailFrame);
      trailFrame = undefined;
    }
    trailPoints.length = 0;
    activeTrailClip = null;
    if (ctx && canvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function removeCanvas(): void {
    stopTrail();
    canvas?.remove();
    canvas = null;
    ctx = null;
  }

  function renderTrail(): void {
    trailFrame = undefined;
    if (disposed || !isCursorTrailEnabled()) {
      removeCanvas();
      return;
    }
    const now = runtime.now();
    while (trailPoints.length > 0 && now - trailPoints[0].born >= trailLifeMs) {
      trailPoints.shift();
    }
    if (trailPoints.length === 0) {
      stopTrail();
      return;
    }

    const context = ensureCanvas();
    if (!context || !canvas) {
      stopTrail();
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);

    context.save();
    context.scale(dpr, dpr);
    if (activeTrailClip) {
      context.beginPath();
      context.rect(
        activeTrailClip.left,
        activeTrailClip.top,
        activeTrailClip.width,
        activeTrailClip.height
      );
      context.clip();
    }

    context.fillStyle = trailColor;
    context.shadowColor = trailColor;
    context.shadowBlur = 10;

    const count = trailPoints.length;
    for (let i = 1; i < count; i++) {
      const p0 = trailPoints[i - 1];
      const p1 = trailPoints[i];
      const ageFrac = Math.max(0, 1 - (now - p1.born) / trailLifeMs);
      const posFrac = i / Math.max(1, count - 1);
      const alpha = Math.min(0.85, ageFrac * (0.25 + 0.65 * posFrac));
      if (alpha <= 0.01) continue;

      const s0 = 0.35 + 0.65 * ((i - 1) / Math.max(1, count - 1));
      const s1 = 0.35 + 0.65 * posFrac;
      const dx = p1.cx - p0.cx;
      const dy = p1.cy - p0.cy;

      context.globalAlpha = alpha;
      context.beginPath();
      if (Math.abs(dx) >= Math.abs(dy)) {
        const hh0 = (p0.height * s0) / 2;
        const hh1 = (p1.height * s1) / 2;
        context.moveTo(p0.cx, p0.cy - hh0);
        context.lineTo(p1.cx, p1.cy - hh1);
        context.lineTo(p1.cx, p1.cy + hh1);
        context.lineTo(p0.cx, p0.cy + hh0);
      } else {
        const hw0 = (p0.width * s0) / 2;
        const hw1 = (p1.width * s1) / 2;
        context.moveTo(p0.cx - hw0, p0.cy);
        context.lineTo(p1.cx - hw1, p1.cy);
        context.lineTo(p1.cx + hw1, p1.cy);
        context.lineTo(p0.cx + hw0, p0.cy);
      }
      context.closePath();
      context.fill();
    }

    const head = trailPoints[count - 1];
    const headAge = Math.max(0, 1 - (now - head.born) / trailLifeMs);
    if (headAge > 0.02) {
      context.globalAlpha = headAge * 0.78;
      context.fillRect(
        head.cx - head.width / 2,
        head.cy - head.height / 2,
        head.width,
        head.height
      );
    }

    context.restore();
    trailFrame = requestAnimationFrame(renderTrail);
  }

  function updateTerminalCursorTrail(state: TerminalMotionState): void {
    if (!isCursorTrailEnabled()) return;
    const g = getCellGeometry(state);
    if (!g || g.viewportY !== g.baseY) {
      state.lastCursor = undefined;
      return;
    }

    const width = Math.max(2, Math.min(g.cellW, 8));
    const rect: RectBox = {
      left: g.rect.left + g.cursorX * g.cellW,
      top: g.rect.top + g.cursorY * g.cellH,
      width,
      height: g.cellH,
      right: g.rect.left + g.cursorX * g.cellW + width,
      bottom: g.rect.top + (g.cursorY + 1) * g.cellH,
    };

    const prev = state.lastCursor;
    state.lastCursor = rect;
    if (!prev) return;

    const fromX = prev.left + prev.width / 2;
    const fromY = prev.top + prev.height / 2;
    const toX = rect.left + rect.width / 2;
    const toY = rect.top + rect.height / 2;
    const distance = Math.hypot(toX - fromX, toY - fromY);
    if (distance < 2 || distance > Math.max(g.rect.width, g.rect.height) * 1.2) return;

    activeTrailClip = g.rect;
    trailColor =
      runtime.getCssVar("--fx-cursor-smear-color", "", state.node) ||
      runtime.getAccentColor(state.node);
    const rawLen = parseFloat(runtime.getCssVar("--fx-cursor-smear-length", "8", state.node));
    const len = Math.max(1, Math.min(25, Number.isFinite(rawLen) ? rawLen : 8));
    const dur = runtime.getDuration("--fx-cursor-duration", 200, 50, 800);
    trailLifeMs = Math.round((95 + len * 16) * Math.max(0.65, Math.min(1.5, dur / 200)));

    const now = runtime.now();
    const maxPoints = Math.max(8, len * 3);
    const steps = Math.min(maxPoints, Math.max(1, Math.ceil(distance / 8)));
    const spanMs = Math.min(48, steps * 4);

    if (trailPoints.length === 0) {
      trailPoints.push({
        cx: fromX,
        cy: fromY,
        width: prev.width,
        height: prev.height,
        born: now - spanMs,
      });
    }
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      trailPoints.push({
        cx: fromX + (toX - fromX) * t,
        cy: fromY + (toY - fromY) * t,
        width: prev.width + (rect.width - prev.width) * t,
        height: prev.height + (rect.height - prev.height) * t,
        born: now - spanMs * (1 - t),
      });
    }
    if (trailPoints.length > maxPoints) {
      trailPoints.splice(0, trailPoints.length - maxPoints);
    }

    if (trailFrame === undefined) {
      trailFrame = requestAnimationFrame(renderTrail);
    }
  }

  // === Per-terminal DOM row & WebGL reveal animations ===

  function clearState(state: TerminalMotionState): void {
    state.scrollAnim?.cancel();
    state.scrollAnim = undefined;
    state.revealAnim?.cancel();
    state.revealAnim = undefined;
    state.revealNode?.remove();
    state.revealNode = undefined;
    for (const anim of state.rowAnims.values()) anim.cancel();
    state.rowAnims.clear();
    state.lastCursor = undefined;
  }

  function animateDomRows(state: TerminalMotionState, targets: HTMLElement[], duration: number): void {
    const frames = rowKeyframes(getListStyle());
    targets.forEach((row, index) => {
      state.rowAnims.get(row)?.cancel();
      const animation = row.animate(frames, {
        duration,
        delay: Math.min(index * 12, 72),
        easing: "cubic-bezier(.2, .8, .2, 1)",
        fill: "backwards",
      });
      state.rowAnims.set(row, animation);
      animation.onfinish = () => {
        if (state.rowAnims.get(row) === animation) {
          state.rowAnims.delete(row);
        }
      };
    });
  }

  function showWebglReveal(
    state: TerminalMotionState,
    rect: RectBox,
    startRow: number,
    rowCount: number,
    cellH: number
  ): void {
    if (!workbench) return;
    let node = state.revealNode;
    if (!node || !node.isConnected) {
      node = document.createElement("div");
      node.className = `${workbench.className} fx-ephemeral fx-terminal-line-reveal`;
      node.inert = true;
      node.setAttribute("aria-hidden", "true");
      document.body.appendChild(node);
      state.revealNode = node;
    }

    const clampedStart = Math.max(0, startRow);
    const height = Math.max(cellH, Math.min(rect.height, rowCount * cellH));
    const top = Math.min(rect.bottom - height, rect.top + clampedStart * cellH);

    Object.assign(node.style, {
      left: `${rect.left}px`,
      top: `${top}px`,
      width: `${rect.width}px`,
      height: `${height}px`,
    });

    state.revealAnim?.cancel();
    const duration = runtime.getDuration("--fx-scroll-duration", 240, 140, 450);
    const anim = node.animate(
      [
        { opacity: 0, transform: "scaleX(0.06)" },
        { opacity: 0.92, transform: "scaleX(1)", offset: 0.35 },
        { opacity: 0, transform: "scaleX(1)" },
      ],
      { duration, easing: "cubic-bezier(.2, .8, .2, 1)" }
    );
    state.revealAnim = anim;
    anim.onfinish = () => {
      if (state.revealAnim === anim) {
        state.revealAnim = undefined;
        state.revealNode?.remove();
        state.revealNode = undefined;
      }
    };
  }

  function handleScroll(state: TerminalMotionState): void {
    const g = getCellGeometry(state);
    if (!g) return;
    const delta = g.viewportY - state.lastViewportY;
    state.lastViewportY = g.viewportY;
    if (delta === 0) return;

    if (g.viewportY !== g.baseY) {
      stopTrail();
      state.lastCursor = undefined;
    }

    if (!isTextMotionEnabled()) return;
    const domRows = getDomRows(state.node);
    if (domRows.length > 0) {
      const count = Math.min(Math.max(Math.abs(delta), 2), domRows.length, 10);
      const targets =
        delta > 0 ? domRows.slice(domRows.length - count) : domRows.slice(0, count);
      const duration = runtime.getDuration("--fx-scroll-duration", 200, 90, 420);
      animateDomRows(state, targets, duration);
      return;
    }

    // WebGL / Canvas renderer: coalesce rapid trackpad bursts, glide the canvas
    // with the active list-scroll style, and sweep the entering edge rows.
    const now = runtime.now();
    if (now - state.lastScrollAnimAt < 75) return;
    state.lastScrollAnimAt = now;

    const magnitude = Math.min(32, Math.max(14, Math.abs(delta) * Math.min(g.cellH * 0.75, 12)));
    const offset = (delta > 0 ? 1 : -1) * magnitude;
    const duration = runtime.getDuration("--fx-scroll-duration", 220, 120, 450);

    state.scrollAnim?.cancel();
    const anim = g.screen.animate(webglScrollKeyframes(getListStyle(), offset), {
      duration,
      easing: "cubic-bezier(.2, .8, .2, 1)",
    });
    state.scrollAnim = anim;
    anim.onfinish = () => {
      if (state.scrollAnim === anim) state.scrollAnim = undefined;
    };

    const edgeRows = Math.min(Math.abs(delta), 3);
    const startRow = delta > 0 ? Math.max(0, g.rows - edgeRows) : 0;
    showWebglReveal(state, g.rect, startRow, edgeRows, g.cellH);
  }

  function handleWriteParsed(state: TerminalMotionState): void {
    updateTerminalCursorTrail(state);

    const g = getCellGeometry(state);
    if (!g) return;
    const absLine = g.baseY + g.cursorY;
    const newLines = absLine - state.lastAbsoluteLine;
    state.lastAbsoluteLine = absLine;
    state.lastViewportY = g.viewportY;

    if (!isTextMotionEnabled() || newLines <= 0 || g.viewportY !== g.baseY) return;

    const now = runtime.now();
    if (now - state.lastWriteAnimAt < 95) return;
    state.lastWriteAnimAt = now;

    const domRows = getDomRows(state.node);
    if (domRows.length > 0) {
      const count = Math.min(newLines, 6, domRows.length);
      const endIndex = Math.min(domRows.length, g.cursorY + 1);
      const startIndex = Math.max(0, endIndex - count);
      const targets = domRows.slice(startIndex, endIndex);
      if (targets.length > 0) {
        const duration = runtime.getDuration("--fx-scroll-duration", 160, 70, 360);
        animateDomRows(state, targets, duration);
      }
      return;
    }

    // WebGL / Canvas renderer fallback: subtle reveal shimmer across newly printed row(s).
    const count = Math.min(newLines, 4);
    const startRow = Math.max(0, g.cursorY - count + 1);
    showWebglReveal(state, g.rect, startRow, count, g.cellH);
  }

  function attachTerminal(state: TerminalMotionState): void {
    const raw = state.node.xterm;
    if (!raw || raw === state.raw) return;
    for (const sub of state.subscriptions) sub.dispose();
    state.subscriptions = [];
    clearState(state);
    state.raw = raw;

    const buf = raw.buffer?.active;
    state.lastViewportY = buf?.viewportY ?? 0;
    state.lastAbsoluteLine = (buf?.baseY ?? 0) + (buf?.cursorY ?? 0);

    if (typeof raw.onScroll === "function") {
      state.subscriptions.push(raw.onScroll(() => handleScroll(state)));
    }
    if (typeof raw.onWriteParsed === "function") {
      state.subscriptions.push(raw.onWriteParsed(() => handleWriteParsed(state)));
    }
    if (typeof raw.onData === "function") {
      state.subscriptions.push(raw.onData(() => updateTerminalCursorTrail(state)));
    }
    if (typeof raw.onSelectionChange === "function") {
      state.subscriptions.push(
        raw.onSelectionChange(() => {
          if (raw.hasSelection?.()) {
            clearState(state);
            stopTrail();
          }
        })
      );
    }
    if (typeof raw.buffer?.onBufferChange === "function") {
      state.subscriptions.push(
        raw.buffer.onBufferChange(() => {
          clearState(state);
          stopTrail();
        })
      );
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
          subscriptions: [],
          lastViewportY: 0,
          lastAbsoluteLine: 0,
          lastWriteAnimAt: -Infinity,
          lastScrollAnimAt: -Infinity,
          rowAnims: new Map(),
        };
        states.set(node, state);
      }
      attachTerminal(state);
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
        if (!isTextMotionEnabled()) {
          for (const state of states.values()) clearState(state);
        }
        if (!isCursorTrailEnabled()) removeCanvas();
      })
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
      removeCanvas();
      for (const state of states.values()) {
        clearState(state);
        for (const sub of state.subscriptions) sub.dispose();
      }
      states.clear();
    },
  };
}
