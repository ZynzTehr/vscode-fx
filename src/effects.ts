import * as vscode from "vscode";

export type AnimationSpeed = "slow" | "normal" | "fast";
export type GlowIntensity = "subtle" | "normal" | "intense";
export type PaneBorderMode = "focus" | "ambient" | "always";
export type TabLinePosition = "top" | "bottom" | "none";
export type CursorStyle = "smooth" | "smear" | "trail" | "fade";
export type CursorSmearShape = "match" | "line" | "block";
export type ScrollingStyle = "slide" | "fade";
export type ListScrollingStyle = "scale" | "slide" | "fade";
export type EditorLineScrollStyle = "scale" | "slide" | "fade" | "none";
export type ActiveListItemStyle = "indent" | "scale";
export type TabsStyle = "slide" | "fade" | "scale" | "flip";
export type EditorOpenStyle = "slide" | "fade" | "zoom" | "none";
export type CommandPaletteStyle = "fade" | "scale" | "slideDown";
export type FocusDimmingMode =
  | "Window"
  | "Column"
  | "Full Window"
  | "Editor Focus"
  | "Everything But Editor"
  | "Everything But Terminal"
  | "Everything But Editor and Terminal";
export type FocusDimmingTrigger = "pane" | "windowBlur" | "both";
export type ActiveIndentStyle = "indent" | "scale" | "fade";
export type PresetName =
  | "none"
  | "synthwave"
  | "cyberpunk"
  | "ocean"
  | "minimal"
  | "ember"
  | "aurora";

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

export interface ResolvedSettings {
  enabled: boolean;
  animationSpeed: AnimationSpeed;
  speedMultiplier: number;
  preset: PresetName;
  glow: {
    enabled: boolean;
    activeLine: boolean;
    syntaxTokens: boolean;
    intensity: GlowIntensity;
    color: string;
  };
  gradientText: {
    enabled: boolean;
    editor: boolean;
    workbench: boolean;
    terminal: boolean;
    glow: boolean;
    endColor: string;
  };
  ripples: {
    enabled: boolean;
    color: string;
  };
  uiPolish: {
    enabled: boolean;
    tabLift: boolean;
    tabGlow: boolean;
    tabShimmer: boolean;
    tabLinePosition: TabLinePosition;
    inputGlow: boolean;
    accentColor: string;
    paneBorder: PaneBorderMode;
  };
  cursor: {
    enabled: boolean;
    style: CursorStyle;
    trail: boolean;
    smearShape: CursorSmearShape;
    smearColor: string;
    smearTrailLength: number;
  };
  scrolling: {
    enabled: boolean;
    style: ScrollingStyle;
  };
  listScrolling: {
    enabled: boolean;
    style: ListScrollingStyle;
    includeExplorer: boolean;
  };
  editorLineMotion: {
    enabled: boolean;
    scrollStyle: EditorLineScrollStyle;
    stickyScroll: boolean;
    pasteReveal: boolean;
  };
  activeListItem: {
    enabled: boolean;
    style: ActiveListItemStyle;
  };
  tabs: {
    enabled: boolean;
    style: TabsStyle;
  };
  editorTransitions: {
    enabled: boolean;
    openStyle: EditorOpenStyle;
    tabCrossfade: boolean;
    accentSweep: boolean;
    duration: number;
  };
  commandPalette: {
    enabled: boolean;
    style: CommandPaletteStyle;
  };
  popups: {
    enabled: boolean;
  };
  sidebarMotion: {
    enabled: boolean;
  };
  focusDimming: {
    enabled: boolean;
    amount: number;
    mode: FocusDimmingMode;
    trigger: FocusDimmingTrigger;
  };
  activeIndent: {
    enabled: boolean;
    style: ActiveIndentStyle;
  };
  terminal: {
    enabled: boolean;
    focusDimming: boolean;
    panelGlow: boolean;
    motion: boolean;
    activity: boolean;
    textMotion: boolean;
    textGlow: boolean;
    cursorTrail: boolean;
  };
  workspaceMotion: {
    enabled: boolean;
    duration: number;
  };
  explorer: {
    enabled: boolean;
    duration: number;
  };
  smoothPanels: {
    enabled: boolean;
  };
  smoothMode: {
    enabled: boolean;
    duration: number;
  };
  notifications: {
    enabled: boolean;
  };
  bracketGlow: {
    enabled: boolean;
  };
  diffGlow: {
    enabled: boolean;
  };
  focusTunnel: {
    enabled: boolean;
  };
  particles: {
    enabled: boolean;
  };
  minimapHeat: {
    enabled: boolean;
  };
  comboCounter: {
    enabled: boolean;
  };
  cursorRipple: {
    enabled: boolean;
  };
  durations: {
    cursor: number;
    scrolling: number;
    tabs: number;
    commandPalette: number;
    focusDimming: number;
    uiPolish: number;
  };
  customCSS: string;
}

