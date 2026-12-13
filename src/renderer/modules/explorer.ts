import { WorkbenchRuntime } from "../runtime";
import { sanitizeClone } from "../snapshot";
import { FxDisposable } from "../types";

interface RowState {
  key: string;
  node: HTMLElement;
  top: number;
  height: number;
  left: number;
  width: number;
  name: string;
  level: number;
  index: number;
  expanded: string | null;
  focused: boolean;
  editing: boolean;
  visible: boolean;
  className: string;
  snapshotNode: HTMLElement | null;
}

interface ExplorerIntent {
  kind: string;
  until: number;
  treeChange?: boolean;
}

/**
 * Explorer tree motion. Observes the rendered tree without delaying file commands.
 * Identifies rows by tree path rather than recycled DOM node, and uses cloneNode(true)
 * instead of innerHTML for safe, Trusted-Types-compatible exit ghosts.
 */
export function mountExplorer(runtime: WorkbenchRuntime): FxDisposable {
  const animations = new Map<Element, Animation>();
  const ghosts = new Set<HTMLElement>();
  let root: HTMLElement | undefined;
  let rows: HTMLElement | undefined;
  let layer: HTMLDivElement | undefined;
  let beam: HTMLDivElement | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let previous = new Map<string, RowState>();
  let frame: number | undefined;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollUntil = 0;
  let wheelUntil = 0;
  let scrollOffset: number | undefined;
  let draggingScrollbar = false;
  let intent: ExplorerIntent = { kind: "", until: 0 };
  let focusKey: string | undefined;
  let focusTop: number | undefined;
  let focusHeight: number | undefined;
  let disposed = false;
  let wasVisible = false;

  const isEnabled = () =>
    !disposed &&
    runtime.hasBodyClass("fx-explorer-motion") &&
    runtime.isMotionAllowed(root);

  const getDuration = () => runtime.getDuration("--fx-explorer-duration", 220, 48, 750);

  function cancel(node: Element): void {
    animations.get(node)?.cancel();
    animations.delete(node);
  }

  function animate(
    node: Element,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions = {},
    finished?: () => void
  ): void {
    cancel(node);
    const animation = node.animate(keyframes, {
      duration: getDuration(),
      easing: "cubic-bezier(.2, .8, .2, 1)",
      ...options,
    });
    animations.set(node, animation);
    animation.onfinish = () => {
      if (animations.get(node) !== animation) return;
      animations.delete(node);
      finished?.();
    };
  }

  function clearMotion(): void {
    for (const animation of animations.values()) animation.cancel();
    animations.clear();
    for (const ghost of ghosts) ghost.remove();
    ghosts.clear();
    if (beam) beam.hidden = true;
    focusKey = undefined;
    focusTop = undefined;
    focusHeight = undefined;
  }

  function snapshotRow(node: HTMLElement): HTMLElement {
    const clone = node.cloneNode(true) as HTMLElement;
    sanitizeClone(clone);
    return clone;
  }

  function readRows(): Map<string, RowState> {
    const result = new Map<string, RowState>();
    if (!root || !rows) return result;
    const pathStack: string[] = [];
    const occurrences = new Map<string, number>();
    const area = root.getBoundingClientRect();
    const rowArea = rows.getBoundingClientRect();
    const isScrolling = runtime.now() < scrollUntil;

    // Monaco mounts only viewport rows; cap defensively for giant windows.
    for (const child of Array.from(rows.children).slice(0, 160)) {
      const node = child as HTMLElement;
      if (!node.matches(".monaco-list-row")) continue;

      const names = Array.from(node.querySelectorAll(".label-name")).map(
        (label) => label.textContent || ""
      );
      const name = names.join("/") || node.getAttribute("aria-label") || "";
      const level = Number(node.getAttribute("aria-level")) || 1;
      pathStack.length = Math.max(0, level - 1);
      const parent = pathStack[level - 2] || `@${level}`;
      const branch = `${parent}/${name}`;
      pathStack[level - 1] = branch;

      const occurrence = occurrences.get(branch) || 0;
      occurrences.set(branch, occurrence + 1);
      const key = `${branch}\0${occurrence}`;

      const top = rowArea.top - area.top + (parseFloat(node.style.top) || 0);
      const height = parseFloat(node.style.height) || node.offsetHeight || 22;
      const rowRect = node.getBoundingClientRect();
      const prev = previous.get(key);
      const editing = Boolean(node.querySelector("input, textarea"));

      // Reuse cached clone during scrolling or when row label/class didn't change.
      let snapshotNode: HTMLElement | null;
      if (editing) {
        snapshotNode = null;
      } else if (
        prev?.snapshotNode &&
        (isScrolling || (prev.name === name && prev.className === node.className))
      ) {
        snapshotNode = prev.snapshotNode;
      } else {
        snapshotNode = snapshotRow(node);
      }

      result.set(key, {
        key,
        node,
        top,
        height,
        name,
        level,
        left: rowRect.left - area.left,
        width: rowRect.width,
        index: Number(node.getAttribute("data-index")),
        expanded: node.getAttribute("aria-expanded"),
        focused: node.classList.contains("focused"),
        editing,
        visible: top + height > 0 && top < area.height,
        className: node.className,
        snapshotNode,
      });
    }
    return result;
  }

  function spawnExitGhost(item: RowState): void {
    if (!layer || !item.snapshotNode || !item.visible || item.editing || ghosts.size >= 32) {
      return;
    }
    const ghost = item.snapshotNode.cloneNode(true) as HTMLElement;
    ghost.className = `${item.className} fx-explorer-ghost`;
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      left: `${item.left}px`,
      width: `${item.width}px`,
      top: `${item.top}px`,
      height: `${item.height}px`,
    });
    layer.appendChild(ghost);
    ghosts.add(ghost);
    animate(
      ghost,
      [
        { opacity: 0.85, transform: "translateY(0)" },
        { opacity: 0, transform: "translateY(-8px)" },
      ],
      { duration: getDuration() * 0.75 },
      () => {
        ghosts.delete(ghost);
        ghost.remove();
      }
    );
  }

  function updateFocusBeam(current: Map<string, RowState>, scrolling: boolean): void {
    if (!beam || !root) return;
    const item = Array.from(current.values()).find((row) => row.focused);
    if (!item || item.editing || !item.visible || !isEnabled()) {
      beam.hidden = true;
      focusKey = undefined;
      return;
    }
    const changed = item.key !== focusKey;
    if (changed || item.top !== focusTop || item.height !== focusHeight) {
      const from = focusTop;
      const fromHeight = focusHeight;
      Object.assign(beam.style, {
        left: `${item.left}px`,
        transform: `translateY(${item.top}px)`,
        height: `${item.height}px`,
      });
      if (
        changed &&
        from !== undefined &&
        fromHeight !== undefined &&
        !scrolling &&
        Math.abs(from - item.top) < root.clientHeight
      ) {
        animate(
          beam,
          [
            { transform: `translateY(${from}px)`, height: `${fromHeight}px` },
            { transform: `translateY(${item.top}px)`, height: `${item.height}px` },
          ],
          { duration: Math.min(150, getDuration() * 0.55) }
        );
      } else {
        cancel(beam);
      }
    }
    beam.hidden = false;
    focusKey = item.key;
    focusTop = item.top;
    focusHeight = item.height;
  }

  function update(): void {
    frame = undefined;
    if (disposed) return;
    if (!root?.isConnected) {
      detach();
      discover();
      return;
    }
    if (!rows?.isConnected) {
      attach(root);
      return;
    }

    const area = root.getBoundingClientRect();
    const visible = area.width > 1 && area.height > 1;
    if (!visible) {
      clearMotion();
      previous.clear();
      wasVisible = false;
      return;
    }

    // Monaco scrolls by translating the rows container without always emitting DOM scroll events.
    const offset = rows.getBoundingClientRect().top - area.top;
    if (scrollOffset !== undefined && Math.abs(offset - scrollOffset) > 0.5) {
      onScrollTarget(root);
    }
    scrollOffset = offset;

    const current = readRows();
    const scrolling = draggingScrollbar || runtime.now() < scrollUntil;
    const activeIntent = runtime.now() < intent.until ? intent.kind : "";
    const expansion = Array.from(current).some(([key, item]) => {
      const old = previous.get(key);
      return Boolean(old && item.expanded !== old.expanded);
    });
    if (expansion) {
      intent = { kind: "structure", until: runtime.now() + 2200, treeChange: true };
    }

    // Cancel effects immediately when Monaco recycles an animated DOM row.
    for (const old of previous.values()) {
      const item = current.get(old.key);
      if (!item || item.node !== old.node) cancel(old.node);
    }

    const structural =
      expansion ||
      ["structure", "collapseAll", "create", "edit", "delete", "refresh"].includes(
        activeIntent
      );
    const treeScroll =
      scrolling &&
      runtime.now() >= wheelUntil &&
      (expansion ||
        (runtime.now() < intent.until &&
          (Boolean(intent.treeChange) || activeIntent === "collapseAll")));
    const idleChange =
      !activeIntent && !Array.from(current.values()).some((item) => item.editing);

    if (wasVisible && isEnabled() && (!scrolling || treeScroll) && (structural || idleChange)) {
      let stagger = 0;
      for (const old of previous.values()) {
        if (!current.has(old.key)) spawnExitGhost(old);
      }
      for (const [key, item] of current) {
        if (!item.visible) continue;
        const old = previous.get(key);
        if (old) {
          const delta = old.top - item.top;
          if (Math.abs(delta) > 0.5 && Math.abs(delta) < area.height) {
            animate(item.node, [
              { transform: `translateY(${delta}px)` },
              { transform: "translateY(0)" },
            ]);
          }
        } else {
          if (
            item.editing &&
            Array.from(previous.values()).some((prev) => prev.node === item.node && prev.editing)
          ) {
            continue;
          }
          animate(
            item.node,
            [
              { opacity: 0, transform: "translateY(-6px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            { delay: Math.min(stagger++ * 16, 80), fill: "backwards" }
          );
          if (activeIntent === "create" || activeIntent === "edit") {
            const label = item.node.querySelector(".explorer-item");
            if (label) {
              animate(
                label,
                [{ filter: "brightness(1.5)" }, { filter: "brightness(1)" }],
                { duration: getDuration() * 1.5 }
              );
            }
          }
        }
      }
    } else if (
      scrolling &&
      runtime.now() >= wheelUntil &&
      ["create", "edit"].includes(activeIntent)
    ) {
      const item = Array.from(current.values()).find(
        (row) => row.focused && !previous.has(row.key)
      );
      const label = item?.node.querySelector(".explorer-item");
      if (label) {
        animate(label, [{ opacity: 0.4 }, { opacity: 1 }]);
      }
    }

    updateFocusBeam(current, scrolling);
    previous = current;
    wasVisible = true;
  }

  function schedule(): void {
    if (frame === undefined && !disposed) {
      frame = requestAnimationFrame(update);
    }
  }

  function arm(kind: string, lifetime = 2500): void {
    if (!root || !isEnabled()) return;
    if (runtime.now() >= scrollUntil) previous = readRows();
    intent = { kind, until: runtime.now() + lifetime };
  }

  function onPointer(event: Event): void {
    if (!(event.target instanceof Element) || !root) return;
    const target = event.target;
    if (root.contains(target)) {
      if (target.closest(".scrollbar")) {
        draggingScrollbar = true;
        onScrollTarget(target);
        return;
      }
      if (target.closest("input, textarea")) return;
      const row = target.closest(".monaco-list-row");
      arm(row?.hasAttribute("aria-expanded") ? "structure" : "select", 2200);
    } else {
      const action = target.closest(".action-label");
      if (!action) return;
      if (action.matches(".codicon-collapse-all")) arm("collapseAll");
      else if (action.matches(".codicon-new-file, .codicon-new-folder")) arm("create", 12000);
      else if (action.closest(".monaco-menu")) {
        const text = `${action.getAttribute("aria-label") || ""} ${action.textContent || ""}`.toLowerCase();
        if (/delete|move to trash/.test(text)) arm("delete", 10000);
        else if (/new file|new folder|paste|rename/.test(text)) arm("create", 12000);
        else if (/collapse/.test(text)) arm("collapseAll");
      }
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (!(event.target instanceof Element) || !root?.contains(event.target)) return;
    const editing = event.target.closest("input, textarea");
    if (editing) {
      if (event.key === "Enter") arm("edit", 3500);
      else if (event.key === "Escape") arm("cancel");
      return;
    }
    if (["ArrowLeft", "ArrowRight"].includes(event.key)) arm("structure");
    else if (["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
      arm("navigate", 1000);
    } else if (["Delete", "Backspace"].includes(event.key)) {
      arm("delete", 10000);
    } else if (
      event.key === "F2" ||
      ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v")
    ) {
      arm("create", 12000);
    }
  }

  function onScrollTarget(target: Node | null): void {
    if (!root || !target || !root.contains(target)) return;
    scrollUntil = runtime.now() + 160;
    if (
      runtime.now() < wheelUntil ||
      runtime.now() >= intent.until ||
      (!intent.treeChange && intent.kind !== "collapseAll")
    ) {
      for (const [node] of animations) {
        if (node !== beam) cancel(node);
      }
      for (const ghost of ghosts) ghost.remove();
      ghosts.clear();
    }
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollUntil = 0;
      schedule();
    }, 170);
    schedule();
  }

  function detach(): void {
    clearMotion();
    resizeObserver?.disconnect();
    resizeObserver = undefined;
    layer?.remove();
    previous.clear();
    root = undefined;
    rows = undefined;
    layer = undefined;
    beam = undefined;
    scrollOffset = undefined;
    draggingScrollbar = false;
    wasVisible = false;
    intent = { kind: "", until: 0 };
  }

  function attach(element: HTMLElement): void {
    detach();
    root = element;
    rows = (root.querySelector(".monaco-list-rows") as HTMLElement | null) || undefined;
    if (!rows) {
      root = undefined;
      return;
    }
    layer = document.createElement("div");
    layer.className = "fx-explorer-layer";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    beam = document.createElement("div");
    beam.className = "fx-explorer-focus";
    beam.hidden = true;
    layer.appendChild(beam);
    root.appendChild(layer);

    previous = readRows();
    wasVisible = true;
    scrollOffset = rows.getBoundingClientRect().top - root.getBoundingClientRect().top;

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(() => {
        previous.clear();
        wasVisible = false;
        schedule();
      });
      resizeObserver.observe(root);
    }
    updateFocusBeam(previous, true);
  }

  function discover(): void {
    if (disposed || root?.isConnected) return;
    const element = Array.from(document.querySelectorAll(".explorer-folders-view")).find(
      (node) => !node.closest(".fx-panel-exit")
    ) as HTMLElement | undefined;
    if (element) attach(element);
  }

  function onMutations(records: MutationRecord[]): void {
    if (root && !root.isConnected) detach();
    if (!root) {
      discover();
      if (!root) return;
    }
    for (const record of records) {
      const target = record.target;
      if (layer && layer.contains(target)) continue;
      if (root.contains(target)) {
        if (
          record.type === "childList" &&
          Array.from(record.addedNodes).every((node) => node === layer) &&
          record.removedNodes.length === 0
        ) {
          continue;
        }
        schedule();
        return;
      }
    }
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady(() => {
    if (disposed) return;
    discover();
    subs.push(runtime.onWorkbenchMutation(onMutations));
    subs.push(
      runtime.onAccessibilityChange(() => {
        clearMotion();
        schedule();
      })
    );

    const passive = { capture: true, passive: true, signal: runtime.signal };
    document.addEventListener("pointerdown", onPointer, passive);
    for (const type of ["pointerup", "pointercancel"] as const) {
      document.addEventListener(
        type,
        () => {
          if (draggingScrollbar) {
            draggingScrollbar = false;
            if (root) onScrollTarget(root);
          }
        },
        passive
      );
    }
    document.addEventListener("keydown", onKey, { capture: true, signal: runtime.signal });
    document.addEventListener(
      "scroll",
      (event) => onScrollTarget(event.target as Node | null),
      passive
    );
    document.addEventListener(
      "wheel",
      (event) => {
        if (root && event.target instanceof Node && root.contains(event.target)) {
          wheelUntil = runtime.now() + 250;
          onScrollTarget(event.target);
        }
      },
      passive
    );
  });

  return {
    dispose() {
      disposed = true;
      for (const sub of subs) sub.dispose();
      subs.length = 0;
      detach();
      clearTimeout(scrollTimer);
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
    },
  };
}
