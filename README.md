# VS Code FX

<p align="center">
  <img
    src="static/header.png"
    alt="VS Code FX — animations for Visual Studio Code"
    width="900"
  />
</p>

<p align="center">
  <strong>A little motion. A workspace that feels like yours.</strong>
</p>

<p align="center">
  Glowing highlights, fluid tabs, responsive Explorer navigation,
  and subtle terminal activity.<br />
  Keep your favorite theme. Make the way you work feel more alive.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=VSCodeFX.vscode-fx">
    <img
      src="https://img.shields.io/badge/Marketplace-Install_VS_Code_FX-8b5cf6?style=for-the-badge"
      alt="Install VS Code FX from the Visual Studio Marketplace"
    />
  </a>
  <a href="https://github.com/ZynzTehr/vscode-fx">
    <img
      src="https://img.shields.io/badge/GitHub-Star_the_project-06b6d4?style=for-the-badge"
      alt="Star the project on GitHub"
    />
  </a>
  <a href="LICENSE">
    <img
      src="https://img.shields.io/badge/License-MIT-a78bfa?style=for-the-badge"
      alt="MIT License"
    />
  </a>
</p>

<p align="center">
  <strong>Free to install · Theme-aware accents · Individual effect controls</strong>
</p>

<p align="center">
  <img
    src="static/demos/workspace.png"
    alt="Motion Lab with gradient syntax and a glowing cyan active line"
    width="1000"
  />
</p>

## See it move

[Watch the 26-second showcase (MP4)](static/demos/motion-lab.mp4) ·
[View the terminal screenshot](static/demos/terminal.png)

Recorded in VS Code desktop with VS Code FX 1.10.2, the Night Hacker theme,
Catppuccin Icons and Fluent Icons. The [settings](demo/capture-settings.json)
enable optional gradient text and typing particles, with ambient pane borders,
violet tab underlines and slow animation speed.

**Tabs and Explorer.** Watch the accent follow the active tab as the code
crossfades, then open a component from the Explorer.

![Switching to theme.ts and opening GlowButton.tsx from the components
folder](static/demos/explorer-tabs.gif)

**Split editors.** Hide the sidebar, put the palette beside the component that
uses it, then bring the tabs back together.

![Opening a right split, moving focus between the two editors and closing the
split](static/demos/splits.gif)

**Cursor and typing.** Follow the cursor trail between lines and see the
optional particles as you type.

![A violet cursor trail and particles around each keystroke while editing a
TypeScript array](static/demos/typing.gif)

**Terminal output.** The cursor moves down as each line appears. Motion Lab
prints fictional preview messages without installing anything or starting a
server.

![The integrated terminal showing a glowing cursor and synthetic Motion Lab
output](static/demos/terminal-output.gif)

## Make everyday interactions feel better

| Where you work | What VS Code FX adds |
| --- | --- |
| **Editor** | Independent active-line and syntax glow, optional theme-aware OKLCH gradient text, smooth cursor glide (plus optional Neovide-style smear, trail, or fade), scroll-gated code line animations, sticky-scroll header glides, paste/insert reveals, click ripples, and optional typing particles. |
| **Opening files** | A soft slide and fade in the code area, with optional crossfade or subtle zoom styles and a faint accent sweep. |
| **Switching file tabs** | A crossfade between the previous file and the next, without stacking slide or zoom motion. |
| **Tabs and splits** | Hover lift, angled glass-reflection hover shimmer, animated accent lines, slide/fade/scale/3D flip entrances, FLIP tab sliding on open/close, and opening/closing motion for editor groups. |
| **Menus & overlays** | Smooth entrances for context menus, IntelliSense autocomplete, hover tooltips, Find/Replace, Peek views, and the command palette. |
| **Sidebar & Explorer** | Smooth Mode layout transitions (auto-paused during sash drag), view-switch and accordion transitions, list-row scroll (including Output panel logs) and active-item motion, folder expansion/collapse motion, and a keyboard focus beam. |
| **Terminal** | Session crossfades, split transitions, title fades, focus sweeps, glowing terminal cursor trail, smooth scroll glide, row reveal sweeps, and per-line DOM animations. |
| **Busy terminal output** | A restrained activity light, so installation logs and server output stay stationary and readable. |
| **Navigation** | Breadcrumb transitions, a pulse on the selected Find match, and pane or OS window-blur focus dimming modes. |