export interface CssEffectEntry {
  file: string;
  isEnabled: (s: ResolvedSettings) => boolean;
}

export interface JsEffectEntry {
  id: RendererModuleId;
  isEnabled: (s: ResolvedSettings) => boolean;
}

/** Single source of truth for CSS file inclusion order. */
export const CSS_EFFECTS: readonly CssEffectEntry[] = [
  { file: "base.css", isEnabled: () => true },
  { file: "glow.css", isEnabled: (s) => s.glow.enabled },
  { file: "uiPolish.css", isEnabled: (s) => s.uiPolish.enabled },
  { file: "explorer.css", isEnabled: (s) => s.explorer.enabled },
  { file: "cursor.css", isEnabled: (s) => s.cursor.enabled },
  { file: "scrolling.css", isEnabled: (s) => s.scrolling.enabled },
  { file: "listScrolling.css", isEnabled: (s) => s.listScrolling.enabled },
  { file: "editorLineMotion.css", isEnabled: (s) => s.editorLineMotion.enabled },
  { file: "activeListItem.css", isEnabled: (s) => s.activeListItem.enabled },
  { file: "tabs.css", isEnabled: (s) => s.tabs.enabled },
  { file: "editorTransitions.css", isEnabled: (s) => s.editorTransitions.enabled },
  { file: "commandPalette.css", isEnabled: (s) => s.commandPalette.enabled },
  { file: "popups.css", isEnabled: (s) => s.popups.enabled },
  { file: "sidebarMotion.css", isEnabled: (s) => s.sidebarMotion.enabled },
  { file: "focusDimming.css", isEnabled: (s) => s.focusDimming.enabled },
  { file: "activeIndent.css", isEnabled: (s) => s.activeIndent.enabled },
  { file: "terminal.css", isEnabled: (s) => s.terminal.enabled },
  { file: "smoothPanels.css", isEnabled: (s) => s.smoothPanels.enabled },
  { file: "smoothMode.css", isEnabled: (s) => s.smoothMode.enabled },
  {
    file: "workbenchMotion.css",
    isEnabled: (s) =>
      s.workspaceMotion.enabled ||
      (s.terminal.enabled && (s.terminal.motion || s.terminal.activity)),
  },
  { file: "notifications.css", isEnabled: (s) => s.notifications.enabled },
  { file: "bracketGlow.css", isEnabled: (s) => s.bracketGlow.enabled },
  { file: "diffGlow.css", isEnabled: (s) => s.diffGlow.enabled },
  { file: "focusTunnel.css", isEnabled: (s) => s.focusTunnel.enabled },
  {
    file: "gradientText.css",
    isEnabled: (s) =>
      s.gradientText.enabled &&
      (s.gradientText.editor || s.gradientText.workbench || s.gradientText.terminal),
  },
  { file: "presets.css", isEnabled: (s) => s.preset !== "none" },
];

