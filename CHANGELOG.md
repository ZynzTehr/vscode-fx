# Changelog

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
