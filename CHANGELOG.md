# Changelog

## 1.10.5 - 2026-12-20

- Clarify the expected *"Your Code installation appears to be corrupt"* and
  `[Unsupported]` startup notice in `README.md` (both **Get started** and
  **Compatibility and troubleshooting**), explaining VS Code's `workbench.html`
  checksum, CSP preservation, and byte-for-byte restore on disable/uninstall.
- Document `vscodeFX.uiPolish.tabShimmer` (introduced in `1.10.4`) in the
  Marketplace README feature and settings tables.

## 1.10.4 - 2026-12-20

- Add angled glass-reflection tab hover shimmer (`vscodeFX.uiPolish.tabShimmer`,
  default on, pure CSS):
  - Sweeps a `115deg` theme-aware specular gradient left-to-right across editor
    tabs on hover (`calc(var(--fx-speed) * 4)`), with light-theme `.vs`
    adaptation, zero reverse sweep on unhover, and clean composition with
    `uiPolish.tabGlow` across both classic layouts and VS Code's `.tab-fill`
    pills.
  - Disabled automatically under `prefers-reduced-motion`, High Contrast
    (`.hc-black` / `.hc-light`), and `forced-colors` mode.

## 1.10.3 - 2026-12-14

- Upgrade active bracket-pair guides (`vscodeFX.bracketGlow.enabled`, zero new
  settings):
  - Fix Monaco's active guide selector (`.core-guide.bracket-indent-guide.indent-active`)
    and replace flat 1px lines with a theme-aware OKLCH complementary gradient
    and matching `drop-shadow` neon halo across top, vertical, and bottom guide
    segments (disabled in High Contrast and `forced-colors` mode).
  - Add `bracketGuideMotion` renderer module: aligns vertical gradient slices
    across multi-line blocks into one continuous top-to-bottom gradient and
    traces the active guide smoothly along the L-path (`{` → corner → vertical
    trunk → `}`) on block switches via synchronous microtask `clip-path`
    reveals with zero frame-0 flash and zero flicker on in-block cursor moves
    or scrolling.
- Refresh README showcase, Motion Lab demo captures (`explorer-tabs.gif`,
  `splits.gif`, `typing.gif`, `terminal-output.gif`, `motion-lab.mp4`,
  `workspace.png`, `terminal.png`), and recording docs.

## 1.10.2 - 2026-12-14

- Fix right and bottom editor split closes snapping the canvas inward before
  expanding back out:
  - Exclude inner `.part.editor *` split views from Smooth Mode layout
    transitions alongside `.part.panel *` (`smoothMode.css`), so closing a
    right or bottom split expands the surviving editor synchronously on frame 0
    without clipping the canvas to half size or offsetting the split divider
    glow on open (top-level Explorer, Terminal, and Chat sidebar glides remain
    unchanged).
  - Fade closed editor splits cleanly in place (`opacity: 1 -> 0` with no
    sideways `translateX` shift or inward edge clipping), keep `.fx-motion-ghost`
    `.part` / `.content` wrapper shells transparent, and animate vertical
    Split Down entrances along Y instead of horizontally.

## 1.10.1 - 2026-12-14

- Fix editor split-view crossfade ghosts flashing hidden welcome screens, logos,
  and watermarks (Antigravity's `.antigravity-welcome-container` and VS Code's
  `.editor-group-watermark` / `.editor-group-watermark-wrapper`) and losing tab
  bar layout styles on split open and close:
  - Preserve the `.part.editor > .content` ancestor chain inside
    `.fx-motion-ghost` so all native IDE editor-group rules continue matching
    during split transitions, while resetting wrapper shell geometry and
    suppressing duplicate pane borders.
  - Prune hidden direct children (`display: none` and non-empty editor-group
    watermark/welcome/toolbar overlays) from cloned snapshots without shifting
    canvas or scroll indices, backed by CSS defense-in-depth in
    `workbenchMotion.css`.
  - Skip redundant surviving-split ghosts when Smooth Mode (`fx-smooth-mode`)
    already transitions `.split-view-view` width and position, refresh stale
    `.empty` startup snapshots when a group opens a file, and measure fresh live
    rects on split/close capture.

## 1.10.0 - 2026-12-14

- Add built-in theme-aware gradient text and matching neon halos
  (`vscodeFX.gradientText.*`, opt-in via `gradientText.enabled`):
  - Uses perceptual `color-mix(in oklch, ...)` blends from each element's
    native `currentColor` toward the active theme accent (or an optional custom
    `gradientText.endColor`), adapting automatically to dark themes, light
    themes, and VS Code FX presets while staying disabled in High Contrast and
    `forced-colors` mode.
  - Independent target toggles for **editor** (`gradientText.editor` — syntax
    tokens, sticky-scroll headers, Output panel logs, and active line number),
    **workbench** (`gradientText.workbench` — tabs, Explorer/sidebar trees,
    Git-decorated labels and status badges, breadcrumbs, headers, Command
    Palette, and Settings UI with safe `text-shadow` glow on `display: flex`
    labels and preserved inline `<code>` pills), and **terminal**
    (`gradientText.terminal` — DOM terminal foreground spans, preserving
    background blocks and cursor).
  - Toggleable matching halo (`gradientText.glow`, scaled by
    `vscodeFX.glow.intensity`).
