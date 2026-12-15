import { WorkbenchRuntime } from "../runtime";
import {
  ElementSnapshot,
  captureSnapshot,
  createInertOverlay,
  restoreScrolls,
} from "../snapshot";
import { FxDisposable, RectBox, TerminalWrapperElement, XtermLike } from "../types";

interface TerminalState {
  node: TerminalWrapperElement;
  raw?: XtermLike;
  subscriptions?: FxDisposable[];
  running?: Set<number>;
  rect?: RectBox | null;
  saved?: ElementSnapshot | null;
}

interface EditorGroupState {
  rect?: RectBox | null;
  saved?: ElementSnapshot | null;
}

interface LabelState {
  title: string;
  index: string | null;
  pending: boolean;
  saved: ElementSnapshot | null;
}

const WORKBENCH_CAPTURE_CONTROLS = [
  ".terminal-tabs-entry",
  ".tab",
  ".part.panel .action-label",
  ".part.editor .editor-actions .action-label",
  ".part.editor .tabs-and-actions-container .action-label",
  ".part.editor .editor-group-container-toolbar .action-label",
].join(", ");

/**
 * Terminal sessions, split panes, breadcrumbs, and Find selection motion.
 * Animates paint only: native commands, focus, terminal sizing, and layout never wait.
 */
