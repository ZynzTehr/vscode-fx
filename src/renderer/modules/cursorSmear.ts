import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox } from "../types";

interface TrailPoint {
  cx: number;
  cy: number;
  width: number;
  height: number;
  born: number;
}

/**
 * Event-driven glowing comet cursor trail.
 * Tracks cursor motion across both smooth CSS glides and instant jumps,
 * interpolates long/diagonal jumps so trails stay unbroken without bowties,
 * clips strictly to the active editor viewport, and stops its rAF loop the
 * instant the trail finishes fading (zero idle CPU burn).
 */
export function mountCursorSmear(runtime: WorkbenchRuntime): FxDisposable {
  const lastRects = new WeakMap<Element, RectBox>();
  const points: TrailPoint[] = [];
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let sampleFrame: number | undefined;
  let animFrame: number | undefined;
  let pendingEditor: Element | null = null;
  let activeEditor: Element | null = null;
  let clipRect: RectBox | null = null;
  let trailColor = "#00bfff";
  let watchUntil = 0;
  let disposed = false;

  const isEnabled = (scope?: Element | null) =>
    !disposed &&
    (runtime.hasBodyClass("fx-cursor-comet") || runtime.hasBodyClass("fx-cursor-smear")) &&
    runtime.isMotionAllowed(scope);

  function shapeRect(rect: RectBox): RectBox {
    let width = Math.max(rect.width, 2);
    if (runtime.hasBodyClass("fx-cursor-smear-line")) {
      width = Math.max(2, Math.min(rect.width, 3));
    } else if (runtime.hasBodyClass("fx-cursor-smear-block")) {
      width = Math.max(rect.width, Math.max(8, Math.round(rect.height * 0.48)));
    }
    return {
      left: rect.left,
      top: rect.top,
      width,
      height: rect.height,
      right: rect.left + width,
      bottom: rect.bottom,
    };
  }

  function getTrailLength(editor: Element): number {
    const raw = parseFloat(runtime.getCssVar("--fx-cursor-smear-length", "8", editor));
    return Math.max(1, Math.min(25, Number.isFinite(raw) ? raw : 8));
  }

  function getTrailLifeMs(editor: Element): number {
    const len = getTrailLength(editor);
    const dur = runtime.getDuration("--fx-cursor-duration", 200, 50, 800);
    return Math.round((95 + len * 18) * Math.max(0.65, Math.min(1.6, dur / 200)));
  }

  function ensureCanvas(): CanvasRenderingContext2D | null {
    if (!canvas || !canvas.isConnected) {
      canvas = document.createElement("canvas");
      canvas.className = "fx-ephemeral fx-cursor-smear-canvas";
      canvas.setAttribute("aria-hidden", "true");
      canvas.inert = true;
      Object.assign(canvas.style, {
        position: "fixed",
        inset: "0",
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: "9999",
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

  function stopRender(): void {
    if (animFrame !== undefined) {
      cancelAnimationFrame(animFrame);
      animFrame = undefined;
    }
    points.length = 0;
    watchUntil = 0;
    if (ctx && canvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    clipRect = null;
  }

  function removeCanvas(): void {
    stopRender();
    canvas?.remove();
    canvas = null;
    ctx = null;
  }

  function pushTrailSegment(editor: Element, from: RectBox, to: RectBox): void {
    const viewport = editor.querySelector(".overflow-guard") || editor;
    const vRect = runtime.getRect(viewport);
    if (!vRect) return;

    const fromX = from.left + from.width / 2;
    const fromY = from.top + from.height / 2;
    const toX = to.left + to.width / 2;
    const toY = to.top + to.height / 2;
    const distance = Math.hypot(toX - fromX, toY - fromY);

    if (distance < 1.5 || distance > Math.max(vRect.width, vRect.height) * 1.4) {
      return;
    }

    activeEditor = editor;
    clipRect = vRect;
    trailColor =
      runtime.getCssVar("--fx-cursor-smear-color", "", editor) ||
      runtime.getAccentColor(editor);

    const now = runtime.now();
    const len = getTrailLength(editor);
    const maxPoints = Math.max(8, len * 3);
    const steps = Math.min(maxPoints, Math.max(1, Math.ceil(distance / 7)));
    const spanMs = Math.min(55, steps * 4);

    // Seed starting point so the first segment connects smoothly from the old caret.
    if (points.length === 0) {
      points.push({
        cx: fromX,
        cy: fromY,
        width: from.width,
        height: from.height,
        born: now - spanMs,
      });
    }

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      points.push({
        cx: fromX + (toX - fromX) * t,
        cy: fromY + (toY - fromY) * t,
        width: from.width + (to.width - from.width) * t,
        height: from.height + (to.height - from.height) * t,
        born: now - spanMs * (1 - t),
      });
    }

    if (points.length > maxPoints) {
      points.splice(0, points.length - maxPoints);
    }

    const dur = runtime.getDuration("--fx-cursor-duration", 200, 50, 800);
    watchUntil = Math.max(watchUntil, now + dur + 60);
    if (animFrame === undefined) {
      animFrame = requestAnimationFrame(renderFrame);
    }
  }

  function sampleCursor(editor: Element, extendWatch = false): void {
    if (!isEnabled(editor) || !editor.isConnected) return;
    const cursors = editor.querySelectorAll(".cursor");
    // Skip trail during multi-cursor editing so trails never bridge across cursors.
    if (cursors.length !== 1) {
      stopRender();
      return;
    }
    const rawRect = runtime.getRect(cursors[0], 0);
    if (!rawRect) return;
    const rect = shapeRect(rawRect);

    const previous = lastRects.get(editor);
    if (
      previous &&
      (Math.abs(rect.left - previous.left) > 1 || Math.abs(rect.top - previous.top) > 1)
    ) {
      pushTrailSegment(editor, previous, rect);
    } else if (extendWatch) {
      // Smooth CSS cursor transitions may still be starting on the next frame.
      activeEditor = editor;
      const dur = runtime.getDuration("--fx-cursor-duration", 200, 50, 800);
      watchUntil = Math.max(watchUntil, runtime.now() + dur + 40);
      if (animFrame === undefined) {
        animFrame = requestAnimationFrame(renderFrame);
      }
    }
    lastRects.set(editor, rect);
  }

  function drawTrailPolygon(
    context: CanvasRenderingContext2D,
    p0: TrailPoint,
    p1: TrailPoint,
    scale0: number,
    scale1: number,
    alpha: number
  ): void {
    const hw0 = (p0.width * scale0) / 2;
    const hh0 = (p0.height * scale0) / 2;
    const hw1 = (p1.width * scale1) / 2;
    const hh1 = (p1.height * scale1) / 2;

    const dx = p1.cx - p0.cx;
    const dy = p1.cy - p0.cy;

    // Choose non-crossing outer hull corners based on travel quadrant so diagonal
    // jumps never bowtie or pinch to zero area.
    let a0x: number;
    let a0y: number;
    let b0x: number;
    let b0y: number;
    let a1x: number;
    let a1y: number;
    let b1x: number;
    let b1y: number;

    if (Math.abs(dx) >= Math.abs(dy)) {
      // Mostly horizontal travel: connect top-to-top and bottom-to-bottom.
      a0x = p0.cx;
      a0y = p0.cy - hh0;
      b0x = p0.cx;
      b0y = p0.cy + hh0;
      a1x = p1.cx;
      a1y = p1.cy - hh1;
      b1x = p1.cx;
      b1y = p1.cy + hh1;
    } else {
      // Mostly vertical travel: connect left-to-left and right-to-right.
      a0x = p0.cx - hw0;
      a0y = p0.cy;
      b0x = p0.cx + hw0;
      b0y = p0.cy;
      a1x = p1.cx - hw1;
      a1y = p1.cy;
      b1x = p1.cx + hw1;
      b1y = p1.cy;
    }

    context.globalAlpha = alpha;
    context.beginPath();
    context.moveTo(a0x, a0y);
    context.lineTo(a1x, a1y);
    context.lineTo(b1x, b1y);
    context.lineTo(b0x, b0y);
    context.closePath();
    context.fill();
  }

  function renderFrame(): void {
    animFrame = undefined;
    if (disposed || !activeEditor?.isConnected) {
      stopRender();
      return;
    }
    if (!isEnabled(activeEditor)) {
      removeCanvas();
      return;
    }

    const now = runtime.now();
    // Continuously sample while within the active movement/glide window.
    if (now < watchUntil) {
      sampleCursor(activeEditor, false);
    }

    const lifeMs = getTrailLifeMs(activeEditor);
    while (points.length > 0 && now - points[0].born >= lifeMs) {
      points.shift();
    }

    if (points.length === 0) {
      if (ctx && canvas) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (now < watchUntil) {
        animFrame = requestAnimationFrame(renderFrame);
      } else {
        stopRender();
      }
      return;
    }

    const context = ensureCanvas();
    if (!context || !canvas) {
      stopRender();
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);

    context.save();
    context.scale(dpr, dpr);
    if (clipRect) {
      context.beginPath();
      context.rect(clipRect.left, clipRect.top, clipRect.width, clipRect.height);
      context.clip();
    }

    context.fillStyle = trailColor;
    context.shadowColor = trailColor;
    context.shadowBlur = 10;

    const count = points.length;
    for (let i = 1; i < count; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const ageFrac = Math.max(0, 1 - (now - p1.born) / lifeMs);
      const posFrac = i / Math.max(1, count - 1);
      const alpha = Math.min(0.8, ageFrac * (0.2 + 0.65 * posFrac));
      if (alpha <= 0.01) continue;

      const scale0 = 0.35 + 0.65 * ((i - 1) / Math.max(1, count - 1));
      const scale1 = 0.35 + 0.65 * posFrac;
      drawTrailPolygon(context, p0, p1, scale0, scale1, alpha);
    }

    // Soft glowing head cap at the leading trail point.
    const head = points[count - 1];
    const headAge = Math.max(0, 1 - (now - head.born) / lifeMs);
    if (headAge > 0.02) {
      context.globalAlpha = headAge * 0.72;
      context.fillRect(
        head.cx - head.width / 2,
        head.cy - head.height / 2,
        head.width,
        head.height
      );
    }

    context.restore();
    animFrame = requestAnimationFrame(renderFrame);
  }

  function scheduleSample(editor: Element | null, extendWatch = false): void {
    if (disposed || !editor || !isEnabled(editor)) return;
    pendingEditor = editor;
    if (sampleFrame !== undefined) return;
    sampleFrame = requestAnimationFrame(() => {
      sampleFrame = undefined;
      const target = pendingEditor;
      pendingEditor = null;
      if (target && !disposed) sampleCursor(target, extendWatch);
    });
  }

  const passive = { capture: true, passive: true, signal: runtime.signal };
  for (const type of ["keydown", "pointerdown", "pointerup"] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (!(event.target instanceof Element)) return;
        const editor = event.target.closest(".monaco-editor");
        if (editor) scheduleSample(editor, true);
      },
      passive
    );
  }

  // Stop trail immediately on scroll so trails never float behind scrolling text.
  for (const type of ["wheel", "scroll"] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (event.target instanceof Element && event.target.closest(".monaco-editor")) {
          stopRender();
          const editor = event.target.closest(".monaco-editor");
          if (editor) {
            const cursor = editor.querySelector(".cursor");
            const rect = runtime.getRect(cursor, 0);
            if (rect) lastRects.set(editor, shapeRect(rect));
          }
        }
      },
      passive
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
            scheduleSample(editor, true);
            return;
          }
        }
      }
    })
  );
  subs.push(
    runtime.onAccessibilityChange(() => {
      if (!isEnabled()) removeCanvas();
    })
  );

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      if (sampleFrame !== undefined) {
        cancelAnimationFrame(sampleFrame);
        sampleFrame = undefined;
      }
      pendingEditor = null;
      activeEditor = null;
      removeCanvas();
    },
  };
}