- Fix Smooth Mode leaving floating overlay webview editors (such as Markdown
  Preview and Antigravity Settings) stuck over the sidebar after toggling
  Explorer: sync visible `[data-parent-flow-to-element-id]` webview overlays
  frame-by-frame during `.split-view-view` / `.pane-body` layout transitions
  and once settled, and prevent `smoothPanels` from firing a delayed
  `translateX/Y` entrance snap-back after Smooth Mode finishes gliding a panel
  open.
- Add `vscodeFX.uiPolish.tabGlow` (default on) to toggle the inset glow
  box-shadow inside active and hovered editor tabs, and
  `vscodeFX.uiPolish.tabLinePosition` (`top`, `bottom`, or `none`) to choose
  where the center-out active/hover tab accent line appears.
- Add configurable editor and terminal pane border glow modes
  (`vscodeFX.uiPolish.paneBorder`: `focus`, `ambient`, or `always`) and fix
  glowing pane borders on classic non-floating panel layouts (such as
  Antigravity IDE and VS Code `< 1.110`): render the 4-sided rim on a
  `pointer-events: none` `::after` overlay instead of an `inset` `box-shadow`
  hidden underneath child headers and canvases, mirror all three modes on
  modern floating cards, and add a subtle accent glow on hovered/active
  scrollbars.
- Add automated GitHub Actions release pipeline (`.github/workflows/release.yml`
  and `scripts/extract-release-notes.cjs`): verifies tag/version parity,
  extracts release notes from `CHANGELOG.md`, runs full dev/prod tests and
  renderer sink audits, packages a single VSIX, creates/updates the GitHub
  Release, publishes to the VS Code Marketplace (`VSCE_PAT`), and publishes to
  Open VSX via OIDC Trusted Publishing (`--trusted-publishing`, with `OVSX_PAT`
  fallback).

## 1.9.0 - 2026-12-13

- Add in-editor code and Markdown line animations (`vscodeFX.editorLineMotion.*`,
  default on):
  - **Scroll-gated code line entrances** (`editorLineMotion.scrollStyle`:
    `scale`, `slide`, `fade`, or `none`): animates only freshly scrolled-in
    `.view-line` rows via WAAPI while staying silent during typing, editing,
    and full-viewport file switches.
  - **Sticky-scroll header motion** (`editorLineMotion.stickyScroll`): smoothly
    slides and fades newly pinned sticky-scroll headers (`function`, `class`,
    headings) into place without replaying already-pinned parent headers.
  - **Line-insert & paste reveal** (`editorLineMotion.pasteReveal`): soft
    left-to-right accent reveal sweep when pasting code blocks or inserting new
    lines (`Enter`), clipped cleanly to the editor viewport.
- Fix cursor trail, particles, combo counter, minimap heat, and editor reveal
  modules in Antigravity IDE and modern Monaco forks that keep hidden `0x0`
  `.cursor` pool nodes inside `.monaco-editor` (only count visible cursors when
  detecting multi-cursor mode).

## 1.8.0 - 2026-12-13

- Add built-in CSP-safe workbench injection as the default install method (no
  third-party helper extension required; keeps VS Code's CSP and Trusted Types
  intact, auto-reapplies after VS Code updates, and restores `workbench.html`
  byte-for-byte on disable/uninstall).
- Add Smooth Mode layout transitions (`vscodeFX.smoothMode.*`, default on)
  across split views, sidebars, bottom panel, editor splits, and accordion
  panes, automatically pausing while dragging `.monaco-sash` dividers so
  manual resizing never lags.
- Add list-row scroll animations (`vscodeFX.listScrolling.*`, default on,
  including Explorer with `listScrolling.includeExplorer` and the Output panel
  log view) and active list-item scale/indent motion
  (`vscodeFX.activeListItem.*`, default on), excluding notifications, terminal
  tabs, and inline rename inputs.
- Add `vscodeFX.glow.activeLine` (default on) so active-line box glow can be
  disabled independently from syntax token glow (`vscodeFX.glow.syntaxTokens`).
- Add automatic opaque theme-accent resolution (`themeAccent`) so themes with
  transparent `--vscode-focusBorder` values (such as `#00bfff00` or
  `#00000000`) keep glows, borders, ripples, and focus beams visible and track
  live theme changes.
- Add clean-room motion for context menus, IntelliSense autocomplete, hover
  tooltips, Find/Replace, and Peek views (`vscodeFX.popups.enabled`).
- Add 3D `flip` tab entrance (`vscodeFX.tabs.style`) and FLIP horizontal
  sliding for surviving tabs when opening, closing, or reordering tabs.
- Add an event-driven glowing comet cursor trail (`vscodeFX.cursor.trail`,
  default on) that works alongside `smooth`, `smear`, or `fade` cursor styles
  with shape, color, and trail-length controls, and restore multi-frame glide
  sampling for `cursor.style: "trail"` (zero idle CPU once settled).