/** Single source of truth for renderer JS modules. */
export const JS_EFFECTS: readonly JsEffectEntry[] = [
  { id: "editorTransitions", isEnabled: (s) => s.editorTransitions.enabled },
  {
    id: "editorLineMotion",
    isEnabled: (s) =>
      s.editorLineMotion.enabled &&
      (s.editorLineMotion.scrollStyle !== "none" ||
        s.editorLineMotion.stickyScroll ||
        s.editorLineMotion.pasteReveal),
  },
  { id: "explorer", isEnabled: (s) => s.explorer.enabled },
  { id: "smoothPanels", isEnabled: (s) => s.smoothPanels.enabled },
  {
    id: "workbenchMotion",
    isEnabled: (s) =>
      s.workspaceMotion.enabled || (s.terminal.enabled && s.terminal.motion),
  },
  {
    id: "terminalActivity",
    isEnabled: (s) => s.terminal.enabled && s.terminal.activity,
  },
  {
    id: "terminalTextMotion",
    isEnabled: (s) => s.terminal.enabled && (s.terminal.textMotion || s.terminal.cursorTrail),
  },
  { id: "tabMotion", isEnabled: (s) => s.tabs.enabled },
  { id: "sidebarMotion", isEnabled: (s) => s.sidebarMotion.enabled },
  { id: "ripples", isEnabled: (s) => s.ripples.enabled },
  {
    id: "cursorSmear",
    isEnabled: (s) =>
      s.cursor.enabled &&
      (s.cursor.style === "smear" || (s.cursor.trail && s.cursor.style !== "trail")),
  },
  {
    id: "cursorTrail",
    isEnabled: (s) => s.cursor.enabled && s.cursor.style === "trail",
  },
  { id: "particles", isEnabled: (s) => s.particles.enabled },
  { id: "minimapHeat", isEnabled: (s) => s.minimapHeat.enabled },
  { id: "comboCounter", isEnabled: (s) => s.comboCounter.enabled },
  { id: "cursorRipple", isEnabled: (s) => s.cursorRipple.enabled },
  {
    id: "windowBlur",
    isEnabled: (s) => s.focusDimming.enabled && s.focusDimming.trigger !== "pane",
  },
  { id: "smoothMode", isEnabled: (s) => s.smoothMode.enabled },
  {
    id: "themeAccent",
    isEnabled: (s) =>
      s.preset === "none" && !s.uiPolish.accentColor && !s.glow.color,
  },
  { id: "bracketGuideMotion", isEnabled: (s) => s.bracketGlow.enabled },
];

const SAFE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_FUNC_COLOR =
  /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\(\s*[0-9.%\s,/+deg-]+\s*\)$/i;