export function mountWorkbenchMotion(runtime: WorkbenchRuntime): FxDisposable {
  const terminals = new Map<TerminalWrapperElement, TerminalState>();
  const editors = new Map<Element, EditorGroupState>();
  const labels = new Map<Element, LabelState>();
  const breadcrumbs = new Map<Element, string[]>();
  const matches = new Map<Element, string>();
  const animations = new Map<Element, Map<string, Animation>>();
  const ghosts = new Set<HTMLElement>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  let workbench: HTMLElement | null = null;
  let frame: number | undefined;
  let disposed = false;
  let initialized = false;
  let scrollUntil = 0;
  let terminalDirty = true;
  let workspaceDirty = true;
  let labelsDirty = true;
  let findDirty = true;
  let lastGroups: Element[] = [];
  let lastTerminalCount = 0;
  let lastFocus: Element | null = null;
  let findIntentUntil = 0;
  let newSessionUntil = 0;

  const isFeatureEnabled = (feature: "terminal" | "workspace") =>
    !disposed &&
    runtime.isMotionAllowed(workbench) &&
    runtime.hasBodyClass(`fx-${feature}-motion`);

  const getDuration = () => runtime.getDuration("--fx-workbench-duration", 260, 100, 650);

  const scheduleLater = (fn: () => void, delay: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, delay);
    timers.add(id);
    return id;
  };

  function animate(
    node: Element,
    frames: Keyframe[],
    scale = 1,
    channel = "motion",
    done?: () => void
  ): Animation {
    let channels = animations.get(node);
    if (!channels) {
      channels = new Map();
      animations.set(node, channels);
    }
    channels.get(channel)?.cancel();
    const animation = node.animate(frames, {
      duration: getDuration() * scale,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    channels.set(channel, animation);
    animation.onfinish = () => {
      if (channels?.get(channel) !== animation) return;
      channels.delete(channel);
      if (channels.size === 0) animations.delete(node);
      done?.();
    };
    return animation;
  }

  function forget(node: Element): void {
    for (const animation of animations.get(node)?.values() || []) animation.cancel();
    animations.delete(node);
  }

  function removeGhost(node: HTMLElement): void {
    forget(node);
    ghosts.delete(node);
    node.remove();
  }

  function clearPaint(): void {
    for (const channels of animations.values()) {
      for (const animation of channels.values()) animation.cancel();
    }
    animations.clear();
    for (const ghost of ghosts) ghost.remove();
    ghosts.clear();
  }

  function mountSurface(saved: ElementSnapshot | null | undefined, className = ""): HTMLDivElement | null {
    if (!saved || !workbench) return null;
    const ghost = createInertOverlay(
      workbench,
      `fx-motion-ghost ${className}`.trim(),
      saved.rect,
      "10001"
    );
    Object.assign(ghost.style, {
      color: saved.color,
      font: saved.font,
    });
    let host: HTMLElement = ghost;
    if (saved.partContext) {
      const partShell = document.createElement("div");
      partShell.className = saved.partContext.partClass;
      partShell.style.cssText = saved.partContext.partStyle;
      ghost.appendChild(partShell);
      host = partShell;
      if (saved.partContext.contentClass) {
        const contentShell = document.createElement("div");
        contentShell.className = saved.partContext.contentClass;
        contentShell.style.cssText = saved.partContext.contentStyle || "";
        partShell.appendChild(contentShell);
        host = contentShell;
      }
    }
    saved.clone.style.cssText += `;position:absolute!important;left:0!important;top:0!important;width:${saved.rect.width}px!important;height:${saved.rect.height}px!important;margin:0!important;`;
    host.appendChild(saved.clone);
    document.body.appendChild(ghost);
    ghosts.add(ghost);
    restoreScrolls(saved.scrolls);
    return ghost;
  }

  function animateExit(
    saved: ElementSnapshot | null | undefined,
    direction = 1,
    targetRect?: RectBox | null
  ): void {
    const ghost = mountSurface(saved);
    if (!ghost || !saved) return;
    const r = saved.rect;
    const end: Keyframe = targetRect
      ? {
          transform: `translate(${targetRect.left - r.left}px, ${targetRect.top - r.top}px)`,
          width: `${targetRect.width}px`,
          height: `${targetRect.height}px`,
          opacity: 0,
        }
      : direction === 0
        ? { opacity: 0 }
        : {
            transform: `translateX(${direction * -14}px)`,
            opacity: 0,
            clipPath: "inset(0 6% 0 6%)",
          };
    const start: Keyframe =
      !targetRect && direction === 0
        ? { opacity: 1 }
        : {
            transform: "translate(0, 0)",
            opacity: 1,
            width: `${r.width}px`,
            height: `${r.height}px`,
            clipPath: "inset(0)",
          };
    animate(ghost, [start, end], 1, "motion", () => removeGhost(ghost));
  }

  function animateEnter(node: Element, direction = 1, vertical = false): void {
    animate(node, [
      {
        opacity: 0,
        transform: vertical ? `translateY(${direction * 14}px)` : `translateX(${direction * 14}px)`,
        clipPath: vertical ? "inset(5% 0 5% 0)" : "inset(0 5% 0 5%)",
      },
      {
        opacity: 1,
        transform: vertical ? "translateY(0)" : "translateX(0)",
        clipPath: "inset(0)",
      },
    ]);
  }

  function flashEdge(node: Element, color = "var(--fx-accent)", sweep = false): void {
    const r = runtime.getRect(node);
    if (!r || !workbench) return;
    const layer = createInertOverlay(
      workbench,
      `fx-motion-ghost fx-terminal-signal${sweep ? " fx-terminal-sweep" : ""}`,
      r,
      "10002"
    );
    layer.style.setProperty("--fx-signal", color);
    document.body.appendChild(layer);
    ghosts.add(layer);
    animate(
      layer,
      sweep
        ? [
            { opacity: 0, backgroundPosition: "-150% 0" },
            { opacity: 0.8, offset: 0.25 },
            { opacity: 0, backgroundPosition: "250% 0" },
          ]
        : [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }],
      sweep ? 1.6 : 1.8,
      "signal",
      () => removeGhost(layer)
    );
  }

  function animateDivider(
    node: Element,
    closing = false,
    r: RectBox | null | undefined = runtime.getRect(node),
    neighbor?: RectBox | null
  ): void {
    if (!r || !workbench) return;
    const parent = node.closest(".terminal-group") || node.closest(".part.editor");
    const area = parent ? runtime.getRect(parent) : null;
    const horizontal = Boolean(area && r.width > area.width * 0.8);
    const left =
      closing && !horizontal && neighbor && neighbor.left > r.left
        ? r.left + r.width
        : r.left;
    const top =
      closing && horizontal && neighbor && neighbor.top > r.top ? r.top + r.height : r.top;

    const line = document.createElement("div");
    line.className = `${workbench.className} fx-motion-ghost fx-split-divider`;
    line.inert = true;
    line.setAttribute("aria-hidden", "true");
    Object.assign(line.style, {
      position: "fixed",
      left: `${left}px`,
      top: `${top}px`,
      width: horizontal ? `${r.width}px` : "1px",
      height: horizontal ? "1px" : `${r.height}px`,
      zIndex: "10003",
    });
    document.body.appendChild(line);
    ghosts.add(line);
    const frames: Keyframe[] = [
      { opacity: 0, transform: horizontal ? "scaleX(0)" : "scaleY(0)" },
      { opacity: 0.9, transform: "scale(1)" },
    ];
    animate(
      line,
      closing ? frames.reverse() : [...frames, { opacity: 0, transform: "scale(1)" }],
      1,
      "divider",
      () => removeGhost(line)
    );
  }

  function attachShell(state: TerminalState): void {
    const raw = state.node.xterm;
    if (!raw?.parser?.registerOscHandler || state.raw === raw) return;
    for (const sub of state.subscriptions || []) sub.dispose();
    state.raw = raw;
    state.subscriptions = [];
    state.running = new Set();

    // Require C -> D on the same protocol so restored scrollback never flashes a completion.
    for (const protocol of [633, 133]) {
      state.subscriptions.push(
        raw.parser.registerOscHandler(protocol, (data) => {
          const [command, code] = data.split(";");
          if (command === "C") state.running?.add(protocol);
          if (command === "D" && state.running?.delete(protocol) && isFeatureEnabled("terminal")) {
            const color = /^-?\d+$/.test(code || "")
              ? Number(code) === 0
                ? "var(--vscode-terminalCommandDecoration-successBackground, #73c991)"
                : "var(--vscode-terminalCommandDecoration-errorBackground, #f48771)"
              : "var(--fx-accent)";
            flashEdge(state.node, color);
          }
          return false;
        })
      );
    }
  }

  function updateTerminals(): void {
    if (!workbench) return;
    const nodes = Array.from(
      workbench.querySelectorAll(".terminal-wrapper")
    ) as TerminalWrapperElement[];
    const visible = nodes.filter((node) => runtime.getRect(node));
    const groups = [
      ...new Set(
        visible.map(
          (node) => node.closest(".terminal-group") || node.closest(".terminal-editor") || node
        )
      ),
    ];
    const switching =
      initialized &&
      lastGroups.length > 0 &&
      groups.length > 0 &&
      !groups.some((group) => lastGroups.includes(group));
    const newCount = nodes.filter((node) => !terminals.has(node)).length;
    if (initialized && newCount > 0) newSessionUntil = runtime.now() + 800;

    const direction =
      switching && (groups[0].compareDocumentPosition(lastGroups[0]) & 4) ? -1 : 1;
    const active = isFeatureEnabled("terminal");

    if (active && (switching || nodes.length !== lastTerminalCount)) clearPaint();

    for (const [node, state] of terminals) {
      if (nodes.includes(node)) continue;
      if (active && initialized && visible.length > 0 && state.rect && !switching) {
        animateExit(state.saved);
        animateDivider(visible[0], true, state.rect, terminals.get(visible[0])?.rect);
      }
      forget(node);
      for (const sub of state.subscriptions || []) sub.dispose();
      terminals.delete(node);
    }

    for (const node of nodes) {
      let state = terminals.get(node);
      const r = runtime.getRect(node);
      const isNew = !state;
      if (!state) {
        state = { node };
        terminals.set(node, state);
      }
      attachShell(state);

      if (active && initialized) {
        if (switching && state.rect && !r) {
          animateExit(captureSnapshot(node, state.rect) || state.saved, direction);
        }
        if (r && (switching || (isNew && visible.length > 0))) {
          animateEnter(node, direction);
          if (isNew) {
            flashEdge(node);
            if (visible.length > 1) animateDivider(node);
          }
        } else if (r && state.rect && nodes.length !== lastTerminalCount && state.saved) {
          animateExit(state.saved, 1, r);
        }
      }

      state.rect = r;
      if (active && r && (isNew || switching || nodes.length !== lastTerminalCount)) {
        state.saved = captureSnapshot(node, r);
      }
    }

    lastGroups = groups;
    lastTerminalCount = nodes.length;
    updateLabels(newCount > 0 && initialized);
  }

  function updateLabels(newSession = false): void {
    if (!workbench) return;
    const isNewWindow = newSession || runtime.now() < newSessionUntil;
    const nodes = Array.from(
      workbench.querySelectorAll(".terminal-tabs-entry, .single-terminal-tab")
    );
    for (const [node] of labels) {
      if (!nodes.includes(node)) {
        forget(node);
        labels.delete(node);
      }
    }
    for (const node of nodes) {
      const label =
        node.querySelector(".label-name") ||
        node.querySelector(".monaco-icon-name-container") ||
        (node.matches(".single-terminal-tab") ? node : null);
      if (!label || node.querySelector("input")) continue;

      const title = label.textContent || "";
      const index = node.closest(".monaco-list-row")?.getAttribute("data-index") ?? null;
      const previous = labels.get(node);

      if (isFeatureEnabled("terminal") && initialized && runtime.now() > scrollUntil) {
        if (isNewWindow && (!previous || previous.pending)) {
          animate(node, [
            { opacity: 0, transform: "translateX(12px)", filter: "brightness(1.6)" },
            { opacity: 1, transform: "translateX(0)", filter: "brightness(1)" },
          ]);
        } else if (
          previous &&
          previous.index === index &&
          previous.title !== title &&
          runtime.getRect(label)
        ) {
          const labelRect = runtime.getRect(label);
          const old =
            previous.saved && labelRect
              ? mountSurface({ ...previous.saved, rect: labelRect }, "fx-terminal-title-exit")
              : null;
          if (old) {
            animate(old, [{ opacity: 1 }, { opacity: 0 }], 0.75, "title", () =>
              removeGhost(old)
            );
          }
          animate(label, [{ opacity: 0 }, { opacity: 1 }], 0.85, "title");
        }
      }

      labels.set(node, {
        title,
        index,
        pending: initialized && !isNewWindow && (!previous || previous.pending),
        saved:
          previous?.title === title && previous?.index === index
            ? previous.saved
            : captureSnapshot(label, runtime.getRect(label)),
      });
    }
  }

  function updateEditors(): void {
    if (!workbench) return;
    const nodes = Array.from(workbench.querySelectorAll(".editor-group-container"));
    const structural =
      initialized && (nodes.length !== editors.size || nodes.some((node) => !editors.has(node)));
    const active = isFeatureEnabled("workspace");

    if (structural && active) {
      clearPaint();
      for (const [node, state] of editors) {
        if (!nodes.includes(node)) {
          animateExit(state.saved, 0);
          forget(node);
          if (nodes[0]) animateDivider(nodes[0], true, state.rect, editors.get(nodes[0])?.rect);
        } else if (
          state.saved &&
          state.saved.clone.classList.contains("empty") === node.classList.contains("empty") &&
          runtime.getRect(node)
        ) {
          animateExit(state.saved, 1, runtime.getRect(node));
        }
      }
      for (const node of nodes) {
        if (!editors.has(node)) {
          const area = node.closest(".part.editor")
            ? runtime.getRect(node.closest(".part.editor")!)
            : null;
          const r = runtime.getRect(node);
          const vertical = Boolean(
            area && r && r.width > area.width * 0.8 && r.height < area.height * 0.9
          );
          animateEnter(node, 1, vertical);
          animateDivider(node);
        }
      }
    }

    for (const [node] of editors) {
      if (!nodes.includes(node)) editors.delete(node);
    }
    for (const node of nodes) {
      let state = editors.get(node);
      if (!state) {
        state = {};
        editors.set(node, state);
      }
      state.rect = runtime.getRect(node);
      const emptyChanged =
        Boolean(state.saved) &&
        state.saved!.clone.classList.contains("empty") !== node.classList.contains("empty");
      if (active && (!state.saved || structural || emptyChanged)) {
        state.saved = captureSnapshot(node, state.rect, { includePartContext: true });
      }
    }
    updateBreadcrumbs();
  }

  function updateBreadcrumbs(): void {
    if (!workbench) return;
    const nodes = Array.from(workbench.querySelectorAll(".breadcrumbs-control"));
    for (const [node] of breadcrumbs) {
      if (!nodes.includes(node)) breadcrumbs.delete(node);
    }
    for (const node of nodes) {
      const items = Array.from(node.querySelectorAll(".monaco-breadcrumb-item"));
      const path = items.map((item) => item.textContent || "");
      const previous = breadcrumbs.get(node);
      if (isFeatureEnabled("workspace") && previous) {
        let changed = path.findIndex((name, i) => name !== previous[i]);
        if (changed < 0 && path.length > 0 && path.length !== previous.length) {
          changed = path.length - 1;
        }
        if (changed >= 0) {
          items.slice(changed).forEach((item, i) =>
            animate(
              item,
              [
                { opacity: 0, transform: `translateX(${6 + Math.min(i, 3) * 2}px)` },
                { opacity: 1, transform: "translateX(0)" },
              ],
              0.85
            )
          );
        }
      }
      breadcrumbs.set(node, path);
    }
  }

  function updateFind(): void {
    if (!workbench) return;
    for (const [editor] of matches) {
      if (!editor.isConnected) matches.delete(editor);
    }
    for (const editor of Array.from(workbench.querySelectorAll(".monaco-editor"))) {
      const nodes = Array.from(editor.querySelectorAll(".currentFindMatch")) as HTMLElement[];
      const key = nodes
        .map(
          (node) =>
            `${node.style.top}|${node.style.left}|${node.style.width}|${node.style.height}|${node.parentElement?.style.top}`
        )
        .join(";");
      const previous = matches.get(editor);
      if (
        initialized &&
        isFeatureEnabled("workspace") &&
        nodes.length > 0 &&
        previous !== key &&
        (runtime.now() > scrollUntil || runtime.now() < findIntentUntil)
      ) {
        for (const node of nodes) {
          animate(
            node,
            [
              { boxShadow: "0 0 0 0 var(--fx-accent)", filter: "brightness(1.3)" },
              { boxShadow: "0 0 0 5px transparent", filter: "brightness(1)" },
            ],
            1.15,
            "find"
          );
        }
      }
      matches.set(editor, key);
    }
  }

  function update(): void {
    frame = undefined;
    if (disposed || !workbench?.isConnected) return;
    if (terminalDirty) updateTerminals();
    else if (labelsDirty) updateLabels();
    if (workspaceDirty) updateEditors();
    if (findDirty) updateFind();
    terminalDirty = false;
    workspaceDirty = false;
    labelsDirty = false;
    findDirty = false;
    initialized = true;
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
      if (target === workbench && workbench.matches(".hc-black, .hc-light")) clearPaint();
      // Ignore high-volume terminal output and virtualized Explorer rows.
      if (target.closest(".xterm, .explorer-folders-view")) continue;

      if (target.closest(".terminal-tabs-entry, .single-terminal-tab")) labelsDirty = true;
      if (target.closest(".breadcrumbs-control")) workspaceDirty = true;
      if (
        record.type === "attributes" &&
        record.attributeName === "class" &&
        target.matches(".editor-group-container")
      ) {
        const saved = editors.get(target)?.saved;
        if (saved && saved.clone.classList.contains("empty") !== target.classList.contains("empty")) {
          workspaceDirty = true;
        }
      }
      if (
        target.closest(".currentFindMatch") ||
        target.matches(".view-overlays") ||
        (target.parentElement?.matches(".view-overlays") &&
          Boolean(target.querySelector(".currentFindMatch")))
      ) {
        findDirty = true;
      }
      if (
        target.matches(
          ".terminal-group, .terminal-groups-container, .terminal-split-pane, .terminal-wrapper, .terminal-xterm-host, .terminal-editor"
        )
      ) {
        terminalDirty = true;
      }

      if (record.type === "childList") {
        for (const node of [
          ...Array.from(record.addedNodes),
          ...Array.from(record.removedNodes),
        ]) {
          if (!(node instanceof Element) || runtime.isOverlayNode(node)) continue;
          if (
            node.matches(".terminal-wrapper, .terminal-group, .terminal-split-pane") ||
            node.querySelector(".terminal-wrapper")
          ) {
            terminalDirty = true;
          }
          if (
            node.matches(".terminal-tabs-entry, .single-terminal-tab") ||
            node.querySelector(".terminal-tabs-entry, .single-terminal-tab")
          ) {
            labelsDirty = true;
          }
          if (
            node.matches(".editor-group-container, .breadcrumbs-control") ||
            node.querySelector(".editor-group-container, .breadcrumbs-control")
          ) {
            workspaceDirty = true;
          }
          if (node.matches(".currentFindMatch") || node.querySelector(".currentFindMatch")) {
            findDirty = true;
          }
        }
      }
    }

    if (terminalDirty || workspaceDirty || labelsDirty || findDirty) schedule();
  }

  function capture(event: Event): void {
    if (!(event.target instanceof Element)) return;
    if (event.type === "keydown") {
      const keyEvent = event as KeyboardEvent;
      if (
        keyEvent.key === "F3" ||
        (keyEvent.key === "Enter" && event.target.closest(".find-widget"))
      ) {
        findIntentUntil = runtime.now() + 1000;
      }
      if (
        !(keyEvent.metaKey || keyEvent.ctrlKey) ||
        !["w", "\\", "1", "2", "3", "4", "5", "6", "7", "8", "9", "pagedown", "pageup"].includes(
          keyEvent.key.toLowerCase()
        )
      ) {
        return;
      }
    } else {
      if (event.target.closest(".find-widget")) findIntentUntil = runtime.now() + 1000;
      if (event.target.closest(".scrollbar")) scrollUntil = runtime.now() + 1000;
      if (!event.target.closest(WORKBENCH_CAPTURE_CONTROLS)) return;
    }

    const terminalTarget = Boolean(event.target.closest(".part.panel, .terminal-tabs-entry"));
    const editorTarget = Boolean(event.target.closest(".part.editor, .tab"));
    const isShortcut = event.type === "keydown";

    if ((isShortcut || terminalTarget) && isFeatureEnabled("terminal")) {
      for (const state of terminals.values()) {
        const rect = runtime.getRect(state.node) || state.rect;
        if (rect) {
          state.rect = rect;
          state.saved = captureSnapshot(state.node, rect);
        }
      }
    }
    if ((isShortcut || editorTarget) && isFeatureEnabled("workspace")) {
      for (const [node, state] of editors) {
        const rect = runtime.getRect(node) || state.rect;
        if (rect) {
          state.rect = rect;
          state.saved = captureSnapshot(node, rect, { includePartContext: true });
        }
      }
    }
  }

  function onFocus(event: Event): void {
    const node =
      event.target instanceof Element ? event.target.closest(".terminal-wrapper") : null;
    if (node && node !== lastFocus && isFeatureEnabled("terminal")) {
      flashEdge(node, "var(--fx-accent)", true);
    }
    lastFocus = node || null;
  }

  const subs: FxDisposable[] = [];

  runtime.onWorkbenchReady((wb) => {
    if (disposed) return;
    workbench = wb;
    update();

    subs.push(runtime.onWorkbenchMutation(onMutations));
    subs.push(
      runtime.onAccessibilityChange(() => {
        if (!runtime.isMotionAllowed(workbench)) clearPaint();
      })
    );

    const options = { capture: true, signal: runtime.signal };
    document.addEventListener("pointerdown", capture, options);
    document.addEventListener("keydown", capture, options);
    document.addEventListener("focusin", onFocus, options);
    document.addEventListener(
      "scroll",
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(".tabs-list, .monaco-editor")
        ) {
          scrollUntil = runtime.now() + 500;
        }
      },
      { ...options, passive: true }
    );
    document.addEventListener(
      "wheel",
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.closest(".monaco-editor, .tabs-list")
        ) {
          scrollUntil = runtime.now() + 500;
        }
      },
      { ...options, passive: true }
    );

    // Some restored terminals attach their xterm instance after their wrapper mounts.
    let retries = 0;
    const retryAttach = () => {
      for (const state of terminals.values()) attachShell(state);
      if (++retries < 20 && Array.from(terminals.values()).some((state) => !state.raw)) {
        scheduleLater(retryAttach, 250);
      }
    };
    scheduleLater(retryAttach, 250);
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
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      clearPaint();
      for (const state of terminals.values()) {
        for (const sub of state.subscriptions || []) sub.dispose();
      }
      terminals.clear();
      editors.clear();
      labels.clear();
      breadcrumbs.clear();
      matches.clear();
    },
  };
}
