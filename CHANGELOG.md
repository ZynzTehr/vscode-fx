# Changelog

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
