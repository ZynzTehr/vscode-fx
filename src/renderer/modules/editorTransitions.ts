import { WorkbenchRuntime } from "../runtime";
import {
  ElementSnapshot,
  captureSnapshot,
  createInertOverlay,
  restoreScrolls,
} from "../snapshot";
import { FxDisposable, RectBox } from "../types";

interface EditorView {
  view: HTMLElement;
  key: string;
}

interface EditorIntent {
  time: number;
  switching: boolean;
}

interface GroupState {
  key: string | null;
  view?: HTMLElement;
  tabs: Set<Element>;
  activeTab: Element | null;
  saved?: (ElementSnapshot & { key: string }) | null;
  intent?: EditorIntent | null;
}

interface ActiveAnimation {
  animation: Animation;
  group: Element;
}

/**
 * File-opening transitions and open-tab crossfades.
 * Tracks Monaco's file URI rather than virtualized lines, language changes, or tab dirtiness.
 */
export function mountEditorTransitions(runtime: WorkbenchRuntime): FxDisposable {
  const groups = new Map<Element, GroupState>();
  const animations = new Map<Element, ActiveAnimation>();
  const layers = new Map<HTMLElement, Element>();
  let workbench: HTMLElement | null = null;
  let frame: number | undefined;
  let disposed = false;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-editor-transitions") &&
    runtime.isMotionAllowed(workbench);

  const getDuration = () => runtime.getDuration("--fx-editor-duration", 200, 48, 750);

  function clear(group?: Element): void {
    for (const [node, entry] of animations) {
      if (!group || entry.group === group) {
        entry.animation.cancel();
        animations.delete(node);
      }
    }
    for (const [node, owner] of layers) {
      if (!group || owner === group) {
        node.remove();
        layers.delete(node);
      }
    }
  }

  function animate(
    node: Element,
    frames: Keyframe[],
    group: Element,
    removeOnFinish = false
  ): void {
    const animation = node.animate(frames, {
      duration: getDuration(),
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    animations.set(node, { animation, group });
    animation.onfinish = () => {
      if (animations.get(node)?.animation !== animation) return;
      animations.delete(node);
      if (removeOnFinish) {
        node.remove();
        layers.delete(node as HTMLElement);
      }
    };
  }

  function findCurrentEditor(group: Element): EditorView | null {
    // Only ordinary text editors: never animate embedded apps, diff panes, or terminals.
    for (const editor of Array.from(group.querySelectorAll(".monaco-editor"))) {
      if (editor.closest(".monaco-diff-editor, .side-by-side-editor")) continue;
      // VS Code versions place data-uri on either the editor root or its internal view.
      const resource = editor.hasAttribute("data-uri")
        ? editor
        : editor.querySelector("[data-uri]");
      const key = resource?.getAttribute("data-uri");
      const view = (
        resource === editor ? editor.querySelector(".overflow-guard") : resource
      ) as HTMLElement | null;
      if (key && view && runtime.getRect(view)) {
        return { view, key };
      }
    }
    return null;
  }

  function addLayer(group: Element, rect: RectBox, extraClass = ""): HTMLDivElement {
    const node = createInertOverlay(
      workbench!,
      `fx-editor-transition-layer ${extraClass}`.trim(),
      rect
    );
    document.body.appendChild(node);
    layers.set(node, group);
    return node;
  }

  function runTransition(
    group: Element,
    previous: GroupState,
    next: EditorView,
    switching: boolean
  ): void {
    clear(group);
    const style = switching
      ? runtime.hasBodyClass("fx-editor-crossfade")
        ? "fade"
        : "none"
      : (["slide", "fade", "zoom"] as const).find((value) =>
          runtime.hasBodyClass(`fx-editor-open-${value}`)
        ) || "none";

    const rect = runtime.getRect(next.view);
    if (!rect) return;

    const saved = previous.saved;
    const hasOutgoing =
      style !== "none" &&
      Boolean(saved) &&
      saved!.key === previous.key &&
      Math.abs(saved!.rect.width - rect.width) < 2 &&
      Math.abs(saved!.rect.height - rect.height) < 2;

    if (hasOutgoing && saved) {
      const old = addLayer(group, rect);
      old.style.backgroundColor = "var(--vscode-editor-background)";
      // Monaco scopes syntax paint to its .monaco-editor ancestor.
      const editorShell = document.createElement("div");
      editorShell.className = saved.editorClass || "monaco-editor";
      editorShell.style.cssText = saved.editorStyle || "";
      Object.assign(editorShell.style, {
        position: "relative",
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        font: saved.font,
        color: saved.color,
      });
      Object.assign(saved.clone.style, {
        position: "absolute",
        left: "0px",
        top: "0px",
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: "0",
      });
      editorShell.appendChild(saved.clone);
      old.appendChild(editorShell);
      restoreScrolls(saved.scrolls);
      animate(old, [{ opacity: 1 }, { opacity: 0 }], group, true);
    }

    // With an outgoing surface, fading it over fully visible incoming code
    // gives a true crossfade without dipping to the editor background.
    if (style !== "none" && !(style === "fade" && hasOutgoing)) {
      const first: Keyframe = { opacity: 0 };
      const last: Keyframe = { opacity: 1 };
      if (style === "slide") {
        first.transform = "translateY(7px)";
        last.transform = "translateY(0)";
      } else if (style === "zoom") {
        first.transform = "scale(.988)";
        last.transform = "scale(1)";
      }
      animate(next.view, [first, last], group);
    }

    if (runtime.hasBodyClass("fx-editor-sweep")) {
      const sweep = addLayer(group, rect, "fx-editor-accent-sweep");
      animate(
        sweep,
        [
          { opacity: 0, backgroundPosition: "-55% 0" },
          { opacity: 0.35, offset: 0.3 },
          { opacity: 0, backgroundPosition: "155% 0" },
        ],
        group,
        true
      );
    }
  }

  function update(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;

    const nodes = Array.from(workbench.querySelectorAll(".editor-group-container"));
    const structural =
      nodes.length !== groups.size || nodes.some((node) => !groups.has(node));

    // Split animations own structural changes.
    if (structural || !isEnabled()) clear();

    for (const [group] of groups) {
      if (!nodes.includes(group)) groups.delete(group);
    }

    for (const group of nodes) {
      const previous = groups.get(group);
      const next = findCurrentEditor(group);
      const tabs = new Set(Array.from(group.querySelectorAll(".tab")));
      const activeTab = group.querySelector(".tab.active");

      if (!next) {
        clear(group);
        // Retain the navigation snapshot briefly while async file loads detach the viewport.
        const loading =
          Boolean(previous?.intent) &&
          Date.now() - previous!.intent!.time < 1500 &&
          !group.querySelector(".monaco-diff-editor, .side-by-side-editor, iframe, webview");
        groups.set(group, loading && previous ? previous : { key: null, tabs, activeTab });
        continue;
      }

      const changed = Boolean(previous && previous.key !== next.key);
      if (changed && previous && !structural && isEnabled()) {
        const switching =
          previous.intent && Date.now() - previous.intent.time < 1500
            ? previous.intent.switching
            : Boolean(activeTab && previous.tabs.has(activeTab) && previous.activeTab !== activeTab);
        runTransition(group, previous, next, switching);
      }

      // Tab selection can update a frame before Monaco attaches its model.
      const pending = Boolean(previous && !changed && activeTab !== previous.activeTab);
      groups.set(group, {
        ...next,
        tabs: pending && previous ? previous.tabs : tabs,
        activeTab: pending && previous ? previous.activeTab : activeTab,
        saved: changed || structural ? null : previous?.saved,
        intent: changed || structural ? null : previous?.intent,
      });
    }
  }

  function schedule(): void {
    if (frame === undefined && !disposed) {
      frame = requestAnimationFrame(update);
    }
  }

  function onMutations(records: MutationRecord[]): void {
    for (const record of records) {
      const target =
        record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      if (target === workbench) {
        schedule();
        continue;
      }
      if (!target.closest(".part.editor")) continue;

      // Editor painting must never retrigger motion; discard stale snapshots after edits/scrolls.
      if (target.closest(".view-lines, .view-overlays")) {
        const group = target.closest(".editor-group-container");
        const state = group ? groups.get(group) : undefined;
        if (group && state && findCurrentEditor(group)?.key === state.key) {
          state.saved = null;
        }
        continue;
      }

      if (
        record.type === "attributes" &&
        !["data-uri", "class", "aria-selected", "data-resource-name"].includes(
          record.attributeName || ""
        )
      ) {
        continue;
      }

      if (
        record.type === "childList" &&
        target.closest(".monaco-editor") &&
        ![...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(
          (node) =>
            node instanceof Element &&
            (node.hasAttribute("data-uri") ||
              node.matches(".overflow-guard") ||
              Boolean(node.querySelector("[data-uri]")))
        )
      ) {
        continue;
      }

      schedule();
    }
  }

  function capture(event: Event): void {
    if (!(event.target instanceof Element)) return;

    if (event.type === "pointerdown") {
      if (event.target.closest(".scrollbar, .monaco-sash")) return;
      if (event.target.closest(".monaco-editor")) {
        const group = event.target.closest(".editor-group-container");
        if (group) {
          clear(group);
          const state = groups.get(group);
          if (state) state.saved = null;
        }
        return;
      }
    }

    if (event.type === "keydown") {
      const keyEvent = event as KeyboardEvent;
      const hasModifier = keyEvent.metaKey || keyEvent.ctrlKey || keyEvent.altKey;
      if (!hasModifier && event.target.closest(".monaco-editor")) {
        const group = event.target.closest(".editor-group-container");
        if (group) {
          clear(group);
          const state = groups.get(group);
          if (state) state.saved = null;
        }
        return;
      }
      if (!hasModifier && !["Enter", "ArrowUp", "ArrowDown"].includes(keyEvent.key)) {
        return;
      }
    }

    clear();
    if (!isEnabled()) return;

    for (const [group, state] of groups) {
      const next = findCurrentEditor(group);
      const snap =
        next && next.key === state.key
          ? captureSnapshot(next.view, runtime.getRect(next.view), {
              includeEditorContext: true,
            })
          : null;
      state.saved = snap && next ? { ...snap, key: next.key } : null;

      const tab = event.target.closest(".tab");
      const keyEvent = event as KeyboardEvent;
      const key = keyEvent.key?.toLowerCase() || "";
      const tabShortcut =
        event.type === "keydown" &&
        (keyEvent.ctrlKey || keyEvent.metaKey) &&
        ["tab", "pageup", "pagedown"].includes(key);
      state.intent = {
        time: Date.now(),
        switching:
          tabShortcut ||
          Boolean(
            tab && tab.closest(".editor-group-container") === group && tab !== state.activeTab
          ),
      };
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    update();

    subs.push(runtime.onWorkbenchMutation(onMutations));
    subs.push(runtime.onBodyClassChange(schedule));
    subs.push(
      runtime.onAccessibilityChange(() => {
        clear();
        for (const state of groups.values()) state.saved = null;
      })
    );

    const options = { capture: true, signal: runtime.signal };
    document.addEventListener("pointerdown", capture, options);
    document.addEventListener("keydown", capture, options);
    for (const type of ["wheel", "scroll", "input"] as const) {
      document.addEventListener(
        type,
        (event) => {
          const group =
            event.target instanceof Element
              ? event.target.closest(".editor-group-container")
              : null;
          if (group) {
            clear(group);
            const state = groups.get(group);
            if (state) state.saved = null;
          }
        },
        { ...options, passive: true }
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
      clear();
      groups.clear();
    },
  };
}