const SAFE_NAMED_COLOR = /^[a-zA-Z]{3,24}$/;
const SAFE_VAR_COLOR = /^var\(\s*--[a-zA-Z0-9_-]+\s*(?:,\s*#[0-9a-fA-F]{3,8}\s*)?\)$/;

/**
 * Validate a user-provided CSS color string before interpolating into CSS.
 * Returns empty string if blank or unsafe.
 */
export function sanitizeColor(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100) return "";
  if (/[;{}<>\\'"\r\n]/.test(trimmed)) return "";
  if (
    SAFE_HEX_COLOR.test(trimmed) ||
    SAFE_FUNC_COLOR.test(trimmed) ||
    SAFE_NAMED_COLOR.test(trimmed) ||
    SAFE_VAR_COLOR.test(trimmed)
  ) {
    return trimmed;
  }
  return "";
}

/**
 * Prevent user custom CSS from breaking out of an injected <style> block
 * in workbench.html.
 */
export function sanitizeCustomCSS(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/<\/\s*style/gi, "/* blocked closing style tag */");
}

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function getSpeedMultiplier(speed: AnimationSpeed): number {
  switch (speed) {
    case "slow":
      return 1.5;
    case "fast":
      return 0.6;
    default:
      return 1.0;
  }
}

export function readSettings(config: vscode.WorkspaceConfiguration): ResolvedSettings {
  const animationSpeed = pickEnum<AnimationSpeed>(
    config.get<string>("animationSpeed"),
    ["slow", "normal", "fast"],
    "normal"
  );
  const speedMultiplier = getSpeedMultiplier(animationSpeed);
  const scaled = (key: string, fallback: number, min: number, max: number) =>
    Math.round(clampNumber(config.get<number>(key), fallback, min, max) * speedMultiplier);

  return {
    enabled: config.get<boolean>("enabled") ?? true,
    animationSpeed,
    speedMultiplier,
    preset: pickEnum<PresetName>(
      config.get<string>("preset"),
      ["none", "synthwave", "cyberpunk", "ocean", "minimal", "ember", "aurora"],
      "none"
    ),
    glow: {
      enabled: config.get<boolean>("glow.enabled") ?? true,
      activeLine: config.get<boolean>("glow.activeLine") ?? true,
      syntaxTokens: config.get<boolean>("glow.syntaxTokens") ?? true,
      intensity: pickEnum<GlowIntensity>(
        config.get<string>("glow.intensity"),
        ["subtle", "normal", "intense"],
        "normal"
      ),
      color: sanitizeColor(config.get<string>("glow.color")),
    },
    gradientText: {
      enabled: config.get<boolean>("gradientText.enabled") ?? false,
      editor: config.get<boolean>("gradientText.editor") ?? true,
      workbench: config.get<boolean>("gradientText.workbench") ?? true,
      terminal: config.get<boolean>("gradientText.terminal") ?? true,
      glow: config.get<boolean>("gradientText.glow") ?? true,
      endColor: sanitizeColor(config.get<string>("gradientText.endColor")),
    },
    ripples: {
      enabled: config.get<boolean>("ripples.enabled") ?? true,
      color: sanitizeColor(config.get<string>("ripples.color")),
    },
    uiPolish: {
      enabled: config.get<boolean>("uiPolish.enabled") ?? true,
      tabLift: config.get<boolean>("uiPolish.tabLift") ?? true,
      tabGlow: config.get<boolean>("uiPolish.tabGlow") ?? true,
      tabShimmer: config.get<boolean>("uiPolish.tabShimmer") ?? true,
      tabLinePosition: pickEnum<TabLinePosition>(
        config.get<string>("uiPolish.tabLinePosition"),
        ["top", "bottom", "none"],
        "top"
      ),
      inputGlow: config.get<boolean>("uiPolish.inputGlow") ?? true,
      accentColor: sanitizeColor(config.get<string>("uiPolish.accentColor")),
      paneBorder: pickEnum<PaneBorderMode>(
        config.get<string>("uiPolish.paneBorder"),
        ["focus", "ambient", "always"],
        "focus"
      ),
    },
    cursor: {
      enabled: config.get<boolean>("cursor.enabled") ?? true,
      style: pickEnum<CursorStyle>(
        config.get<string>("cursor.style"),
        ["smooth", "smear", "trail", "fade"],
        "smooth"
      ),
      trail: config.get<boolean>("cursor.trail") ?? true,
      smearShape: pickEnum<CursorSmearShape>(
        config.get<string>("cursor.smearShape"),
        ["match", "line", "block"],
        "match"
      ),
      smearColor: sanitizeColor(config.get<string>("cursor.smearColor")),
      smearTrailLength: Math.round(
        clampNumber(config.get<number>("cursor.smearTrailLength"), 8, 1, 25)
      ),
    },
    scrolling: {
      enabled: config.get<boolean>("scrolling.enabled") ?? true,
      style: pickEnum<ScrollingStyle>(
        config.get<string>("scrolling.style"),
        ["slide", "fade"],
        "slide"
      ),
    },
    listScrolling: {
      enabled: config.get<boolean>("listScrolling.enabled") ?? true,
      style: pickEnum<ListScrollingStyle>(
        config.get<string>("listScrolling.style"),
        ["scale", "slide", "fade"],
        "scale"
      ),
      includeExplorer: config.get<boolean>("listScrolling.includeExplorer") ?? true,
    },
    editorLineMotion: {
      enabled: config.get<boolean>("editorLineMotion.enabled") ?? true,
      scrollStyle: pickEnum<EditorLineScrollStyle>(
        config.get<string>("editorLineMotion.scrollStyle"),
        ["scale", "slide", "fade", "none"],
        "scale"
      ),
      stickyScroll: config.get<boolean>("editorLineMotion.stickyScroll") ?? true,
      pasteReveal: config.get<boolean>("editorLineMotion.pasteReveal") ?? true,
    },
    activeListItem: {
      enabled: config.get<boolean>("activeListItem.enabled") ?? true,
      style: pickEnum<ActiveListItemStyle>(
        config.get<string>("activeListItem.style"),
        ["scale", "indent"],
        "scale"
      ),
    },
    tabs: {
      enabled: config.get<boolean>("tabs.enabled") ?? true,
      style: pickEnum<TabsStyle>(
        config.get<string>("tabs.style"),
        ["slide", "fade", "scale", "flip"],
        "slide"
      ),
    },
    editorTransitions: {
      enabled: config.get<boolean>("editorTransitions.enabled") ?? true,
      openStyle: pickEnum<EditorOpenStyle>(
        config.get<string>("editorTransitions.openStyle"),
        ["slide", "fade", "zoom", "none"],
        "slide"
      ),
      tabCrossfade: config.get<boolean>("editorTransitions.tabCrossfade") ?? true,
      accentSweep: config.get<boolean>("editorTransitions.accentSweep") ?? true,
      duration: scaled("editorTransitions.duration", 200, 80, 500),
    },
    commandPalette: {
      enabled: config.get<boolean>("commandPalette.enabled") ?? true,
      style: pickEnum<CommandPaletteStyle>(
        config.get<string>("commandPalette.style"),
        ["fade", "scale", "slideDown"],
        "fade"
      ),
    },
    popups: {
      enabled: config.get<boolean>("popups.enabled") ?? true,
    },
    sidebarMotion: {
      enabled: config.get<boolean>("sidebarMotion.enabled") ?? true,
    },
    focusDimming: {
      enabled: config.get<boolean>("focusDimming.enabled") ?? false,
      amount: clampNumber(config.get<number>("focusDimming.amount"), 60, 0, 100),
      mode: pickEnum<FocusDimmingMode>(
        config.get<string>("focusDimming.mode"),
        [
          "Window",
          "Column",
          "Full Window",
          "Editor Focus",
          "Everything But Editor",
          "Everything But Terminal",
          "Everything But Editor and Terminal",
        ],
        "Window"
      ),
      trigger: pickEnum<FocusDimmingTrigger>(
        config.get<string>("focusDimming.trigger"),
        ["pane", "windowBlur", "both"],
        "pane"
      ),
    },
    activeIndent: {
      enabled: config.get<boolean>("activeIndent.enabled") ?? true,
      style: pickEnum<ActiveIndentStyle>(
        config.get<string>("activeIndent.style"),
        ["indent", "scale", "fade"],
        "indent"
      ),
    },
    terminal: {
      enabled: config.get<boolean>("terminal.enabled") ?? true,
      focusDimming: config.get<boolean>("terminal.focusDimming") ?? true,
      panelGlow: config.get<boolean>("terminal.panelGlow") ?? true,
      motion: config.get<boolean>("terminal.motion") ?? true,
      activity: config.get<boolean>("terminal.activity") ?? true,
      textMotion: config.get<boolean>("terminal.textMotion") ?? true,
      textGlow: config.get<boolean>("terminal.textGlow") ?? true,
      cursorTrail: config.get<boolean>("terminal.cursorTrail") ?? true,
    },
    workspaceMotion: {
      enabled: config.get<boolean>("workspaceMotion.enabled") ?? true,
      duration: scaled("workspaceMotion.duration", 260, 100, 500),
    },
    explorer: {
      enabled: config.get<boolean>("explorer.enabled") ?? true,
      duration: scaled("explorer.duration", 220, 80, 500),
    },
    smoothPanels: {
      enabled: config.get<boolean>("smoothPanels.enabled") ?? true,
    },
    smoothMode: {
      enabled: config.get<boolean>("smoothMode.enabled") ?? true,
      duration: scaled("smoothMode.duration", 200, 50, 1000),
    },
    notifications: {
      enabled: config.get<boolean>("notifications.enabled") ?? true,
    },
    bracketGlow: {
      enabled: config.get<boolean>("bracketGlow.enabled") ?? true,
    },
    diffGlow: {
      enabled: config.get<boolean>("diffGlow.enabled") ?? true,
    },
    focusTunnel: {
      enabled: config.get<boolean>("focusTunnel.enabled") ?? false,
    },
    particles: {
      enabled: config.get<boolean>("particles.enabled") ?? false,
    },
    minimapHeat: {
      enabled: config.get<boolean>("minimapHeat.enabled") ?? false,
    },
    comboCounter: {
      enabled: config.get<boolean>("comboCounter.enabled") ?? false,
    },
    cursorRipple: {
      enabled: config.get<boolean>("cursorRipple.enabled") ?? true,
    },
    durations: {
      cursor: scaled("durations.cursor", 200, 50, 1000),
      scrolling: scaled("durations.scrolling", 200, 50, 1000),
      tabs: scaled("durations.tabs", 300, 50, 1000),
      commandPalette: scaled("durations.commandPalette", 300, 50, 1000),
      focusDimming: scaled("durations.focusDimming", 200, 50, 1000),
      uiPolish: scaled("durations.uiPolish", 140, 50, 1000),
    },
    customCSS: sanitizeCustomCSS(config.get<string>("customCSS")),
  };
}

export function getEnabledRendererModules(settings: ResolvedSettings): RendererModuleId[] {
  if (!settings.enabled) return [];
  return JS_EFFECTS.filter((entry) => entry.isEnabled(settings)).map((entry) => entry.id);
}

export function getBodyClassesFromSettings(settings: ResolvedSettings): string[] {
  if (!settings.enabled) return [];
  const classes: string[] = [];

  if (settings.preset === "none" && !settings.uiPolish.accentColor && !settings.glow.color) {
    classes.push("fx-auto-accent");
  }
  if (settings.glow.enabled && settings.glow.activeLine) {
    classes.push("fx-active-line-glow");
  }
  if (settings.glow.enabled && settings.glow.syntaxTokens) {
    classes.push("fx-syntax-glow");
  }
  if (settings.gradientText.enabled) {
    if (settings.gradientText.editor) classes.push("fx-gradient-text-editor");
    if (settings.gradientText.workbench) classes.push("fx-gradient-text-workbench");
    if (settings.gradientText.terminal) classes.push("fx-gradient-text-terminal");
    if (
      settings.gradientText.glow &&
      (settings.gradientText.editor ||
        settings.gradientText.workbench ||
        settings.gradientText.terminal)
    ) {
      classes.push("fx-gradient-text-glow");
    }
  }
  if (settings.uiPolish.enabled) {
    classes.push("fx-ui-polish");
    classes.push(`fx-pane-border-${settings.uiPolish.paneBorder}`);
    classes.push(`fx-tab-line-${settings.uiPolish.tabLinePosition}`);
    if (settings.uiPolish.inputGlow) classes.push("fx-input-glow");
    if (settings.uiPolish.tabLift) classes.push("fx-tab-lift");
    if (settings.uiPolish.tabGlow) classes.push("fx-tab-glow");
    if (settings.uiPolish.tabShimmer) classes.push("fx-tab-shimmer");
  }
  if (settings.explorer.enabled) classes.push("fx-explorer-motion");
  if (settings.workspaceMotion.enabled) classes.push("fx-workspace-motion");

  if (settings.cursor.enabled) {
    classes.push(`fx-cursor-${settings.cursor.style}`);
    if (
      settings.cursor.style === "smear" ||
      (settings.cursor.trail && settings.cursor.style !== "trail")
    ) {
      classes.push("fx-cursor-comet");
      if (settings.cursor.smearShape !== "match") {
        classes.push(`fx-cursor-smear-${settings.cursor.smearShape}`);
      }
    }
  }
  if (settings.scrolling.enabled) {
    classes.push(`fx-scroll-${settings.scrolling.style}`);
  }
  if (settings.listScrolling.enabled) {
    classes.push(`fx-list-scroll-${settings.listScrolling.style}`);
    if (!settings.listScrolling.includeExplorer) {
      classes.push("fx-list-scroll-no-explorer");
    }
  }
  if (settings.editorLineMotion.enabled) {
    if (settings.editorLineMotion.scrollStyle !== "none") {
      classes.push(`fx-editor-line-scroll-${settings.editorLineMotion.scrollStyle}`);
    }
    if (settings.editorLineMotion.stickyScroll) {
      classes.push("fx-editor-sticky-motion");
    }
    if (settings.editorLineMotion.pasteReveal) {
      classes.push("fx-editor-paste-reveal");
    }
  }
  if (settings.activeListItem.enabled) {
    classes.push(`fx-active-list-${settings.activeListItem.style}`);
  }
  if (settings.tabs.enabled) {
    classes.push(`fx-tabs-${settings.tabs.style}`);
  }
  if (settings.commandPalette.enabled) {
    classes.push(`fx-palette-${settings.commandPalette.style}`);
  }
  if (settings.popups.enabled) {
    classes.push("fx-popups");
  }
  if (settings.sidebarMotion.enabled) {
    classes.push("fx-sidebar-motion");
  }
  if (settings.editorTransitions.enabled) {
    classes.push("fx-editor-transitions");
    classes.push(`fx-editor-open-${settings.editorTransitions.openStyle}`);
    if (settings.editorTransitions.tabCrossfade) classes.push("fx-editor-crossfade");
    if (settings.editorTransitions.accentSweep) classes.push("fx-editor-sweep");
  }
  if (settings.focusDimming.enabled) {
    const mode = settings.focusDimming.mode.toLowerCase().replace(/\s+/g, "");
    classes.push(`fx-dim-${mode}`);
    classes.push(`fx-dim-trigger-${settings.focusDimming.trigger.toLowerCase()}`);
    if (
      settings.focusDimming.trigger !== "windowBlur" &&
      ["Full Window", "Editor Focus", "Everything But Editor"].includes(
        settings.focusDimming.mode
      )
    ) {
      classes.push("fx-dim-panel-active");
    }
  }
  if (settings.activeIndent.enabled) {
    classes.push(`fx-indent-${settings.activeIndent.style}`);
  }
  if (settings.terminal.enabled) {
    classes.push("fx-terminal");
    if (settings.terminal.panelGlow) classes.push("fx-terminal-panel-glow");
    if (settings.terminal.motion) classes.push("fx-terminal-motion");
    if (settings.terminal.activity) classes.push("fx-terminal-activity");
    if (settings.terminal.focusDimming) classes.push("fx-terminal-dim");
    if (settings.terminal.textMotion) classes.push("fx-terminal-text-motion");
    if (settings.terminal.textGlow) classes.push("fx-terminal-text-glow");
    if (settings.terminal.cursorTrail) classes.push("fx-terminal-cursor-trail");
  }
  if (settings.smoothPanels.enabled) classes.push("fx-smooth-panels");
  if (settings.smoothMode.enabled) classes.push("fx-smooth-mode");
  if (settings.notifications.enabled) classes.push("fx-toast-anim");
  if (settings.bracketGlow.enabled) classes.push("fx-bracket-glow");
  if (settings.diffGlow.enabled) classes.push("fx-diff-glow");
  if (settings.focusTunnel.enabled) classes.push("fx-focus-tunnel");
  if (settings.preset !== "none") classes.push(`fx-preset-${settings.preset}`);

  return classes;
}
