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
      src="https://img.shields.io/badge/License-Proprietary-a78bfa?style=for-the-badge"
      alt="Proprietary license — all rights reserved"
    />
  </a>
</p>

<p align="center">
  <strong>Free to install · Theme-aware accents · Individual effect controls</strong>
</p>

<p align="center">
  <img
    src="static/demos/workspace.png"
    alt="VS Code FX glow and Explorer in the fictional Motion Lab workspace"
    width="1000"
  />
</p>

## See it move

**A glow that follows your flow.** Hover and switch tabs, then navigate folders
with responsive highlights and motion.

![Real recording of tab hover, tab switching, and Explorer folder interactions
in Motion Lab](static/demos/explorer-tabs.gif)

**Keep the terminal readable.** Small activity cues accompany output while the
text stays still.

![Real terminal recording with synthetic Motion Lab preview messages and
terminal activity accents](static/demos/terminal-output.gif)

[Watch or download the 15-second showcase](static/demos/motion-lab.mp4) · [View
the full terminal screenshot](static/demos/terminal.png)

Captured in VS Code desktop using fictional files and labelled synthetic output;
no installation or server is running. The look combines VS Code FX with the
separate Night Hacker theme, custom accent colors, Catppuccin Icons, and Fluent
Icons. Your theme and effect settings change the result. [Recreate the
demo](demo/RECORDING.md).

## Make everyday interactions feel better

| Where you work | What VS Code FX adds |
| --- | --- |
| **Editor** | Active-line and syntax glow, cursor styles, click ripples, and optional typing particles. |
| **Opening files** | A soft slide and fade in the code area, with optional crossfade or subtle zoom styles and a faint accent sweep. |
| **Switching file tabs** | A crossfade between the previous file and the next, without stacking slide or zoom motion. |
| **Tabs and splits** | Hover lift, animated accent lines, and opening/closing motion for editor groups. |
| **Explorer** | Folder expansion and collapse motion, row transitions, and a glow that follows keyboard focus. |
| **Terminal** | Session crossfades, split transitions, title fades, focus sweeps, and small typing/paste/new-line cues. |
| **Busy terminal output** | A restrained activity light, so installation logs and server output stay stationary and readable. |
| **Navigation** | Breadcrumb transitions, a pulse on the selected Find match, and command-palette entrance styles. |

Terminal command completion can glow in a status color when shell integration
provides an exit code. Terminal activity pauses during text selection,
scrollback, and alternate-screen apps. Reduced-motion and high-contrast handling
keep decorative effects optional.

## Get started

1. [Install VS Code
   FX](https://marketplace.visualstudio.com/items?itemName=VSCodeFX.vscode-fx)
   in **VS Code desktop**.
2. Choose **Custom CSS and JS Loader** when prompted, or use your existing
   compatible helper.
3. Run **VS Code FX: Install / Reload Effects** from the Command Palette.
4. Reload when prompted, then choose your accent, glow intensity, and motion
   speed in **Settings → VS Code FX**.

**A helper is required.** VS Code FX generates CSS and JavaScript; the helper
applies them to the desktop workbench. It is more than a color theme.

| Helper | Extension ID |
| --- | --- |
| [Custom CSS and JS Loader](https://marketplace.visualstudio.com/items?itemName=be5invis.vscode-custom-css) | `be5invis.vscode-custom-css` |
| [Apc Customize UI++](https://marketplace.visualstudio.com/items?itemName=drcika.apc-extension) | `drcika.apc-extension` |

Helper compatibility depends on your VS Code version. The loader needs
permission to modify the installation, and VS Code updates may require applying
the effects again. Custom injection can trigger VS Code's installation-integrity
notice; the helper's documentation explains its behavior.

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
| `vscodeFX.uiPolish.accentColor` | `""` | Follow the theme or set a custom color. |
| `vscodeFX.editorTransitions.enabled` | `true` | File-opening and tab-switch transitions in the code area. |
| `vscodeFX.editorTransitions.openStyle` | `slide` | Choose `slide`, `fade`, `zoom`, or `none` for new files. |
| `vscodeFX.editorTransitions.tabCrossfade` | `true` | Crossfade when switching between already-open file tabs. |
| `vscodeFX.editorTransitions.accentSweep` | `true` | Add a faint accent light along the editor's top edge. |
| `vscodeFX.editorTransitions.duration` | `200` | Shared transition duration in milliseconds, scaled by Animation Speed. |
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
extension. The fictional [Motion Lab workspace and recording
guide](demo/RECORDING.md) are provided for screenshots and videos without
exposing personal projects.

The screenshots, theme, icon theme, and optional effects used in any demo should
be identified in its caption. VS Code FX adds effects; it does not include a
full editor theme or icon pack.

---

## License

Copyright © 2024–2026 ZynzTehr. All rights reserved.

You may install and use official VS Code FX releases. Copying or modifying the
code, using it in another project, or redistributing it requires prior written
permission. See the [proprietary license](LICENSE) for the full terms.

Earlier license grants and third-party licenses remain unchanged.
