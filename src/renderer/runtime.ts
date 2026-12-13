import { FxDisposable, RectBox, RendererModuleId, RuntimeHandle } from "./types";

export const FX_OVERLAY_SELECTOR = [
  ".fx-editor-transition-layer",
  ".fx-motion-ghost",
  ".fx-panel-exit",
  ".fx-explorer-layer",
  ".fx-ripple-layer",
  ".fx-terminal-activity-light",
  ".fx-ephemeral",
].join(", ");

const WORKBENCH_OBSERVE_ATTRIBUTES = [
  "class",
  "style",
  "data-uri",
  "aria-selected",
  "aria-expanded",
  "aria-level",
  "aria-label",
  "data-index",
  "data-resource-name",
];

export type WorkbenchMutationListener = (records: MutationRecord[]) => void;
export type SimpleListener = () => void;

export class WorkbenchRuntime implements RuntimeHandle {
  readonly controller = new AbortController();
  readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  readonly forcedColors = matchMedia("(forced-colors: active)");
  readonly activeModules: readonly RendererModuleId[];

  private workbenchEl: HTMLElement | null = null;
  private discoveryFrame: number | undefined;
  private workbenchObserver: MutationObserver | null = null;
  private bodyObserver: MutationObserver | null = null;
  private readonly readyCallbacks = new Set<(workbench: HTMLElement) => void>();
  private readonly mutationListeners = new Set<WorkbenchMutationListener>();
  private readonly bodyClassListeners = new Set<SimpleListener>();
  private readonly a11yListeners = new Set<SimpleListener>();
  private readonly disposables = new Set<FxDisposable>();
  private disposed = false;

  constructor(activeModules: readonly RendererModuleId[]) {
    this.activeModules = activeModules;

    const notifyA11y = () => {
      if (this.disposed) return;
      for (const listener of this.a11yListeners) listener();
    };
    this.reducedMotion.addEventListener("change", notifyA11y, {
      signal: this.controller.signal,
    });
    this.forcedColors.addEventListener("change", notifyA11y, {
      signal: this.controller.signal,
    });
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get workbench(): HTMLElement | null {
    if (this.workbenchEl?.isConnected) return this.workbenchEl;
    const found = document.querySelector(".monaco-workbench") as HTMLElement | null;
    if (found) this.workbenchEl = found;
    return found;
  }

  now(): number {
    return performance.now();
  }

  hasBodyClass(name: string): boolean {
    return Boolean(document.body?.classList.contains(name));
  }

  isMotionAllowed(scope?: Element | null): boolean {
    if (this.disposed || this.reducedMotion.matches || this.forcedColors.matches) {
      return false;
    }
    const wb = this.workbench;
    if (wb?.matches(".hc-black, .hc-light")) return false;
    if (scope?.closest(".hc-black, .hc-light")) return false;
    return true;
  }

  /**
   * Read a CSS custom property from document.body (falling back to documentElement)
   * so `.fx-preset-*` classes applied to `<body>` override `:root` defaults in JS too.
   */
  getCssVar(name: string, fallback = "", scope?: Element | null): string {
    const target = scope || document.body || document.documentElement;
    const value = getComputedStyle(target).getPropertyValue(name).trim();
    if (value) return value;
    if (target !== document.documentElement && document.documentElement) {
      const rootValue = getComputedStyle(document.documentElement)
        .getPropertyValue(name)
        .trim();
      if (rootValue) return rootValue;
    }
    return fallback;
  }

  getDuration(varName: string, fallback: number, min: number, max: number): number {
    const raw = parseFloat(this.getCssVar(varName, String(fallback)));
    const parsed = Number.isFinite(raw) && raw > 0 ? raw : fallback;
    return Math.max(min, Math.min(max, parsed));
  }

  getAccentColor(scope?: Element | null): string {
    const target = scope || this.workbench || document.body || document.documentElement;
    return (
      this.getCssVar("--fx-accent-resolved", "", target) ||
      this.getCssVar("--fx-accent", "", target) ||
      this.getCssVar("--vscode-focusBorder", "", target) ||
      this.getCssVar("--vscode-editorCursor-foreground", "", target) ||
      "#00bfff"
    );
  }

  getRect(node: Element | null | undefined, minSize = 1): RectBox | null {
    if (!node?.isConnected) return null;
    const r = node.getBoundingClientRect();
    if (r.width <= minSize || r.height <= minSize) return null;
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      right: r.right ?? r.left + r.width,
      bottom: r.bottom ?? r.top + r.height,
    };
  }

