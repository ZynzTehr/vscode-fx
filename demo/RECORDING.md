# Record VS Code FX with Motion Lab

This workspace contains only fictional source files and synthetic terminal output.
It is intended for real captures in VS Code desktop, not simulated editor images.

## Prepare the separate profile

```sh
npm run package
npm run demo:prepare
npm run demo:open
```

The preparation script creates a dedicated profile under your system's temporary
directory. It copies the local FX build and links only the installed capture theme,
icon pack, product icons, and CSS/JS helper. It does not copy personal settings,
accounts, terminal history, recent workspaces, or other projects.

The optional capture dependencies are Night Hacker, Catppuccin Icons, Fluent Icons,
and Custom CSS and JS Loader. If they are missing, install them from their official
Marketplace listings, or choose built-in alternatives and update the captions.

The profile uses `demo/capture-settings.json`. It sets a neutral window title and
prompt, hides chat, and keeps FX auto-install disabled. The desktop application
must already have a current FX injection; this profile intentionally does not
replace the injection used by your normal windows.

## Privacy and accuracy check before every capture

- Only the `motion-lab` folder is open. No personal tabs, recent-file menus, accounts,
  notifications, debug output, or project paths are visible.
- The terminal contains only the demo task output. Do not display your normal shell
  prompt, environment, command history, credentials, or home-directory path.
- Review the actual frame before saving it into `static/demos/`.
- Verify the visible effects are from VS Code FX. Theme colors and file icons are
  separate dependencies; identify them in captions.
- Do not combine AI-generated UI with real captures or imply optional effects are
  enabled by default. Do not fabricate output, reviews, ratings, or download counts.

## Shot list

| Asset | Composition | Action |
| --- | --- | --- |
| `workspace.png` | Explorer, `src/app.ts`, and a second code tab; no terminal | Focus the editor, hover a tab, and keep the active-line glow in frame. |
| `explorer.gif` | Explorer plus code, same framing | Expand `src/components`, collapse it, then move between a few files. Show one interaction at a time. |
| `splits.gif` | Two editor groups with `app.ts` and `theme.ts` | Open a split, focus each side, then close the extra group. |
| `terminal.png` | Editor above a medium-height terminal panel | Run **Terminal: Run Task → Motion Lab: terminal preview**; wait for the final line. |
| `terminal.gif` | Same terminal composition | Capture the preview task while it prints, then a terminal focus/session transition. |
| `typing.gif` (optional) | Tight editor framing | Type a short function with editor particles enabled. Label particles as optional. |

The preview task prints explicitly labelled synthetic build messages. It does not
install packages, bind a network port, or start a server. Never present it as a
benchmark of install/startup performance.

## Recording style

Use a clean 16:10 or 16:9 window. Keep code legible at the README's display width,
with one clear action per clip and a short pause at both ends. Aim for 5–8 seconds
per loop. Avoid rapid flashing, exaggerated speed changes, background music, or
captions that cover the effect.

Save lossless PNG stills. Keep original recordings outside the repository; export
short, silent GIF loops for inline README playback and an MP4 for sharing. A
reasonable starting target is 1200 px wide at 12–18 fps, with each GIF under 5 MB.
Do not interpolate motion or add glow in post-production: the effect should come
from the running extension.

With FFmpeg installed, an example conversion from a **real recording** is:

```sh
ffmpeg -i input.mov -filter_complex \
  "[0:v]fps=15,scale=1200:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a" \
  -loop 0 static/demos/terminal.gif
```

After inspection, update the showcase assets and captions in the root README.
Use meaningful alt text, a short benefit-led caption, and relative asset paths.
The Marketplace README should use PNG/GIF images; keep MP4 as a separate linked
asset or a GitHub upload.

## Capture status

Real window-only captures were recorded on November 3, 2026 using Apple's
Screenshot app and user-approved macOS click automation after the native desktop
connection failed. Only the isolated Motion Lab window was selected. The delivered
stills and sampled recording frames were reviewed for private information.

Delivered assets in `static/demos/`:

- `workspace.png` and `terminal.png`: real screenshots, resized with metadata removed.
- `explorer-tabs.gif`: tab hover/switching and Explorer interactions, 15 fps.
- `terminal-output.gif`: a crop of the real terminal panel printing synthetic output,
  15 fps. No output or effects were added in editing.
- `motion-lab.mp4`: a silent, approximately 15-second showcase joining the two real
  recordings, with setup pauses trimmed. Playback remains at the recorded speed.

The separate split-editor and typing-particle shots remain optional future additions;
the current media does not demonstrate them. Existing branding artwork is separate
from these captures of the running extension.