Terminal command completion can glow in a status color when shell integration
provides an exit code. Terminal activity pauses during text selection,
scrollback, and alternate-screen apps. Reduced-motion and high-contrast handling
keep decorative effects optional.

## Get started

1. [Install VS Code
   FX](https://marketplace.visualstudio.com/items?itemName=VSCodeFX.vscode-fx)
   in **VS Code desktop**.
2. Click **Reload** when prompted — VS Code FX injects its styles and renderer
   script directly without a separate helper extension, keeping VS Code's
   Content-Security-Policy intact.
3. Tune your accent, glow intensity, and motion speed in **Settings → VS Code
   FX**.

**About the "installation appears to be corrupt" notice.** VS Code FX patches
VS Code's local `workbench.html` directly to load its CSS and renderer script
(and re-applies automatically after VS Code updates). Because VS Code checks
file hashes on startup, you will likely see a toast saying *"Your Code
installation appears to be corrupt. Please reinstall."* and `[Unsupported]` in
the window title. **This is expected and your installation is not broken** — it
simply reflects the local `workbench.html` patch, and VS Code's
Content-Security-Policy is never weakened. Click the toast's gear icon and
choose **Don't Show Again** to dismiss it permanently. Running **VS Code FX:
Disable All Effects** or uninstalling restores `workbench.html` byte-for-byte.

If you prefer a third-party loader, switch **VS Code FX: Install Method** to:

| Helper | Extension ID |
| --- | --- |
| [Custom CSS and JS Loader](https://marketplace.visualstudio.com/items?itemName=be5invis.vscode-custom-css) | `be5invis.vscode-custom-css` |
| [Apc Customize UI++](https://marketplace.visualstudio.com/items?itemName=drcika.apc-extension) (legacy) | `drcika.apc-extension` |

Modifying the workbench requires write permission to VS Code's installation
directory (on Linux/Windows, VS Code FX shows the exact fix or lets you fall
back to Custom CSS).

## Choose your mood

Start with the defaults, then dial the effects up or down. For a softer look:

```jsonc
{
  "vscodeFX.animationSpeed": "normal",
  "vscodeFX.glow.intensity": "subtle",
  "vscodeFX.uiPolish.accentColor": "#a78bfa",
  "vscodeFX.particles.enabled": false
}
```

Prefer a different accent? Leave the color empty to follow the theme. Presets
include Synthwave, Cyberpunk, Ocean, Minimal, Ember, and Aurora.

| Setting | Default | Purpose |
| --- | --- | --- |
| `vscodeFX.enabled` | `true` | Toggle the effects as a whole. |
| `vscodeFX.animationSpeed` | `normal` | Choose `slow`, `normal`, or `fast`. |
| `vscodeFX.glow.intensity` | `normal` | Choose `subtle`, `normal`, or `intense`. |
| `vscodeFX.gradientText.enabled` | `false` | Optional theme-aware OKLCH gradient text and matching neon glow across editor, workbench, Settings, and DOM terminal text. |
| `vscodeFX.uiPolish.accentColor` | `""` | Follow the theme or set a custom color. |
| `vscodeFX.uiPolish.paneBorder` | `focus` | Choose `focus` (focused pane only), `ambient` (steady glow + brighter focus), or `always` (full brightness on editor and terminal panes at all times). |
| `vscodeFX.uiPolish.tabShimmer` | `true` | Angled glass-reflection shimmer sweeping left-to-right across editor tabs on hover. |
| `vscodeFX.editorTransitions.enabled` | `true` | File-opening and tab-switch transitions in the code area. |
| `vscodeFX.editorTransitions.openStyle` | `slide` | Choose `slide`, `fade`, `zoom`, or `none` for new files. |
| `vscodeFX.editorTransitions.tabCrossfade` | `true` | Crossfade when switching between already-open file tabs. |
| `vscodeFX.editorTransitions.accentSweep` | `true` | Add a faint accent light along the editor's top edge. |
| `vscodeFX.editorTransitions.duration` | `200` | Shared transition duration in milliseconds, scaled by Animation Speed. |
| `vscodeFX.cursor.style` | `smooth` | Choose `smooth`, `smear`, `trail`, or `fade`. |
| `vscodeFX.cursor.trail` | `true` | Glowing fluid comet trail behind the moving editor cursor. |
| `vscodeFX.listScrolling.enabled` | `true` | Animate list rows entering view while scrolling lists. |
| `vscodeFX.activeListItem.enabled` | `true` | Scale or indent motion on active list items. |
| `vscodeFX.smoothMode.enabled` | `true` | Smooth layout transitions on split views, sidebars, and panels. |
| `vscodeFX.popups.enabled` | `true` | Animate context menus, autocomplete, hovers, Find, and Peek views. |
| `vscodeFX.sidebarMotion.enabled` | `true` | Animate sidebar view switches and expanding accordion sections. |
| `vscodeFX.explorer.enabled` | `true` | Explorer folder, row, and focus motion. |
| `vscodeFX.terminal.motion` | `true` | Terminal sessions, splits, titles, focus, and completion cues. |
| `vscodeFX.terminal.activity` | `true` | Typing, paste, new-line, and output activity lights. |
| `vscodeFX.workspaceMotion.enabled` | `true` | Editor splits, breadcrumbs, and Find-match cues. |
| `vscodeFX.particles.enabled` | `false` | Optional particle bursts while typing in the editor. |

Cursor styles, tab styles, individual durations, focus dimming, and other
controls are available in the extension's settings. Effects use CSS plus
renderer scripts; their cost depends on which features you enable and your
workspace. You can turn individual systems off.

File transitions apply to ordinary text editors. Typing, clicking in the code,
or scrolling ends the transition immediately. Reduced motion and high contrast
disable it; diff editors, embedded extension panels, and editor split changes
keep their existing behavior.

## Useful commands

| Command | Action |
| --- | --- |
| **VS Code FX: Enable All Effects** | Enable the master switch. |
| **VS Code FX: Disable All Effects** | Disable the master switch. |
| **VS Code FX: Install / Reload Effects** | Generate and apply the current configuration. |
| **VS Code FX: Change Install Method** | Switch the CSS/JS helper. |

## Compatibility and troubleshooting

- **Seeing "Your installation appears to be corrupt" or `[Unsupported]`?**
  Normal for any extension that injects workbench CSS/JS. VS Code flags edits
  to `workbench.html` via its startup checksum; nothing is actually corrupted.
  Click the banner's gear icon → **Don't Show Again**. Disabling or
  uninstalling VS Code FX restores `workbench.html` cleanly.
- **No change after installation?** Run **Install / Reload Effects**, check the
  helper's notifications, and reload after a successful update.
- **Too much glow or motion?** Choose `subtle`, use the individual toggles, or
  enable reduced motion in your operating system.
- **Something changed after a VS Code update?** Reapply the effects with a
  compatible helper. FX styles target workbench elements that can change between
  releases.
- **An embedded extension panel looks different?** Workbench styles do not reach
  inside other extensions' webviews.
- **A particular theme or setup has a problem?** [Open an
  issue](https://github.com/ZynzTehr/vscode-fx/issues) with your VS Code
  version, operating system, theme, helper, and steps to reproduce it. Remove
  private information from screenshots before sharing.

## Help the next person discover it

Used VS Code FX for a while? [Leave an honest Marketplace
review](https://marketplace.visualstudio.com/items?itemName=VSCodeFX.vscode-fx&ssr=false#review-details).
Mention the theme you use, the effects you like, and anything that could be
better. Real experiences help other developers decide whether it fits their
setup.

If you want to follow the project, [star the
repository](https://github.com/ZynzTehr/vscode-fx). Bug reports and ideas are
welcome too.

[Support development on GitHub Sponsors](https://github.com/sponsors/ZynzTehr).

## Development and demo recording

Run `npm test` to check the effect engines and `npm run package` to build the
extension. Pushing a version tag (`vX.Y.Z` matching `package.json` and
`CHANGELOG.md`) runs `.github/workflows/release.yml` to verify, package a single
VSIX, create the GitHub Release, and publish to the Visual Studio Marketplace
and Open VSX (via OIDC Trusted Publishing or `OVSX_PAT`). The fictional
[Motion Lab workspace and recording guide](demo/RECORDING.md) are provided for
screenshots and videos without exposing personal projects.

The screenshots, theme, icon theme, and optional effects used in any demo should
be identified in its caption. VS Code FX adds effects; it does not include a
full editor theme or icon pack.

---

## License

MIT — Copyright © 2024–2026 ZynzTehr. See [LICENSE](LICENSE) for full terms.
