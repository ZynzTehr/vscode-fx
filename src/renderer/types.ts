export type RendererModuleId =
  | "editorTransitions"
  | "explorer"
  | "smoothPanels"
  | "workbenchMotion"
  | "terminalActivity"
  | "tabMotion"
  | "sidebarMotion"
  | "ripples"
  | "cursorSmear"
  | "cursorTrail"
  | "particles"
  | "minimapHeat"
  | "comboCounter"
  | "cursorRipple"
  | "windowBlur"
  | "smoothMode"
  | "themeAccent"
  | "terminalTextMotion"
  | "editorLineMotion"
  | "bracketGuideMotion";

export interface RendererBootstrapConfig {
  classes: string[];
  modules: RendererModuleId[];
}

export interface FxDisposable {
  dispose(): void;
}

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface XtermBuffer {
  type?: string;
  baseY: number;
  viewportY: number;
  cursorX: number;
  cursorY: number;
}

export interface XtermLike {
  cols?: number;
  rows?: number;
  hasSelection?: () => boolean;
  buffer?: {
    active?: XtermBuffer;
    onBufferChange?: (cb: () => void) => FxDisposable;
  };
  parser?: {
    registerOscHandler?: (
      ident: number,
      callback: (data: string) => boolean
    ) => FxDisposable;
  };
  onData?: (cb: (data: string) => void) => FxDisposable;
  onWriteParsed?: (cb: () => void) => FxDisposable;
  onSelectionChange?: (cb: () => void) => FxDisposable;
  onScroll?: (cb: () => void) => FxDisposable;
}

export interface TerminalWrapperElement extends HTMLElement {
  xterm?: XtermLike;
}

export interface RuntimeHandle extends FxDisposable {
  readonly activeModules: readonly RendererModuleId[];
}

declare global {
  interface Window {
    __vscodeFXConfig?: RendererBootstrapConfig;
    __vscodeFXRuntime?: RuntimeHandle;
  }
}
