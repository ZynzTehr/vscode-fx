import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

interface BlockIdentity {
  left: number;
  lvl: string;
  minTop: number;
  maxBottom: number;
}

interface EditorGuideState {
  block: BlockIdentity | null;
  initialized: boolean;
  animations: Set<Animation>;
}

interface GuideSegment {
  el: HTMLElement;
  top: number;
  height: number;
}

const GUIDE_SELECTOR = ".core-guide.bracket-indent-guide.indent-active";

function readLevel(el: Element): string {
  for (const name of Array.from(el.classList)) {
    if (name.startsWith("lvl-")) return name;
  }
  return "lvl-0";
}

function parsePx(value: string | undefined, fallback: number): number {
  const n = parseFloat(value || "");
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Animates Monaco's active bracket-pair guides when moving between code blocks
 * and aligns vertical gradient slices across multi-line blocks so the guide
 * draws smoothly as one continuous beam without a frame-0 flash or in-block flicker.
 */
export function mountBracketGuideMotion(runtime: WorkbenchRuntime): FxDisposable {
  const editors = new Map<Element, EditorGuideState>();
  let workbench: HTMLElement | null = null;
  let disposed = false;
  let scrollUntil = 0;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-bracket-glow") &&
    runtime.isMotionAllowed(workbench);

  function cancelAnimations(state: EditorGuideState): void {
    for (const anim of state.animations) {
      anim.cancel();
    }
    state.animations.clear();
  }

  function clearAll(): void {
    for (const state of editors.values()) {
      cancelAnimations(state);
    }
  }

  function runDrawAnimation(
    state: EditorGuideState,
    el: HTMLElement,
    frames: Keyframe[],
    duration: number,
    delay: number,
    easing: string
  ): void {
    const anim = el.animate(frames, {
      duration,
      delay,
      easing,
      fill: "backwards",
    });
    state.animations.add(anim);
    const cleanup = () => {
      state.animations.delete(anim);
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }

  function syncEditor(editor: Element): void {
    if (!editor.isConnected) {
      const stale = editors.get(editor);
      if (stale) cancelAnimations(stale);
      editors.delete(editor);
      return;
    }

    let state = editors.get(editor);
    if (!state) {
      state = { block: null, initialized: false, animations: new Set() };
      editors.set(editor, state);
    }

    const overlays = editor.querySelector(".view-overlays");
    if (!overlays) {
      state.block = null;
      state.initialized = true;
      return;
    }

    const activeGuides = Array.from(overlays.querySelectorAll(GUIDE_SELECTOR)) as HTMLElement[];
    if (activeGuides.length === 0) {
      cancelAnimations(state);
      state.block = null;
      state.initialized = true;
      return;
    }

    const verticals: GuideSegment[] = [];
    const topArms: GuideSegment[] = [];
    const bottomArms: GuideSegment[] = [];
    let minTop = Infinity;
    let maxBottom = -Infinity;
    let left = 0;
    let lvl = "lvl-0";

    for (let i = 0; i < activeGuides.length; i++) {
      const el = activeGuides[i];
      const row = el.parentElement as HTMLElement | null;
      const top = parsePx(row?.style.top, 0);
      const height = Math.max(1, parsePx(row?.style.height, row?.offsetHeight || 18));
      if (i === 0) {
        left = Math.round(parsePx(el.style.left, 0));
        lvl = readLevel(el);
      }
      if (top < minTop) minTop = top;
      if (top + height > maxBottom) maxBottom = top + height;

      const seg: GuideSegment = { el, top, height };
      if (el.classList.contains("horizontal-top")) {
        topArms.push(seg);
      } else if (el.classList.contains("horizontal-bottom")) {
        bottomArms.push(seg);
      } else if (el.classList.contains("vertical")) {
        verticals.push(seg);
      }
    }

    verticals.sort((a, b) => a.top - b.top);
    const spanHeight = Math.max(1, Math.round(maxBottom - minTop));

    // Align every vertical segment to one continuous top-to-bottom gradient.
    for (const seg of verticals) {
      seg.el.style.setProperty("--fx-guide-span-h", `${spanHeight}px`);
      seg.el.style.setProperty("--fx-guide-offset-y", `${Math.round(minTop - seg.top)}px`);
    }

    const nextBlock: BlockIdentity = {
      left,
      lvl,
      minTop: Math.round(minTop),
      maxBottom: Math.round(maxBottom),
    };
    const prev = state.block;
    const sameBlock =
      prev !== null &&
      prev.left === nextBlock.left &&
      prev.lvl === nextBlock.lvl &&
      Math.abs(prev.minTop - nextBlock.minTop) <= 1;

    const shouldAnimate =
      state.initialized &&
      isEnabled() &&
      !sameBlock &&
      runtime.now() > scrollUntil;

    state.block = nextBlock;
    state.initialized = true;

    if (!shouldAnimate) return;

    cancelAnimations(state);

    // Draw continuously along the L-path using clip-path (preserves crisp 2px gradient
    // stroke + drop-shadow headroom) with sequential linear steps so one single leading
    // tip travels from `{` -> corner -> down the trunk -> `}` without Venetian-blind overlap.
    const hasTopArm = topArms.length > 0;
    const topDuration = 150;
    const verticalStart = hasTopArm ? topDuration - 10 : 0;
    const count = verticals.length;
    const verticalTotal = count > 0 ? Math.min(280, Math.max(150, count * 34)) : 0;
    const stepDuration = count > 0 ? verticalTotal / count : 0;

    for (const seg of topArms) {
      runDrawAnimation(
        state,
        seg.el,
        [
          { clipPath: "inset(0 -8px -8px 100%)", opacity: 0 },
          { clipPath: "inset(-8px -8px -8px 100%)", opacity: 1, offset: 0.02 },
          { clipPath: "inset(-8px -8px -8px -8px)", opacity: 1 },
        ],
        topDuration,
        0,
        "cubic-bezier(.35, 0, .2, 1)"
      );
    }

    for (let i = 0; i < count; i++) {
      const delay = verticalStart + i * stepDuration;
      runDrawAnimation(
        state,
        verticals[i].el,
        [
          { clipPath: "inset(0 -8px 100% -8px)", opacity: 0 },
          { clipPath: "inset(-8px -8px 100% -8px)", opacity: 1, offset: 0.01 },
          { clipPath: "inset(-8px -8px -8px -8px)", opacity: 1 },
        ],
        Math.max(12, stepDuration),
        delay,
        "linear"
      );
    }

    const bottomDelay = verticalStart + verticalTotal - 8;
    for (const seg of bottomArms) {
      runDrawAnimation(
        state,
        seg.el,
        [
          { clipPath: "inset(-8px 100% -8px 0)", opacity: 0 },
          { clipPath: "inset(-8px 100% -8px -8px)", opacity: 1, offset: 0.02 },
          { clipPath: "inset(-8px -8px -8px -8px)", opacity: 1 },
        ],
        130,
        Math.max(0, bottomDelay),
        "cubic-bezier(.2, 0, .2, 1)"
      );
    }
  }

  function onMutations(records: MutationRecord[]): void {
    if (disposed || !workbench?.isConnected) return;

    const dirtyEditors = new Set<Element>();
    for (const record of records) {
      const target =
        record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target || runtime.isOverlayNode(target)) continue;
      if (target === workbench && workbench.matches(".hc-black, .hc-light")) {
        clearAll();
        continue;
      }
      if (!target.closest(".part.editor")) continue;
      const overlays = target.closest(".view-overlays");
      if (!overlays) continue;
      const editor = overlays.closest(".monaco-editor");
      if (editor) dirtyEditors.add(editor);
    }

    if (dirtyEditors.size === 0) return;

    for (const editor of Array.from(editors.keys())) {
      if (!editor.isConnected) {
        cancelAnimations(editors.get(editor)!);
        editors.delete(editor);
      }
    }

    // Run synchronously inside the MutationObserver microtask (before frame-0 paint)
    // so new active guides never flash at 100% before their draw-in begins.
    for (const editor of dirtyEditors) {
      syncEditor(editor);
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;

    // Seed existing editors quietly on startup (align gradients without animating).
    for (const editor of Array.from(wb.querySelectorAll(".part.editor .monaco-editor"))) {
      syncEditor(editor);
    }

    subs.push(runtime.onWorkbenchMutation(onMutations));
    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isEnabled()) clearAll();
      })
    );

    const opts = { capture: true, passive: true, signal: runtime.signal };
    const markScroll = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".monaco-editor")) {
        scrollUntil = runtime.now() + 200;
      }
    };
    document.addEventListener("wheel", markScroll, opts);
    document.addEventListener("scroll", markScroll, opts);
  });

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      clearAll();
      editors.clear();
    },
  };
}