  /**
   * Return bounding boxes of all currently visible `.cursor` nodes in an
   * editor, ignoring unlaid-out `0x0` cursor pool nodes (used by Monaco and
   * AI/inline-edit forks like Antigravity IDE).
   */
  getVisibleCursorRects(editor: Element): RectBox[] {
    const rects: RectBox[] = [];
    for (const cursor of Array.from(editor.querySelectorAll(".cursor"))) {
      const rect = this.getRect(cursor, 0);
      if (rect) rects.push(rect);
    }
    return rects;
  }

  isOverlayNode(node: Node | null | undefined): boolean {
    if (!node) return false;
    const el = node instanceof Element ? node : node.parentElement;
    return Boolean(el?.closest(FX_OVERLAY_SELECTOR));
  }

  onWorkbenchReady(cb: (workbench: HTMLElement) => void): void {
    if (this.disposed) return;
    const wb = this.workbench;
    if (wb) {
      cb(wb);
      return;
    }
    this.readyCallbacks.add(cb);
    this.ensureDiscovery();
  }

  onWorkbenchMutation(cb: WorkbenchMutationListener): FxDisposable {
    this.mutationListeners.add(cb);
    this.ensureObservers();
    return {
      dispose: () => {
        this.mutationListeners.delete(cb);
      },
    };
  }

  onBodyClassChange(cb: SimpleListener): FxDisposable {
    this.bodyClassListeners.add(cb);
    this.ensureObservers();
    return {
      dispose: () => {
        this.bodyClassListeners.delete(cb);
      },
    };
  }

  onAccessibilityChange(cb: SimpleListener): FxDisposable {
    this.a11yListeners.add(cb);
    return {
      dispose: () => {
        this.a11yListeners.delete(cb);
      },
    };
  }

  register(disposable: FxDisposable): void {
    if (this.disposed) {
      disposable.dispose();
      return;
    }
    this.disposables.add(disposable);
  }

  private ensureDiscovery(): void {
    if (this.disposed || this.discoveryFrame !== undefined) return;
    const poll = () => {
      this.discoveryFrame = undefined;
      if (this.disposed) return;
      const wb = this.workbench;
      if (!wb) {
        this.discoveryFrame = requestAnimationFrame(poll);
        return;
      }
      this.ensureObservers();
      for (const cb of Array.from(this.readyCallbacks)) {
        this.readyCallbacks.delete(cb);
        cb(wb);
      }
    };
    this.discoveryFrame = requestAnimationFrame(poll);
  }

  private ensureObservers(): void {
    if (this.disposed) return;
    const wb = this.workbench;
    if (!wb) {
      this.ensureDiscovery();
      return;
    }

    if (this.mutationListeners.size > 0 && !this.workbenchObserver) {
      this.workbenchObserver = new MutationObserver((records) => {
        if (this.disposed || this.mutationListeners.size === 0) return;
        const filtered = records.filter((record) => !this.isOverlayNode(record.target));
        if (filtered.length === 0) return;
        for (const listener of this.mutationListeners) {
          listener(filtered);
        }
      });
      this.workbenchObserver.observe(wb, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: WORKBENCH_OBSERVE_ATTRIBUTES,
      });
    }

    if (this.bodyClassListeners.size > 0 && !this.bodyObserver && document.body) {
      this.bodyObserver = new MutationObserver(() => {
        if (this.disposed) return;
        for (const listener of this.bodyClassListeners) {
          listener();
        }
      });
      this.bodyObserver.observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.controller.abort();
    if (this.discoveryFrame !== undefined) {
      cancelAnimationFrame(this.discoveryFrame);
      this.discoveryFrame = undefined;
    }
    this.workbenchObserver?.disconnect();
    this.workbenchObserver = null;
    this.bodyObserver?.disconnect();
    this.bodyObserver = null;
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.clear();
    this.readyCallbacks.clear();
    this.mutationListeners.clear();
    this.bodyClassListeners.clear();
    this.a11yListeners.clear();
    if (window.__vscodeFXRuntime === this) {
      delete window.__vscodeFXRuntime;
    }
  }
}
