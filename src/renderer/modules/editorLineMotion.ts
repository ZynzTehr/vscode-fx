import { WorkbenchRuntime } from "../runtime";
import { FxDisposable, RectBox } from "../types";

interface EditorMotionState {
  scrollUntil: number;
  typingUntil: number;
  pasteUntil: number;
  pasteStartTop: number | null;
  lastRevealAt: number;
  enterFrame?: number;
  pasteFrame?: number;
  revealNode?: HTMLDivElement;
  revealAnim?: Animation;
}

const SCROLL_KEYS = new Set(["PageUp", "PageDown"]);
const MODIFIED_SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown"]);
const LINE_CLASS_RE = /\bstickyLine\d+\b/;

/**
 * In-editor code & Markdown line animations:
 * 1. Scroll-gated `.view-line` entrance animations (`scale` / `slide` / `fade`)
 *    driven via WAAPI only for freshly scrolled-in lines so existing lines and
 *    active typing never flash or jump.
 * 2. Sticky-scroll header slide-down & fade for newly pinned headers only.
 * 3. Subtle left-to-right accent reveal sweep on pasted blocks and newly
 *    inserted lines (`Enter`), clipped cleanly to the editor viewport.
 */
export function mountEditorLineMotion(runtime: WorkbenchRuntime): FxDisposable {
  const editorStates = new WeakMap<Element, EditorMotionState>();
  const activeEditors = new Set<Element>();
  const lineAnims = new Map<Element, Animation>();
  const stickyKeys = new WeakMap<Element, Set<string>>();
  let workbench: HTMLElement | null = null;
  let draggingScrollEditor: Element | null = null;
  let disposed = false;

  const isScrollLineEnabled = () =>
    !disposed &&
    runtime.isMotionAllowed(workbench) &&
    (runtime.hasBodyClass("fx-editor-line-scroll-scale") ||
      runtime.hasBodyClass("fx-editor-line-scroll-slide") ||
      runtime.hasBodyClass("fx-editor-line-scroll-fade"));

  const isStickyEnabled = () =>
    !disposed &&
    runtime.isMotionAllowed(workbench) &&
    runtime.hasBodyClass("fx-editor-sticky-motion");

  const isPasteRevealEnabled = () =>
    !disposed &&
    runtime.isMotionAllowed(workbench) &&
    runtime.hasBodyClass("fx-editor-paste-reveal");

  function getScrollStyle(): "scale" | "slide" | "fade" {
    if (runtime.hasBodyClass("fx-editor-line-scroll-slide")) return "slide";
    if (runtime.hasBodyClass("fx-editor-line-scroll-fade")) return "fade";
    return "scale";
  }

  function lineKeyframes(style: "scale" | "slide" | "fade"): Keyframe[] {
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
      { opacity: 0.1, transform: "scale(0.94)" },
      { opacity: 1, transform: "scale(1)" },
    ];
  }

  function getCodeEditor(node: Node | null | undefined): Element | null {
    const el = node instanceof Element ? node : node?.parentElement;
    if (!el) return null;
    const editor = el.closest(".part.editor .monaco-editor");
    if (!editor || editor.closest(".zone-widget, .peekview-widget")) return null;
    return editor;
  }

  function getState(editor: Element): EditorMotionState {
    let state = editorStates.get(editor);
    if (!state) {
      state = {
        scrollUntil: 0,
        typingUntil: 0,
        pasteUntil: 0,
        pasteStartTop: null,
        lastRevealAt: -Infinity,
      };
      editorStates.set(editor, state);
    }
    activeEditors.add(editor);
    return state;
  }

  function clearEditorOverlays(state: EditorMotionState): void {
    if (state.enterFrame !== undefined) {
      cancelAnimationFrame(state.enterFrame);
      state.enterFrame = undefined;
    }
    if (state.pasteFrame !== undefined) {
      cancelAnimationFrame(state.pasteFrame);
      state.pasteFrame = undefined;
    }
    state.revealAnim?.cancel();
    state.revealAnim = undefined;
    state.revealNode?.remove();
    state.revealNode = undefined;
  }

  function clearAll(): void {
    for (const anim of lineAnims.values()) anim.cancel();
    lineAnims.clear();
    for (const editor of activeEditors) {
      const state = editorStates.get(editor);
      if (state) clearEditorOverlays(state);
    }
    activeEditors.clear();
  }

  function getEditorContentViewport(editor: Element): RectBox | null {
    const lines = editor.querySelector(".view-lines") || editor.querySelector(".overflow-guard");
    const guard = editor.querySelector(".overflow-guard") || editor;
    const gRect = runtime.getRect(guard);
    if (!gRect) return null;
    const lRect = runtime.getRect(lines);
    if (!lRect) return gRect;
    const left = Math.max(gRect.left, lRect.left);
    const right = Math.min(gRect.right, lRect.right);
    if (right - left < 16) return gRect;
    return {
      left,
      top: gRect.top,
      width: right - left,
      height: gRect.height,
      right,
      bottom: gRect.bottom,
    };
  }

  function getCursorRect(editor: Element): RectBox | null {
    const visible = runtime.getVisibleCursorRects(editor);
    return visible.length === 1 ? visible[0] : null;
  }

  function showLineReveal(
    editor: Element,
    state: EditorMotionState,
    top: number,
    height: number,
    isPaste: boolean
  ): void {
    if (!workbench || !isPasteRevealEnabled() || !runtime.isMotionAllowed(editor)) return;
    const viewport = getEditorContentViewport(editor);
    if (!viewport) return;

    const now = runtime.now();
    if (!isPaste && now - state.lastRevealAt < 130) return;
    state.lastRevealAt = now;

    const clampedTop = Math.max(viewport.top, Math.min(viewport.bottom - 4, top));
    const maxHeight = Math.max(4, viewport.bottom - clampedTop);
    const clampedHeight = Math.max(12, Math.min(maxHeight, height));

    let node = state.revealNode;
    if (!node || !node.isConnected) {
      node = document.createElement("div");
      node.inert = true;
      node.setAttribute("aria-hidden", "true");
      document.body.appendChild(node);
      state.revealNode = node;
    }
    node.className = `${workbench.className} fx-ephemeral fx-editor-line-reveal${
      isPaste ? " fx-editor-paste-block" : ""
    }`;

    Object.assign(node.style, {
      left: `${viewport.left}px`,
      top: `${clampedTop}px`,
      width: `${viewport.width}px`,
      height: `${clampedHeight}px`,
    });

    state.revealAnim?.cancel();
    const duration = runtime.getDuration(
      "--fx-scroll-duration",
      isPaste ? 280 : 210,
      110,
      460
    );
    const anim = node.animate(
      [
        { opacity: 0, transform: "scaleX(0.05)" },
        { opacity: isPaste ? 0.95 : 0.78, transform: "scaleX(1)", offset: 0.32 },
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

  function animateElement(node: Element, frames: Keyframe[], duration: number, delay = 0): void {
    lineAnims.get(node)?.cancel();
    const anim = node.animate(frames, {
      duration,
      delay,
      easing: "cubic-bezier(.2, .8, .2, 1)",
      fill: "backwards",
    });
    lineAnims.set(node, anim);
    anim.onfinish = () => {
      if (lineAnims.get(node) === anim) lineAnims.delete(node);
    };
  }

  function handleViewLinesAdded(editor: Element, addedLines: Element[]): void {
    if (addedLines.length === 0 || !isScrollLineEnabled() || !runtime.isMotionAllowed(editor)) {
      return;
    }
    const state = editorStates.get(editor);
    const now = runtime.now();
    if (!state || now > state.scrollUntil || now <= state.typingUntil) return;

    // Full-screen viewport swaps (file open / tab switch) belong to editorTransitions.
    if (addedLines.length >= 24) return;

    const frames = lineKeyframes(getScrollStyle());
    const duration = runtime.getDuration("--fx-scroll-duration", 200, 90, 420);
    const limit = Math.min(addedLines.length, 16);
    for (let i = 0; i < limit; i++) {
      animateElement(addedLines[i], frames, duration, Math.min(i * 10, 60));
    }
  }

  function handleStickyMutation(widget: Element, seedOnly = false): void {
    const contentLines = Array.from(widget.querySelectorAll(".sticky-line-content"));
    const numberLines = Array.from(widget.querySelectorAll(".sticky-line-number"));
    const prevKeys = stickyKeys.get(widget);
    const nextKeys = new Set<string>();
    const newlyPinnedIndices: number[] = [];

    for (let i = 0; i < contentLines.length; i++) {
      const line = contentLines[i];
      const match = LINE_CLASS_RE.exec(line.className);
      const key = match ? match[0] : `${i}:${line.textContent || ""}`;
      nextKeys.add(key);
      if (!seedOnly && (!prevKeys || !prevKeys.has(key))) {
        newlyPinnedIndices.push(i);
      }
    }

    stickyKeys.set(widget, nextKeys);
    if (seedOnly || newlyPinnedIndices.length === 0 || !isStickyEnabled()) return;

    const duration = runtime.getDuration("--fx-scroll-duration", 200, 90, 380);
    const frames: Keyframe[] = [
      { opacity: 0, transform: "translateY(-10px)" },
      { opacity: 1, transform: "translateY(0)" },
    ];
    for (let j = 0; j < newlyPinnedIndices.length; j++) {
      const idx = newlyPinnedIndices[j];
      const delay = Math.min(j * 18, 54);
      animateElement(contentLines[idx], frames, duration, delay);
      if (numberLines[idx]) {
        animateElement(numberLines[idx], frames, duration, delay);
      }
    }
  }

  function scheduleEnterReveal(editor: Element, state: EditorMotionState): void {
    if (!isPasteRevealEnabled() || state.enterFrame !== undefined) return;
    const beforeCursor = getCursorRect(editor);
    const attempt = (retriesLeft: number) => {
      state.enterFrame = undefined;
      if (disposed || !editor.isConnected || !isPasteRevealEnabled()) return;
      const afterCursor = getCursorRect(editor);
      if (!afterCursor) return;
      if (beforeCursor && afterCursor.top <= beforeCursor.top + 1) {
        if (retriesLeft > 0) {
          state.enterFrame = requestAnimationFrame(() => attempt(retriesLeft - 1));
        }
        return;
      }
      showLineReveal(editor, state, afterCursor.top, afterCursor.height, false);
    };
    state.enterFrame = requestAnimationFrame(() => attempt(1));
  }

  function schedulePasteReveal(editor: Element, state: EditorMotionState): void {
    if (!isPasteRevealEnabled()) return;
    if (state.pasteFrame !== undefined) cancelAnimationFrame(state.pasteFrame);
    const attempt = (retriesLeft: number) => {
      state.pasteFrame = undefined;
      if (disposed || !editor.isConnected || !isPasteRevealEnabled()) return;
      const afterCursor = getCursorRect(editor);
      if (!afterCursor) return;
      const startTop = state.pasteStartTop ?? afterCursor.top;
      if (
        retriesLeft > 0 &&
        state.pasteStartTop !== null &&
        Math.abs(afterCursor.top - state.pasteStartTop) <= 1
      ) {
        state.pasteFrame = requestAnimationFrame(() => attempt(retriesLeft - 1));
        return;
      }
      const top = Math.min(startTop, afterCursor.top);
      const bottom = Math.max(startTop + afterCursor.height, afterCursor.bottom);
      state.pasteStartTop = null;
      showLineReveal(editor, state, top, Math.max(afterCursor.height, bottom - top), true);
    };
    state.pasteFrame = requestAnimationFrame(() => attempt(1));
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;

    // Seed any already-visible sticky headers so startup never replays entrances.
    for (const widget of Array.from(wb.querySelectorAll(".part.editor .monaco-editor .sticky-widget"))) {
      handleStickyMutation(widget, true);
    }

    subs.push(
      runtime.onWorkbenchMutation((records) => {
        if (disposed) return;
        const addedByEditor = new Map<Element, Element[]>();
        const touchedSticky = new Set<Element>();

        for (const record of records) {
          if (record.type !== "childList") continue;
          const target = record.target instanceof Element ? record.target : null;
          if (!target) continue;

          if (target.matches(".view-lines")) {
            const editor = getCodeEditor(target);
            if (editor && record.addedNodes.length > 0) {
              let bucket = addedByEditor.get(editor);
              for (const node of Array.from(record.addedNodes)) {
                if (node instanceof Element && node.matches(".view-line")) {
                  if (!bucket) {
                    bucket = [];
                    addedByEditor.set(editor, bucket);
                  }
                  bucket.push(node);
                }
              }
            }
            continue;
          }

          const stickyWidget = target.closest(".part.editor .monaco-editor .sticky-widget");
          if (stickyWidget) {
            touchedSticky.add(stickyWidget);
          }
        }

        for (const [editor, lines] of addedByEditor) {
          handleViewLinesAdded(editor, lines);
        }
        for (const widget of touchedSticky) {
          handleStickyMutation(widget);
        }
      })
    );

    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!isScrollLineEnabled() && !isStickyEnabled() && !isPasteRevealEnabled()) {
          clearAll();
        }
      })
    );

    const opts = { capture: true, passive: true, signal: runtime.signal };

    document.addEventListener(
      "wheel",
      (event) => {
        const wheel = event as WheelEvent;
        if (!wheel.deltaY || wheel.ctrlKey || wheel.metaKey) return;
        const editor = getCodeEditor(event.target as Node | null);
        if (!editor) return;
        const state = getState(editor);
        const now = runtime.now();
        state.typingUntil = 0;
        state.scrollUntil = now + 260;
      },
      opts
    );

    document.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const editor = getCodeEditor(target);
        if (!editor) return;
        if (target.closest(".scrollbar.vertical, .minimap")) {
          draggingScrollEditor = editor;
          const state = getState(editor);
          state.typingUntil = 0;
          state.scrollUntil = runtime.now() + 400;
        }
      },
      opts
    );

    document.addEventListener(
      "pointermove",
      () => {
        if (!draggingScrollEditor) return;
        const state = getState(draggingScrollEditor);
        state.scrollUntil = runtime.now() + 300;
      },
      opts
    );

    for (const endType of ["pointerup", "pointercancel"] as const) {
      document.addEventListener(
        endType,
        () => {
          draggingScrollEditor = null;
        },
        opts
      );
    }
    window.addEventListener(
      "blur",
      () => {
        draggingScrollEditor = null;
      },
      { signal: runtime.signal }
    );

    document.addEventListener(
      "keydown",
      (event) => {
        const keyEvent = event as KeyboardEvent;
        const editor = getCodeEditor(event.target as Node | null);
        if (!editor) return;
        const state = getState(editor);
        const now = runtime.now();

        if (
          SCROLL_KEYS.has(keyEvent.key) ||
          ((keyEvent.ctrlKey || keyEvent.metaKey) && MODIFIED_SCROLL_KEYS.has(keyEvent.key))
        ) {
          state.typingUntil = 0;
          state.scrollUntil = now + 260;
          return;
        }

        // Suppress scroll-line animations during normal typing/editing so code never flashes.
        state.scrollUntil = 0;
        state.typingUntil = now + 280;

        if (
          keyEvent.key === "Enter" &&
          !keyEvent.ctrlKey &&
          !keyEvent.metaKey &&
          !keyEvent.altKey
        ) {
          scheduleEnterReveal(editor, state);
        }
      },
      opts
    );

    document.addEventListener(
      "paste",
      (event) => {
        const editor = getCodeEditor(event.target as Node | null);
        if (!editor) return;
        const state = getState(editor);
        const now = runtime.now();
        state.scrollUntil = 0;
        state.typingUntil = now + 320;
        state.pasteUntil = now + 260;
        state.pasteStartTop = getCursorRect(editor)?.top ?? null;
        schedulePasteReveal(editor, state);
      },
      opts
    );
  });

  return {
    dispose() {
      disposed = true;
      draggingScrollEditor = null;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      clearAll();
    },
  };
}