- Add auto-detecting terminal console text animations (`terminal.textMotion`,
  `terminal.textGlow`, `terminal.cursorTrail`): WebGL-compatible viewport
  scroll glide, glowing row-reveal sweeps on new output, and a terminal cursor
  trail by default, plus true WAAPI per-line `scale`/`slide`/`fade` animations
  and neon text glow when `terminal.integrated.gpuAcceleration` is `"off"`.
- Adapt modern VS Code UI polish: unify focus glow cleanly around rounded
  floating panels, move the horizontal editor tab scrollbar to the bottom seam
  so it never overlaps top tab lines, remove VS Code's gray connected-tab folder
  border around panel header tabs, clear competing `.tab-fill` hover layers on
  editor tabs, keep all four hover border edges visible on notification toast
  buttons, and propagate resolved theme accents into Process Explorer and
  floating windows.
- Add sidebar view-switch and collapsible accordion section transitions
  (`vscodeFX.sidebarMotion.enabled`), avoiding overlap with `smoothPanels`
  open/close transitions.
- Add hover-friendly focus dimming, OS window-blur focus dimming
  (`vscodeFX.focusDimming.trigger`), and `Editor Focus`,
  `Everything But Editor`, `Everything But Terminal`, and
  `Everything But Editor and Terminal` modes without double-dimming terminals.
- Fix frosted input box specificity so `vscodeFX.uiPolish.inputGlow` accent
  rings stay visible on focused search and input boxes.
- Add dynamic fallback discovery for moved `workbench.html` layouts, OS-specific
  permission recovery prompts, and a one-time note on dismissing VS Code's
  installation-integrity banner.
- Add weekly GitHub Actions compatibility checks against upstream
  `microsoft/vscode@main` `workbench.html` and an `ovsx:publish` script for
  Open VSX.
- Restrict the rating nudge to confirmed active sessions (3 days + 3 active
  sessions) so users with incomplete setups are never prompted.
- Preserve other Custom CSS/APC user imports when switching install methods, and
  scope generated CSS variables to `.monaco-workbench` so theme-aware accents
  resolve from `--vscode-focusBorder` instead of falling back to `#00bfff`.
- Relicensed under the MIT License.

## 1.7.0 - 2026-12-13

- Consolidate renderer scripts into a typed, bundled runtime
  (`dist/renderer.js`) with one shared workbench `MutationObserver`, unified
  accessibility guards, and shared `cloneNode` sanitization (no `innerHTML`).
- Store generated `fx.css` and `fx.js` in VS Code's `globalStorage` directory
  with atomic writes, percent-encoded `file://` URIs, and narrow import cleanup
  so unrelated user CSS/JS imports are preserved.
- Scope all `vscodeFX.*` settings to application level, validate color values,
  and neutralize `</style>` / `</script>` tags in generated outputs.
- Wire previously disconnected settings: `glow.color`, `ripples.color`,
  `terminal.panelGlow`, `durations.uiPolish`, `focusDimming.amount: 0`, and
  body-level preset `--fx-speed` overrides.
- Fix `enable`/`disable` double-install races, status bar refresh, reload
  prompts after failed installs, and repeated APC startup reinstalls.
- Rewrite `cursorTrail` (event-driven, zero idle polling), `particles`
  (`rgba`/8-digit hex + WAAPI), `minimapHeat` (fixed overlay without mutating
  Monaco's minimap layout), `comboCounter` (editor-only scoping and timer
  cleanup), `cursorRipple` (primary left-click only), and `scrolling.css`
  (synchronized overlay transitions).
- Trim unreferenced media and non-inline video from the VSIX package and
  consolidate tests onto one shared DOM harness.

## 1.6.1 - 2026-12-05

- Fix file-opening transitions and tab crossfades on current VS Code versions,
  where Monaco stores the file URI on the editor root.
- Retain compatibility with older internal-view layouts and delayed viewport attachment.

## 1.6.0 - 2026-12-05

- Add selectable slide-and-fade, crossfade, or subtle zoom when opening files.
- Crossfade between already-open file tabs, independently of the opening style.
- Add an optional faint editor accent sweep and a shared 200 ms duration control.
- Keep typing, clicking, scrolling, reduced motion, and high contrast responsive;
  prevent file transitions from stacking on editor split animations.

## 1.5.0 - 2026-12-05

- Add Explorer folder, row, and keyboard-focus animations.
- Add terminal activity cues, session and split transitions, and shell-completion effects.
- Add editor split, breadcrumb, Find-match, and panel transitions.
- Add presets, cursor trails and ripples, optional particles, bracket and diff glow,
  notifications, focus tunnel, minimap heat, and a typing combo counter.
- Detect stale helper injections and offer a reload after successfully updating effects.
- Show the installed version in the status-bar tooltip and activation log.
- Refresh the Marketplace overview with real screenshots, recordings, and setup instructions.
- Add automated coverage for effect behavior, cleanup, accessibility preferences,
  and helper installation verification.
